//! Eine Streaming-Sitzung: WebRTC (str0m) über eigene UDP-Sockets, Video aus ffmpeg, Eingaben über DataChannels.
//! Ablauf: Angebot annehmen → Codec wählen → ICE verbunden → ffmpeg starten → jedes fertige Bild sofort senden (kein Puffer).
//! Adaptive Bitrate und Schlüsselbild auf Anforderung (PLI): Es startet ein zweiter Encoder mit neuer Bitrate, beim
//! ersten Schlüsselbild wird nahtlos umgeschaltet und der alte beendet – das Bild läuft dabei ohne Pause weiter.
//! Mikrofon: Opus vom Gerät (gleicher Audiokanal, sendrecv) → mikro.rs.

use crate::annexb::Bild;
use crate::eingabe::{self, Ausgabe, Eingabe};
use crate::encoder::{self, Bildwunsch, Codec, CodecWunsch, Encoder};
use crate::mikro::Mikro;
use crate::netz;
use crate::quelle::Quelle;
use crate::regelung::Regler;
use crate::ton::Ton;
use crossbeam_channel::{Receiver, RecvTimeoutError, Sender};
use serde_json::json;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use str0m::change::{SdpAnswer, SdpOffer};
use str0m::channel::ChannelId;
use str0m::media::{Frequency, MediaKind, MediaTime, Mid};
use str0m::net::{Protocol, Receive};
use str0m::rtp::{AbsCaptureTime, Extension};
use str0m::{Candidate, Event, IceConnectionState, Input, Output, Rtc, RtcConfig};

pub enum Nachricht {
    Paket { daten: Vec<u8>, quelle: SocketAddr, ziel: SocketAddr },
    /// Bild, Zeitpunkt, Generation der Quelle
    Bild(Bild, Instant, u32),
    /// Opus-Paket (10 ms)
    Ton(Vec<u8>, Instant),
    QuelleEnde(String, u32),
    Stopp,
}

/// Meldungen an das Hauptprogramm (→ stdout → AIRIS).
pub enum Meldung {
    Verbunden(u64),
    Getrennt(u64, String),
    #[allow(dead_code)]
    Statistik(serde_json::Value),
}

pub struct Einstellung {
    pub ffmpeg: String,
    pub encoder: Encoder,
    pub bild: Bildwunsch,
    /// X11-Anzeige (Linux)
    pub anzeige: String,
    /// Codecs, die der Encoder hier wirklich kann (Probe beim Start)
    pub codecs: Vec<Codec>,
    pub codec_wunsch: CodecWunsch,
    /// Bitrate an das Netz anpassen (die eingestellte Bitrate ist dann das Maximum)
    pub adaptiv: bool,
    /// Mikrofon vom Gerät annehmen
    pub mikrofon: bool,
    pub eingaben: bool,
    pub ton: bool,
    pub monitor: eingabe::Rechteck,
}

pub struct Sitzung {
    pub tx: Sender<Nachricht>,
    pub faden: Option<thread::JoinHandle<()>>,
}

impl Sitzung {
    pub fn beenden(&mut self) {
        let _ = self.tx.send(Nachricht::Stopp);
        if let Some(f) = self.faden.take() {
            let _ = f.join();
        }
    }
}

/// Lokale Adressen, über die Clients uns erreichen dürfen (Heimnetz + Tailscale).
pub fn lokale_adressen() -> Vec<IpAddr> {
    let mut v: Vec<IpAddr> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .map(|i| i.ip())
        .filter(|ip| netz::erlaubt(*ip) && !ip.is_loopback())
        // Link-Local-IPv6 braucht eine Scope-ID; weglassen hält es einfach.
        .filter(|ip| !matches!(ip, IpAddr::V6(v) if (v.segments()[0] & 0xffc0) == 0xfe80))
        .collect();
    v.sort_by_key(|ip| (!netz::ist_tailscale(*ip), ip.is_ipv6()));
    v.dedup();
    if v.is_empty() {
        v.push("127.0.0.1".parse().unwrap());
    }
    v
}

pub fn starte(nr: u64, offer: SdpOffer, e: Einstellung, meldung: Sender<Meldung>) -> Result<(SdpAnswer, Sitzung), String> {
    let mut rtc = RtcConfig::new()
        .clear_codecs()
        .enable_h264(true)
        .enable_h265(e.codecs.contains(&Codec::H265))
        .enable_av1(e.codecs.contains(&Codec::Av1))
        .enable_opus(true, false)
        .set_extension(5, Extension::PlayoutDelay)
        .set_extension(6, Extension::AbsoluteCaptureTime)
        .set_stats_interval(Some(Duration::from_secs(1)))
        .build(Instant::now());

    let (tx, rx) = crossbeam_channel::unbounded::<Nachricht>();
    let halt = Arc::new(AtomicBool::new(false));
    let mut sockets = Vec::new();
    for ip in lokale_adressen() {
        let Ok(s) = UdpSocket::bind(SocketAddr::new(ip, 0)) else { continue };
        let adr = s.local_addr().map_err(|e| e.to_string())?;
        if let Ok(c) = Candidate::host(adr, "udp") {
            rtc.add_local_candidate(c);
            let _ = s.set_read_timeout(Some(Duration::from_millis(200)));
            sockets.push(Arc::new(s));
        }
    }
    if sockets.is_empty() {
        return Err("Keine Netzwerkadresse zum Senden gefunden".into());
    }
    let answer = rtc.sdp_api().accept_offer(offer).map_err(|e| format!("Angebot abgelehnt: {e}"))?;

    // Empfangs-Fäden je Socket
    for s in &sockets {
        let s = s.clone();
        let tx = tx.clone();
        let halt = halt.clone();
        thread::spawn(move || {
            let ziel = s.local_addr().unwrap();
            let mut buf = vec![0u8; 2048];
            while !halt.load(Ordering::Relaxed) {
                match s.recv_from(&mut buf) {
                    Ok((n, quelle)) => {
                        if !netz::erlaubt(quelle.ip()) {
                            continue; // nur Heimnetz/Tailscale
                        }
                        if tx.send(Nachricht::Paket { daten: buf[..n].to_vec(), quelle, ziel }).is_err() {
                            break;
                        }
                    }
                    Err(_) => continue,
                }
            }
        });
    }

    let tx2 = tx.clone();
    let faden = thread::spawn(move || {
        let grund = lauf(nr, rtc, sockets, rx, tx2, e, &meldung);
        halt.store(true, Ordering::Relaxed);
        let _ = meldung.send(Meldung::Getrennt(nr, grund));
    });
    Ok((answer, Sitzung { tx, faden: Some(faden) }))
}

struct Zustand {
    video: Option<(Mid, str0m::format::PayloadParams, Codec)>,
    audio: Option<(Mid, str0m::format::PayloadParams)>,
    ton: Option<Ton>,
    eingabe_kanal: Option<ChannelId>,
    steuer_kanal: Option<ChannelId>,
    verbunden: bool,
    quelle: Option<Quelle>,
    /// zweiter Encoder (neue Bitrate / Schlüsselbild), wird beim ersten Schlüsselbild zur Hauptquelle
    neue_quelle: Option<Quelle>,
    generation: u32,
    regler: Option<Regler>,
    letzter_neustart: Instant,
    letztes_schluessel: Instant,
    wechsel: u64,
    mikro: Option<Mikro>,
    mikro_versucht: bool,
    start: Instant,
    bilder: u64,
    bytes: u64,
    letzte_stat: Instant,
    rtt_ms: Option<f64>,
    verlust: Option<f32>,
    bwe_kbps: Option<u64>,
    plis: u64,
}

fn lauf(nr: u64, mut rtc: Rtc, sockets: Vec<Arc<UdpSocket>>, rx: Receiver<Nachricht>, tx: Sender<Nachricht>, e: Einstellung, meldung: &Sender<Meldung>) -> String {
    let mut eingabe: Option<Eingabe<Box<dyn Ausgabe>>> = if e.eingaben { Some(Eingabe::neu(plattform_ausgabe(e.monitor))) } else { None };
    let mut z = Zustand {
        video: None,
        audio: None,
        ton: None,
        eingabe_kanal: None,
        steuer_kanal: None,
        verbunden: false,
        quelle: None,
        neue_quelle: None,
        generation: 0,
        regler: if e.adaptiv { Some(Regler::neu(e.bild.bitrate, Instant::now())) } else { None },
        letzter_neustart: Instant::now(),
        letztes_schluessel: Instant::now(),
        wechsel: 0,
        mikro: None,
        mikro_versucht: false,
        start: Instant::now(),
        bilder: 0,
        bytes: 0,
        letzte_stat: Instant::now(),
        rtt_ms: None,
        verlust: None,
        bwe_kbps: None,
        plis: 0,
    };
    let ohne_verbindung_bis = Instant::now() + Duration::from_secs(20);

    let grund = loop {
        // --- alles abarbeiten, bis str0m einen Zeitpunkt nennt ---
        let timeout = loop {
            match rtc.poll_output() {
                Ok(Output::Timeout(t)) => break t,
                Ok(Output::Transmit(t)) => {
                    if let Some(s) = sockets.iter().find(|s| s.local_addr().ok() == Some(t.source)) {
                        let _ = s.send_to(&t.contents, t.destination);
                    }
                }
                Ok(Output::Event(ev)) => {
                    if let Some(g) = ereignis(nr, &mut rtc, ev, &mut z, &mut eingabe, &e, &tx, meldung) {
                        return aufraeumen(z, g);
                    }
                }
                Err(err) => return aufraeumen(z, format!("WebRTC-Fehler: {err}")),
            }
        };

        if !z.verbunden && Instant::now() > ohne_verbindung_bis {
            break "Verbindung kam nicht zustande (Firewall? Gleiches Netz?)".to_string();
        }

        // Fälligen Zeitpunkt IMMER zuerst bedienen: str0m schickt wartende Pakete erst nach Input::Timeout los.
        // (Sonst stauen sich bei hoher Bildrate die Pakete, weil ständig neue Nachrichten anliegen.)
        let jetzt = Instant::now();
        if timeout <= jetzt {
            if let Err(err) = rtc.handle_input(Input::Timeout(jetzt)) {
                break format!("WebRTC-Fehler: {err}");
            }
            continue;
        }
        let warte = timeout - jetzt;
        let paket;
        let jetzt_input = match rx.recv_timeout(warte) {
            Ok(Nachricht::Paket { daten, quelle, ziel }) => {
                paket = daten;
                match paket.as_slice().try_into() {
                    Ok(contents) => Input::Receive(Instant::now(), Receive { proto: Protocol::Udp, source: quelle, destination: ziel, contents }),
                    Err(_) => continue,
                }
            }
            Ok(Nachricht::Bild(bild, zeit, generation)) => {
                bild_annehmen(&mut rtc, &mut z, &e, &tx, bild, zeit, generation);
                continue;
            }
            Ok(Nachricht::Ton(opus, zeit)) => {
                ton_senden(&mut rtc, &z, opus, zeit);
                continue;
            }
            Ok(Nachricht::QuelleEnde(t, generation)) => {
                // Ein ersetzter oder misslungener Zweit-Encoder ist kein Grund, die Sitzung zu beenden
                if z.quelle.as_ref().map(|q| q.generation) != Some(generation) {
                    if z.neue_quelle.as_ref().map(|q| q.generation) == Some(generation) {
                        eprintln!("Zweit-Encoder beendet: {t}");
                        z.neue_quelle = None;
                    }
                    continue;
                }
                let g = format!("Bildquelle beendet: {t}");
                abschied(&mut rtc, &z, &sockets, &g);
                break g;
            }
            Ok(Nachricht::Stopp) | Err(RecvTimeoutError::Disconnected) => {
                abschied(&mut rtc, &z, &sockets, "Am PC getrennt");
                break "Getrennt".to_string();
            }
            Err(RecvTimeoutError::Timeout) => Input::Timeout(Instant::now()),
        };
        if let Err(err) = rtc.handle_input(jetzt_input) {
            break format!("WebRTC-Fehler: {err}");
        }
    };
    aufraeumen(z, grund)
}

/// Dem Client sagen, dass Schluss ist (sonst sieht er nur ein eingefrorenes Bild), und die Nachricht noch absenden.
fn abschied(rtc: &mut Rtc, z: &Zustand, sockets: &[Arc<UdpSocket>], grund: &str) {
    let Some(id) = z.steuer_kanal else { return };
    if let Some(mut k) = rtc.channel(id) {
        let _ = k.write(false, json!({ "t": "ende", "grund": grund }).to_string().as_bytes());
    }
    for _ in 0..50 {
        match rtc.poll_output() {
            Ok(Output::Transmit(t)) => {
                if let Some(s) = sockets.iter().find(|s| s.local_addr().ok() == Some(t.source)) {
                    let _ = s.send_to(&t.contents, t.destination);
                }
            }
            Ok(Output::Timeout(t)) => {
                if t > Instant::now() + Duration::from_millis(5) {
                    break;
                }
                let _ = rtc.handle_input(Input::Timeout(Instant::now()));
            }
            Ok(Output::Event(_)) => {}
            Err(_) => break,
        }
    }
}

fn aufraeumen(mut z: Zustand, grund: String) -> String {
    if let Some(mut q) = z.quelle.take() {
        q.beenden();
    }
    if let Some(mut q) = z.neue_quelle.take() {
        q.beenden();
    }
    if let Some(mut m) = z.mikro.take() {
        m.beenden();
    }
    if let Some(mut t) = z.ton.take() {
        t.beenden();
    }
    grund
}

#[cfg(windows)]
fn plattform_ausgabe(m: eingabe::Rechteck) -> Box<dyn Ausgabe> {
    Box::new(eingabe::windows_ausgabe::Windows::neu(m))
}
#[cfg(target_os = "linux")]
fn plattform_ausgabe(_m: eingabe::Rechteck) -> Box<dyn Ausgabe> {
    match crate::linux_eingabe::Linux::neu() {
        Ok(l) => Box::new(l),
        Err(e) => {
            eprintln!("Eingaben unter Linux nicht möglich: {e}");
            Box::new(eingabe::Keine)
        }
    }
}
#[cfg(not(any(windows, target_os = "linux")))]
fn plattform_ausgabe(_m: eingabe::Rechteck) -> Box<dyn Ausgabe> {
    Box::new(eingabe::Keine)
}

impl Ausgabe for Box<dyn Ausgabe> {
    fn relativ(&mut self, dx: i32, dy: i32) { (**self).relativ(dx, dy) }
    fn absolut(&mut self, x: u16, y: u16) { (**self).absolut(x, y) }
    fn knopf(&mut self, k: u8, u: bool) { (**self).knopf(k, u) }
    fn rad(&mut self, dy: i32, dx: i32) { (**self).rad(dy, dx) }
    fn taste(&mut self, c: &str, u: bool) -> bool { (**self).taste(c, u) }
    fn pad(&mut self, n: u8, z: &eingabe::Pad) -> Result<(), String> { (**self).pad(n, z) }
    fn pad_weg(&mut self, n: u8) { (**self).pad_weg(n) }
}

fn ereignis(
    nr: u64,
    rtc: &mut Rtc,
    ev: Event,
    z: &mut Zustand,
    eingabe: &mut Option<Eingabe<Box<dyn Ausgabe>>>,
    e: &Einstellung,
    tx: &Sender<Nachricht>,
    meldung: &Sender<Meldung>,
) -> Option<String> {
    match ev {
        Event::IceConnectionStateChange(IceConnectionState::Disconnected) => return Some("Verbindung abgebrochen".into()),
        Event::Connected => {
            z.verbunden = true;
            let _ = meldung.send(Meldung::Verbunden(nr));
            if let Some(f) = video_pruefen(z, e, tx) {
                return Some(f);
            }
            ton_pruefen(z, e, tx);
        }
        Event::MediaAdded(m) if m.kind == MediaKind::Video => {
            if let Some(w) = rtc.writer(m.mid) {
                // Was bietet der Browser an? Gewählt wird nach Wunsch bzw. H.265 > H.264 (AV1 nur auf Wunsch)
                let angebot: Vec<Codec> = w.payload_params().filter_map(|p| codec_von(p.spec().codec)).collect();
                if let Some(c) = encoder::waehle_codec(&angebot, &e.codecs, e.codec_wunsch) {
                    // H.264: Packetization-Mode 1 bevorzugt (große Bilder in FU-A-Paketen)
                    let mut kandidaten: Vec<_> = w.payload_params().filter(|p| codec_von(p.spec().codec) == Some(c)).cloned().collect();
                    kandidaten.sort_by_key(|p| p.spec().format.packetization_mode != Some(1));
                    if let Some(p) = kandidaten.into_iter().next() {
                        z.video = Some((m.mid, p, c));
                    }
                }
            }
            if let Some(f) = video_pruefen(z, e, tx) {
                return Some(f);
            }
        }
        Event::MediaAdded(m) if m.kind == MediaKind::Audio => {
            match rtc.writer(m.mid) {
                Some(w) => {
                    let codecs: Vec<_> = w.payload_params().map(|p| format!("{:?}", p.spec().codec)).collect();
                    match w.payload_params().find(|p| p.spec().codec == str0m::format::Codec::Opus).cloned() {
                        Some(p) => {
                            z.audio = Some((m.mid, p));
                            ton_pruefen(z, e, tx); // MediaAdded kommt oft erst nach „Connected“
                        }
                        None => eprintln!("Ton: kein Opus im Angebot ({codecs:?})"),
                    }
                }
                None => eprintln!("Ton: kein Schreiber für Audio ({:?})", m.direction),
            }
        }
        Event::MediaAdded(m) => eprintln!("Medium ignoriert: {:?} {:?}", m.kind, m.direction),
        Event::ChannelOpen(id, label) => match label.as_str() {
            "eingabe" => z.eingabe_kanal = Some(id),
            "steuer" => z.steuer_kanal = Some(id),
            _ => {}
        },
        Event::ChannelData(d) => {
            if Some(d.id) == z.eingabe_kanal {
                if let (Some(ein), Some(ereig)) = (eingabe.as_mut(), eingabe::lies(&d.data)) {
                    if let Some(hinweis) = ein.verarbeite(ereig) {
                        if let Some(mut k) = z.steuer_kanal.and_then(|id| rtc.channel(id)) {
                            let _ = k.write(false, json!({ "t": "hinweis", "text": hinweis }).to_string().as_bytes());
                        }
                    }
                }
            } else if Some(d.id) == z.steuer_kanal {
                steuer(rtc, z, e, tx, &d.data);
            }
        }
        Event::KeyframeRequest(_) => {
            // Bild beim Gerät kaputt (Paketverlust): sofort ein Schlüsselbild statt bis zu 2 s Artefakte.
            // Ein frischer Encoder beginnt immer mit einem Schlüsselbild; höchstens einmal pro Sekunde.
            z.plis += 1;
            let jetzt = Instant::now();
            if z.neue_quelle.is_none() && jetzt - z.letzter_neustart >= Duration::from_secs(1) && jetzt - z.letztes_schluessel >= Duration::from_millis(300) {
                let kbps = z.quelle.as_ref().map(|q| q.kbps).unwrap_or(e.bild.bitrate);
                zweit_encoder(z, e, tx, kbps);
            }
        }
        Event::MediaData(d) => {
            // Mikrofon vom Gerät (nur auf unserem Audiokanal und nur, wenn erlaubt)
            if e.mikrofon && z.audio.as_ref().map(|a| a.0) == Some(d.mid) {
                if z.mikro.is_none() && !z.mikro_versucht {
                    z.mikro_versucht = true;
                    match Mikro::starte(&e.ffmpeg) {
                        Ok(m) => z.mikro = Some(m),
                        Err(f) => {
                            if let Some(mut k) = z.steuer_kanal.and_then(|id| rtc.channel(id)) {
                                let _ = k.write(false, json!({ "t": "hinweis", "text": f }).to_string().as_bytes());
                            }
                        }
                    }
                }
                if let Some(m) = z.mikro.as_mut() {
                    m.paket(&d.data, d.time.rebase(Frequency::FORTY_EIGHT_KHZ).numer() as u32);
                }
            }
        }
        Event::PeerStats(s) => {
            z.rtt_ms = s.rtt.map(|d| d.as_secs_f64() * 1000.0);
            z.verlust = s.egress_loss_fraction;
            z.bwe_kbps = s.bwe_tx.map(|b| (b.as_f64() / 1000.0) as u64);
        }
        _ => {}
    }
    None
}

/// Steuerkanal (JSON): Uhrabgleich für die Latenzmessung; Qualität vom Gerät aus ändern (Strg+Alt+↑/↓).
fn steuer(rtc: &mut Rtc, z: &mut Zustand, e: &Einstellung, tx: &Sender<Nachricht>, daten: &[u8]) {
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(daten) else { return };
    if v["t"] == "bitrate" {
        // Wunsch des Geräts – nie über die Einstellung am PC hinaus. Mit „automatisch“ wird es die neue Obergrenze.
        let kbps = (v["kbps"].as_u64().unwrap_or(0) as u32).clamp(1_000, e.bild.bitrate.max(1_000));
        if let Some(r) = z.regler.as_mut() {
            r.max = kbps;
            r.aktuell = kbps;
        }
        if z.quelle.as_ref().map(|q| q.kbps) != Some(kbps) {
            zweit_encoder(z, e, tx, kbps);
        }
        return;
    }
    if v["t"] == "ping" {
        let antwort = json!({ "t": "pong", "c": v["c"], "h": unix_ms() });
        if let Some(id) = z.steuer_kanal {
            if let Some(mut k) = rtc.channel(id) {
                let _ = k.write(false, antwort.to_string().as_bytes());
            }
        }
    }
}

/// Ton starten, sobald verbunden UND ein Audiotrack ausgehandelt ist (Reihenfolge der Ereignisse ist nicht fest).
fn ton_pruefen(z: &mut Zustand, e: &Einstellung, tx: &Sender<Nachricht>) {
    if !e.ton || !z.verbunden || z.audio.is_none() || z.ton.is_some() {
        return;
    }
    // Ton ist ein Extra: klappt er nicht, läuft das Bild trotzdem weiter
    match Ton::starte(&e.ffmpeg, tx.clone()) {
        Ok(t) => z.ton = Some(t),
        Err(f) => eprintln!("Ton startet nicht: {f}"),
    }
}

fn ton_senden(rtc: &mut Rtc, z: &Zustand, opus: Vec<u8>, zeit: Instant) {
    let Some((mid, params)) = z.audio.clone() else { return };
    if !z.verbunden {
        return;
    }
    let Some(w) = rtc.writer(mid) else { return };
    let rtp = MediaTime::new((zeit - z.start).as_micros() as u64 * 48 / 1000, Frequency::FORTY_EIGHT_KHZ);
    let _ = w.write(params.pt(), zeit, rtp, opus);
}

pub fn unix_ms() -> f64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0)
}

fn codec_von(c: str0m::format::Codec) -> Option<Codec> {
    match c {
        str0m::format::Codec::H264 => Some(Codec::H264),
        str0m::format::Codec::H265 => Some(Codec::H265),
        str0m::format::Codec::Av1 => Some(Codec::Av1),
        _ => None,
    }
}

/// Encoder starten, sobald verbunden UND der Codec ausgehandelt ist (Reihenfolge der Ereignisse ist nicht fest).
fn video_pruefen(z: &mut Zustand, e: &Einstellung, tx: &Sender<Nachricht>) -> Option<String> {
    let codec = z.video.as_ref()?.2;
    if !z.verbunden || z.quelle.is_some() {
        return None;
    }
    z.generation += 1;
    let kbps = z.regler.as_ref().map(|r| r.aktuell).unwrap_or(e.bild.bitrate);
    match Quelle::starte(&e.ffmpeg, &args_fuer(e, codec, kbps), codec, z.generation, kbps, tx.clone()) {
        Ok(q) => {
            z.quelle = Some(q);
            None
        }
        Err(f) => Some(format!("ffmpeg startet nicht: {f}")),
    }
}

fn args_fuer(e: &Einstellung, codec: Codec, kbps: u32) -> Vec<String> {
    let b = Bildwunsch { bitrate: kbps, ..e.bild.clone() };
    encoder::ffmpeg_args(e.encoder, codec, cfg!(windows), &b, &e.anzeige)
}

/// Zweiten Encoder starten (neue Bitrate oder sofortiges Schlüsselbild). Umgeschaltet wird beim ersten Schlüsselbild.
fn zweit_encoder(z: &mut Zustand, e: &Einstellung, tx: &Sender<Nachricht>, kbps: u32) {
    let Some(codec) = z.video.as_ref().map(|v| v.2) else { return };
    if !z.verbunden {
        return;
    }
    if let Some(mut alt) = z.neue_quelle.take() {
        alt.beenden();
    }
    z.generation += 1;
    z.letzter_neustart = Instant::now();
    match Quelle::starte(&e.ffmpeg, &args_fuer(e, codec, kbps), codec, z.generation, kbps, tx.clone()) {
        Ok(q) => z.neue_quelle = Some(q),
        Err(f) => eprintln!("Zweit-Encoder startet nicht: {f}"),
    }
}

/// Bild einer Quelle annehmen: Hauptquelle senden; Zweit-Encoder beim ersten Schlüsselbild übernehmen; Rest verwerfen.
fn bild_annehmen(rtc: &mut Rtc, z: &mut Zustand, e: &Einstellung, tx: &Sender<Nachricht>, bild: Bild, zeit: Instant, generation: u32) {
    let haupt = z.quelle.as_ref().map(|q| q.generation);
    if Some(generation) != haupt {
        let ist_neu = z.neue_quelle.as_ref().map(|q| q.generation) == Some(generation);
        if !ist_neu || !bild.schluessel {
            // Zweit-Encoder liefert nach 3 s noch kein Schlüsselbild → aufgeben
            if z.neue_quelle.as_ref().is_some_and(|q| q.start.elapsed() > Duration::from_secs(3)) {
                z.neue_quelle = None;
            }
            return;
        }
        // Umschalten: neuer Encoder wird Hauptquelle, alter wird beendet
        if let Some(mut alt) = z.quelle.take() {
            alt.beenden();
        }
        z.quelle = z.neue_quelle.take();
        z.wechsel += 1;
    }
    if bild.schluessel {
        z.letztes_schluessel = Instant::now();
    }
    senden(rtc, z, e, tx, bild, zeit);
}

fn senden(rtc: &mut Rtc, z: &mut Zustand, e: &Einstellung, tx: &Sender<Nachricht>, bild: Bild, zeit: Instant) {
    let Some((mid, params, codec)) = z.video.clone() else { return };
    if !z.verbunden {
        return;
    }
    let Some(w) = rtc.writer(mid) else { return };
    let rtp = MediaTime::new((zeit - z.start).as_micros() as u64 * 9 / 100, Frequency::NINETY_KHZ);
    let laenge = bild.daten.len() as u64;
    // playout-delay 0/0: Browser zeigt jedes Bild sofort, ohne Ausgleichspuffer
    let w = w
        .playout_delay(MediaTime::ZERO, MediaTime::ZERO)
        .abs_capture_time(AbsCaptureTime { capture_time: SystemTime::now(), clock_offset: None });
    if w.write(params.pt(), zeit, rtp, bild.daten).is_ok() {
        z.bilder += 1;
        z.bytes += laenge;
    }
    // Einmal pro Sekunde: Bildrate/Bitrate an den Client (Overlay) – der Rest misst der Browser selbst
    let jetzt = Instant::now();
    let dauer = jetzt - z.letzte_stat;
    if dauer >= Duration::from_secs(1) {
        let s = dauer.as_secs_f64();
        // Adaptive Bitrate: einmal pro Sekunde entscheiden
        if let Some(neu) = z.regler.as_mut().and_then(|r| r.schritt(z.verlust, z.rtt_ms, z.bwe_kbps, jetzt)) {
            if z.neue_quelle.is_none() {
                zweit_encoder(z, e, tx, neu);
            }
        }
        let stat = json!({
            "codec": codec.anzeige(),
            "ziel": z.quelle.as_ref().map(|q| q.kbps),
            "adaptiv": z.regler.is_some(),
            "wechsel": z.wechsel,
            "mikro": z.mikro.is_some(),
            "t": "stat",
            "fps": (z.bilder as f64 / s).round(),
            "kbps": ((z.bytes * 8) as f64 / s / 1000.0).round(),
            "rtt": z.rtt_ms, "verlust": z.verlust, "bwe": z.bwe_kbps, "plis": z.plis,
            "h": unix_ms(),
        });
        if let Some(id) = z.steuer_kanal {
            if let Some(mut k) = rtc.channel(id) {
                let _ = k.write(false, stat.to_string().as_bytes());
            }
        }
        z.bilder = 0;
        z.bytes = 0;
        z.letzte_stat = jetzt;
    }
}
