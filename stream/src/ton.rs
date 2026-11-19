//! Systemton des Hosts → Opus → eigener WebRTC-Audiotrack (nicht mit dem Video synchronisiert, damit das Bild nie wartet).
//! Windows: WASAPI-Loopback über cpal, PCM per stdin an ffmpeg. Linux: ffmpeg liest den PulseAudio/PipeWire-Monitor selbst.
//! ffmpeg kodiert mit libopus (10-ms-Pakete, lowdelay) und schickt RTP an einen lokalen UDP-Port, von dem wir die Opus-Nutzdaten lesen.

use crate::sitzung::Nachricht;
use crossbeam_channel::Sender;
use std::net::UdpSocket;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

/// Woher kommt der Ton?
#[derive(Debug, Clone, PartialEq)]
pub enum TonQuelle {
    /// Rohes PCM (s16le) über stdin – Windows/cpal
    Pcm { rate: u32, kanaele: u16 },
    /// PulseAudio/PipeWire-Monitor (Linux)
    #[allow(dead_code)]
    Pulse,
}

/// ffmpeg-Aufruf für den Ton (rein, getestet).
pub fn ffmpeg_args(q: &TonQuelle, port: u16) -> Vec<String> {
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostats", "-fflags", "nobuffer", "-flags", "low_delay"].iter().map(|s| s.to_string()).collect();
    match q {
        TonQuelle::Pcm { rate, kanaele } => {
            a.extend(["-f", "s16le", "-ar", &rate.to_string(), "-ac", &kanaele.to_string(), "-i", "pipe:0"].iter().map(|s| s.to_string()));
        }
        TonQuelle::Pulse => a.extend(["-f", "pulse", "-fragment_size", "1920", "-i", "@DEFAULT_MONITOR@"].iter().map(|s| s.to_string())),
    }
    a.extend(
        ["-vn", "-ar", "48000", "-ac", "2", "-c:a", "libopus", "-application", "lowdelay", "-frame_duration", "10", "-b:a", "128k", "-f", "rtp", "-payload_type", "111"]
            .iter()
            .map(|s| s.to_string()),
    );
    a.push(format!("rtp://127.0.0.1:{port}?pkt_size=1200"));
    a
}

/// Nutzdaten eines RTP-Pakets (ohne Kopf, CSRCs, Erweiterung und Auffüllung).
pub fn rtp_nutzdaten(p: &[u8]) -> Option<&[u8]> {
    if p.len() < 12 || p[0] >> 6 != 2 {
        return None;
    }
    let cc = (p[0] & 0x0f) as usize;
    let mut o = 12 + cc * 4;
    if p[0] & 0x10 != 0 {
        let laenge = u16::from_be_bytes([*p.get(o + 2)?, *p.get(o + 3)?]) as usize;
        o += 4 + laenge * 4;
    }
    let mut ende = p.len();
    if p[0] & 0x20 != 0 {
        ende = ende.checked_sub(*p.last()? as usize)?;
    }
    (o <= ende).then(|| &p[o..ende])
}

pub struct Ton {
    kind: Child,
    halt: Arc<AtomicBool>,
}

impl Ton {
    pub fn starte(ffmpeg: &str, tx: Sender<Nachricht>) -> Result<Ton, String> {
        let sock = UdpSocket::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
        let port = sock.local_addr().map_err(|e| e.to_string())?.port();
        let _ = sock.set_read_timeout(Some(Duration::from_millis(200)));
        let halt = Arc::new(AtomicBool::new(false));

        #[cfg(windows)]
        let (quelle, pcm) = windows_aufnahme::starte(halt.clone())?;
        #[cfg(not(windows))]
        let quelle = TonQuelle::Pulse;

        let mut cmd = Command::new(ffmpeg);
        cmd.args(ffmpeg_args(&quelle, port)).stdout(Stdio::null()).stderr(Stdio::null());
        cmd.stdin(if matches!(quelle, TonQuelle::Pcm { .. }) { Stdio::piped() } else { Stdio::null() });
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let mut kind = cmd.spawn().map_err(|e| e.to_string())?;

        #[cfg(windows)]
        {
            let mut ein = kind.stdin.take().ok_or("kein stdin")?;
            let h = halt.clone();
            thread::spawn(move || {
                use std::io::Write;
                while !h.load(Ordering::Relaxed) {
                    match pcm.recv_timeout(Duration::from_millis(200)) {
                        Ok(b) => {
                            if ein.write_all(&b).is_err() {
                                break;
                            }
                        }
                        Err(crossbeam_channel::RecvTimeoutError::Timeout) => {}
                        Err(_) => break,
                    }
                }
            });
        }

        let h = halt.clone();
        thread::spawn(move || {
            let mut buf = vec![0u8; 1600];
            while !h.load(Ordering::Relaxed) {
                if let Ok((n, _)) = sock.recv_from(&mut buf) {
                    if let Some(opus) = rtp_nutzdaten(&buf[..n]) {
                        if tx.send(Nachricht::Ton(opus.to_vec(), Instant::now())).is_err() {
                            break;
                        }
                    }
                }
            }
        });
        Ok(Ton { kind, halt })
    }

    pub fn beenden(&mut self) {
        self.halt.store(true, Ordering::Relaxed);
        let _ = self.kind.kill();
        let _ = self.kind.wait();
    }
}

impl Drop for Ton {
    fn drop(&mut self) {
        self.beenden();
    }
}

#[cfg(windows)]
mod windows_aufnahme {
    use super::TonQuelle;
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use crossbeam_channel::Receiver;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    /// Loopback des Standard-Ausgabegeräts. Liefert Format + Empfänger für s16le-Blöcke.
    pub fn starte(halt: Arc<AtomicBool>) -> Result<(TonQuelle, Receiver<Vec<u8>>), String> {
        let (tx, rx) = crossbeam_channel::bounded::<Vec<u8>>(64);
        let (bereit_tx, bereit_rx) = crossbeam_channel::bounded::<Result<TonQuelle, String>>(1);
        // cpal-Streams sind nicht überall `Send` – darum lebt der Stream in seinem eigenen Faden.
        std::thread::spawn(move || {
            let host = cpal::default_host();
            let Some(geraet) = host.default_output_device() else {
                let _ = bereit_tx.send(Err("Kein Ausgabegerät".into()));
                return;
            };
            let sc = match geraet.default_output_config() {
                Ok(c) => c,
                Err(e) => {
                    let _ = bereit_tx.send(Err(e.to_string()));
                    return;
                }
            };
            let format = sc.sample_format();
            let cfg = sc.config();
            let quelle = TonQuelle::Pcm { rate: cfg.sample_rate, kanaele: cfg.channels };
            let tx2 = tx.clone();
            let strom = geraet.build_input_stream_raw(
                cfg,
                format,
                move |daten: &cpal::Data, _: &cpal::InputCallbackInfo| {
                    let bytes: Vec<u8> = if let Some(f) = daten.as_slice::<f32>() {
                        f.iter().flat_map(|x| ((x.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect()
                    } else if let Some(i) = daten.as_slice::<i16>() {
                        i.iter().flat_map(|x| x.to_le_bytes()).collect()
                    } else {
                        return;
                    };
                    let _ = tx2.try_send(bytes); // nie blockieren – lieber einen Block verlieren
                },
                |_| {},
                None,
            );
            let strom = match strom {
                Ok(s) => s,
                Err(e) => {
                    let _ = bereit_tx.send(Err(e.to_string()));
                    return;
                }
            };
            if let Err(e) = strom.play() {
                let _ = bereit_tx.send(Err(e.to_string()));
                return;
            }
            let _ = bereit_tx.send(Ok(quelle));
            while !halt.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(100));
            }
            drop(strom);
        });
        let q = bereit_rx.recv_timeout(Duration::from_secs(5)).map_err(|_| "Tonaufnahme startet nicht".to_string())??;
        Ok((q, rx))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opus_mit_niedriger_latenz() {
        let t = ffmpeg_args(&TonQuelle::Pcm { rate: 48000, kanaele: 2 }, 5000).join(" ");
        assert!(t.contains("-f s16le -ar 48000 -ac 2 -i pipe:0"));
        assert!(t.contains("-c:a libopus -application lowdelay -frame_duration 10"));
        assert!(t.ends_with("rtp://127.0.0.1:5000?pkt_size=1200"));
        let l = ffmpeg_args(&TonQuelle::Pulse, 1).join(" ");
        assert!(l.contains("-f pulse") && l.contains("@DEFAULT_MONITOR@"));
    }

    #[test]
    fn rtp_kopf_entfernen() {
        let mut p = vec![0x80, 111, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1];
        p.extend_from_slice(&[9, 8, 7]);
        assert_eq!(rtp_nutzdaten(&p), Some(&[9u8, 8, 7][..]));
        // mit Erweiterung (1 Wort) und Auffüllung (2 Bytes)
        let mut q = vec![0xB0, 111, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0xBE, 0xDE, 0, 1, 1, 2, 3, 4];
        q.extend_from_slice(&[5, 6, 0, 2]);
        assert_eq!(rtp_nutzdaten(&q), Some(&[5u8, 6][..]));
        assert_eq!(rtp_nutzdaten(&[0x40; 12]), None, "falsche Version");
        assert_eq!(rtp_nutzdaten(&[0x80; 5]), None, "zu kurz");
    }
}
