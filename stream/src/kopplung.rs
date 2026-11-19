//! Kopplung: Geräte bekommen nach richtiger PIN ein zufälliges 256-Bit-Token.
//! Gespeichert wird nur der SHA-256-Hash. Geräte sind widerrufbar. Bremse gegen PIN-Raten.

use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Geraet {
    pub id: String,
    pub name: String,
    pub hash: String,
    /// Unix-Sekunden
    pub erstellt: u64,
    pub zuletzt: u64,
    /// Ohne Nachfrage am Host verbinden lassen
    #[serde(default)]
    pub vertraut: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct GeraetOeffentlich {
    pub id: String,
    pub name: String,
    pub erstellt: u64,
    pub zuletzt: u64,
    pub vertraut: bool,
}

pub const PIN_GUELTIG: Duration = Duration::from_secs(300);
pub const MAX_FEHLVERSUCHE: u32 = 5;
pub const SPERRE: Duration = Duration::from_secs(300);

#[derive(Default)]
pub struct Kopplung {
    pub geraete: Vec<Geraet>,
    pin: Option<(String, Instant)>,
    fehlversuche: u32,
    gesperrt_bis: Option<Instant>,
}

#[derive(Debug, PartialEq)]
pub enum KoppelFehler {
    KeineKopplungOffen,
    FalschePin,
    Gesperrt,
}

pub fn hash(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

/// Vergleich ohne frühes Abbrechen (gegen Zeitmessungs-Angriffe).
fn gleich(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn zufall_hex(n: usize) -> String {
    let mut b = vec![0u8; n];
    rand::rng().fill_bytes(&mut b);
    hex::encode(b)
}

impl Kopplung {
    pub fn mit(geraete: Vec<Geraet>) -> Self {
        Kopplung { geraete, ..Default::default() }
    }

    /// Kopplung öffnen: neue 6-stellige PIN, 5 Minuten gültig.
    pub fn oeffnen(&mut self, jetzt: Instant) -> String {
        let n = rand::rng().next_u32() % 1_000_000;
        let pin = format!("{n:06}");
        self.pin = Some((pin.clone(), jetzt + PIN_GUELTIG));
        pin
    }

    pub fn schliessen(&mut self) {
        self.pin = None;
    }

    pub fn offen(&self, jetzt: Instant) -> bool {
        matches!(&self.pin, Some((_, bis)) if *bis > jetzt)
    }

    /// PIN prüfen → (Gerät, Klartext-Token). Das Token wird nur dieses eine Mal herausgegeben.
    pub fn koppeln(&mut self, pin: &str, name: &str, jetzt: Instant, unix: u64) -> Result<(Geraet, String), KoppelFehler> {
        if let Some(bis) = self.gesperrt_bis {
            if bis > jetzt {
                return Err(KoppelFehler::Gesperrt);
            }
            self.gesperrt_bis = None;
            self.fehlversuche = 0;
        }
        let Some((richtig, bis)) = self.pin.clone() else { return Err(KoppelFehler::KeineKopplungOffen) };
        if bis <= jetzt {
            self.pin = None;
            return Err(KoppelFehler::KeineKopplungOffen);
        }
        if !gleich(pin.trim(), &richtig) {
            self.fehlversuche += 1;
            if self.fehlversuche >= MAX_FEHLVERSUCHE {
                self.gesperrt_bis = Some(jetzt + SPERRE);
                self.pin = None; // nach Sperre neue PIN nötig
            }
            return Err(KoppelFehler::FalschePin);
        }
        self.fehlversuche = 0;
        self.pin = None; // eine PIN koppelt genau ein Gerät
        let token = zufall_hex(32);
        let name: String = name.chars().filter(|c| !c.is_control()).take(40).collect();
        let g = Geraet {
            id: zufall_hex(6),
            name: if name.trim().is_empty() { "Gerät".into() } else { name.trim().to_string() },
            hash: hash(&token),
            erstellt: unix,
            zuletzt: unix,
            vertraut: false,
        };
        self.geraete.push(g.clone());
        Ok((g, token))
    }

    /// Token prüfen → Gerät.
    pub fn pruefe(&self, token: &str) -> Option<&Geraet> {
        let h = hash(token);
        self.geraete.iter().find(|g| gleich(&g.hash, &h))
    }

    pub fn benutzt(&mut self, id: &str, unix: u64) {
        if let Some(g) = self.geraete.iter_mut().find(|g| g.id == id) {
            g.zuletzt = unix;
        }
    }

    pub fn entfernen(&mut self, id: &str) -> bool {
        let vorher = self.geraete.len();
        self.geraete.retain(|g| g.id != id);
        self.geraete.len() != vorher
    }

    pub fn vertrauen(&mut self, id: &str, an: bool) {
        if let Some(g) = self.geraete.iter_mut().find(|g| g.id == id) {
            g.vertraut = an;
        }
    }

    pub fn oeffentlich(&self) -> Vec<GeraetOeffentlich> {
        self.geraete
            .iter()
            .map(|g| GeraetOeffentlich { id: g.id.clone(), name: g.name.clone(), erstellt: g.erstellt, zuletzt: g.zuletzt, vertraut: g.vertraut })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn koppeln_und_pruefen() {
        let t0 = Instant::now();
        let mut k = Kopplung::default();
        assert_eq!(k.koppeln("000000", "Handy", t0, 1).unwrap_err(), KoppelFehler::KeineKopplungOffen);
        let pin = k.oeffnen(t0);
        assert_eq!(pin.len(), 6);
        let (g, token) = k.koppeln(&pin, "Handy\u{7}", t0, 1).unwrap();
        assert_eq!(g.name, "Handy");
        assert_eq!(token.len(), 64);
        assert_ne!(g.hash, token, "Token darf nicht im Klartext gespeichert sein");
        assert_eq!(k.pruefe(&token).unwrap().id, g.id);
        assert!(k.pruefe("falsch").is_none());
        // PIN ist verbraucht
        assert_eq!(k.koppeln(&pin, "Zweites", t0, 1).unwrap_err(), KoppelFehler::KeineKopplungOffen);
    }

    #[test]
    fn widerruf() {
        let t0 = Instant::now();
        let mut k = Kopplung::default();
        let pin = k.oeffnen(t0);
        let (g, token) = k.koppeln(&pin, "PC", t0, 1).unwrap();
        assert!(k.entfernen(&g.id));
        assert!(k.pruefe(&token).is_none());
    }

    #[test]
    fn pin_laeuft_ab() {
        let t0 = Instant::now();
        let mut k = Kopplung::default();
        let pin = k.oeffnen(t0);
        assert_eq!(k.koppeln(&pin, "x", t0 + PIN_GUELTIG + Duration::from_secs(1), 1).unwrap_err(), KoppelFehler::KeineKopplungOffen);
    }

    #[test]
    fn bremse_gegen_raten() {
        let t0 = Instant::now();
        let mut k = Kopplung::default();
        let pin = k.oeffnen(t0);
        let falsch = if pin == "111111" { "222222" } else { "111111" };
        for _ in 0..MAX_FEHLVERSUCHE {
            assert_eq!(k.koppeln(falsch, "x", t0, 1).unwrap_err(), KoppelFehler::FalschePin);
        }
        // Jetzt gesperrt – auch die richtige PIN hilft nicht
        assert_eq!(k.koppeln(&pin, "x", t0, 1).unwrap_err(), KoppelFehler::Gesperrt);
        // Nach der Sperre ist die alte PIN ungültig, eine neue muss geöffnet werden
        let spaeter = t0 + SPERRE + Duration::from_secs(1);
        assert_eq!(k.koppeln(&pin, "x", spaeter, 1).unwrap_err(), KoppelFehler::KeineKopplungOffen);
        let neu = k.oeffnen(spaeter);
        assert!(k.koppeln(&neu, "x", spaeter, 1).is_ok());
    }
}
