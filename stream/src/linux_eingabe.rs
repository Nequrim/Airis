//! Linux: Eingaben über virtuelle Geräte (uinput) – funktioniert unter X11 und Wayland gleichermaßen.
//! Braucht Schreibrecht auf /dev/uinput; das .deb legt dafür eine udev-Regel an (uaccess für den angemeldeten Nutzer).

use crate::eingabe::{knopf, Ausgabe, Pad};
use crate::scancode;
use evdev::uinput::VirtualDevice;
use evdev::{AbsInfo, AbsoluteAxisCode, AttributeSet, EventType, InputEvent, KeyCode, RelativeAxisCode, UinputAbsSetup};

pub struct Linux {
    /// Tastatur + relative Maus (Spiele)
    tastatur_maus: VirtualDevice,
    /// Absoluter Zeiger (Desktop): 0..65535 über den ganzen Bildschirm
    zeiger: VirtualDevice,
    pads: [Option<VirtualDevice>; 4],
}

const ABS_MAX: i32 = 65535;

fn syn() -> InputEvent {
    InputEvent::new(EventType::SYNCHRONIZATION.0, 0, 0)
}

impl Linux {
    pub fn neu() -> Result<Self, String> {
        let mut tasten = AttributeSet::<KeyCode>::new();
        for c in 1u16..=248 {
            tasten.insert(KeyCode::new(c));
        }
        for b in [KeyCode::BTN_LEFT, KeyCode::BTN_RIGHT, KeyCode::BTN_MIDDLE, KeyCode::BTN_SIDE, KeyCode::BTN_EXTRA] {
            tasten.insert(b);
        }
        let mut achsen = AttributeSet::<RelativeAxisCode>::new();
        for a in [RelativeAxisCode::REL_X, RelativeAxisCode::REL_Y, RelativeAxisCode::REL_WHEEL, RelativeAxisCode::REL_HWHEEL, RelativeAxisCode::REL_WHEEL_HI_RES, RelativeAxisCode::REL_HWHEEL_HI_RES] {
            achsen.insert(a);
        }
        let fehler = |e: std::io::Error| format!("/dev/uinput nicht nutzbar ({e}) – AIRIS-Paket neu installieren oder Nutzer zur Gruppe „input“ hinzufügen");
        let tastatur_maus = VirtualDevice::builder()
            .map_err(fehler)?
            .name("AIRIS Fernzugriff Tastatur+Maus")
            .with_keys(&tasten)
            .map_err(fehler)?
            .with_relative_axes(&achsen)
            .map_err(fehler)?
            .build()
            .map_err(fehler)?;

        let mut zeiger_tasten = AttributeSet::<KeyCode>::new();
        for b in [KeyCode::BTN_LEFT, KeyCode::BTN_RIGHT, KeyCode::BTN_MIDDLE] {
            zeiger_tasten.insert(b);
        }
        let abs = |a| UinputAbsSetup::new(a, AbsInfo::new(0, 0, ABS_MAX, 0, 0, 0));
        let zeiger = VirtualDevice::builder()
            .map_err(fehler)?
            .name("AIRIS Fernzugriff Zeiger")
            .with_keys(&zeiger_tasten)
            .map_err(fehler)?
            .with_absolute_axis(&abs(AbsoluteAxisCode::ABS_X))
            .map_err(fehler)?
            .with_absolute_axis(&abs(AbsoluteAxisCode::ABS_Y))
            .map_err(fehler)?
            .build()
            .map_err(fehler)?;
        Ok(Linux { tastatur_maus, zeiger, pads: [None, None, None, None] })
    }

    fn sende(&mut self, ev: &[InputEvent]) {
        let mut v = ev.to_vec();
        v.push(syn());
        let _ = self.tastatur_maus.emit(&v);
    }
}

fn neues_pad(nr: u8) -> std::io::Result<VirtualDevice> {
    let mut k = AttributeSet::<KeyCode>::new();
    for b in [
        KeyCode::BTN_SOUTH, KeyCode::BTN_EAST, KeyCode::BTN_NORTH, KeyCode::BTN_WEST, KeyCode::BTN_TL, KeyCode::BTN_TR,
        KeyCode::BTN_SELECT, KeyCode::BTN_START, KeyCode::BTN_MODE, KeyCode::BTN_THUMBL, KeyCode::BTN_THUMBR,
    ] {
        k.insert(b);
    }
    let stick = |a| UinputAbsSetup::new(a, AbsInfo::new(0, -32768, 32767, 16, 128, 0));
    let abzug = |a| UinputAbsSetup::new(a, AbsInfo::new(0, 0, 255, 0, 0, 0));
    let kreuz = |a| UinputAbsSetup::new(a, AbsInfo::new(0, -1, 1, 0, 0, 0));
    let name = format!("AIRIS Fernzugriff Controller {}", nr + 1);
    VirtualDevice::builder()?
        .name(&name)
        // Xbox-360-IDs: Spiele und Steam erkennen das Layout sofort
        .input_id(evdev::InputId::new(evdev::BusType::BUS_USB, 0x045e, 0x028e, 0x0110))
        .with_keys(&k)?
        .with_absolute_axis(&stick(AbsoluteAxisCode::ABS_X))?
        .with_absolute_axis(&stick(AbsoluteAxisCode::ABS_Y))?
        .with_absolute_axis(&stick(AbsoluteAxisCode::ABS_RX))?
        .with_absolute_axis(&stick(AbsoluteAxisCode::ABS_RY))?
        .with_absolute_axis(&abzug(AbsoluteAxisCode::ABS_Z))?
        .with_absolute_axis(&abzug(AbsoluteAxisCode::ABS_RZ))?
        .with_absolute_axis(&kreuz(AbsoluteAxisCode::ABS_HAT0X))?
        .with_absolute_axis(&kreuz(AbsoluteAxisCode::ABS_HAT0Y))?
        .build()
}

fn taste_ev(code: u16, wert: i32) -> InputEvent {
    InputEvent::new(EventType::KEY.0, code, wert)
}
fn rel_ev(a: RelativeAxisCode, wert: i32) -> InputEvent {
    InputEvent::new(EventType::RELATIVE.0, a.0, wert)
}
fn abs_ev(a: AbsoluteAxisCode, wert: i32) -> InputEvent {
    InputEvent::new(EventType::ABSOLUTE.0, a.0, wert)
}

impl Ausgabe for Linux {
    fn relativ(&mut self, dx: i32, dy: i32) {
        self.sende(&[rel_ev(RelativeAxisCode::REL_X, dx), rel_ev(RelativeAxisCode::REL_Y, dy)]);
    }
    fn absolut(&mut self, x: u16, y: u16) {
        let _ = self.zeiger.emit(&[abs_ev(AbsoluteAxisCode::ABS_X, x as i32), abs_ev(AbsoluteAxisCode::ABS_Y, y as i32), syn()]);
    }
    fn knopf(&mut self, k: u8, unten: bool) {
        let code = match k {
            0 => KeyCode::BTN_LEFT,
            1 => KeyCode::BTN_MIDDLE,
            2 => KeyCode::BTN_RIGHT,
            3 => KeyCode::BTN_SIDE,
            4 => KeyCode::BTN_EXTRA,
            _ => return,
        };
        self.sende(&[taste_ev(code.0, unten as i32)]);
    }
    fn rad(&mut self, dy: i32, dx: i32) {
        // Browser: positiv = nach unten; evdev: positiv = nach oben. 120 = eine Raste.
        let mut v = Vec::new();
        if dy != 0 {
            v.push(rel_ev(RelativeAxisCode::REL_WHEEL_HI_RES, -dy));
            if dy.abs() >= 120 {
                v.push(rel_ev(RelativeAxisCode::REL_WHEEL, -dy / 120));
            }
        }
        if dx != 0 {
            v.push(rel_ev(RelativeAxisCode::REL_HWHEEL_HI_RES, dx));
            if dx.abs() >= 120 {
                v.push(rel_ev(RelativeAxisCode::REL_HWHEEL, dx / 120));
            }
        }
        if !v.is_empty() {
            self.sende(&v);
        }
    }
    fn taste(&mut self, code: &str, unten: bool) -> bool {
        let Some(c) = scancode::evdev(code) else { return false };
        self.sende(&[taste_ev(c, unten as i32)]);
        true
    }
    fn pad(&mut self, nr: u8, z: &Pad) -> Result<(), String> {
        let slot = &mut self.pads[nr as usize];
        if slot.is_none() {
            *slot = Some(neues_pad(nr).map_err(|e| format!("Controller: /dev/uinput nicht nutzbar ({e})"))?);
        }
        let k = |bit: u16| (z.knoepfe & bit != 0) as i32;
        let hat_x = k(knopf::RECHTS) - k(knopf::LINKS);
        let hat_y = k(knopf::RUNTER) - k(knopf::HOCH);
        let ev = [
            taste_ev(KeyCode::BTN_SOUTH.0, k(knopf::A)),
            taste_ev(KeyCode::BTN_EAST.0, k(knopf::B)),
            taste_ev(KeyCode::BTN_WEST.0, k(knopf::X)),
            taste_ev(KeyCode::BTN_NORTH.0, k(knopf::Y)),
            taste_ev(KeyCode::BTN_TL.0, k(knopf::LB)),
            taste_ev(KeyCode::BTN_TR.0, k(knopf::RB)),
            taste_ev(KeyCode::BTN_SELECT.0, k(knopf::ZURUECK)),
            taste_ev(KeyCode::BTN_START.0, k(knopf::START)),
            taste_ev(KeyCode::BTN_MODE.0, k(knopf::GUIDE)),
            taste_ev(KeyCode::BTN_THUMBL.0, k(knopf::LSTICK)),
            taste_ev(KeyCode::BTN_THUMBR.0, k(knopf::RSTICK)),
            abs_ev(AbsoluteAxisCode::ABS_X, z.lx as i32),
            abs_ev(AbsoluteAxisCode::ABS_Y, -(z.ly as i32).max(-32767)), // evdev: nach unten positiv
            abs_ev(AbsoluteAxisCode::ABS_RX, z.rx as i32),
            abs_ev(AbsoluteAxisCode::ABS_RY, -(z.ry as i32).max(-32767)),
            abs_ev(AbsoluteAxisCode::ABS_Z, z.lt as i32),
            abs_ev(AbsoluteAxisCode::ABS_RZ, z.rt as i32),
            abs_ev(AbsoluteAxisCode::ABS_HAT0X, hat_x),
            abs_ev(AbsoluteAxisCode::ABS_HAT0Y, hat_y),
            syn(),
        ];
        slot.as_mut().unwrap().emit(&ev).map_err(|e| format!("Controller: {e}"))
    }
    fn pad_weg(&mut self, nr: u8) {
        self.pads[nr as usize] = None; // Gerät verschwindet beim Drop
    }
}
