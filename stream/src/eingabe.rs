//! Eingaben vom Client (DataChannel, kompaktes Binärformat) → echte Maus/Tastatur am Host.
//! Format (Little Endian):
//!   1 dx:i16 dy:i16          relative Bewegung (Spiele, Pointer Lock)
//!   2 x:u16 y:u16            absolute Position, 0..65535 über den gestreamten Monitor
//!   3 knopf:u8 unten:u8      0 links, 1 Mitte, 2 rechts, 3 zurück, 4 vor
//!   4 dy:i16 dx:i16          Mausrad in Windows-Einheiten (120 = eine Raste)
//!   5 unten:u8 code:utf8     Taste (KeyboardEvent.code)
//!   6                        alles loslassen
//!   7 nr:u8 knoepfe:u16 lt:u8 rt:u8 lx:i16 ly:i16 rx:i16 ry:i16   Controller-Zustand (XInput-Bits, Y nach oben positiv)
//!   8 nr:u8                  Controller getrennt

use crate::scancode;
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq)]
pub enum Ereignis {
    Relativ { dx: i32, dy: i32 },
    Absolut { x: u16, y: u16 },
    Knopf { knopf: u8, unten: bool },
    Rad { dy: i32, dx: i32 },
    Taste { code: String, unten: bool },
    AllesLos,
    Pad { nr: u8, z: Pad },
    PadWeg { nr: u8 },
}

/// Zustand eines Controllers im XInput-Format (Knopf-Bits wie XINPUT_GAMEPAD_*).
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Pad {
    pub knoepfe: u16,
    pub lt: u8,
    pub rt: u8,
    pub lx: i16,
    pub ly: i16,
    pub rx: i16,
    pub ry: i16,
}

#[allow(dead_code)]
pub mod knopf {
    pub const HOCH: u16 = 0x0001;
    pub const RUNTER: u16 = 0x0002;
    pub const LINKS: u16 = 0x0004;
    pub const RECHTS: u16 = 0x0008;
    pub const START: u16 = 0x0010;
    pub const ZURUECK: u16 = 0x0020;
    pub const LSTICK: u16 = 0x0040;
    pub const RSTICK: u16 = 0x0080;
    pub const LB: u16 = 0x0100;
    pub const RB: u16 = 0x0200;
    pub const GUIDE: u16 = 0x0400;
    pub const A: u16 = 0x1000;
    pub const B: u16 = 0x2000;
    pub const X: u16 = 0x4000;
    pub const Y: u16 = 0x8000;
}

pub const MAX_PADS: u8 = 4;

pub fn lies(b: &[u8]) -> Option<Ereignis> {
    let i16_at = |o: usize| -> Option<i32> { Some(i16::from_le_bytes([*b.get(o)?, *b.get(o + 1)?]) as i32) };
    let u16_at = |o: usize| -> Option<u16> { Some(u16::from_le_bytes([*b.get(o)?, *b.get(o + 1)?])) };
    match *b.first()? {
        1 => Some(Ereignis::Relativ { dx: i16_at(1)?, dy: i16_at(3)? }),
        2 => Some(Ereignis::Absolut { x: u16_at(1)?, y: u16_at(3)? }),
        3 => {
            let k = *b.get(1)?;
            let unten = *b.get(2)? != 0;
            (k <= 4).then_some(Ereignis::Knopf { knopf: k, unten })
        }
        4 => Some(Ereignis::Rad { dy: i16_at(1)?, dx: i16_at(3)? }),
        5 => {
            let unten = *b.get(1)? != 0;
            let code = std::str::from_utf8(b.get(2..)?).ok()?;
            (code.len() <= 32 && !code.is_empty()).then(|| Ereignis::Taste { code: code.to_string(), unten })
        }
        6 => Some(Ereignis::AllesLos),
        7 => {
            let nr = *b.get(1)?;
            if nr >= MAX_PADS || b.len() < 14 {
                return None;
            }
            Some(Ereignis::Pad {
                nr,
                z: Pad { knoepfe: u16_at(2)?, lt: b[4], rt: b[5], lx: i16_at(6)? as i16, ly: i16_at(8)? as i16, rx: i16_at(10)? as i16, ry: i16_at(12)? as i16 },
            })
        }
        8 => {
            let nr = *b.get(1)?;
            (nr < MAX_PADS).then_some(Ereignis::PadWeg { nr })
        }
        _ => None,
    }
}

/// Monitor-Rechteck in Desktop-Pixeln (für absolute Positionen).
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Rechteck {
    pub x: i32,
    pub y: i32,
    pub b: i32,
    pub h: i32,
}

/// Absolute Client-Koordinate (0..65535 über den Monitor) → Desktop-Pixel.
pub fn auf_monitor(r: Rechteck, x: u16, y: u16) -> (i32, i32) {
    let px = r.x + ((x as i64 * (r.b.max(1) - 1) as i64) / 65535) as i32;
    let py = r.y + ((y as i64 * (r.h.max(1) - 1) as i64) / 65535) as i32;
    (px, py)
}

/// Desktop-Pixel → normierte Koordinate für SendInput (MOUSEEVENTF_VIRTUALDESK, 0..65535 über den ganzen virtuellen Desktop).
pub fn auf_virtuell(virt: Rechteck, px: i32, py: i32) -> (i32, i32) {
    let nx = ((px - virt.x) as i64 * 65535 / (virt.b.max(2) - 1) as i64) as i32;
    let ny = ((py - virt.y) as i64 * 65535 / (virt.h.max(2) - 1) as i64) as i32;
    (nx.clamp(0, 65535), ny.clamp(0, 65535))
}

/// Plattform-Ausgabe.
pub trait Ausgabe: Send {
    fn relativ(&mut self, dx: i32, dy: i32);
    fn absolut(&mut self, x: u16, y: u16);
    fn knopf(&mut self, knopf: u8, unten: bool);
    fn rad(&mut self, dy: i32, dx: i32);
    fn taste(&mut self, code: &str, unten: bool) -> bool;
    /// Controller-Zustand setzen. Err = Hinweis an den Nutzer (z. B. Treiber fehlt).
    fn pad(&mut self, _nr: u8, _z: &Pad) -> Result<(), String> {
        Err("Controller werden auf diesem System nicht unterstützt.".into())
    }
    fn pad_weg(&mut self, _nr: u8) {}
}

/// Merkt sich gedrückte Tasten/Knöpfe, damit beim Trennen nichts „hängen“ bleibt.
pub struct Eingabe<A: Ausgabe> {
    pub aus: A,
    tasten: HashSet<String>,
    knoepfe: HashSet<u8>,
    pads: HashSet<u8>,
    /// Hinweis nur einmal melden
    pad_hinweis: bool,
}

impl<A: Ausgabe> Eingabe<A> {
    pub fn neu(aus: A) -> Self {
        Eingabe { aus, tasten: HashSet::new(), knoepfe: HashSet::new(), pads: HashSet::new(), pad_hinweis: false }
    }

    /// Liefert höchstens einmal einen Hinweis für den Nutzer (z. B. „Controller-Treiber fehlt“).
    pub fn verarbeite(&mut self, e: Ereignis) -> Option<String> {
        match e {
            Ereignis::Pad { nr, z } => match self.aus.pad(nr, &z) {
                Ok(()) => {
                    self.pads.insert(nr);
                }
                Err(h) => {
                    if !self.pad_hinweis {
                        self.pad_hinweis = true;
                        return Some(h);
                    }
                }
            },
            Ereignis::PadWeg { nr } => {
                if self.pads.remove(&nr) {
                    self.aus.pad_weg(nr);
                }
            }
            Ereignis::Relativ { dx, dy } => self.aus.relativ(dx, dy),
            Ereignis::Absolut { x, y } => self.aus.absolut(x, y),
            Ereignis::Knopf { knopf, unten } => {
                if unten { self.knoepfe.insert(knopf); } else { self.knoepfe.remove(&knopf); }
                self.aus.knopf(knopf, unten);
            }
            Ereignis::Rad { dy, dx } => self.aus.rad(dy, dx),
            Ereignis::Taste { code, unten } => {
                if scancode::scancode(&code).is_none() {
                    return None;
                }
                if unten { self.tasten.insert(code.clone()); } else { self.tasten.remove(&code); }
                self.aus.taste(&code, unten);
            }
            Ereignis::AllesLos => self.alles_los(),
        }
        None
    }

    pub fn alles_los(&mut self) {
        for t in std::mem::take(&mut self.tasten) {
            self.aus.taste(&t, false);
        }
        for k in std::mem::take(&mut self.knoepfe) {
            self.aus.knopf(k, false);
        }
        for n in std::mem::take(&mut self.pads) {
            self.aus.pad(n, &Pad::default()).ok(); // neutral, dann abstecken
            self.aus.pad_weg(n);
        }
    }
}

impl<A: Ausgabe> Drop for Eingabe<A> {
    fn drop(&mut self) {
        self.alles_los();
    }
}

// ---------------- Windows: SendInput ----------------
#[cfg(windows)]
pub mod windows_ausgabe {
    use super::*;
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN};

    pub struct Windows {
        pub monitor: Rechteck,
        /// Virtuelle Xbox-360-Controller (ViGEmBus). None = noch nicht verbunden.
        vigem: Option<std::sync::Arc<vigem_client::Client>>,
        pads: [Option<vigem_client::Xbox360Wired<std::sync::Arc<vigem_client::Client>>>; 4],
    }

    impl Windows {
        pub fn neu(monitor: Rechteck) -> Self {
            Windows { monitor, vigem: None, pads: [None, None, None, None] }
        }
    }

    fn virtuell() -> Rechteck {
        unsafe {
            Rechteck {
                x: GetSystemMetrics(SM_XVIRTUALSCREEN),
                y: GetSystemMetrics(SM_YVIRTUALSCREEN),
                b: GetSystemMetrics(SM_CXVIRTUALSCREEN),
                h: GetSystemMetrics(SM_CYVIRTUALSCREEN),
            }
        }
    }

    fn maus(dx: i32, dy: i32, daten: i32, flags: MOUSE_EVENT_FLAGS) {
        let i = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: daten as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        };
        unsafe { SendInput(&[i], std::mem::size_of::<INPUT>() as i32) };
    }

    impl Ausgabe for Windows {
        fn relativ(&mut self, dx: i32, dy: i32) {
            maus(dx, dy, 0, MOUSEEVENTF_MOVE);
        }
        fn absolut(&mut self, x: u16, y: u16) {
            let (px, py) = auf_monitor(self.monitor, x, y);
            let (nx, ny) = auf_virtuell(virtuell(), px, py);
            maus(nx, ny, 0, MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK);
        }
        fn knopf(&mut self, knopf: u8, unten: bool) {
            let (f, d) = match (knopf, unten) {
                (0, true) => (MOUSEEVENTF_LEFTDOWN, 0),
                (0, false) => (MOUSEEVENTF_LEFTUP, 0),
                (1, true) => (MOUSEEVENTF_MIDDLEDOWN, 0),
                (1, false) => (MOUSEEVENTF_MIDDLEUP, 0),
                (2, true) => (MOUSEEVENTF_RIGHTDOWN, 0),
                (2, false) => (MOUSEEVENTF_RIGHTUP, 0),
                (3, true) => (MOUSEEVENTF_XDOWN, 1),
                (3, false) => (MOUSEEVENTF_XUP, 1),
                (4, true) => (MOUSEEVENTF_XDOWN, 2),
                (4, false) => (MOUSEEVENTF_XUP, 2),
                _ => return,
            };
            maus(0, 0, d, f);
        }
        fn rad(&mut self, dy: i32, dx: i32) {
            if dy != 0 {
                maus(0, 0, -dy, MOUSEEVENTF_WHEEL); // Browser: positiv = nach unten; Windows: positiv = nach oben
            }
            if dx != 0 {
                maus(0, 0, dx, MOUSEEVENTF_HWHEEL);
            }
        }
        fn taste(&mut self, code: &str, unten: bool) -> bool {
            let Some((sc, ext)) = scancode::scancode(code) else { return false };
            let mut f = KEYEVENTF_SCANCODE;
            if ext {
                f |= KEYEVENTF_EXTENDEDKEY;
            }
            if !unten {
                f |= KEYEVENTF_KEYUP;
            }
            let i = INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0), wScan: sc, dwFlags: f, time: 0, dwExtraInfo: 0 } },
            };
            unsafe { SendInput(&[i], std::mem::size_of::<INPUT>() as i32) == 1 }
        }
        fn pad(&mut self, nr: u8, z: &Pad) -> Result<(), String> {
            if self.vigem.is_none() {
                // Bei jedem Versuch neu prüfen: wird der Treiber nachinstalliert, klappt es ohne Neustart
                self.vigem = Some(std::sync::Arc::new(vigem_client::Client::connect().map_err(|_| {
                    "Controller: Auf dem PC fehlt der kostenlose Treiber „ViGEmBus“ (github.com/nefarius/ViGEmBus). Danach geht es ohne Neustart.".to_string()
                })?));
            }
            let client = self.vigem.clone().unwrap();
            let slot = &mut self.pads[nr as usize];
            if slot.is_none() {
                let mut t = vigem_client::Xbox360Wired::new(client, vigem_client::TargetId::XBOX360_WIRED);
                t.plugin().map_err(|e| format!("Controller anstecken: {e:?}"))?;
                t.wait_ready().map_err(|e| format!("Controller bereit: {e:?}"))?;
                *slot = Some(t);
            }
            let g = vigem_client::XGamepad {
                buttons: vigem_client::XButtons { raw: z.knoepfe },
                left_trigger: z.lt,
                right_trigger: z.rt,
                thumb_lx: z.lx,
                thumb_ly: z.ly,
                thumb_rx: z.rx,
                thumb_ry: z.ry,
            };
            slot.as_mut().unwrap().update(&g).map_err(|e| format!("Controller: {e:?}"))
        }
        fn pad_weg(&mut self, nr: u8) {
            if let Some(mut t) = self.pads[nr as usize].take() {
                let _ = t.unplug();
            }
        }
    }
}

/// Ohne Plattform-Unterstützung (oder Eingaben aus): verwirft alles.
#[allow(dead_code)]
pub struct Keine;
impl Ausgabe for Keine {
    fn relativ(&mut self, _: i32, _: i32) {}
    fn absolut(&mut self, _: u16, _: u16) {}
    fn knopf(&mut self, _: u8, _: bool) {}
    fn rad(&mut self, _: i32, _: i32) {}
    fn taste(&mut self, _: &str, _: bool) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Protokoll(Vec<String>);
    impl Ausgabe for &mut Protokoll {
        fn relativ(&mut self, dx: i32, dy: i32) { self.0.push(format!("rel {dx} {dy}")); }
        fn absolut(&mut self, x: u16, y: u16) { self.0.push(format!("abs {x} {y}")); }
        fn knopf(&mut self, k: u8, u: bool) { self.0.push(format!("knopf {k} {u}")); }
        fn rad(&mut self, dy: i32, dx: i32) { self.0.push(format!("rad {dy} {dx}")); }
        fn taste(&mut self, c: &str, u: bool) -> bool { self.0.push(format!("taste {c} {u}")); true }
    }

    #[test]
    fn binaerformat() {
        assert_eq!(lies(&[1, 0xFB, 0xFF, 7, 0]), Some(Ereignis::Relativ { dx: -5, dy: 7 }));
        assert_eq!(lies(&[2, 0xFF, 0xFF, 0, 0]), Some(Ereignis::Absolut { x: 65535, y: 0 }));
        assert_eq!(lies(&[3, 2, 1]), Some(Ereignis::Knopf { knopf: 2, unten: true }));
        assert_eq!(lies(&[3, 9, 1]), None);
        assert_eq!(lies(&[4, 120, 0, 0, 0]), Some(Ereignis::Rad { dy: 120, dx: 0 }));
        let mut t = vec![5, 1];
        t.extend_from_slice(b"KeyW");
        assert_eq!(lies(&t), Some(Ereignis::Taste { code: "KeyW".into(), unten: true }));
        assert_eq!(lies(&[1, 2]), None, "zu kurz");
        assert_eq!(lies(&[]), None);
        assert_eq!(lies(&[99]), None);
    }

    #[test]
    fn loslassen_beim_trennen() {
        let mut p = Protokoll::default();
        {
            let mut e = Eingabe::neu(&mut p);
            e.verarbeite(Ereignis::Taste { code: "KeyW".into(), unten: true });
            e.verarbeite(Ereignis::Knopf { knopf: 0, unten: true });
            e.verarbeite(Ereignis::Taste { code: "Gibtsnicht".into(), unten: true });
        } // Drop → alles los
        assert_eq!(p.0, vec!["taste KeyW true", "knopf 0 true", "taste KeyW false", "knopf 0 false"]);
    }

    #[test]
    fn controller_format() {
        let mut b = vec![7u8, 1];
        b.extend_from_slice(&(0x1000u16 | 0x0001).to_le_bytes()); // A + hoch
        b.extend_from_slice(&[255, 0]);
        for v in [-32768i16, 32767, 0, -1] {
            b.extend_from_slice(&v.to_le_bytes());
        }
        assert_eq!(lies(&b), Some(Ereignis::Pad { nr: 1, z: Pad { knoepfe: 0x1001, lt: 255, rt: 0, lx: -32768, ly: 32767, rx: 0, ry: -1 } }));
        assert_eq!(lies(&[7, 4, 0, 0]), None, "nur 4 Controller");
        assert_eq!(lies(&[8, 2]), Some(Ereignis::PadWeg { nr: 2 }));
    }

    #[test]
    fn controller_hinweis_nur_einmal() {
        let mut p = Protokoll::default();
        let mut e = Eingabe::neu(&mut p);
        let pad = Ereignis::Pad { nr: 0, z: Pad::default() };
        assert!(e.verarbeite(pad.clone()).is_some());
        assert!(e.verarbeite(pad).is_none());
    }

    #[test]
    fn koordinaten() {
        let m = Rechteck { x: 1920, y: 0, b: 2560, h: 1440 };
        assert_eq!(auf_monitor(m, 0, 0), (1920, 0));
        assert_eq!(auf_monitor(m, 65535, 65535), (1920 + 2559, 1439));
        let v = Rechteck { x: 0, y: 0, b: 1920 + 2560, h: 1440 };
        assert_eq!(auf_virtuell(v, 0, 0), (0, 0));
        assert_eq!(auf_virtuell(v, 4479, 1439), (65535, 65535));
    }
}
