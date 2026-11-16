---
name: schnitt
description: "Use for video editing with ffmpeg: inspect, cut, trim, join clips, change speed, export. Load for any video editing request."
---

# Schnitt-Grundlagen (ffmpeg)

Werkzeuge: **video_info** (Dauer, Auflösung, fps), **video_einzelbilder** (Bilder zum Ansehen), **ffmpeg** (Argumente ohne „ffmpeg“).

Ablauf für jeden Schnittauftrag:
1. video_info + video_einzelbilder → verstehen, was im Video passiert.
2. Plan: welche Stellen, welche Effekte, Zielformat.
3. Ausgabe IMMER in eine neue Datei `ausgabe/vN.mp4` (N = nächste freie Nummer). Original nie überschreiben.
4. Ergebnis mit video_info/video_einzelbilder prüfen.

Rezepte:
- Trimmen (genau): `-ss 5 -to 20 -i in.mp4 -c:v libx264 -crf 20 -c:a aac out.mp4`
- Mehrere Stellen behalten und zusammenfügen:
  `-i in.mp4 -filter_complex "[0:v]trim=0:5,setpts=PTS-STARTPTS[v0];[0:a]atrim=0:5,asetpts=PTS-STARTPTS[a0];[0:v]trim=10:15,setpts=PTS-STARTPTS[v1];[0:a]atrim=10:15,asetpts=PTS-STARTPTS[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]" -map "[v]" -map "[a]" out.mp4`
- Clips aneinanderhängen (gleiches Format): Liste `liste.txt` mit `file 'a.mp4'` …, dann `-f concat -safe 0 -i liste.txt -c copy out.mp4`
- Tempo 2×: `-filter_complex "[0:v]setpts=0.5*PTS[v];[0:a]atempo=2.0[a]" -map "[v]" -map "[a]"`
- Standard-Export: `-c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -c:a aac -b:a 160k -movflags +faststart`
