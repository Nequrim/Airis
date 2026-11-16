---
name: untertitel
description: "Use to add subtitles to videos: speech-to-text transcription to SRT, editing, and burning in styled captions."
---

# Untertitel

1. **transkribieren(datei, sprache?)** → erzeugt `untertitel.srt` (+ Text mit Zeitstempeln) im Projektordner.
2. SRT lesen, offensichtliche Erkennungsfehler korrigieren, lange Zeilen umbrechen (max. ~42 Zeichen, 2 Zeilen).
   Für TikTok/Shorts: kurze Häppchen (2–5 Wörter pro Untertitel).
3. Einbrennen mit Stil (Pfad im Filter mit / und escaptem Doppelpunkt: C\:/...):
   `-i in.mp4 -vf "subtitles=untertitel.srt:force_style='FontName=Arial,FontSize=14,PrimaryColour=&H0000FFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginV=18'" -c:a copy out.mp4`
   - Farben im ASS-Format &HAABBGGRR: Gelb = &H0000FFFF, Weiß = &H00FFFFFF, Rot = &H000000FF.
   - Alignment 2 = unten Mitte, 5 = Mitte, 8 = oben Mitte.
   - FontSize und MarginV zählen in Einheiten einer 288 Zeilen hohen Fläche (nicht Pixel!): MarginV=18 ≈ knapp über dem Rand, 40 ≈ unteres Fünftel (gut für 9:16), 120 wäre schon fast die Mitte. FontSize 12–16 ist normal.
   - Bei 9:16 die Untertitel NACH dem Umwandeln auf 1080×1920 einbrennen (Filter am Ende der Kette).
4. Alternativ weiche Untertitel (abschaltbar): `-i in.mp4 -i untertitel.srt -c copy -c:s mov_text out.mp4`.
