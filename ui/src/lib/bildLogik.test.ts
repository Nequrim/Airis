import { describe, it, expect } from 'vitest';
import { bildMotorWahl, bildMerken, bildWaehlen, bildUebersicht, type ChatBild, will3dBauen, ohneFremdschrift } from '../../../agent-host/src/bildLogik';
import type { BildMotor } from '../../../agent-host/src/katalog';

const da = (...m: BildMotor[]) => new Set<BildMotor>(m);

describe('bildMotorWahl', () => {
  it('Bearbeiten: Qwen-Image Edit, sonst FLUX.2, sonst Z-Image', () => {
    expect(bildMotorWahl({ da: da('qwenimage', 'flux2', 'zimage'), stufe: 'zimage', bearbeiten: true, referenzen: false })).toBe('qwenimage');
    expect(bildMotorWahl({ da: da('flux2', 'zimage'), stufe: 'zimage', bearbeiten: true, referenzen: false })).toBe('flux2');
    expect(bildMotorWahl({ da: da('zimage'), stufe: 'zimage', bearbeiten: true, referenzen: false })).toBe('zimage');
  });
  it('Referenzbilder → FLUX.2', () => {
    expect(bildMotorWahl({ da: da('qwenimage', 'flux2', 'zimage'), stufe: 'qwenimage', bearbeiten: false, referenzen: true })).toBe('flux2');
  });
  it('Stufe Hoch → Qwen-Image, wenn installiert; sonst Z-Image', () => {
    expect(bildMotorWahl({ da: da('qwenimage', 'zimage'), stufe: 'qwenimage', bearbeiten: false, referenzen: false })).toBe('qwenimage');
    expect(bildMotorWahl({ da: da('zimage'), stufe: 'qwenimage', bearbeiten: false, referenzen: false })).toBe('zimage');
  });
});

describe('Bildgedächtnis im Chat', () => {
  let l: ChatBild[] = [];
  l = bildMerken(l, { pfad: 'a.png', text: 'rote Katze', herkunft: 'erzeugt' });
  l = bildMerken(l, { pfad: 'b.png', text: 'make the sky purple', herkunft: 'bearbeitet', aus: 1 });
  l = bildMerken(l, { pfad: 'c.jpg', text: 'vom Nutzer angehängt', herkunft: 'angehaengt' });

  it('nummeriert fortlaufend', () => expect(l.map((b) => b.nr)).toEqual([1, 2, 3]));
  it('ohne Angabe = zuletzt', () => expect(bildWaehlen(l)?.pfad).toBe('c.jpg'));
  it('„Bild 2“, „2“, „#2“ und Zahl', () => {
    for (const a of ['Bild 2', '2', '#2', 2]) expect(bildWaehlen(l, a)?.pfad).toBe('b.png');
  });
  it('unbekannte Nummer → nichts', () => expect(bildWaehlen(l, 'Bild 9')).toBeUndefined());
  it('leere Liste → nichts', () => expect(bildWaehlen([])).toBeUndefined());
  it('höchstens 40 gemerkt, Nummern laufen weiter', () => {
    let v: ChatBild[] = [];
    for (let i = 0; i < 45; i++) v = bildMerken(v, { pfad: `${i}.png`, text: String(i), herkunft: 'erzeugt' });
    expect(v).toHaveLength(40);
    expect(v[0].nr).toBe(6);
    expect(bildMerken(v, { pfad: 'x', text: 'x', herkunft: 'erzeugt' }).at(-1)?.nr).toBe(46);
  });
  it('Übersicht nennt „zuletzt“ und die Herkunft', () => {
    const t = bildUebersicht(l);
    expect(t).toContain('Bild 3 (zuletzt)');
    expect(t).toContain('(bearbeitet aus Bild 1)');
    expect(bildUebersicht([])).toBe('');
  });
});

import { willBearbeiten } from '../../../agent-host/src/bildLogik';
import { willPcAktion } from '../../../agent-host/src/pcLogik';

describe('Wächter gegen „erledigt“ ohne Werkzeug', () => {
  it('erkennt Bild-Änderungen nur, wenn es Bilder gibt', () => {
    for (const t of ['entferne die Katze', 'mach das Sofa rot', 'mach den Himmel lila', 'füge einen Hut hinzu', 'ohne Hintergrund bitte', 'ändere die Farbe', 'ersetze den Hund durch eine Katze'])
      expect(willBearbeiten(t, true), t).toBe(true);
    expect(willBearbeiten('entferne die Katze', false)).toBe(false);
    for (const t of ['Erzähl mir was über Katzen', 'Erzeuge ein neues Bild von einem Hund', 'Wie spät ist es?'])
      expect(willBearbeiten(t, true), t).toBe(false);
  });
  it('erkennt PC-Aktionen, aber keine Wissensfragen', () => {
    for (const t of ['öffne Firefox', 'mach lauter', 'Fahr den PC herunter', 'sperr den Bildschirm', 'Licht im Wohnzimmer an', 'mach einen Screenshot'])
      expect(willPcAktion(t), t).toBe(true);
    for (const t of ['Was ist Bluetooth?', 'Erzähl mir einen Witz', 'Schreib ein Gedicht'])
      expect(willPcAktion(t), t).toBe(false);
  });
});

import { bearbeitenPrompt } from '../../../agent-host/src/bildLogik';
describe('bearbeitenPrompt', () => {
  it('macht Entfernen eindeutig und hält den Rest fest', () => {
    expect(bearbeitenPrompt('remove the cat')).toBe('remove the cat completely from the image and fill that area naturally with the surrounding background. Keep everything else in the image exactly unchanged.');
    expect(bearbeitenPrompt('make the sofa red.')).toBe('make the sofa red. Keep everything else in the image exactly unchanged.');
  });
});

describe('will3dBauen', () => {
  it('Bau-Wünsche → modell_3d', () => {
    for (const t of ['Bau mir ein einfaches 3D-Modell von einem kleinen Holzhaus mit Dach.', 'erstelle eine low poly Burg', 'mach mir in Blender einen Stuhl', 'Kannst du ein 3D-Modell von einem Auto bauen?'])
      expect(will3dBauen(t), t).toBe(true);
  });
  it('Fragen und Code-Wünsche nicht', () => {
    for (const t of ['Was ist ein 3D-Modell?', 'Erkläre mir Blender', 'Schreib mir three.js Code für einen Würfel', 'Erzeuge ein Bild von einem Haus'])
      expect(will3dBauen(t), t).toBe(false);
  });
});

describe('ohneFremdschrift (Qwen-Zeichensalat)', () => {
  it('kurze CJK-Einsprengsel in deutschem Text fallen weg', () => {
    expect(ohneFremdschrift('Spiele plattformüberg精准 entwickeln.', 'Was ist Vulkan?')).toBe('Spiele plattformüberg entwickeln.');
    expect(ohneFremdschrift('Kleiner Fehler! Das是因为 ich …', 'Bau ein Haus')).toBe('Kleiner Fehler! Das ich …');
  });
  it('gewolltes Chinesisch bleibt', () => {
    expect(ohneFremdschrift('你好 heißt Hallo.', 'Was heißt 你好?')).toBe('你好 heißt Hallo.');
    expect(ohneFremdschrift('这是一段很长的中文文本，用来测试过滤器是否会保留它。', 'Schreib auf Chinesisch')).toBe('这是一段很长的中文文本，用来测试过滤器是否会保留它。');
  });
  it('ohne CJK unverändert', () => { expect(ohneFremdschrift('Alles gut.', 'x')).toBe('Alles gut.'); });
});
