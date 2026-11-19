//! Wer darf überhaupt anklopfen? Nur Heimnetz (privat, Link-Local, Loopback) und Tailscale (100.64.0.0/10, fd7a:115c:a1e0::/48).
//! So ist der Dienst nie aus dem offenen Internet erreichbar, selbst wenn ein Router-Port offen wäre.

use std::net::IpAddr;

pub fn erlaubt(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let o = v.octets();
            v.is_loopback()
                || v.is_private()
                || v.is_link_local()
                || (o[0] == 100 && (o[1] & 0xC0) == 64) // 100.64.0.0/10 (Tailscale/CGNAT)
        }
        IpAddr::V6(v) => {
            if let Some(v4) = v.to_ipv4_mapped() {
                return erlaubt(IpAddr::V4(v4));
            }
            let s = v.segments();
            v.is_loopback()
                || (s[0] & 0xffc0) == 0xfe80 // Link-Local
                || (s[0] & 0xfe00) == 0xfc00 // ULA (inkl. Tailscale fd7a:115c:a1e0::/48)
        }
    }
}

/// Ist die Adresse eine Tailscale-Adresse? (für die Anzeige)
pub fn ist_tailscale(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let o = v.octets();
            o[0] == 100 && (o[1] & 0xC0) == 64
        }
        IpAddr::V6(v) => {
            let s = v.segments();
            s[0] == 0xfd7a && s[1] == 0x115c && s[2] == 0xa1e0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    #[test]
    fn heimnetz_und_tailscale_ja_internet_nein() {
        for ok in ["192.168.178.20", "10.0.0.5", "172.20.1.1", "127.0.0.1", "169.254.3.4", "100.101.102.103", "::1", "fe80::1", "fd7a:115c:a1e0::1", "::ffff:192.168.1.2"] {
            assert!(erlaubt(ip(ok)), "{ok} sollte erlaubt sein");
        }
        for nein in ["8.8.8.8", "100.128.0.1", "172.32.0.1", "2a02:8070::1", "::ffff:8.8.8.8", "1.1.1.1"] {
            assert!(!erlaubt(ip(nein)), "{nein} darf nicht erlaubt sein");
        }
    }

    #[test]
    fn tailscale_erkennung() {
        assert!(ist_tailscale(ip("100.64.0.1")));
        assert!(ist_tailscale(ip("fd7a:115c:a1e0:ab12::1")));
        assert!(!ist_tailscale(ip("192.168.1.1")));
    }
}
