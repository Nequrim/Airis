//! Monitore so, wie ddagrab sie zählt: Ausgänge (Outputs) des Standard-Grafikadapters (DXGI-Adapter 0).

use crate::eingabe::Rechteck;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Monitor {
    pub index: u32,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub breite: i32,
    pub hoehe: i32,
}

impl Monitor {
    pub fn rechteck(&self) -> Rechteck {
        Rechteck { x: self.x, y: self.y, b: self.breite, h: self.hoehe }
    }
}

#[cfg(windows)]
pub fn liste() -> Vec<Monitor> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};
    let mut v = Vec::new();
    unsafe {
        let Ok(f) = CreateDXGIFactory1::<IDXGIFactory1>() else { return v };
        let Ok(a) = f.EnumAdapters1(0) else { return v };
        let mut i = 0;
        while let Ok(o) = a.EnumOutputs(i) {
            if let Ok(d) = o.GetDesc() {
                let r = d.DesktopCoordinates;
                let name = String::from_utf16_lossy(&d.DeviceName).trim_end_matches('\0').trim_start_matches("\\\\.\\").to_string();
                v.push(Monitor { index: i, name, x: r.left, y: r.top, breite: r.right - r.left, hoehe: r.bottom - r.top });
            }
            i += 1;
        }
    }
    v
}

#[cfg(not(windows))]
pub fn liste() -> Vec<Monitor> {
    // X11: ein Bildschirm (:0.0); Größe ermittelt ffmpeg selbst. Wayland/Mehrfachmonitore folgen.
    vec![Monitor { index: 0, name: "Bildschirm".into(), x: 0, y: 0, breite: 0, hoehe: 0 }]
}
