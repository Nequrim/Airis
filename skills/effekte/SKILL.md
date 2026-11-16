---
name: effekte
description: "Use for video effects: zoom/Ken Burns, color grading, transitions (xfade), text overlays, blur, speed ramps."
---

# Effekte

- Langsamer Zoom-In (Ken Burns), 1080×1920-Ausgabe, 25 fps:
  `-vf "scale=2160:-2,zoompan=z='min(zoom+0.0008,1.2)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=25"`
- Farbe/Kontrast: `-vf "eq=contrast=1.1:saturation=1.25:brightness=0.02"`; warm: `colorbalance=rs=0.08:bs=-0.06`
- Schwarzweiß: `hue=s=0`; Vignette: `vignette=PI/5`
- Übergang zwischen zwei Clips (Überblendung 1 s bei Clip-1-Länge L):
  `-i a.mp4 -i b.mp4 -filter_complex "[0:v][1:v]xfade=transition=fade:duration=1:offset=L-1[v];[0:a][1:a]acrossfade=d=1[a]" -map "[v]" -map "[a]"`
  (Übergänge: fade, wipeleft, slideup, circleopen, dissolve, zoomin)
- Text einblenden (Sekunde 1–4): `drawtext=fontfile='C\:/Windows/Fonts/arialbd.ttf':text='Hallo':fontsize=72:fontcolor=white:borderw=4:x=(w-tw)/2:y=h*0.15:enable='between(t,1,4)'`
- Hintergrund unscharf + Video mittig (für 9:16 aus 16:9):
  `-filter_complex "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20[bg];[0:v]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2"`
- Zeitlupe: `setpts=2*PTS` (Ton separat mit atempo=0.5 oder entfernen).
Effekte sparsam einsetzen; nach jedem Schritt Einzelbilder ansehen.
