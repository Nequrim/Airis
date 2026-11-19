//! Adaptive Bitrate (reine Logik, getestet): aus Verlust, Laufzeit (RTT) und Bandbreiten-Schätzung eine Ziel-Bitrate.
//! Schnell runter bei Stau (Verlust oder steigende RTT), langsam wieder hoch, wenn es ein paar Sekunden sauber lief.
//! Gewechselt wird nur bei deutlicher Änderung – jeder Wechsel startet einen neuen Encoder (nahtlos, siehe sitzung.rs).

use std::time::{Duration, Instant};

pub struct Regler {
    pub max: u32,
    pub min: u32,
    pub aktuell: u32,
    rtt_min: Option<f64>,
    sauber_seit: Option<Instant>,
    letzter_wechsel: Instant,
}

/// So viel muss sich die Ziel-Bitrate ändern, damit sich ein Encoder-Wechsel lohnt.
const SCHWELLE: f64 = 0.15;
const RUNTER_ABSTAND: Duration = Duration::from_secs(2);
const HOCH_ABSTAND: Duration = Duration::from_secs(6);
const SAUBER_FUER_HOCH: Duration = Duration::from_secs(5);

impl Regler {
    pub fn neu(max_kbps: u32, jetzt: Instant) -> Regler {
        let max = max_kbps.max(1_000);
        Regler { max, min: (max / 10).clamp(1_000, 4_000), aktuell: max, rtt_min: None, sauber_seit: None, letzter_wechsel: jetzt }
    }

    /// Einmal pro Sekunde mit den neuesten Werten aufrufen. Some(kbps) = jetzt auf diese Bitrate wechseln.
    pub fn schritt(&mut self, verlust: Option<f32>, rtt_ms: Option<f64>, bwe_kbps: Option<u64>, jetzt: Instant) -> Option<u32> {
        if let Some(r) = rtt_ms.filter(|r| *r > 0.0) {
            // Grundlaufzeit langsam nachführen (Netz kann sich ändern), Minimum sofort übernehmen
            self.rtt_min = Some(match self.rtt_min { Some(m) if r > m => m + (r - m) * 0.01, _ => r });
        }
        let rtt_stau = match (rtt_ms, self.rtt_min) {
            (Some(r), Some(m)) => r > m + 40.0 && r > m * 1.8,
            _ => false,
        };
        let verlust = verlust.unwrap_or(0.0);
        let stau = verlust > 0.04 || rtt_stau;

        let mut ziel = self.aktuell as f64;
        if stau {
            self.sauber_seit = None;
            ziel *= if verlust > 0.15 { 0.5 } else { 0.7 };
        } else if verlust < 0.01 {
            let seit = *self.sauber_seit.get_or_insert(jetzt);
            if jetzt.duration_since(seit) >= SAUBER_FUER_HOCH {
                ziel *= 1.2;
            }
        } else {
            self.sauber_seit = None; // leichter Verlust: halten
        }
        // Die Bandbreiten-Schätzung von WebRTC (falls vorhanden) ist eine Obergrenze
        if let Some(b) = bwe_kbps.filter(|b| *b > 0) {
            ziel = ziel.min(b as f64 * 0.9);
        }
        let ziel = (ziel as u32).clamp(self.min, self.max);

        let aenderung = (ziel as f64 - self.aktuell as f64).abs() / self.aktuell as f64;
        let abstand = if ziel < self.aktuell { RUNTER_ABSTAND } else { HOCH_ABSTAND };
        // Hochgehen bis an die Grenze immer erlauben (sonst bleibt man knapp darunter hängen)
        let lohnt = aenderung >= SCHWELLE || (ziel == self.max && ziel > self.aktuell);
        if ziel != self.aktuell && lohnt && jetzt.duration_since(self.letzter_wechsel) >= abstand {
            if ziel > self.aktuell {
                self.sauber_seit = Some(jetzt); // nach jedem Schritt nach oben wieder 5 s sauber abwarten
            }
            self.aktuell = ziel;
            self.letzter_wechsel = jetzt;
            return Some(ziel);
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sek(t0: Instant, s: u64) -> Instant {
        t0 + Duration::from_secs(s)
    }

    #[test]
    fn stabiles_netz_bleibt_auf_maximum() {
        let t0 = Instant::now();
        let mut r = Regler::neu(40_000, t0);
        for s in 1..30 {
            assert_eq!(r.schritt(Some(0.0), Some(2.0), None, sek(t0, s)), None);
        }
        assert_eq!(r.aktuell, 40_000);
    }

    #[test]
    fn verlust_senkt_schnell_und_steigt_langsam_wieder() {
        let t0 = Instant::now();
        let mut r = Regler::neu(40_000, t0);
        assert_eq!(r.schritt(Some(0.08), Some(5.0), None, sek(t0, 3)), Some(28_000));
        // zu früh für den nächsten Schritt nach unten
        assert_eq!(r.schritt(Some(0.08), Some(5.0), None, sek(t0, 4)), None);
        assert_eq!(r.schritt(Some(0.20), Some(5.0), None, sek(t0, 5)), Some(14_000));
        // sauber: erst nach 5 s ohne Verlust und 6 s Abstand wieder hoch
        let mut hoch = None;
        for s in 6..20 {
            if let Some(k) = r.schritt(Some(0.0), Some(5.0), None, sek(t0, s)) {
                hoch = Some((s, k));
                break;
            }
        }
        let (s, k) = hoch.expect("geht wieder hoch");
        assert!(s >= 11, "nicht zu früh: {s}");
        assert!(k > 14_000 && k <= 40_000);
    }

    #[test]
    fn steigende_laufzeit_ist_stau() {
        let t0 = Instant::now();
        let mut r = Regler::neu(20_000, t0);
        for s in 1..4 {
            r.schritt(Some(0.0), Some(3.0), None, sek(t0, s));
        }
        assert_eq!(r.schritt(Some(0.0), Some(80.0), None, sek(t0, 4)), Some(14_000));
    }

    #[test]
    fn bandbreiten_schaetzung_ist_obergrenze_und_minimum_gilt() {
        let t0 = Instant::now();
        let mut r = Regler::neu(40_000, t0);
        assert_eq!(r.schritt(Some(0.0), Some(2.0), Some(10_000), sek(t0, 3)), Some(9_000));
        let mut r = Regler::neu(5_000, t0);
        for s in 1..40 {
            r.schritt(Some(0.5), Some(2.0), None, sek(t0, s * 3));
        }
        assert_eq!(r.aktuell, 1_000);
    }
}
