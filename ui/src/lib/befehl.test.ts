import { describe, expect, it } from 'vitest';
import { alsSrt, ausSrt, ffmpegArgumente, zerlegeArgumente, istInstallerPfad } from '../../../agent-host/src/befehlLogik';

describe('Argumente zerlegen', () => {
  it('beachtet Anführungszeichen', () => {
    expect(zerlegeArgumente(`-i "mein video.mp4" -vf "subtitles=u.srt:force_style='Alignment=2'" out.mp4`))
      .toEqual(['-i', 'mein video.mp4', '-vf', "subtitles=u.srt:force_style='Alignment=2'", 'out.mp4']);
    expect(zerlegeArgumente(`-metadata title=""  x`)).toEqual(['-metadata', 'title=', 'x']);
  });
  it('erkennt offene Anführungszeichen', () => { expect(() => zerlegeArgumente('-i "a.mp4')).toThrow(); });
});

describe('ffmpeg-Argumente', () => {
  it('entfernt „ffmpeg“, ergänzt -y/-hide_banner', () => {
    expect(ffmpegArgumente('ffmpeg -y -i a.mp4 b.mp4')).toEqual(['-hide_banner', '-y', '-i', 'a.mp4', 'b.mp4']);
  });
  it('verlangt eine Eingabe und schützt das Original', () => {
    expect(() => ffmpegArgumente('-f lavfi out.mp4')).toThrow('Eingabe');
    expect(() => ffmpegArgumente('-i Original.mp4 -c copy original.mp4')).toThrow('überschreiben');
  });
});

describe('SRT', () => {
  it('schreibt und liest Untertitel verlustfrei', () => {
    const seg = [{ start: 0, ende: 1.5, text: 'Hallo' }, { start: 61.25, ende: 3725.004, text: 'Zwei\nZeilen' }];
    const srt = alsSrt(seg);
    expect(srt).toContain('00:01:01,250 --> 01:02:05,004');
    expect(ausSrt(srt)).toEqual(seg);
  });
});

describe('istInstallerPfad (nie Setups starten)', () => {
  it('Setups und Deinstallationen', () => {
    for (const p of ['C:/Users/a/AppData/Local/Package Cache/{530cc87a}/python-3.15.2-amd64.exe', 'C:/Program Files/X/unins000.exe', 'C:/Downloads/Firefox Setup 130.exe', 'C:/x/uninstall.exe', 'D:/node-22.1.0-x64.msi', 'C:/Windows/System32/msiexec.exe'])
      expect(istInstallerPfad(p), p).toBe(true);
  });
  it('echte Programme', () => {
    for (const p of ['C:/Users/a/AppData/Local/Programs/Python/Python312/python.exe', 'C:/Program Files/Blender Foundation/Blender 4.2/blender.exe', '/usr/bin/python3', 'C:/Program Files/Git/cmd/git.exe'])
      expect(istInstallerPfad(p), p).toBe(false);
  });
});
