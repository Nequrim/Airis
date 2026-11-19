//! Encoder-Wahl und ffmpeg-Befehl (reine Logik, getestet).
//! Windows: Desktop Duplication (`ddagrab`) – das Bild bleibt auf der GPU bis zum Hardware-Encoder.
//! Linux: x11grab + VAAPI (Wayland folgt über das ScreenCast-Portal).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Encoder {
    Nvenc,
    Amf,
    Qsv,
    Vaapi,
    X264,
}

impl Encoder {
    pub const REIHENFOLGE: [Encoder; 5] = [Encoder::Nvenc, Encoder::Amf, Encoder::Qsv, Encoder::Vaapi, Encoder::X264];

    pub fn ffmpeg_name(self) -> &'static str {
        match self {
            Encoder::Nvenc => "h264_nvenc",
            Encoder::Amf => "h264_amf",
            Encoder::Qsv => "h264_qsv",
            Encoder::Vaapi => "h264_vaapi",
            Encoder::X264 => "libx264",
        }
    }

    pub fn anzeige(self) -> &'static str {
        match self {
            Encoder::Nvenc => "NVIDIA NVENC",
            Encoder::Amf => "AMD AMF",
            Encoder::Qsv => "Intel Quick Sync",
            Encoder::Vaapi => "VAAPI (Linux)",
            Encoder::X264 => "Software (x264) – ohne Grafikkarte, langsamer",
        }
    }

    pub fn ist_hardware(self) -> bool {
        self != Encoder::X264
    }

    pub fn aus_text(t: &str) -> Option<Encoder> {
        Encoder::REIHENFOLGE.into_iter().find(|e| e.ffmpeg_name() == t || format!("{e:?}").eq_ignore_ascii_case(t))
    }
}

/// Video-Codec. H.264 kann jeder Browser; H.265 bieten Browser nur an, wenn das Gerät es per Hardware dekodiert;
/// AV1 spart bei wenig Bandbreite am meisten, braucht aber zum flüssigen Dekodieren meist Hardware beim Gerät.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Codec {
    H264,
    H265,
    Av1,
}

impl Codec {
    pub const ALLE: [Codec; 3] = [Codec::H264, Codec::H265, Codec::Av1];
    /// Automatisch: H.265 (nur angeboten, wenn das Gerät es in Hardware kann) vor H.264. AV1 nur auf Wunsch.
    pub const AUTOMATISCH: [Codec; 2] = [Codec::H265, Codec::H264];

    pub fn anzeige(self) -> &'static str {
        match self {
            Codec::H264 => "H.264",
            Codec::H265 => "H.265/HEVC",
            Codec::Av1 => "AV1",
        }
    }
}

/// Codec-Wunsch aus den Einstellungen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum CodecWunsch {
    #[default]
    Auto,
    H264,
    H265,
    Av1,
}

/// Codec für eine Sitzung: was der Client anbietet ∩ was der Host kodieren kann, nach Wunsch bzw. Reihenfolge.
pub fn waehle_codec(angebot: &[Codec], kann: &[Codec], wunsch: CodecWunsch) -> Option<Codec> {
    let geht = |c: &Codec| angebot.contains(c) && kann.contains(c);
    let gewuenscht = match wunsch {
        CodecWunsch::Auto => None,
        CodecWunsch::H264 => Some(Codec::H264),
        CodecWunsch::H265 => Some(Codec::H265),
        CodecWunsch::Av1 => Some(Codec::Av1),
    };
    gewuenscht.filter(geht).or_else(|| Codec::AUTOMATISCH.into_iter().find(geht)).or_else(|| Codec::ALLE.into_iter().find(geht))
}

impl Encoder {
    /// ffmpeg-Name für einen Codec (None = dieser Encoder kann den Codec nicht).
    pub fn ffmpeg_name_fuer(self, c: Codec) -> Option<&'static str> {
        Some(match (self, c) {
            (_, Codec::H264) => self.ffmpeg_name(),
            (Encoder::Nvenc, Codec::H265) => "hevc_nvenc",
            (Encoder::Nvenc, Codec::Av1) => "av1_nvenc",
            (Encoder::Amf, Codec::H265) => "hevc_amf",
            (Encoder::Amf, Codec::Av1) => "av1_amf",
            (Encoder::Qsv, Codec::H265) => "hevc_qsv",
            (Encoder::Qsv, Codec::Av1) => "av1_qsv",
            (Encoder::Vaapi, Codec::H265) => "hevc_vaapi",
            (Encoder::Vaapi, Codec::Av1) => "av1_vaapi",
            (Encoder::X264, _) => return None,
        })
    }
}

/// Welche Encoder nennt `ffmpeg -encoders`? (nur der Name zählt, nicht ob die Hardware da ist)
pub fn genannte(encoders_ausgabe: &str) -> Vec<Encoder> {
    Encoder::REIHENFOLGE
        .into_iter()
        .filter(|e| encoders_ausgabe.split_whitespace().any(|w| w == e.ffmpeg_name()))
        .collect()
}

/// Ersten Encoder der Reihenfolge wählen, der genannt wird UND die Probe besteht.
/// Plattform: Windows kennt kein VAAPI, Linux kein AMF über ddagrab.
pub fn waehle(genannt: &[Encoder], windows: bool, mut probe: impl FnMut(Encoder) -> bool) -> Encoder {
    for e in Encoder::REIHENFOLGE {
        let passt = match e {
            Encoder::Vaapi => !windows,
            Encoder::Amf | Encoder::Nvenc | Encoder::Qsv | Encoder::X264 => true,
        };
        if e == Encoder::X264 {
            return e;
        }
        if passt && genannt.contains(&e) && probe(e) {
            return e;
        }
    }
    Encoder::X264
}

/// Bild-Einstellungen eines Streams.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Bildwunsch {
    pub fps: u32,
    /// kbit/s
    pub bitrate: u32,
    /// DXGI-Ausgabe (Windows) bzw. X-Bildschirm-Versatz (Linux)
    pub monitor: u32,
    /// Zielhöhe (z. B. 1080); None = Originalgröße
    pub hoehe: Option<u32>,
}

impl Default for Bildwunsch {
    fn default() -> Self {
        Bildwunsch { fps: 60, bitrate: 20_000, monitor: 0, hoehe: None }
    }
}

/// Grenzen, damit kein Unsinn an ffmpeg geht.
pub fn begrenzt(b: &Bildwunsch) -> Bildwunsch {
    Bildwunsch {
        fps: b.fps.clamp(15, 240),
        bitrate: b.bitrate.clamp(1_000, 150_000),
        monitor: b.monitor.min(15),
        hoehe: b.hoehe.map(|h| (h.clamp(360, 2160) / 2) * 2),
    }
}

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| x.to_string()).collect()
}

/// Kompletter ffmpeg-Aufruf (ohne Programmpfad). Ausgabe auf stdout: H.264/H.265 als Annex-B mit AUD vor jedem Bild,
/// AV1 als OBU-Strom (jedes Bild beginnt mit einem Temporal Delimiter).
pub fn ffmpeg_args(enc: Encoder, codec: Codec, windows: bool, wunsch: &Bildwunsch, x11_display: &str) -> Vec<String> {
    let codec = if enc.ffmpeg_name_fuer(codec).is_some() { codec } else { Codec::H264 };
    let b = begrenzt(wunsch);
    let fps = b.fps.to_string();
    let rate = format!("{}k", b.bitrate);
    // Sehr kleiner Puffer (≈ 1 Bild) = niedrige Latenz; Spitzen werden über die Qualität geglättet.
    let puffer = format!("{}k", (b.bitrate / b.fps).max(200) * 2);
    // Alle 2 s ein Schlüsselbild: Rückfall, falls Pakete verloren gehen.
    let gop = (b.fps * 2).to_string();

    let mut a = s(&["-hide_banner", "-loglevel", "error", "-nostats", "-fflags", "nobuffer", "-flags", "low_delay"]);

    // --- Quelle + Filter ---
    let mut filter: Vec<String> = Vec::new();
    if windows {
        a.extend(s(&["-f", "lavfi", "-i"]));
        a.push(format!("ddagrab=output_idx={}:framerate={}:draw_mouse=1:dup_frames=1", b.monitor, b.fps));
        if let Some(h) = b.hoehe {
            // Verkleinern: scale_d3d11 scheitert im BtbN-Build („Could not create the texture“, gemessen) und
            // D3D11→CUDA lässt sich nicht ableiten – darum hier über die CPU (nur wenn eine kleinere Auflösung gewählt ist).
            filter.push(format!("hwdownload,format=bgra,scale=-2:{h}:flags=fast_bilinear,format={}", if enc == Encoder::X264 { "yuv420p" } else { "nv12" }));
        } else {
            match enc {
                Encoder::Nvenc | Encoder::Amf => {} // nehmen D3D11-Bilder direkt (bleibt auf der GPU)
                Encoder::Qsv => filter.push("hwmap=derive_device=qsv,format=qsv".into()),
                Encoder::Vaapi | Encoder::X264 => filter.push("hwdownload,format=bgra".into()),
            }
        }
    } else {
        a.extend(s(&["-f", "x11grab", "-draw_mouse", "1", "-framerate", &fps, "-i", x11_display]));
        match enc {
            Encoder::Vaapi => {
                a.splice(0..0, s(&["-vaapi_device", "/dev/dri/renderD128"]));
                filter.push("format=nv12,hwupload".into());
                if let Some(h) = b.hoehe {
                    filter.push(format!("scale_vaapi=w=-2:h={h}"));
                }
            }
            _ => {
                if let Some(h) = b.hoehe {
                    filter.push(format!("scale=-2:{h}:flags=fast_bilinear"));
                }
            }
        }
    }
    if !filter.is_empty() {
        a.push("-vf".into());
        a.push(filter.join(","));
    }

    // --- Encoder ---
    a.extend(s(&["-an", "-c:v", enc.ffmpeg_name_fuer(codec).unwrap_or(enc.ffmpeg_name())]));
    match enc {
        Encoder::Nvenc => a.extend(s(&[
            "-preset", "p1", "-tune", "ull", "-zerolatency", "1", "-delay", "0", "-rc", "cbr", "-forced-idr", "1",
        ])),
        Encoder::Amf => a.extend(s(&["-usage", "ultralowlatency", "-quality", "speed", "-rc", "cbr"])),
        Encoder::Qsv => a.extend(s(&["-preset", "veryfast", "-low_power", "1", "-look_ahead", "0", "-async_depth", "1"])),
        Encoder::Vaapi => a.extend(s(&["-rc_mode", "CBR", "-async_depth", "1"])),
        Encoder::X264 => a.extend(s(&["-preset", "ultrafast", "-tune", "zerolatency", "-pix_fmt", "yuv420p"])),
    }
    match codec {
        Codec::H264 => a.extend(s(&["-profile:v", "high"])),
        Codec::H265 => a.extend(s(&["-profile:v", "main"])),
        Codec::Av1 => {}
    }
    a.extend(s(&["-b:v", &rate, "-maxrate", &rate, "-bufsize", &puffer, "-bf", "0", "-g", &gop]));

    // --- Ausgabe ---
    match codec {
        Codec::H264 => a.extend(s(&["-bsf:v", "h264_metadata=aud=insert", "-flush_packets", "1", "-f", "h264", "pipe:1"])),
        Codec::H265 => a.extend(s(&["-bsf:v", "hevc_metadata=aud=insert", "-flush_packets", "1", "-f", "hevc", "pipe:1"])),
        Codec::Av1 => a.extend(s(&["-flush_packets", "1", "-f", "obu", "pipe:1"])),
    }
    a
}

/// Kurze Probe: 1 Testbild aus dem Speicher durch den Encoder (prüft, ob Treiber/Hardware wirklich da sind).
pub fn probe_args(enc: Encoder, codec: Codec) -> Vec<String> {
    let mut a = s(&["-hide_banner", "-loglevel", "error"]);
    if enc == Encoder::Vaapi {
        a.extend(s(&["-vaapi_device", "/dev/dri/renderD128"]));
    }
    a.extend(s(&["-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30", "-frames:v", "2"]));
    if enc == Encoder::Vaapi {
        a.extend(s(&["-vf", "format=nv12,hwupload"]));
    } else {
        a.extend(s(&["-pix_fmt", "yuv420p"]));
    }
    a.extend(s(&["-c:v", enc.ffmpeg_name_fuer(codec).unwrap_or("kein-encoder"), "-f", "null", "-"]));
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    const AUSGABE: &str = " V....D h264_amf  AMD AMF\n V....D h264_nvenc NVIDIA\n V..... h264_qsv Intel\n V....D libx264 x264\n";

    #[test]
    fn erkennt_genannte_encoder() {
        assert_eq!(genannte(AUSGABE), vec![Encoder::Nvenc, Encoder::Amf, Encoder::Qsv, Encoder::X264]);
    }

    #[test]
    fn waehlt_ersten_funktionierenden() {
        let g = genannte(AUSGABE);
        assert_eq!(waehle(&g, true, |_| true), Encoder::Nvenc);
        // Keine NVIDIA-Karte: Probe für NVENC scheitert → AMF
        assert_eq!(waehle(&g, true, |e| e != Encoder::Nvenc), Encoder::Amf);
        // Gar keine Hardware → Software
        assert_eq!(waehle(&g, true, |_| false), Encoder::X264);
        // VAAPI nur unter Linux
        assert_eq!(waehle(&[Encoder::Vaapi], true, |_| true), Encoder::X264);
        assert_eq!(waehle(&[Encoder::Vaapi], false, |_| true), Encoder::Vaapi);
    }

    #[test]
    fn nvenc_befehl_ist_auf_niedrige_latenz_gestellt() {
        let a = ffmpeg_args(Encoder::Nvenc, Codec::H264, true, &Bildwunsch { fps: 120, bitrate: 30_000, monitor: 1, hoehe: Some(1080) }, "");
        let t = a.join(" ");
        assert!(t.contains("ddagrab=output_idx=1:framerate=120"));
        // kleinere Auflösung: über die CPU (scale_d3d11 ist im BtbN-Build kaputt, „-2“ kennt er auch nicht)
        assert!(t.contains("-vf hwdownload,format=bgra,scale=-2:1080:flags=fast_bilinear,format=nv12"));
        assert!(!t.contains("scale_d3d11"));
        assert!(t.contains("-c:v h264_nvenc -preset p1 -tune ull -zerolatency 1"));
        assert!(t.contains("-bf 0 -g 240"));
        assert!(t.contains("-bufsize 500k"));
        assert!(t.ends_with("h264_metadata=aud=insert -flush_packets 1 -f h264 pipe:1"));
        // Originalgröße: bleibt komplett auf der GPU
        let o = ffmpeg_args(Encoder::Nvenc, Codec::H264, true, &Bildwunsch::default(), "").join(" ");
        assert!(!o.contains("hwdownload") && !o.contains("-vf"));
    }

    #[test]
    fn software_laedt_das_bild_von_der_gpu() {
        let t = ffmpeg_args(Encoder::X264, Codec::H264, true, &Bildwunsch::default(), "").join(" ");
        assert!(t.contains("-vf hwdownload,format=bgra"));
        assert!(t.contains("-tune zerolatency"));
    }

    #[test]
    fn linux_vaapi() {
        let t = ffmpeg_args(Encoder::Vaapi, Codec::H264, false, &Bildwunsch::default(), ":0.0").join(" ");
        assert!(t.starts_with("-vaapi_device /dev/dri/renderD128"));
        assert!(t.contains("-f x11grab -draw_mouse 1 -framerate 60 -i :0.0"));
        assert!(t.contains("format=nv12,hwupload"));
    }

    #[test]
    fn hevc_und_av1() {
        let h = ffmpeg_args(Encoder::Nvenc, Codec::H265, true, &Bildwunsch::default(), "").join(" ");
        assert!(h.contains("-c:v hevc_nvenc") && h.contains("-profile:v main") && h.ends_with("hevc_metadata=aud=insert -flush_packets 1 -f hevc pipe:1"));
        let a = ffmpeg_args(Encoder::Nvenc, Codec::Av1, true, &Bildwunsch::default(), "").join(" ");
        assert!(a.contains("-c:v av1_nvenc") && a.contains("-tune ull") && a.ends_with("-f obu pipe:1") && !a.contains("-profile:v"));
        // Software kann nur H.264 – Wunsch wird überstimmt statt ffmpeg mit Unsinn zu starten
        let x = ffmpeg_args(Encoder::X264, Codec::Av1, true, &Bildwunsch::default(), "").join(" ");
        assert!(x.contains("-c:v libx264") && x.ends_with("-f h264 pipe:1"));
        assert!(probe_args(Encoder::Amf, Codec::Av1).join(" ").contains("-c:v av1_amf"));
    }

    #[test]
    fn codec_wahl() {
        let alle = [Codec::H264, Codec::H265, Codec::Av1];
        // Auto: H.265 vor H.264, AV1 nur auf Wunsch
        assert_eq!(waehle_codec(&alle, &alle, CodecWunsch::Auto), Some(Codec::H265));
        assert_eq!(waehle_codec(&[Codec::H264, Codec::Av1], &alle, CodecWunsch::Auto), Some(Codec::H264));
        assert_eq!(waehle_codec(&alle, &alle, CodecWunsch::Av1), Some(Codec::Av1));
        // Wunsch nicht möglich → automatisch
        assert_eq!(waehle_codec(&[Codec::H264], &alle, CodecWunsch::Av1), Some(Codec::H264));
        assert_eq!(waehle_codec(&alle, &[Codec::H264], CodecWunsch::H265), Some(Codec::H264));
        // Nur AV1 gemeinsam → AV1
        assert_eq!(waehle_codec(&[Codec::Av1], &alle, CodecWunsch::Auto), Some(Codec::Av1));
        assert_eq!(waehle_codec(&[Codec::Av1], &[Codec::H264], CodecWunsch::Auto), None);
    }

    #[test]
    fn grenzen() {
        let b = begrenzt(&Bildwunsch { fps: 1000, bitrate: 1, monitor: 99, hoehe: Some(1081) });
        assert_eq!((b.fps, b.bitrate, b.monitor, b.hoehe), (240, 1000, 15, Some(1080)));
    }
}
