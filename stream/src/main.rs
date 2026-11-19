//! AIRIS STREAM – Host. Wird von AIRIS (agent-host) gestartet und über stdin/stdout (JSON-Zeilen) gesteuert.
//! Liefert die Client-Seite über HTTPS aus (nur Heimnetz/Tailscale), koppelt Geräte, fragt bei jeder Verbindung am Host nach
//! und streamt den Bildschirm per WebRTC mit Hardware-Encoder.

mod annexb;
mod eingabe;
mod encoder;
mod kopplung;
mod mikro;
#[cfg(target_os = "linux")]
mod linux_eingabe;
mod monitore;
mod netz;
mod quelle;
mod regelung;
mod scancode;
mod sitzung;
mod tls;
mod ton;

use axum::extract::{ConnectInfo, State};
use axum::http::{header, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use encoder::{Bildwunsch, Codec, CodecWunsch, Encoder};
use kopplung::{Geraet, KoppelFehler, Kopplung};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, Write};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use str0m::change::SdpOffer;

const SEITE: &str = include_str!("../web/index.html");

struct Zustand {
    meldungen: crossbeam_channel::Sender<sitzung::Meldung>,
    daten: PathBuf,
    ffmpeg: String,
    encoder: Encoder,
    /// Codecs, die der Encoder hier wirklich kann (Probe beim Start)
    codecs: Vec<Codec>,
    codec_wunsch: CodecWunsch,
    adaptiv: bool,
    mikrofon: bool,
    bild: Bildwunsch,
    eingaben: bool,
    ton: bool,
    nachfragen: bool,
    kopplung: Kopplung,
    sitzung: Option<(sitzung::Sitzung, String, u64)>,
    naechste_nr: u64,
    anfragen: HashMap<String, tokio::sync::oneshot::Sender<bool>>,
    port: u16,
    fingerabdruck: String,
}

type Geteilt = Arc<Mutex<Zustand>>;

/// Eine JSON-Zeile an AIRIS.
fn melde(v: Value) {
    let mut o = std::io::stdout().lock();
    let _ = writeln!(o, "{v}");
    let _ = o.flush();
}

fn unix() -> u64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter().position(|x| x == name).and_then(|i| a.get(i + 1).cloned())
}

fn geraete_datei(z: &Zustand) -> PathBuf {
    z.daten.join("geraete.json")
}

fn speichern(z: &Zustand) {
    let _ = std::fs::write(geraete_datei(z), serde_json::to_vec_pretty(&z.kopplung.geraete).unwrap_or_default());
}

fn qr_svg(text: &str) -> String {
    qrcode::QrCode::new(text.as_bytes())
        .map(|c| c.render::<qrcode::render::svg::Color>().min_dimensions(180, 180).quiet_zone(true).build())
        .unwrap_or_default()
}

fn adressen(port: u16) -> Vec<Value> {
    // Tailscale-Name mit echtem Zertifikat (von AIRIS übergeben) steht vorne – dort gibt es keine Zertifikatswarnung.
    let mut v: Vec<Value> = arg("--name-url").map(|u| vec![json!({ "url": u, "tailscale": true, "zertifikat": true, "qr": qr_svg(&u) })]).unwrap_or_default();
    v.extend(
        sitzung::lokale_adressen()
            .into_iter()
            .filter(|ip| ip.is_ipv4()) // Server lauscht auf IPv4
            .map(|ip| {
                let url = format!("https://{ip}:{port}/");
                json!({ "url": url, "tailscale": netz::ist_tailscale(ip), "zertifikat": false, "qr": qr_svg(&url) })
            }),
    );
    v
}

fn stand(z: &Zustand) -> Value {
    json!({
        "e": "stand",
        "port": z.port,
        "adressen": adressen(z.port),
        "fingerabdruck": z.fingerabdruck,
        "encoder": z.encoder,
        "encoderName": z.encoder.anzeige(),
        "hardware": z.encoder.ist_hardware(),
        "codecs": z.codecs,
        "codec": z.codec_wunsch,
        "adaptiv": z.adaptiv,
        "mikrofon": z.mikrofon,
        "geraete": z.kopplung.oeffentlich(),
        "verbunden": z.sitzung.as_ref().map(|(_, n, _)| n.clone()),
        "monitore": monitore::liste(),
        "bild": z.bild,
        "eingaben": z.eingaben,
        "ton": z.ton,
        "nachfragen": z.nachfragen,
        "kopplungOffen": z.kopplung.offen(Instant::now()),
    })
}

/// Bester Encoder: genannt + 1-Bild-Probe.
fn encoder_finden(ffmpeg: &str) -> Encoder {
    let lauf = |args: &[String]| -> Option<std::process::Output> {
        let mut c = std::process::Command::new(ffmpeg);
        c.args(args);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        c.output().ok()
    };
    let liste = lauf(&["-hide_banner".into(), "-encoders".into()]).map(|o| String::from_utf8_lossy(&o.stdout).to_string()).unwrap_or_default();
    let genannt = encoder::genannte(&liste);
    encoder::waehle(&genannt, cfg!(windows), |e| lauf(&encoder::probe_args(e, Codec::H264)).map(|o| o.status.success()).unwrap_or(false))
}

/// Welche Codecs kann der gewählte Encoder hier wirklich? (H.264 immer; H.265/AV1 per 2-Bild-Probe)
fn codecs_finden(ffmpeg: &str, enc: Encoder) -> Vec<Codec> {
    let mut v = vec![Codec::H264];
    for c in [Codec::H265, Codec::Av1] {
        if enc.ffmpeg_name_fuer(c).is_none() {
            continue;
        }
        let mut cmd = std::process::Command::new(ffmpeg);
        cmd.args(encoder::probe_args(enc, c));
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        if cmd.output().map(|o| o.status.success()).unwrap_or(false) {
            v.push(c);
        }
    }
    v
}

fn main() {
    let daten = PathBuf::from(arg("--daten").unwrap_or_else(|| ".".into()));
    let _ = std::fs::create_dir_all(&daten);
    let ffmpeg = arg("--ffmpeg").unwrap_or_else(|| "ffmpeg".into());
    let port: u16 = arg("--port").and_then(|p| p.parse().ok()).unwrap_or(47320);
    let geraete: Vec<Geraet> = std::fs::read(daten.join("geraete.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();

    let _ = rustls::crypto::ring::default_provider().install_default();
    str0m::crypto::from_feature_flags().install_process_default();

    let (cert, key, fingerabdruck) = match tls::laden_oder_erzeugen(&daten, arg("--cert"), arg("--key")) {
        Ok(t) => t,
        Err(e) => {
            melde(json!({ "e": "fehler", "text": format!("Zertifikat: {e}") }));
            std::process::exit(2);
        }
    };

    melde(json!({ "e": "pruefe", "text": "Suche den besten Encoder …" }));
    let enc = arg("--encoder").and_then(|t| Encoder::aus_text(&t)).unwrap_or_else(|| encoder_finden(&ffmpeg));
    let bild: Bildwunsch = arg("--bild").and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let codecs = codecs_finden(&ffmpeg, enc);
    let codec_wunsch: CodecWunsch = arg("--codec").and_then(|t| serde_json::from_value(json!(t)).ok()).unwrap_or_default();

    let (mtx, mrx) = crossbeam_channel::unbounded::<sitzung::Meldung>();
    let zustand: Geteilt = Arc::new(Mutex::new(Zustand {
        meldungen: mtx,
        daten,
        ffmpeg,
        encoder: enc,
        codecs,
        codec_wunsch,
        adaptiv: arg("--adaptiv").map(|v| v != "0").unwrap_or(true),
        mikrofon: arg("--mikrofon").map(|v| v != "0").unwrap_or(false),
        bild,
        eingaben: arg("--eingaben").map(|v| v != "0").unwrap_or(true),
        ton: arg("--ton").map(|v| v != "0").unwrap_or(true),
        nachfragen: arg("--nachfragen").map(|v| v != "0").unwrap_or(true),
        kopplung: Kopplung::mit(geraete),
        sitzung: None,
        naechste_nr: 1,
        anfragen: HashMap::new(),
        port,
        fingerabdruck,
    }));

    // Meldungen der Sitzungen → AIRIS
    {
        let z = zustand.clone();
        std::thread::spawn(move || {
            for m in mrx {
                match m {
                    sitzung::Meldung::Verbunden(nr) => {
                        let name = z.lock().unwrap().sitzung.as_ref().filter(|s| s.2 == nr).map(|(_, n, _)| n.clone());
                        melde(json!({ "e": "verbunden", "geraet": name }));
                    }
                    sitzung::Meldung::Getrennt(nr, grund) => {
                        let mut g = z.lock().unwrap();
                        // Nur die aktuelle Sitzung austragen (eine ersetzte meldet sich später auch ab)
                        if g.sitzung.as_ref().map(|s| s.2 == nr).unwrap_or(false) {
                            g.sitzung = None;
                            drop(g);
                            melde(json!({ "e": "getrennt", "grund": grund }));
                        }
                    }
                    sitzung::Meldung::Statistik(v) => melde(json!({ "e": "statistik", "werte": v })),
                }
            }
        });
    }

    // Befehle von AIRIS (stdin). Endet stdin, endet der Dienst – AIRIS ist weg.
    {
        let z = zustand.clone();
        std::thread::spawn(move || {
            for zeile in std::io::stdin().lock().lines().map_while(Result::ok) {
                let Ok(v) = serde_json::from_str::<Value>(&zeile) else { continue };
                befehl(&z, &v);
            }
            if let Some((mut s, _, _)) = z.lock().unwrap().sitzung.take() {
                s.beenden();
            }
            std::process::exit(0);
        });
    }

    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    rt.block_on(async move {
        let app = Router::new()
            .route("/", get(seite))
            .route("/api/info", get(info))
            .route("/api/koppeln", post(koppeln))
            .route("/api/verbinden", post(verbinden))
            .with_state(zustand.clone());
        let tls = match axum_server::tls_rustls::RustlsConfig::from_pem(cert, key).await {
            Ok(t) => t,
            Err(e) => {
                melde(json!({ "e": "fehler", "text": format!("TLS: {e}") }));
                std::process::exit(2);
            }
        };
        // IPv4 auf allen Schnittstellen (Heimnetz + Tailscale 100.x). Fremde Adressen weist jeder Handler ab (netz::erlaubt).
        // Hinweis: [::] wäre unter Windows nur IPv6 (IPV6_V6ONLY ist dort Standard).
        let server = match std::net::TcpListener::bind(("0.0.0.0", port)) {
            Ok(l) => l,
            Err(e) => {
                melde(json!({ "e": "fehler", "text": format!("Port {port} ist belegt: {e}") }));
                std::process::exit(3);
            }
        };
        melde(stand(&zustand.lock().unwrap()).as_object().map(|o| {
            let mut o = o.clone();
            o.insert("e".into(), json!("bereit"));
            Value::Object(o)
        }).unwrap());
        let _ = axum_server::from_tcp_rustls(server, tls)
            .serve(app.into_make_service_with_connect_info::<SocketAddr>())
            .await;
    });
}

fn befehl(z: &Geteilt, v: &Value) {
    let mut g = z.lock().unwrap();
    match v["c"].as_str().unwrap_or("") {
        "stand" => melde(stand(&g)),
        "kopplung" => {
            if v["an"].as_bool().unwrap_or(false) {
                let pin = g.kopplung.oeffnen(Instant::now());
                melde(json!({ "e": "pin", "pin": pin, "sekunden": kopplung::PIN_GUELTIG.as_secs() }));
            } else {
                g.kopplung.schliessen();
                melde(json!({ "e": "pin", "pin": null }));
            }
        }
        "antwort" => {
            let id = v["id"].as_str().unwrap_or("").to_string();
            if let Some(tx) = g.anfragen.remove(&id) {
                let _ = tx.send(v["ok"].as_bool().unwrap_or(false));
            }
        }
        "trennen" => {
            if let Some((mut s, _, _)) = g.sitzung.take() {
                drop(g);
                s.beenden();
                melde(json!({ "e": "getrennt", "grund": "Am PC getrennt" }));
                return;
            }
        }
        "geraet_entfernen" => {
            let id = v["id"].as_str().unwrap_or("");
            if g.kopplung.entfernen(id) {
                speichern(&g);
            }
            melde(stand(&g));
        }
        "geraet_vertrauen" => {
            let id = v["id"].as_str().unwrap_or("").to_string();
            g.kopplung.vertrauen(&id, v["an"].as_bool().unwrap_or(false));
            speichern(&g);
            melde(stand(&g));
        }
        "einstellungen" => {
            if let Ok(b) = serde_json::from_value::<Bildwunsch>(v["bild"].clone()) {
                g.bild = encoder::begrenzt(&b);
            }
            if let Some(b) = v["eingaben"].as_bool() {
                g.eingaben = b;
            }
            if let Some(b) = v["ton"].as_bool() {
                g.ton = b;
            }
            if let Some(b) = v["nachfragen"].as_bool() {
                g.nachfragen = b;
            }
            if let Ok(c) = serde_json::from_value::<CodecWunsch>(v["codec"].clone()) {
                g.codec_wunsch = c;
            }
            if let Some(b) = v["adaptiv"].as_bool() {
                g.adaptiv = b;
            }
            if let Some(b) = v["mikrofon"].as_bool() {
                g.mikrofon = b;
            }
            melde(stand(&g));
        }
        _ => {}
    }
}

async fn seite() -> Response {
    ([(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], Html(SEITE)).into_response()
}

fn verboten() -> Response {
    (StatusCode::FORBIDDEN, Json(json!({ "fehler": "Nur aus dem Heimnetz oder über Tailscale erreichbar." }))).into_response()
}

async fn info(State(z): State<Geteilt>, ConnectInfo(von): ConnectInfo<SocketAddr>) -> Response {
    if !netz::erlaubt(von.ip()) {
        return verboten();
    }
    let g = z.lock().unwrap();
    let name = hostname();
    Json(json!({ "name": name, "kopplungOffen": g.kopplung.offen(Instant::now()), "encoder": g.encoder.anzeige(), "mikrofon": g.mikrofon })).into_response()
}

fn hostname() -> String {
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| "AIRIS-PC".into())
}

#[derive(Deserialize)]
struct KoppelWunsch {
    pin: String,
    name: String,
}

async fn koppeln(State(z): State<Geteilt>, ConnectInfo(von): ConnectInfo<SocketAddr>, Json(w): Json<KoppelWunsch>) -> Response {
    if !netz::erlaubt(von.ip()) {
        return verboten();
    }
    let mut g = z.lock().unwrap();
    match g.kopplung.koppeln(&w.pin, &w.name, Instant::now(), unix()) {
        Ok((geraet, token)) => {
            speichern(&g);
            melde(json!({ "e": "gekoppelt", "geraet": geraet.name, "ip": von.ip().to_string() }));
            melde(stand(&g));
            Json(json!({ "token": token, "id": geraet.id, "name": geraet.name })).into_response()
        }
        Err(f) => {
            let (code, text) = match f {
                KoppelFehler::FalschePin => (StatusCode::UNAUTHORIZED, "Falsche PIN."),
                KoppelFehler::KeineKopplungOffen => (StatusCode::FORBIDDEN, "Am PC ist gerade keine Kopplung offen. In AIRIS → Einstellungen → Fernzugriff „Gerät koppeln“ drücken."),
                KoppelFehler::Gesperrt => (StatusCode::TOO_MANY_REQUESTS, "Zu viele falsche Versuche – 5 Minuten gesperrt."),
            };
            if f == KoppelFehler::Gesperrt || f == KoppelFehler::FalschePin {
                melde(json!({ "e": "warnung", "text": format!("Falsche Kopplungs-PIN von {}", von.ip()) }));
            }
            (code, Json(json!({ "fehler": text }))).into_response()
        }
    }
}

#[derive(Deserialize)]
struct VerbindeWunsch {
    token: String,
    offer: SdpOffer,
}

async fn verbinden(State(z): State<Geteilt>, ConnectInfo(von): ConnectInfo<SocketAddr>, Json(w): Json<VerbindeWunsch>) -> Response {
    if !netz::erlaubt(von.ip()) {
        return verboten();
    }
    // 1) Gerät bekannt?
    let (geraet, frage) = {
        let g = z.lock().unwrap();
        match g.kopplung.pruefe(&w.token) {
            Some(d) => (d.clone(), g.nachfragen && !d.vertraut),
            None => return (StatusCode::UNAUTHORIZED, Json(json!({ "fehler": "Dieses Gerät ist nicht (mehr) gekoppelt.", "neuKoppeln": true }))).into_response(),
        }
    };
    // 2) Am Host bestätigen lassen
    if frage {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let id = format!("{:x}", rand::random::<u64>());
        z.lock().unwrap().anfragen.insert(id.clone(), tx);
        melde(json!({ "e": "anfrage", "id": id, "geraet": geraet.name, "ip": von.ip().to_string() }));
        let ok = tokio::time::timeout(Duration::from_secs(60), rx).await.ok().and_then(|r| r.ok()).unwrap_or(false);
        z.lock().unwrap().anfragen.remove(&id);
        if !ok {
            return (StatusCode::FORBIDDEN, Json(json!({ "fehler": "Am PC wurde die Verbindung nicht erlaubt." }))).into_response();
        }
    }
    // 3) Alte Sitzung beenden, neue starten
    let alt = z.lock().unwrap().sitzung.take();
    if let Some((mut s, _, _)) = alt {
        tokio::task::spawn_blocking(move || s.beenden()).await.ok();
    }
    let mut g = z.lock().unwrap();
    let mon = monitore::liste().into_iter().find(|m| m.index == g.bild.monitor).map(|m| m.rechteck()).unwrap_or_default();
    let e = sitzung::Einstellung {
        ffmpeg: g.ffmpeg.clone(),
        encoder: g.encoder,
        bild: g.bild.clone(),
        anzeige: std::env::var("DISPLAY").map(|d| format!("{d}.0")).unwrap_or(":0.0".into()),
        codecs: g.codecs.clone(),
        codec_wunsch: g.codec_wunsch,
        adaptiv: g.adaptiv,
        mikrofon: g.mikrofon,
        eingaben: g.eingaben,
        ton: g.ton,
        monitor: mon,
    };
    let nr = g.naechste_nr;
    g.naechste_nr += 1;
    let mtx = g.meldungen.clone();
    match sitzung::starte(nr, w.offer, e, mtx) {
        Ok((answer, s)) => {
            g.kopplung.benutzt(&geraet.id, unix());
            speichern(&g);
            g.sitzung = Some((s, geraet.name.clone(), nr));
            Json(json!({ "answer": answer })).into_response()
        }
        Err(f) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "fehler": f }))).into_response(),
    }
}
