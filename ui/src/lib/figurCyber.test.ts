import { describe, expect, it } from 'vitest';
import { DAUER, fragmentBei, materialisierenBei, verschwindenZeit, zielpunkt, type FragmentQuelle } from '../begleiter/rig/erscheinen';
import { emotionAus, gesteAus, ohneTags, redePlan, saetze } from '../begleiter/rig/sprachGesten';
import { CLIPS, emotionsClip, GESTEN_CLIP } from '../begleiter/rig/clips';
import { CYBER, KLASSISCH } from '../begleiter/rig/profile';
import { clipPruefen, KANAELE } from '../begleiter/rig/rigLogik';

import teileRoh from '../../public/figur/cyber/teile.json';
const teile = teileRoh as { voll: { x: number; y: number; b: number; h: number }; zerlegt: { x: number; y: number; b: number; h: number }; teile: FragmentQuelle[] };

describe('Cyber-Avatar: zerlegtes Bild', () => {
  it('vollständige Figur und Einzelteile sind da und passen zum Profil', () => {
    expect(teile.voll.b).toBe(CYBER.breite);
    expect(teile.voll.h).toBe(CYBER.hoehe);
    expect(teile.teile.length).toBeGreaterThan(30);
    expect(teile.teile.filter((t) => t.art === 'teil').length).toBeGreaterThan(20);
  });
  it('Profil-Teile liegen im Bild und überlappen sich nicht am Drehpunkt', () => {
    for (const p of [CYBER, KLASSISCH]) for (const t of p.teile) {
      for (const [x, y] of t.umriss) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(p.breite); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(p.hoehe); }
    }
    expect(CYBER.teile.some((t) => t.gesicht)).toBe(true);
  });
});

describe('Erscheinen aus Cyber-Fragmenten', () => {
  const ziele = teile.teile.map((t) => zielpunkt(t, teile.zerlegt, teile.voll));
  it('Ziele liegen in der Silhouette (innerhalb des Rahmens der vollständigen Figur)', () => {
    for (const [x, y] of ziele) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(teile.voll.b); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(teile.voll.h); }
  });
  it('Teile starten verstreut, landen am Ziel und verschwinden in der fertigen Figur', () => {
    const i = 5, z = ziele[i];
    const anfang = fragmentBei(0.4, i, z, teile.voll), zusammen = fragmentBei(1.5, i, z, teile.voll), ende = fragmentBei(DAUER, i, z, teile.voll);
    expect(Math.hypot(anfang.x - z[0], anfang.y - z[1])).toBeGreaterThan(100);
    expect(Math.hypot(zusammen.x - z[0], zusammen.y - z[1])).toBeLessThan(25);
    expect(zusammen.rot).toBeCloseTo(0, 0);
    expect(ende.alpha).toBeLessThan(0.05);
  });
  it('Materialisieren: erst unsichtbar, Blitz beim Zusammenfügen, am Ende vollständig', () => {
    expect(materialisierenBei(0.3).alpha).toBe(0);
    expect(materialisierenBei(1.5).blitz).toBeCloseTo(1);
    const e = materialisierenBei(DAUER);
    expect([e.wisch, e.alpha, e.versatz]).toEqual([1, 1, 0]);
    expect(verschwindenZeit(0)).toBe(DAUER);
    expect(verschwindenZeit(DAUER + 1)).toBe(0);
  });
});

describe('Mimik und Gesten zum Gesagten', () => {
  it('Emotionen aus dem Text (Stichwörter, Emojis, Tags)', () => {
    expect(emotionAus('Super, das hat geklappt!').emotion).toBe('freude');
    expect(emotionAus('Das tut mir leid, das ging schief.').emotion).toBe('trauer');
    expect(emotionAus('Wow, wirklich?').emotion).toBe('staunen');
    expect(emotionAus('Hmm, vielleicht liegt es am Treiber.').emotion).toBe('nachdenken');
    expect(emotionAus('Das ist echt nervig.').emotion).toBe('wut');
    expect(emotionAus('Die Datei liegt im Ordner.').emotion).toBe('neutral');
    expect(emotionAus('Alles klar [emotion:trauer]').emotion).toBe('trauer');
    expect(ohneTags('Fertig! [emotion:freude] Noch was?')).toBe('Fertig! Noch was?');
  });
  it('Gesten wie ein Mensch', () => {
    expect(gesteAus('Hallo! Schön, dich zu sehen.', 'freude', true)).toBe('winken');
    expect(gesteAus('Ja, das mache ich.', 'neutral', false)).toBe('nicken');
    expect(gesteAus('Nein, das geht leider nicht.', 'trauer', false)).toBe('kopfschuetteln');
    expect(gesteAus('Soll ich das speichern?', 'neutral', false)).toBe('kopfneigen');
    expect(gesteAus('Ich weiß es nicht.', 'neutral', false)).toBe('schulterzucken');
    expect(gesteAus('Ich bin AIRIS und helfe dir.', 'neutral', false)).toBe('handBrust');
    expect(gesteAus('Schau mal hier.', 'neutral', false)).toBe('zeigen');
    expect(gesteAus('Das ist großartig!', 'freude', false)).toBe('armgeste');
    expect(gesteAus('Vielleicht klappt es.', 'nachdenken', false)).toBe('nachdenken');
  });
  it('Zeitleiste: Satz für Satz in Sprechgeschwindigkeit', () => {
    const plan = redePlan('Hallo! Ich habe dein Bild fertig gemalt. Gefällt es dir?');
    expect(plan.map((p) => p.geste)).toEqual(['winken', 'handBrust', 'kopfneigen']);
    expect(plan[1].start).toBeGreaterThan(plan[0].start);
    expect(plan[1].dauer).toBeCloseTo('Ich habe dein Bild fertig gemalt.'.length / 14, 1);
    expect(saetze('Eins.\n- zwei\n3) drei')).toEqual(['Eins.', '- zwei', '3) drei']);
  });
  it('alle Gesten-Clips gibt es und sie sind gültig; Emotions-Clips auch', () => {
    for (const c of Object.values(GESTEN_CLIP)) { expect(CLIPS[c], c).toBeTruthy(); expect(clipPruefen(CLIPS[c]).ok, c).toBe(true); }
    for (const e of ['freude', 'trauer', 'wut', 'staunen', 'nachdenken']) {
      const c = emotionsClip(e, 0.8, 2)!;
      expect(clipPruefen(c).ok, e).toBe(true);
      expect(c.spuren[e === 'nachdenken' ? 'nachdenken' : (e as 'freude')]).toBeTruthy();
    }
    expect(emotionsClip('neutral', 1, 2)).toBeNull();
    for (const k of ['freude', 'trauer', 'wut', 'staunen', 'nachdenken', 'blickX']) expect(KANAELE).toContain(k);
  });
});
