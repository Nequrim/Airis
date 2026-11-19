//! Bildquelle: ffmpeg als Kindprozess (Aufnahme + Hardware-Encoder), stdout wird in Bilder zerlegt.
//! Jede Quelle hat eine Generation: Für eine neue Bitrate oder ein sofortiges Schlüsselbild startet die Sitzung eine
//! zweite Quelle und schaltet beim ersten Schlüsselbild nahtlos um (Desktop Duplication erlaubt mehrere Aufnahmen).

use crate::annexb::Zerleger;
use crate::encoder::Codec;
use crate::sitzung::Nachricht;
use crossbeam_channel::Sender;
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Instant;

pub struct Quelle {
    kind: Child,
    pub generation: u32,
    pub kbps: u32,
    pub start: Instant,
}

impl Quelle {
    pub fn starte(ffmpeg: &str, args: &[String], codec: Codec, generation: u32, kbps: u32, tx: Sender<Nachricht>) -> Result<Quelle, String> {
        let mut cmd = Command::new(ffmpeg);
        cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut kind = cmd.spawn().map_err(|e| e.to_string())?;
        let mut out = kind.stdout.take().ok_or("kein stdout")?;
        let err = kind.stderr.take().ok_or("kein stderr")?;
        let letzte = Arc::new(Mutex::new(String::new()));

        let l2 = letzte.clone();
        thread::spawn(move || {
            for z in BufReader::new(err).lines().map_while(Result::ok) {
                if !z.trim().is_empty() {
                    *l2.lock().unwrap() = z;
                }
            }
        });

        thread::spawn(move || {
            let mut z = Zerleger::neu(codec);
            let mut buf = vec![0u8; 256 * 1024];
            loop {
                match out.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let jetzt = Instant::now();
                        for b in z.schiebe(&buf[..n]) {
                            if tx.send(Nachricht::Bild(b, jetzt, generation)).is_err() {
                                return;
                            }
                        }
                    }
                }
            }
            // kurz warten, damit die letzte Fehlerzeile da ist
            thread::sleep(std::time::Duration::from_millis(150));
            let t = letzte.lock().unwrap().clone();
            let _ = tx.send(Nachricht::QuelleEnde(if t.is_empty() { "ffmpeg wurde beendet".into() } else { t }, generation));
        });
        Ok(Quelle { kind, generation, kbps, start: Instant::now() })
    }

    pub fn beenden(&mut self) {
        let _ = self.kind.kill();
        let _ = self.kind.wait();
    }
}

impl Drop for Quelle {
    fn drop(&mut self) {
        self.beenden();
    }
}
