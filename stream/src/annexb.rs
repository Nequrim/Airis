//! Encoder-Strom (ffmpeg stdout) in ganze Bilder zerlegen.
//! H.264/H.265: ffmpeg setzt per `*_metadata=aud=insert` vor jedes Bild eine AUD-NAL (H.264 Typ 9, H.265 Typ 35).
//! AV1 (`-f obu`): jede Zeiteinheit beginnt mit einem Temporal-Delimiter-OBU (Typ 2).

use crate::encoder::Codec;

/// Ein fertiges Bild: Annex-B-Bytes (mit Startcodes), ob es ein Schlüsselbild (IDR) enthält.
#[derive(Debug, Clone, PartialEq)]
pub struct Bild {
    pub daten: Vec<u8>,
    pub schluessel: bool,
}

#[derive(Default)]
pub struct Zerleger {
    codec: Option<Codec>,
    puffer: Vec<u8>,
    /// Ab hier wurde noch nicht nach Startcodes gesucht.
    gesucht: usize,
}

/// Position des Startcodes (Anfang der 00 00 01 bzw. 00 00 00 01) und Position der NAL-Kopfzeile.
fn startcodes(d: &[u8], ab: usize) -> Vec<(usize, usize)> {
    let mut v = Vec::new();
    let mut i = ab;
    while i + 3 <= d.len() {
        if d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 1 {
            let anfang = if i > 0 && d[i - 1] == 0 { i - 1 } else { i };
            v.push((anfang, i + 3));
            i += 3;
        } else {
            i += 1;
        }
    }
    v
}

fn nal_typ(b: u8, h265: bool) -> u8 {
    if h265 { (b >> 1) & 0x3f } else { b & 0x1f }
}

fn ist_aud(b: u8, h265: bool) -> bool {
    nal_typ(b, h265) == if h265 { 35 } else { 9 }
}

fn ist_schluessel(d: &[u8], h265: bool) -> bool {
    // H.264: IDR (5); H.265: IRAP-Bilder (BLA/IDR/CRA, Typ 16–21)
    startcodes(d, 0).iter().any(|&(_, k)| k < d.len() && if h265 { (16..=21).contains(&nal_typ(d[k], true)) } else { nal_typ(d[k], false) == 5 })
}

/// LEB128 (AV1-Größenfeld): (Wert, Länge in Bytes) – None, wenn noch unvollständig.
fn leb128(d: &[u8]) -> Option<(usize, usize)> {
    let mut wert = 0usize;
    for (i, b) in d.iter().take(8).enumerate() {
        wert |= ((b & 0x7f) as usize) << (7 * i);
        if b & 0x80 == 0 {
            return Some((wert, i + 1));
        }
    }
    None
}

impl Zerleger {
    pub fn neu(codec: Codec) -> Zerleger {
        Zerleger { codec: Some(codec), ..Default::default() }
    }

    /// Neue Bytes anhängen; liefert alle Bilder, die dadurch vollständig wurden.
    pub fn schiebe(&mut self, neu: &[u8]) -> Vec<Bild> {
        if self.codec == Some(Codec::Av1) {
            return self.schiebe_av1(neu);
        }
        let h265 = self.codec == Some(Codec::H265);
        self.puffer.extend_from_slice(neu);
        let mut fertig = Vec::new();
        // 3 Bytes zurück, damit ein über die Grenze geteilter Startcode gefunden wird.
        let ab = self.gesucht.saturating_sub(3);
        let codes = startcodes(&self.puffer, ab);
        let mut schnitt = 0;
        for (anfang, kopf) in codes {
            if kopf >= self.puffer.len() {
                break; // NAL-Kopf noch nicht da
            }
            if ist_aud(self.puffer[kopf], h265) && anfang > schnitt {
                let teil = &self.puffer[schnitt..anfang];
                fertig.push(Bild { schluessel: ist_schluessel(teil, h265), daten: teil.to_vec() });
                schnitt = anfang;
            }
        }
        if schnitt > 0 {
            self.puffer.drain(..schnitt);
        }
        self.gesucht = self.puffer.len();
        fertig
    }

    /// AV1: OBUs der Reihe nach lesen (alle mit Größenfeld), vor jedem Temporal Delimiter schneiden.
    /// Schlüsselbild = enthält einen Sequence Header (NVENC/AMF/QSV schicken ihn mit jedem Keyframe).
    fn schiebe_av1(&mut self, neu: &[u8]) -> Vec<Bild> {
        self.puffer.extend_from_slice(neu);
        let mut fertig = Vec::new();
        let mut pos = self.gesucht; // Anfang des nächsten ungelesenen OBU
        let mut start = 0; // Anfang der laufenden Zeiteinheit
        let mut schluessel = false;
        // bereits gelesene OBUs der laufenden Zeiteinheit auf Sequence Header prüfen
        let mut i = 0;
        while i < pos {
            let Some((laenge, kopf)) = obu(&self.puffer[i..]) else { break };
            if (self.puffer[i] >> 3) & 0x0f == 1 {
                schluessel = true;
            }
            i += kopf + laenge;
        }
        while let Some((laenge, kopf)) = obu(&self.puffer[pos..]) {
            if pos + kopf + laenge > self.puffer.len() {
                break; // OBU noch nicht vollständig
            }
            let typ = (self.puffer[pos] >> 3) & 0x0f;
            if typ == 2 && pos > start {
                fertig.push(Bild { daten: self.puffer[start..pos].to_vec(), schluessel });
                start = pos;
                schluessel = false;
            }
            if typ == 1 {
                schluessel = true;
            }
            pos += kopf + laenge;
        }
        self.puffer.drain(..start);
        self.gesucht = pos - start;
        fertig
    }
}

/// Ein AV1-OBU am Anfang von `d`: (Nutzlast-Länge, Kopflänge inkl. Erweiterung und Größenfeld).
fn obu(d: &[u8]) -> Option<(usize, usize)> {
    let h = *d.first()?;
    if h & 0x02 == 0 {
        return None; // ohne Größenfeld nicht zerlegbar (ffmpeg -f obu schreibt es immer)
    }
    let ext = if h & 0x04 != 0 { 1 } else { 0 };
    let (laenge, n) = leb128(d.get(1 + ext..)?)?;
    Some((laenge, 1 + ext + n))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aud() -> Vec<u8> { vec![0, 0, 0, 1, 0x09, 0xf0] }
    fn idr() -> Vec<u8> { vec![0, 0, 0, 1, 0x67, 1, 2, 0, 0, 1, 0x68, 3, 0, 0, 1, 0x65, 9, 9, 9] }
    fn p() -> Vec<u8> { vec![0, 0, 1, 0x41, 7, 7] }

    #[test]
    fn schneidet_an_aud_und_erkennt_idr() {
        let mut z = Zerleger::default();
        let strom: Vec<u8> = [aud(), idr(), aud(), p(), aud()].concat();
        let b = z.schiebe(&strom);
        assert_eq!(b.len(), 2);
        assert!(b[0].schluessel);
        assert!(!b[1].schluessel);
        assert_eq!(b[0].daten, [aud(), idr()].concat());
        assert_eq!(b[1].daten, [aud(), p()].concat());
    }

    #[test]
    fn h265_aud_und_irap() {
        // H.265: AUD = Typ 35 (0x46 0x01), IDR_W_RADL = Typ 19 (0x26 0x01), TRAIL_R = Typ 1 (0x02 0x01)
        let aud = vec![0, 0, 0, 1, 0x46, 0x01, 0x50];
        let idr = vec![0, 0, 0, 1, 0x40, 0x01, 9, 0, 0, 1, 0x26, 0x01, 7, 7];
        let p = vec![0, 0, 1, 0x02, 0x01, 5];
        let mut z = Zerleger::neu(Codec::H265);
        let b = z.schiebe(&[aud.clone(), idr.clone(), aud.clone(), p.clone(), aud.clone()].concat());
        assert_eq!(b.len(), 2);
        assert!(b[0].schluessel && !b[1].schluessel);
        assert_eq!(b[1].daten, [aud, p].concat());
    }

    #[test]
    fn av1_zeiteinheiten() {
        let td = vec![0x12, 0x00]; // Temporal Delimiter, Größe 0
        let seq = vec![0x0a, 0x02, 1, 2]; // Sequence Header, 2 Bytes
        let frame = vec![0x32, 0x03, 9, 9, 9]; // Frame, 3 Bytes
        let strom = [td.clone(), seq.clone(), frame.clone(), td.clone(), frame.clone(), td.clone()].concat();
        // byteweise einspeisen: Größenfelder und OBUs über Grenzen geteilt
        let mut z = Zerleger::neu(Codec::Av1);
        let mut alle = Vec::new();
        for b in &strom {
            alle.extend(z.schiebe(&[*b]));
        }
        assert_eq!(alle.len(), 2);
        assert!(alle[0].schluessel && !alle[1].schluessel);
        assert_eq!(alle[0].daten, [td.clone(), seq, frame.clone()].concat());
        assert_eq!(alle[1].daten, [td, frame].concat());
        assert_eq!(leb128(&[0x80, 0x01]), Some((128, 2)));
        assert_eq!(leb128(&[0x80]), None);
    }

    #[test]
    fn startcode_ueber_die_grenze_geteilt() {
        let strom: Vec<u8> = [aud(), p(), aud(), p(), aud()].concat();
        // Byteweise einspeisen: jede Grenze wird einmal getroffen.
        let mut z = Zerleger::default();
        let mut alle = Vec::new();
        for b in &strom {
            alle.extend(z.schiebe(&[*b]));
        }
        assert_eq!(alle.len(), 2);
        assert_eq!(alle[1].daten, [aud(), p()].concat());
    }
}
