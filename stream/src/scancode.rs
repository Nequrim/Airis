//! Browser `KeyboardEvent.code` (physische Taste, unabhängig vom Layout) → PC-Scancode (Set 1) + Extended-Flag.
//! Scancodes statt virtueller Tasten: Spiele lesen Rohtasten, und das Tastaturlayout des Hosts gilt.
//! Linux (evdev) nutzt dieselbe Tabelle: evdev-Keycode = Set-1-Scancode für die Grundtasten, Extended-Tasten werden gemappt.

/// (Scancode, extended)
pub fn scancode(code: &str) -> Option<(u16, bool)> {
    let n = |s: u16| Some((s, false));
    let e = |s: u16| Some((s, true));
    match code {
        "Escape" => n(0x01),
        "Digit1" => n(0x02), "Digit2" => n(0x03), "Digit3" => n(0x04), "Digit4" => n(0x05), "Digit5" => n(0x06),
        "Digit6" => n(0x07), "Digit7" => n(0x08), "Digit8" => n(0x09), "Digit9" => n(0x0A), "Digit0" => n(0x0B),
        "Minus" => n(0x0C), "Equal" => n(0x0D), "Backspace" => n(0x0E), "Tab" => n(0x0F),
        "KeyQ" => n(0x10), "KeyW" => n(0x11), "KeyE" => n(0x12), "KeyR" => n(0x13), "KeyT" => n(0x14),
        "KeyY" => n(0x15), "KeyU" => n(0x16), "KeyI" => n(0x17), "KeyO" => n(0x18), "KeyP" => n(0x19),
        "BracketLeft" => n(0x1A), "BracketRight" => n(0x1B), "Enter" => n(0x1C), "ControlLeft" => n(0x1D),
        "KeyA" => n(0x1E), "KeyS" => n(0x1F), "KeyD" => n(0x20), "KeyF" => n(0x21), "KeyG" => n(0x22),
        "KeyH" => n(0x23), "KeyJ" => n(0x24), "KeyK" => n(0x25), "KeyL" => n(0x26), "Semicolon" => n(0x27),
        "Quote" => n(0x28), "Backquote" => n(0x29), "ShiftLeft" => n(0x2A), "Backslash" => n(0x2B),
        "KeyZ" => n(0x2C), "KeyX" => n(0x2D), "KeyC" => n(0x2E), "KeyV" => n(0x2F), "KeyB" => n(0x30),
        "KeyN" => n(0x31), "KeyM" => n(0x32), "Comma" => n(0x33), "Period" => n(0x34), "Slash" => n(0x35),
        "ShiftRight" => n(0x36), "NumpadMultiply" => n(0x37), "AltLeft" => n(0x38), "Space" => n(0x39), "CapsLock" => n(0x3A),
        "F1" => n(0x3B), "F2" => n(0x3C), "F3" => n(0x3D), "F4" => n(0x3E), "F5" => n(0x3F), "F6" => n(0x40),
        "F7" => n(0x41), "F8" => n(0x42), "F9" => n(0x43), "F10" => n(0x44), "NumLock" => n(0x45), "ScrollLock" => n(0x46),
        "Numpad7" => n(0x47), "Numpad8" => n(0x48), "Numpad9" => n(0x49), "NumpadSubtract" => n(0x4A),
        "Numpad4" => n(0x4B), "Numpad5" => n(0x4C), "Numpad6" => n(0x4D), "NumpadAdd" => n(0x4E),
        "Numpad1" => n(0x4F), "Numpad2" => n(0x50), "Numpad3" => n(0x51), "Numpad0" => n(0x52), "NumpadDecimal" => n(0x53),
        "IntlBackslash" => n(0x56), "F11" => n(0x57), "F12" => n(0x58),
        "F13" => n(0x64), "F14" => n(0x65), "F15" => n(0x66), "F16" => n(0x67), "F17" => n(0x68), "F18" => n(0x69),
        "F19" => n(0x6A), "F20" => n(0x6B), "F21" => n(0x6C), "F22" => n(0x6D), "F23" => n(0x6E), "F24" => n(0x76),
        "IntlRo" => n(0x73), "IntlYen" => n(0x7D),
        "NumpadEnter" => e(0x1C), "ControlRight" => e(0x1D), "NumpadDivide" => e(0x35), "PrintScreen" => e(0x37),
        "AltRight" => e(0x38), "Home" => e(0x47), "ArrowUp" => e(0x48), "PageUp" => e(0x49), "ArrowLeft" => e(0x4B),
        "ArrowRight" => e(0x4D), "End" => e(0x4F), "ArrowDown" => e(0x50), "PageDown" => e(0x51), "Insert" => e(0x52),
        "Delete" => e(0x53), "MetaLeft" | "OSLeft" => e(0x5B), "MetaRight" | "OSRight" => e(0x5C), "ContextMenu" => e(0x5D),
        "Pause" => n(0x45), // vereinfachtes Pause (ohne E1-Sequenz)
        "AudioVolumeMute" => e(0x20), "AudioVolumeDown" => e(0x2E), "AudioVolumeUp" => e(0x30),
        "MediaPlayPause" => e(0x22), "MediaTrackNext" => e(0x19), "MediaTrackPrevious" => e(0x10), "MediaStop" => e(0x24),
        _ => None,
    }
}

/// Linux-evdev-Keycode (linux/input-event-codes.h) zur selben Taste.
#[allow(dead_code)]
pub fn evdev(code: &str) -> Option<u16> {
    let (s, ext) = scancode(code)?;
    if !ext {
        // Grundtasten: evdev-Code = Set-1-Scancode (bis 0x58); F13–F24 haben eigene Codes.
        return Some(match code {
            "F13" => 183, "F14" => 184, "F15" => 185, "F16" => 186, "F17" => 187, "F18" => 188,
            "F19" => 189, "F20" => 190, "F21" => 191, "F22" => 192, "F23" => 193, "F24" => 194,
            "IntlRo" => 89, "IntlYen" => 124, "Pause" => 119,
            _ => s,
        });
    }
    Some(match code {
        "NumpadEnter" => 96, "ControlRight" => 97, "NumpadDivide" => 98, "PrintScreen" => 99, "AltRight" => 100,
        "Home" => 102, "ArrowUp" => 103, "PageUp" => 104, "ArrowLeft" => 105, "ArrowRight" => 106, "End" => 107,
        "ArrowDown" => 108, "PageDown" => 109, "Insert" => 110, "Delete" => 111, "MetaLeft" | "OSLeft" => 125,
        "MetaRight" | "OSRight" => 126, "ContextMenu" => 127, "AudioVolumeMute" => 113, "AudioVolumeDown" => 114,
        "AudioVolumeUp" => 115, "MediaPlayPause" => 164, "MediaTrackNext" => 163, "MediaTrackPrevious" => 165, "MediaStop" => 166,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasd_und_pfeile() {
        assert_eq!(scancode("KeyW"), Some((0x11, false)));
        assert_eq!(scancode("KeyA"), Some((0x1E, false)));
        assert_eq!(scancode("Space"), Some((0x39, false)));
        assert_eq!(scancode("ArrowUp"), Some((0x48, true)));
        assert_eq!(scancode("ControlRight"), Some((0x1D, true)));
        assert_eq!(scancode("Unbekannt"), None);
    }

    #[test]
    fn layoutunabhaengig_deutsch() {
        // Auf deutscher Tastatur liegt „Z“ physisch auf KeyY – der Scancode bleibt der von KeyY.
        assert_eq!(scancode("KeyY"), Some((0x15, false)));
        assert_eq!(scancode("IntlBackslash"), Some((0x56, false))); // <>|
    }

    #[test]
    fn evdev_codes() {
        assert_eq!(evdev("KeyA"), Some(30));
        assert_eq!(evdev("Escape"), Some(1));
        assert_eq!(evdev("ArrowLeft"), Some(105));
        assert_eq!(evdev("F13"), Some(183));
    }
}
