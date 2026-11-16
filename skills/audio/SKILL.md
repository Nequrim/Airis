---
name: audio
description: "Use for audio: convert, cut, normalize volume, extract audio from video, with ffmpeg."
---

# Audio (ffmpeg)

- Umwandeln: `ffmpeg -i in.wav -b:a 192k out.mp3`
- Schneiden: `ffmpeg -ss 00:00:10 -to 00:00:40 -i in.mp3 -c copy teil.mp3`
- Lautstärke angleichen: `ffmpeg -i in.mp3 -af loudnorm=I=-16:TP=-1.5:LRA=11 out.mp3`
- Ton aus Video: `ffmpeg -i video.mp4 -vn -c:a aac ton.m4a`
- Stille entfernen: `-af silenceremove=start_periods=1:stop_periods=-1:stop_threshold=-40dB:stop_duration=0.6`
Werkzeug **ffmpeg** benutzen (Argumente ohne das Wort „ffmpeg“).
