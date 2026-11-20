// AIRIS: startet das Node-Backend (agent-host) als unsichtbaren Hintergrundprozess
// und öffnet ein Fenster auf dessen lokaler Oberfläche.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{self, File};
use std::net::{TcpListener, TcpStream};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
#[cfg(windows)]
use tauri::Emitter; // nur die Vollbild-Wache (Windows) sendet Ereignisse
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Sidecar(Mutex<Option<Child>>);

/// Vollbild-Rücksicht der Figur (Windows): an/aus aus der Einstellung (die Seite meldet es per vollbild_ruecksicht).
struct VollbildWache { an: AtomicBool }

/// Die Figur meldet, ob die Vollbild-Rücksicht gelten soll (Figur sichtbar UND Einstellung an). Antwort: läuft die
/// Wache in Rust? (Windows: ja – dann prüft die Seite nicht mehr selbst; sonst nein → alter Weg in der Seite.)
#[tauri::command]
fn vollbild_ruecksicht(an: bool, wache: tauri::State<VollbildWache>) -> bool {
    wache.an.store(an, Ordering::SeqCst);
    cfg!(windows)
}

/// Wache: einmal pro Sekunde (zwei Win32-Aufrufe) – Vollbild auf ihrem Monitor zweimal hintereinander → Figur
/// verstecken; vorbei (zweimal) → wieder zeigen. In Rust, weil versteckte Seiten ihre Timer stark drosseln: die Figur
/// kam nach langem Vollbild sonst erst bis zu einer Minute später zurück. Zeigt nur, was sie selbst versteckt hat.
#[cfg(windows)]
fn vollbild_wache(h: tauri::AppHandle) {
    std::thread::spawn(move || {
        let (mut versteckt, mut zustand, mut zaehler) = (false, false, 0u8);
        loop {
            std::thread::sleep(Duration::from_millis(1000));
            if !h.state::<VollbildWache>().an.load(Ordering::SeqCst) {
                if versteckt {
                    versteckt = false;
                    let _ = h.emit_to("begleiter", "figur-vollbild", false); // die Seite entscheidet, ob sie sich zeigt
                }
                zustand = false;
                zaehler = 0;
                continue;
            }
            let voll = unsafe { fenster::vollbild_auf_figur_monitor() };
            if voll == zustand {
                zaehler = 0;
                continue;
            }
            zaehler += 1;
            if zaehler < 2 {
                continue;
            }
            zustand = voll;
            zaehler = 0;
            if let Some(w) = h.get_webview_window("begleiter") {
                if voll && w.is_visible().unwrap_or(false) {
                    let _ = w.hide();
                    versteckt = true;
                    let _ = h.emit_to("begleiter", "figur-vollbild", true);
                } else if !voll && versteckt {
                    versteckt = false;
                    let _ = w.show();
                    let _ = h.emit_to("begleiter", "figur-vollbild", false);
                }
            }
        }
    });
}

// ---------- Desktop-Figur: aktives Fenster (zum Draufsetzen, Idee nach Capri) ----------
#[cfg(windows)]
mod fenster {
    #[repr(C)]
    pub struct Rect { pub left: i32, pub top: i32, pub right: i32, pub bottom: i32 }
    #[link(name = "user32")]
    extern "system" {
        pub fn GetForegroundWindow() -> isize;
        pub fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
        pub fn IsZoomed(hwnd: isize) -> i32;
        pub fn IsIconic(hwnd: isize) -> i32;
        pub fn GetClassNameW(hwnd: isize, name: *mut u16, max: i32) -> i32;
        pub fn EnumWindows(cb: unsafe extern "system" fn(isize, isize) -> i32, lparam: isize) -> i32;
        pub fn IsWindowVisible(hwnd: isize) -> i32;
        pub fn GetWindowLongW(hwnd: isize, index: i32) -> i32;
        pub fn GetWindowTextW(hwnd: isize, text: *mut u16, max: i32) -> i32;
        pub fn FindWindowW(klasse: *const u16, titel: *const u16) -> isize;
        pub fn MonitorFromWindow(hwnd: isize, flags: u32) -> isize;
        pub fn GetMonitorInfoW(monitor: isize, info: *mut MonitorInfo) -> i32;
    }
    #[repr(C)]
    pub struct MonitorInfo { pub groesse: u32, pub monitor: Rect, pub arbeit: Rect, pub flags: u32 }
    #[link(name = "dwmapi")]
    extern "system" {
        pub fn DwmGetWindowAttribute(hwnd: isize, attr: u32, wert: *mut core::ffi::c_void, groesse: u32) -> i32;
    }
    /// Klassen, die nie ein Platz zum Sitzen sind (Desktop, Taskleisten)
    pub const KEINE: [&str; 4] = ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"];
    pub unsafe extern "system" fn sammle(h: isize, liste: isize) -> i32 {
        (*(liste as *mut Vec<isize>)).push(h);
        1
    }
    pub unsafe fn klasse(h: isize) -> String {
        let mut name = [0u16; 64];
        let n = GetClassNameW(h, name.as_mut_ptr(), 64).max(0) as usize;
        String::from_utf16_lossy(&name[..n])
    }
    /// Füllt das Vordergrund-Fenster den ganzen Monitor der Figur (Video/Spiel im Vollbild)? Desktop/Taskleiste zählen
    /// nicht (der Desktop ist auch bildschirmgroß), maximierte Fenster lassen die Taskleiste frei und zählen damit nicht.
    pub unsafe fn vollbild_auf_figur_monitor() -> bool {
        let titel: Vec<u16> = "AIRIS-Figur\0".encode_utf16().collect();
        let figur = FindWindowW(std::ptr::null(), titel.as_ptr());
        let vorn = GetForegroundWindow();
        if figur == 0 || vorn == 0 || vorn == figur || KEINE.contains(&klasse(vorn).as_str()) {
            return false;
        }
        let leer = Rect { left: 0, top: 0, right: 0, bottom: 0 };
        let mut mi = MonitorInfo { groesse: std::mem::size_of::<MonitorInfo>() as u32, monitor: leer, arbeit: Rect { left: 0, top: 0, right: 0, bottom: 0 }, flags: 0 };
        if GetMonitorInfoW(MonitorFromWindow(figur, 2), &mut mi) == 0 {
            return false;
        }
        match rechteck(vorn) {
            Some(r) => r.left <= mi.monitor.left + 2 && r.top <= mi.monitor.top + 2 && r.right >= mi.monitor.right - 2 && r.bottom >= mi.monitor.bottom - 2,
            None => false,
        }
    }
    /// Sichtbares Rechteck (ohne die unsichtbaren Ränder von Windows 10/11), sonst GetWindowRect
    pub unsafe fn rechteck(h: isize) -> Option<Rect> {
        let mut r = Rect { left: 0, top: 0, right: 0, bottom: 0 };
        if DwmGetWindowAttribute(h, 9, &mut r as *mut Rect as *mut core::ffi::c_void, 16) == 0 || GetWindowRect(h, &mut r) != 0 {
            return Some(r);
        }
        None
    }
}

/// Alle sichtbaren Fenster in Stapel-Reihenfolge (oberstes zuerst) als [links, oben, rechts, unten, maximiert] – für
/// „auf das Fenster unter ihr setzen“ und „ist die Oberkante verdeckt?“ (Logik in ui/src/begleiter/desktopLogik.ts).
/// Ohne: die Figur selbst, Desktop/Taskleiste, minimierte, unsichtbare, auf anderen virtuellen Desktops versteckte
/// (DWM „cloaked“) sowie durchsichtige Overlays und Werkzeugfenster. Unter Linux/macOS leer.
#[tauri::command]
fn fenster_stapel() -> Vec<[i32; 5]> {
    #[cfg(windows)]
    unsafe {
        let mut alle: Vec<isize> = Vec::new();
        fenster::EnumWindows(fenster::sammle, &mut alle as *mut Vec<isize> as isize);
        let mut aus = Vec::new();
        for h in alle {
            if fenster::IsWindowVisible(h) == 0 || fenster::IsIconic(h) != 0 {
                continue;
            }
            let ex = fenster::GetWindowLongW(h, -20) as u32; // GWL_EXSTYLE
            if ex & 0x20 != 0 || ex & 0x80 != 0 {
                continue; // WS_EX_TRANSPARENT (Overlays), WS_EX_TOOLWINDOW
            }
            let mut versteckt: u32 = 0;
            fenster::DwmGetWindowAttribute(h, 14, &mut versteckt as *mut u32 as *mut core::ffi::c_void, 4); // DWMWA_CLOAKED
            if versteckt != 0 || fenster::KEINE.contains(&fenster::klasse(h).as_str()) {
                continue;
            }
            let mut titel = [0u16; 32];
            let n = fenster::GetWindowTextW(h, titel.as_mut_ptr(), 32).max(0) as usize;
            if String::from_utf16_lossy(&titel[..n]) == "AIRIS-Figur" {
                continue;
            }
            if let Some(r) = fenster::rechteck(h) {
                if r.right - r.left >= 50 && r.bottom - r.top >= 50 {
                    aus.push([r.left, r.top, r.right, r.bottom, (fenster::IsZoomed(h) != 0) as i32]);
                }
            }
            if aus.len() >= 200 {
                break;
            }
        }
        return aus;
    }
    #[cfg(not(windows))]
    Vec::new()
}

/// Rechteck des Fensters im Vordergrund [links, oben, rechts, unten] in Bildschirm-Pixeln – None für Desktop,
/// Taskleiste, maximierte/minimierte Fenster oder unter Linux/macOS (dort sitzt die Figur unten am Bildschirm).
#[tauri::command]
fn aktives_fenster() -> Option<[i32; 4]> {
    #[cfg(windows)]
    unsafe {
        let h = fenster::GetForegroundWindow();
        if h == 0 || fenster::IsZoomed(h) != 0 || fenster::IsIconic(h) != 0 {
            return None;
        }
        let mut name = [0u16; 64];
        let n = fenster::GetClassNameW(h, name.as_mut_ptr(), 64).max(0) as usize;
        let klasse = String::from_utf16_lossy(&name[..n]);
        if ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"].contains(&klasse.as_str()) {
            return None;
        }
        let mut r = fenster::Rect { left: 0, top: 0, right: 0, bottom: 0 };
        if fenster::GetWindowRect(h, &mut r) == 0 || r.right - r.left < 200 {
            return None;
        }
        return Some([r.left, r.top, r.right, r.bottom]);
    }
    #[cfg(not(windows))]
    None
}

/// Fester Wunsch-Port (stabiler OBS-Link), sonst ein freier.
fn free_port() -> u16 {
    if TcpListener::bind("127.0.0.1:47317").is_ok() {
        return 47317;
    }
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(47318)
}

fn wait_for_port(port: u16, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    false
}

fn kill_tree(child: &mut Child) {
    // /T beendet auch die von Node gestarteten claude.exe-Prozesse
    #[cfg(windows)]
    let _ = Command::new("taskkill")
        .args(["/T", "/F", "/PID", &child.id().to_string()])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    // Linux: das Backend läuft in einer eigenen Prozessgruppe → ganze Gruppe beenden (Node, claude, Python …)
    #[cfg(unix)]
    let _ = Command::new("kill").args(["-TERM", &format!("-{}", child.id())]).status();
    let _ = child.kill();
}

/// Windows: Tauri liefert Pfade teils als „\\?\C:\…“ (erweiterte Länge). Node kann damit sein Startskript nicht öffnen
/// („EISDIR: lstat 'C:'“) – Präfix entfernen, die Pfade sind kurz genug (Installation unter %LOCALAPPDATA%\AIRIS).
fn normaler_pfad(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy().to_string();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    p
}

/// Fehlerseite als HTML. Wird über einen winzigen lokalen HTTP-Server ausgeliefert – data:-URLs bräuchten das Tauri-Feature
/// `webview-data-url`; ohne das stürzte AIRIS beim Anzeigen der Fehlerseite ab (Exit 101, „es passiert gar nichts“).
fn error_html(msg: &str) -> String {
    format!(
        "<body style=\"background:#191919;color:#e8e6e3;font-family:Segoe UI,sans-serif;padding:40px\">\
         <h2>AIRIS konnte nicht starten</h2><pre style=\"white-space:pre-wrap;color:#e06c62\">{}</pre></body>",
        msg.replace('&', "&amp;").replace('<', "&lt;")
    )
}

/// Liefert die Fehlerseite auf einem freien lokalen Port aus und gibt dessen URL zurück.
fn error_url(msg: &str) -> String {
    let html = format!("<!doctype html><html><head><meta charset=\"utf-8\"><title>AIRIS</title></head>{}</html>", error_html(msg));
    match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => {
            let port = l.local_addr().map(|a| a.port()).unwrap_or(0);
            std::thread::spawn(move || {
                for strom in l.incoming().flatten() {
                    let mut strom = strom;
                    let mut puffer = [0u8; 2048];
                    let _ = std::io::Read::read(&mut strom, &mut puffer);
                    let antwort = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        html.len(), html
                    );
                    let _ = std::io::Write::write_all(&mut strom, antwort.as_bytes());
                }
            });
            format!("http://127.0.0.1:{port}/")
        }
        Err(_) => "http://127.0.0.1:9/".to_string(),
    }
}

/// Linux: ohne grafische Sitzung (z. B. über SSH) würde GTK beim Start mit einer Panik abbrechen –
/// stattdessen klar melden und mit Code 1 beenden. Außerdem den DMABUF-Renderer von WebKitGTK abschalten
/// (schwarze/leere Fenster mit AMD/Mesa und mehreren Karten).
#[cfg(target_os = "linux")]
fn linux_vorbereiten() {
    let gesetzt = |k: &str| std::env::var_os(k).map_or(false, |v| !v.is_empty());
    if !gesetzt("DISPLAY") && !gesetzt("WAYLAND_DISPLAY") {
        eprintln!("AIRIS braucht den Desktop – bitte direkt am PC starten, nicht über SSH.");
        std::process::exit(1);
    }
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}

/// Linux (WebKitGTK): Mikrofon und Kamera für die EIGENE Seite freigeben. WebKitGTK hat getUserMedia standardmäßig aus
/// (enable-media-stream = false) und wry fragt bei „Standard“ nur den eingebauten Dialog – den gibt es in Tauri nicht.
/// Folge (Test Pop!_OS 20.11.2026): „Hey AIRIS“ hörte nie etwas, nur Windows (WebView2) funktionierte.
/// Freigegeben wird NUR, wenn das Fenster gerade die eigene AIRIS-Seite zeigt (`http://127.0.0.1:<port>/…`) –
/// jede andere Seite (falls je dorthin navigiert würde) bekommt eine Ablehnung.
#[cfg(target_os = "linux")]
fn mikrofon_freigeben(fenster: &tauri::WebviewWindow, eigene_seite: String) {
    let _ = fenster.with_webview(move |wv| {
        use webkit2gtk::{PermissionRequestExt, SettingsExt, UserMediaPermissionRequest, WebViewExt};
        use webkit2gtk::glib::object::Cast;
        let ansicht = wv.inner();
        if let Some(einstellungen) = WebViewExt::settings(&ansicht) {
            einstellungen.set_enable_media_stream(true);
            einstellungen.set_enable_mediasource(true);
        }
        ansicht.connect_permission_request(move |v, anfrage| {
            if anfrage.downcast_ref::<UserMediaPermissionRequest>().is_some() {
                let eigene = v.uri().map(|u| u.as_str().starts_with(eigene_seite.as_str())).unwrap_or(false);
                if eigene { anfrage.allow() } else { anfrage.deny() }
                return true;
            }
            false
        });
    });
}
#[cfg(not(target_os = "linux"))]
fn mikrofon_freigeben(_fenster: &tauri::WebviewWindow, _eigene_seite: String) {}

fn main() {
    #[cfg(target_os = "linux")]
    linux_vorbereiten();

    let mut builder = tauri::Builder::default().plugin(tauri_plugin_process::init());
    // Updater nur, wenn der Build eine Updater-Konfiguration (Schlüssel + GitHub-Endpunkt) enthält
    let ctx = tauri::generate_context!();
    let mit_updater = ctx.config().plugins.0.contains_key("updater");
    if mit_updater {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    let app = builder
        .invoke_handler(tauri::generate_handler![aktives_fenster, fenster_stapel, vollbild_ruecksicht])
        .setup(move |app| {
            app.manage(VollbildWache { an: AtomicBool::new(false) });
            let res: PathBuf = normaler_pfad(app.path().resource_dir()?);
            let data: PathBuf = normaler_pfad(app.path().app_data_dir()?);
            fs::create_dir_all(&data).ok();

            let port = free_port();
            let log = File::create(data.join("backend.log")).ok();
            let version = app.package_info().version.to_string();

            #[cfg(windows)]
            let (node, python) = (res.join("sidecar").join("node.exe"), res.join("python").join("python.exe"));
            #[cfg(unix)]
            let (node, python) = (res.join("sidecar").join("node"), res.join("python").join("bin").join("python3"));
            let mut cmd = Command::new(node);
            cmd.arg(res.join("sidecar").join("server.mjs"))
                .current_dir(res.join("sidecar"))
                .env("AIRIS_PORT", port.to_string())
                .env("AIRIS_UI", res.join("ui"))
                .env("AIRIS_PYTHON", python)
                .env("AIRIS_SD_DIR", res.join("sd"))
                .env("AIRIS_KID_DIR", res.join("kid"))
                // Fernzugriff-Host (Rust, stream/) – liegt als Ressource bei
                .env("AIRIS_STREAM", res.join("stream").join(if cfg!(windows) { "airis-stream.exe" } else { "airis-stream" }))
                // AIRIS-PC: Gast-Programm für Sandbox/VM
                .env("AIRIS_VM_DIENER", res.join("stream").join("diener.ps1"))
                .env("AIRIS_VERSION", &version)
                .env("AIRIS_EXE", std::env::current_exe().unwrap_or_default())
                // Sauberes Beenden (0.19): offene Eingabe-Leitung – schließt das Betriebssystem sie (AIRIS zu, abgestürzt oder
                // im Task-Manager beendet), räumt das Backend selbst auf (Kindprozesse, AIRIS-Modelle aus dem Grafikspeicher)
                .env("AIRIS_STDIN_WACHE", "1")
                .env("AIRIS_ELTERN_PID", std::process::id().to_string())
                .stdin(Stdio::piped());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            #[cfg(unix)]
            cmd.process_group(0);
            if let Some(f) = log {
                if let Ok(f2) = f.try_clone() {
                    cmd.stdout(f).stderr(f2);
                }
            }

            // Bei Fehlern: letzte Zeilen aus backend.log mit anzeigen (sonst sieht man nur „antwortet nicht“)
            let log_ende = || {
                fs::read_to_string(data.join("backend.log"))
                    .map(|t| t.lines().rev().take(25).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n"))
                    .unwrap_or_default()
            };
            let (url, fehler) = match cmd.spawn() {
                Ok(child) => {
                    app.manage(Sidecar(Mutex::new(Some(child))));
                    if wait_for_port(port, Duration::from_secs(30)) {
                        (format!("http://127.0.0.1:{port}/"), false)
                    } else {
                        (error_url(&format!("Backend antwortet nicht. Log: {}\n\n{}", data.join("backend.log").display(), log_ende())), true)
                    }
                }
                Err(e) => {
                    app.manage(Sidecar(Mutex::new(None)));
                    (error_url(&format!("Backend konnte nicht gestartet werden: {e}")), true)
                }
            };

            // Tauri-APIs (Update, Neustart, Version) NUR für die eigene lokale Seite auf genau diesem Port freigeben
            let mut cap = tauri::ipc::CapabilityBuilder::new("airis-lokal")
                .remote(format!("http://127.0.0.1:{port}/*"))
                .window("main")
                .permission("core:app:allow-version")
                .permission("process:allow-restart")
                .permission("process:allow-exit")
                // Fernzugriff: bei einer Verbindungs-Anfrage das Fenster nach vorne holen
                .permission("core:window:allow-unminimize")
                .permission("core:window:allow-show")
                .permission("core:window:allow-set-focus")
                .permission("core:window:allow-request-user-attention");
            if mit_updater {
                cap = cap.permission("updater:default");
            }
            app.add_capability(cap)?;

            if fehler {
                eprintln!("AIRIS: Start fehlgeschlagen – Fehlerseite unter {url}");
            }
            let haupt = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse().unwrap()))
                .title("AIRIS")
                .inner_size(1320.0, 860.0)
                .min_inner_size(760.0, 520.0)
                .center()
                .build()?;
            let eigene_seite = format!("http://127.0.0.1:{port}/");
            mikrofon_freigeben(&haupt, eigene_seite.clone());

            // Desktop-Figur: transparentes, rahmenloses Fenster, immer oben, nicht in der Taskleiste. Startet unsichtbar –
            // die Seite selbst zeigt sich, wenn Einstellungen → Desktop-Figur an ist (oder AIRIS sie im Chat auftauchen lässt).
            if !fehler {
                app.add_capability(
                    tauri::ipc::CapabilityBuilder::new("airis-begleiter")
                        .remote(format!("http://127.0.0.1:{port}/*"))
                        .window("begleiter")
                        .permission("core:window:allow-show")
                        .permission("core:window:allow-unminimize")
                        .permission("core:window:allow-hide")
                        .permission("core:window:allow-set-position")
                        .permission("core:window:allow-set-size")
                        .permission("core:window:allow-outer-position")
                        .permission("core:window:allow-outer-size")
                        .permission("core:window:allow-current-monitor")
                        // Monitor abgesteckt: Figur auf den Hauptmonitor zurückholen (0.19 Paket 6)
                        .permission("core:window:allow-primary-monitor")
                        .permission("core:window:allow-scale-factor")
                        .permission("core:window:allow-start-dragging")
                        .permission("core:window:allow-set-ignore-cursor-events")
                        .permission("core:window:allow-set-always-on-top")
                        // eigene Befehle der Figur (Fenster-Stapel, aktives Fenster, Vollbild-Wache) – siehe build.rs
                        .permission("allow-aktives-fenster")
                        .permission("allow-fenster-stapel")
                        .permission("allow-vollbild-ruecksicht")
                        // Dateien auf die Figur ziehen (tauri://drag-drop liefert die Pfade)
                        .permission("core:event:allow-listen")
                        .permission("core:event:allow-unlisten"),
                )?;
                let begleiter = format!("{url}?ansicht=begleiter");
                WebviewWindowBuilder::new(app, "begleiter", WebviewUrl::External(begleiter.parse().unwrap()))
                    .title("AIRIS-Figur")
                    .inner_size(300.0, 480.0)
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .resizable(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .focused(false)
                    .visible(false)
                    .build()?;
                if let Some(figur) = app.get_webview_window("begleiter") {
                    mikrofon_freigeben(&figur, eigene_seite.clone());
                }
                #[cfg(windows)]
                vollbild_wache(app.handle().clone());
            }
            Ok(())
        })
        .build(ctx)
        .expect("AIRIS konnte nicht initialisiert werden");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<Sidecar>() {
                if let Some(mut child) = state.0.lock().unwrap().take() {
                    // Erst sauber: Leitung schließen → Backend beendet Kinder und entlädt seine Modelle (bis 4 s);
                    // danach hart, was noch läuft (taskkill /T bzw. Prozessgruppe)
                    drop(child.stdin.take());
                    let start = Instant::now();
                    while start.elapsed() < Duration::from_secs(4) {
                        if let Ok(Some(_)) = child.try_wait() {
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(100));
                    }
                    kill_tree(&mut child);
                }
            }
        }
    });
}
