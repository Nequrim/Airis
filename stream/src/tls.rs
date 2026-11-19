//! TLS für Client-Seite und Signalisierung.
//! Mit Tailscale: echtes Zertifikat (`tailscale cert`, über --cert/--key übergeben).
//! Sonst: selbstsigniertes Zertifikat, einmal erzeugt und gespeichert; der Fingerabdruck steht in AIRIS zum Vergleichen.

use sha2::{Digest, Sha256};
use std::path::Path;

pub fn fingerabdruck_aus_pem(pem: &[u8]) -> String {
    // erstes CERTIFICATE-Block-DER hashen
    let text = String::from_utf8_lossy(pem);
    let b64: String = text
        .lines()
        .skip_while(|l| !l.contains("BEGIN CERTIFICATE"))
        .skip(1)
        .take_while(|l| !l.contains("END CERTIFICATE"))
        .collect();
    let der = base64_decode(&b64);
    Sha256::digest(&der).iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":")
}

fn base64_decode(s: &str) -> Vec<u8> {
    let wert = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        } as u32)
    };
    let mut aus = Vec::new();
    let mut puffer = 0u32;
    let mut bits = 0;
    for c in s.bytes() {
        let Some(v) = wert(c) else { continue };
        puffer = (puffer << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            aus.push((puffer >> bits) as u8);
            puffer &= (1 << bits) - 1;
        }
    }
    aus
}

/// (Zertifikat-PEM, Schlüssel-PEM, Fingerabdruck)
pub fn laden_oder_erzeugen(daten: &Path, cert: Option<String>, key: Option<String>) -> Result<(Vec<u8>, Vec<u8>, String), String> {
    if let (Some(c), Some(k)) = (cert, key) {
        let c = std::fs::read(c).map_err(|e| e.to_string())?;
        let k = std::fs::read(k).map_err(|e| e.to_string())?;
        let f = fingerabdruck_aus_pem(&c);
        return Ok((c, k, f));
    }
    let cp = daten.join("stream-zertifikat.pem");
    let kp = daten.join("stream-schluessel.pem");
    if let (Ok(c), Ok(k)) = (std::fs::read(&cp), std::fs::read(&kp)) {
        let f = fingerabdruck_aus_pem(&c);
        return Ok((c, k, f));
    }
    let mut namen = vec!["localhost".to_string(), "airis.local".to_string()];
    for ip in crate::sitzung::lokale_adressen() {
        namen.push(ip.to_string());
    }
    let ck = rcgen::generate_simple_self_signed(namen).map_err(|e| e.to_string())?;
    let c = ck.cert.pem().into_bytes();
    let k = ck.signing_key.serialize_pem().into_bytes();
    std::fs::write(&cp, &c).map_err(|e| e.to_string())?;
    std::fs::write(&kp, &k).map_err(|e| e.to_string())?;
    let f = fingerabdruck_aus_pem(&c);
    Ok((c, k, f))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64() {
        assert_eq!(base64_decode("TWFu"), b"Man");
        assert_eq!(base64_decode("TWE="), b"Ma");
        assert_eq!(base64_decode("TQ=="), b"M");
    }

    #[test]
    fn fingerabdruck_ist_sha256_des_der() {
        let ck = rcgen::generate_simple_self_signed(vec!["localhost".into()]).unwrap();
        let erwartet = Sha256::digest(ck.cert.der()).iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":");
        assert_eq!(fingerabdruck_aus_pem(ck.cert.pem().as_bytes()), erwartet);
    }
}
