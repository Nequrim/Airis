---
name: video_audio
description: "Use for video audio: add background music, duck/mix volume, remove silences or pauses, normalize loudness."
---

# Musik & Ton im Video

- Musik leise unterlegen und auf Videolänge kürzen:
  `-i video.mp4 -i musik.mp3 -filter_complex "[1:a]volume=0.15[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=2[a]" -map 0:v -map "[a]" -c:v copy out.mp4`
- Sprache hervorheben (Ducking): `[1:a][0:a]sidechaincompress=threshold=0.05:ratio=8[m]` und dann mischen.
- Pausen/Stille herausschneiden: erst finden mit `-af silencedetect=noise=-35dB:d=0.6 -f null -`
  (Zeiten aus der Ausgabe lesen), dann die gesprochenen Stellen mit trim/atrim behalten und concat (siehe Schnitt-Grundlagen).
- Lautheit für Social Media: `-af loudnorm=I=-14:TP=-1.5:LRA=11`.
- Ton entfernen: `-an`.
