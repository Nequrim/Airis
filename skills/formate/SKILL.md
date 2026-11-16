---
name: formate
description: "Use to convert videos to platform formats: 9:16 TikTok/Reels/Shorts, 16:9 YouTube, 1:1, GIF, compression."
---

# Formate & Export

| Ziel | Auflösung | Filter |
|---|---|---|
| TikTok/Reels/Shorts | 1080×1920 | `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920` (füllen) oder Unschärfe-Hintergrund (Skill Effekte) |
| YouTube | 1920×1080 | `scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2` |
| Quadrat | 1080×1080 | `crop=min(iw\,ih):min(iw\,ih),scale=1080:1080` |
| GIF | 480 breit | `-vf "fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" -loop 0 out.gif` |

- Kleinere Datei: crf höher (23–28), `-preset slow`; Ziel ~8 MB: Bitrate = 8*8192/Dauer(s) kbit/s.
- Immer `-pix_fmt yuv420p -movflags +faststart` für Kompatibilität.
