import { describe, expect, it } from 'vitest';
import { blasenText, fallSchritte, landePosition, werkzeugText } from '../begleiter/begleiterLogik';

const ARBEIT = { x: 0, y: 0, b: 1920, h: 1032 };          // Full HD, Taskleiste 48 px
const FIGUR = { x: 900, y: 200, b: 280, h: 330 };

describe('Desktop-Figur: landen', () => {
  it('über dem oberen Rand des aktiven Fensters → setzt sich darauf', () => {
    const fenster: [number, number, number, number] = [700, 520, 1500, 1000];
    const l = landePosition(FIGUR, fenster, ARBEIT, 8);
    expect(l.sitzt).toBe(true);
    expect(l.y + FIGUR.h - 8).toBe(520);                   // Pfoten genau auf der Fensterkante
  });
  it('kein Fenster oder daneben → fällt auf den unteren Rand', () => {
    expect(landePosition(FIGUR, null, ARBEIT, 8)).toEqual({ x: 900, y: 1032 - 330, sitzt: false });
    expect(landePosition(FIGUR, [0, 520, 600, 900], ARBEIT, 8).sitzt).toBe(false);
  });
  it('bleibt im Bildschirm', () => {
    expect(landePosition({ ...FIGUR, x: 1850 }, null, ARBEIT, 8).x).toBe(1920 - 280);
    expect(landePosition({ ...FIGUR, x: -100 }, null, ARBEIT, 8).x).toBe(0);
  });
  it('Fenster ganz oben (Figur hätte keinen Platz) → nicht draufsetzen', () => {
    expect(landePosition({ ...FIGUR, y: -300 }, [700, 20, 1500, 1000], ARBEIT, 8).sitzt).toBe(false);
  });
  it('Fallen beschleunigt und endet genau am Ziel', () => {
    const s = fallSchritte(100, 700);
    expect(s.at(-1)).toBe(700);
    expect(s[1] - s[0]).toBeLessThan(s.at(-1)! - s.at(-2)!);
    expect(fallSchritte(700, 500)).toEqual([500]);
  });
});

describe('Desktop-Figur: Texte', () => {
  it('Werkzeuge des Code-Agenten', () => {
    expect(werkzeugText('Edit', { file_path: 'C:\\x\\Brain.cs' })).toBe('Bearbeite Brain.cs');
    expect(werkzeugText('Bash')).toBe('Führe einen Befehl aus');
    expect(werkzeugText('mcp__airis__bild_erzeugen')).toBe('Male ein Bild');
  });
  it('Sprechblase ohne Markdown und gekürzt', () => {
    expect(blasenText('**Hallo** [Link](http://x) `code`')).toBe('Hallo Link code');
    expect(blasenText('a'.repeat(300), 50)).toHaveLength(50);
  });
});

import { farbtonVon, hslZuRgb, rgbZuHsl, umfaerben } from '../begleiter/farbe';
import { willFigur } from '../../../agent-host/src/bildLogik';

describe('Figur-Wunsch im Chat', () => {
  it('erkennt Wünsche an die Desktop-Figur', () => {
    for (const t of ['Zeig dich auf meinem Desktop und tanz für mich!', 'Komm auf meinen Bildschirm', 'Tanz mal!', 'versteck dich', 'Lass deine Figur winken'])
      expect(willFigur(t), t).toBe(true);
  });
  it('nicht bei anderen Desktop-Themen', () => {
    for (const t of ['Räum meinen Desktop auf', 'Mach ein Bildschirmfoto', 'Was ist ein Desktop?', 'Öffne den Desktop-Ordner'])
      expect(willFigur(t), t).toBe(false);
  });
});

describe('Theme-Färbung des Modells', () => {
  it('Farbton der Akzentfarbe', () => {
    expect(Math.round(farbtonVon('#8fc3ff')!)).toBe(212);
    expect(Math.round(farbtonVon('rgb(255, 120, 200)')!)).toBe(324);
    expect(farbtonVon('#888888')).toBeNull();
  });
  it('HSL hin und zurück', () => {
    const [h, s, l] = rgbZuHsl(100, 150, 230);
    expect(hslZuRgb(h, s, l)).toEqual([100, 150, 230]);
  });
  it('nur Blau wird umgefärbt – Gold, Haut, Weiß bleiben', () => {
    const d = new Uint8ClampedArray([90, 140, 230, 255, /* blau */ 230, 180, 60, 255, /* gold */ 251, 231, 223, 255, /* haut */ 250, 250, 255, 255 /* weiß */]);
    umfaerben(d, 330);
    const [h] = rgbZuHsl(d[0], d[1], d[2]);
    expect(Math.abs(h - 330 - (rgbZuHsl(90, 140, 230)[0] - 220))).toBeLessThan(3);
    expect([...d.slice(4, 16)]).toEqual([230, 180, 60, 255, 251, 231, 223, 255, 250, 250, 255, 255]);
  });
});
