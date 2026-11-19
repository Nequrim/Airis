//! Mikrofon vom Gerät zum PC: Der Browser schickt Opus im selben Audio-Kanal zurück (sendrecv). Wir packen die
//! Opus-Pakete wieder in RTP und lassen ffmpeg dekodieren:
//! - Windows: PCM → virtuelles Audiokabel „CABLE Input“ (VB-CABLE, kostenlos). Programme wählen dann „CABLE Output“
//!   als Mikrofon. Ohne virtuelles Kabel gibt es kein Mikrofon (über die Lautsprecher würde es zurück zum Gerät hallen).
//! - Linux: AIRIS legt per pactl (ohne root) eine eigene Quelle „AIRIS-Mikrofon“ an (Null-Sink + Remap-Source).

use std::net::{SocketAddr, UdpSocket};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};

/// SDP für ffmpegs RTP-Eingang (Opus, 48 kHz, Stereo, Nutzlasttyp 111). Rein, getestet.
pub fn sdp(port: u16) -> String {
    format!("v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=AIRIS Mikrofon\r\nc=IN IP4 127.0.0.1\r\nt=0 0\r\nm=audio {port} RTP/AVP 111\r\na=rtpmap:111 opus/48000/2\r\na=recvonly\r\n")
}

/// RTP-Kopf (12 Bytes, Version 2, ohne Erweiterungen). Rein, getestet.
pub fn rtp_kopf(seq: u16, ts: u32, ssrc: u32) -> [u8; 12] {
    let mut k = [0u8; 12];
    k[0] = 0x80;
    k[1] = 111;
    k[2..4].copy_from_slice(&seq.to_be_bytes());
    k[4..8].copy_from_slice(&ts.to_be_bytes());
    k[8..12].copy_from_slice(&ssrc.to_be_bytes());
    k
}

/// ffmpeg: RTP rein (niedrige Latenz, ohne Umsortier-Puffer), rohes PCM bzw. PulseAudio raus.
pub fn ffmpeg_args(sdp_datei: &str, ausgabe: &Ausgabe) -> Vec<String> {
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostats", "-protocol_whitelist", "file,udp,rtp", "-fflags", "nobuffer", "-flags", "low_delay", "-reorder_queue_size", "0", "-probesize", "32", "-analyzeduration", "0", "-i", sdp_datei]
        .iter()
        .map(|s| s.to_string())
        .collect();
    match ausgabe {
        Ausgabe::Pcm { rate, kanaele, f32 } => {
            a.extend(["-vn", "-ar", &rate.to_string(), "-ac", &kanaele.to_string(), "-f", if *f32 { "f32le" } else { "s16le" }, "pipe:1"].iter().map(|s| s.to_string()))
        }
        Ausgabe::Pulse(sink) => a.extend(["-vn", "-f", "pulse", "-buffer_duration", "20", "-device", sink, "AIRIS Mikrofon"].iter().map(|s| s.to_string())),
    }
    a
}

#[derive(Debug, Clone, PartialEq)]
pub enum Ausgabe {
    Pcm { rate: u32, kanaele: u16, f32: bool },
    #[allow(dead_code)]
    Pulse(String),
}

pub struct Mikro {
    kind: Child,
    sock: UdpSocket,
    ziel: SocketAddr,
    seq: u16,
    ssrc: u32,
    _ordner: TempOrdner,
    #[cfg(windows)]
    halt: std::sync::Arc<std::sync::atomic::AtomicBool>,
    #[cfg(target_os = "linux")]
    module: Vec<String>,
}

struct TempOrdner(PathBuf);
impl Drop for TempOrdner {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl Mikro {
    /// Startet die Wiedergabe ins virtuelle Mikrofon. Err = nicht möglich (Text für den Hinweis im Browser).
    pub fn starte(ffmpeg: &str) -> Result<Mikro, String> {
        let ordner = std::env::temp_dir().join(format!("airis-mikro-{:x}", rand::random::<u32>()));
        std::fs::create_dir_all(&ordner).map_err(|e| e.to_string())?;
        let ordner = TempOrdner(ordner);
        // freien Port finden (ffmpeg bindet ihn gleich danach selbst)
        let port = UdpSocket::bind("127.0.0.1:0").and_then(|s| s.local_addr()).map_err(|e| e.to_string())?.port();
        let sdp_datei = ordner.0.join("mikro.sdp");
        std::fs::write(&sdp_datei, sdp(port)).map_err(|e| e.to_string())?;

        #[cfg(windows)]
        let (ausgabe, abspielen) = windows_kabel::vorbereiten()?;
        #[cfg(target_os = "linux")]
        let (ausgabe, module) = (Ausgabe::Pulse("airis_mikro".into()), linux_quelle::anlegen()?);
        #[cfg(not(any(windows, target_os = "linux")))]
        return Err("Mikrofon wird auf diesem System nicht unterstützt".into());

        let mut cmd = Command::new(ffmpeg);
        cmd.args(ffmpeg_args(&sdp_datei.to_string_lossy(), &ausgabe)).stdin(Stdio::null()).stderr(Stdio::null());
        cmd.stdout(if matches!(ausgabe, Ausgabe::Pcm { .. }) { Stdio::piped() } else { Stdio::null() });
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        #[allow(unused_mut)]
        let mut kind = cmd.spawn().map_err(|e| e.to_string())?;
        #[cfg(windows)]
        let halt = abspielen(kind.stdout.take().ok_or("kein stdout")?);

        Ok(Mikro {
            kind,
            sock: UdpSocket::bind("127.0.0.1:0").map_err(|e| e.to_string())?,
            ziel: SocketAddr::from(([127, 0, 0, 1], port)),
            seq: rand::random(),
            ssrc: rand::random(),
            _ordner: ordner,
            #[cfg(windows)]
            halt,
            #[cfg(target_os = "linux")]
            module,
        })
    }

    /// Ein Opus-Paket vom Gerät (RTP-Zeitstempel in 48-kHz-Takten).
    pub fn paket(&mut self, opus: &[u8], ts: u32) {
        let mut p = Vec::with_capacity(12 + opus.len());
        p.extend_from_slice(&rtp_kopf(self.seq, ts, self.ssrc));
        p.extend_from_slice(opus);
        self.seq = self.seq.wrapping_add(1);
        let _ = self.sock.send_to(&p, self.ziel);
    }

    pub fn beenden(&mut self) {
        #[cfg(windows)]
        self.halt.store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = self.kind.kill();
        let _ = self.kind.wait();
        #[cfg(target_os = "linux")]
        for m in self.module.drain(..) {
            let _ = Command::new("pactl").args(["unload-module", &m]).status();
        }
    }
}

impl Drop for Mikro {
    fn drop(&mut self) {
        self.beenden();
    }
}

#[cfg(windows)]
mod windows_kabel {
    use super::Ausgabe;
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use std::io::Read;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::collections::VecDeque;

    /// Nur ein reines virtuelles Kabel (VB-CABLE „CABLE Input“). Bewusst NICHT VoiceMeeter: dessen Eingänge sind je nach
    /// Mischpult-Einstellung auf die Lautsprecher geroutet – das Mikrofon wäre dann im Raum zu hören und käme als Echo
    /// über den PC-Ton zum Gerät zurück (beim Test auf dem Entwicklungs-PC so passiert).
    fn kabel() -> Option<cpal::Device> {
        let host = cpal::default_host();
        host.output_devices().ok()?.find(|d| ist_kabel(&d.to_string()))
    }

    pub fn ist_kabel(name: &str) -> bool {
        let n = name.to_lowercase();
        (n.contains("cable input") || n.contains("vb-audio virtual cable")) && !n.contains("voicemeeter")
    }

    type Abspielen = Box<dyn FnOnce(std::process::ChildStdout) -> Arc<AtomicBool>>;

    pub fn vorbereiten() -> Result<(Ausgabe, Abspielen), String> {
        let geraet = kabel().ok_or("Für das Mikrofon braucht der PC ein virtuelles Audiokabel – z. B. VB-CABLE (kostenlos, vb-audio.com/Cable). Danach in Programmen „CABLE Output“ als Mikrofon wählen.")?;
        let sc = geraet.default_output_config().map_err(|e| e.to_string())?;
        let f32 = sc.sample_format() == cpal::SampleFormat::F32;
        let cfg = sc.config();
        let ausgabe = Ausgabe::Pcm { rate: cfg.sample_rate, kanaele: cfg.channels, f32 };
        let abspielen: Abspielen = Box::new(move |mut stdout| {
            let halt = Arc::new(AtomicBool::new(false));
            // kleiner Ringpuffer: höchstens ~80 ms, ältestes fliegt raus (Latenz vor Vollständigkeit)
            let puffer: Arc<Mutex<VecDeque<f32>>> = Arc::new(Mutex::new(VecDeque::new()));
            let max = (cfg.sample_rate as usize * cfg.channels as usize) * 80 / 1000;
            let p2 = puffer.clone();
            std::thread::spawn(move || {
                let mut buf = vec![0u8; 8192];
                while let Ok(n) = stdout.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    let mut q = p2.lock().unwrap();
                    if f32 {
                        q.extend(buf[..n - n % 4].chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])));
                    } else {
                        q.extend(buf[..n - n % 2].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0));
                    }
                    while q.len() > max {
                        q.pop_front();
                    }
                }
            });
            let h = halt.clone();
            std::thread::spawn(move || {
                let p3 = puffer.clone();
                let strom = if f32 {
                    geraet.build_output_stream(cfg, move |aus: &mut [f32], _: &cpal::OutputCallbackInfo| {
                        let mut q = p3.lock().unwrap();
                        for s in aus.iter_mut() {
                            *s = q.pop_front().unwrap_or(0.0);
                        }
                    }, |_| {}, None)
                } else {
                    geraet.build_output_stream(cfg, move |aus: &mut [i16], _: &cpal::OutputCallbackInfo| {
                        let mut q = p3.lock().unwrap();
                        for s in aus.iter_mut() {
                            *s = (q.pop_front().unwrap_or(0.0).clamp(-1.0, 1.0) * 32767.0) as i16;
                        }
                    }, |_| {}, None)
                };
                let Ok(strom) = strom else { return };
                if strom.play().is_err() {
                    return;
                }
                while !h.load(Ordering::Relaxed) {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
                drop(strom);
            });
            halt
        });
        Ok((ausgabe, abspielen))
    }
}

#[cfg(target_os = "linux")]
mod linux_quelle {
    use std::process::Command;

    /// Null-Sink „airis_mikro“ + daraus eine Quelle „AIRIS-Mikrofon“ (Programme wählen sie als Mikrofon). Ohne root.
    pub fn anlegen() -> Result<Vec<String>, String> {
        let lade = |args: &[&str]| -> Result<String, String> {
            let o = Command::new("pactl").args(args).output().map_err(|_| "pactl fehlt (PulseAudio/PipeWire-Pulse)".to_string())?;
            if !o.status.success() {
                return Err(String::from_utf8_lossy(&o.stderr).trim().to_string());
            }
            Ok(String::from_utf8_lossy(&o.stdout).trim().to_string())
        };
        let a = lade(&["load-module", "module-null-sink", "sink_name=airis_mikro", "sink_properties=device.description=AIRIS-Mikrofon-Eingang"])?;
        let b = lade(&["load-module", "module-remap-source", "master=airis_mikro.monitor", "source_name=airis_mikrofon", "source_properties=device.description=AIRIS-Mikrofon"])?;
        Ok(vec![b, a])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sdp_fuer_opus() {
        let s = sdp(5004);
        assert!(s.contains("m=audio 5004 RTP/AVP 111"));
        assert!(s.contains("a=rtpmap:111 opus/48000/2"));
        assert!(s.contains("c=IN IP4 127.0.0.1"));
    }

    #[test]
    fn rtp_kopf_aufbau() {
        let k = rtp_kopf(0x0102, 0x0a0b0c0d, 0xdeadbeef);
        assert_eq!(k, [0x80, 111, 1, 2, 0x0a, 0x0b, 0x0c, 0x0d, 0xde, 0xad, 0xbe, 0xef]);
        // passt zum Gegenstück in ton.rs
        let mut p = k.to_vec();
        p.extend_from_slice(&[7, 8]);
        assert_eq!(crate::ton::rtp_nutzdaten(&p), Some(&[7u8, 8][..]));
    }

    #[cfg(windows)]
    #[test]
    fn nur_echtes_kabel_nie_voicemeeter() {
        use super::windows_kabel::ist_kabel;
        assert!(ist_kabel("CABLE Input (VB-Audio Virtual Cable)"));
        assert!(ist_kabel("Lautsprecher (VB-Audio Virtual Cable)"));
        assert!(!ist_kabel("Voicemeeter Input (VB-Audio Voicemeeter VAIO)"));
        assert!(!ist_kabel("Voicemeeter AUX Input (VB-Audio Voicemeeter VAIO)"));
        assert!(!ist_kabel("Lautsprecher (Realtek High Definition Audio)"));
    }

    #[test]
    fn ffmpeg_niedrige_latenz() {
        let a = ffmpeg_args("x.sdp", &Ausgabe::Pcm { rate: 48000, kanaele: 2, f32: true }).join(" ");
        assert!(a.contains("-protocol_whitelist file,udp,rtp") && a.contains("-reorder_queue_size 0") && a.contains("-i x.sdp"));
        assert!(a.ends_with("-ar 48000 -ac 2 -f f32le pipe:1"));
        let l = ffmpeg_args("x.sdp", &Ausgabe::Pulse("airis_mikro".into())).join(" ");
        assert!(l.contains("-f pulse") && l.contains("-device airis_mikro"));
    }
}
