import { beforeAll, describe, expect, it } from 'vitest';
import { alsWav, befehlAus, bestaetigtPerSprache, herunterrechnen, istNurWeckwort, rms, Vad, VAD_STANDARD } from './sprachsteuerungLogik';

describe('befehlAus', () => {
  it('erkennt AIRIS / Hey AIRIS / Hallo AIRIS', () => {
    expect(befehlAus('AIRIS, öffne Chrome.')).toBe('öffne Chrome.');
    expect(befehlAus('Hey AIRIS, wie spät ist es?')).toBe('wie spät ist es?');
    expect(befehlAus('hallo airis mach die Musik leiser')).toBe('mach die Musik leiser');
    expect(befehlAus('  „Hey, Airis!“ Starte Spotify')).toBe('Starte Spotify');
  });
  it('verzeiht typische Verhörer', () => {
    expect(befehlAus('Iris, öffne den Explorer')).toBe('öffne den Explorer');
    expect(befehlAus('Hey Iris – Lautstärke auf 30')).toBe('Lautstärke auf 30');
    expect(befehlAus('Ai-Ris, schreib eine Mail')).toBe('schreib eine Mail');
    expect(befehlAus('Eiris: wie wird das Wetter')).toBe('wie wird das Wetter');
  });
  it('ignoriert Text ohne Weckwort', () => {
    expect(befehlAus('Öffne Chrome')).toBeNull();
    expect(befehlAus('Ich habe Iris gestern gesehen')).toBeNull();
    expect(befehlAus('Airiswerk ist zu')).toBeNull();
    expect(befehlAus('')).toBeNull();
  });
  it('nur das Weckwort ist kein Befehl', () => {
    expect(befehlAus('Hey AIRIS?')).toBeNull();
    expect(istNurWeckwort('Hey AIRIS?')).toBe(true);
    expect(istNurWeckwort('AIRIS, öffne Chrome')).toBe(false);
    expect(istNurWeckwort('Hallo')).toBe(false);
  });
});

describe('bestaetigtPerSprache', () => {
  it('erkennt Bestätigungen', () => {
    for (const t of ['Ja, bestätigen.', 'bestätigen', 'Ja mach.', 'Ja, mach das!', 'Bestätige', 'ja bestaetigen', 'AIRIS, ja bestätigen', 'Ja, los.'])
      expect(bestaetigtPerSprache(t), t).toBe(true);
  });
  it('lehnt anderes ab', () => {
    for (const t of ['Nein', 'Ja', 'nicht bestätigen', 'Ja, aber mach erst was anderes', 'mach das', ''])
      expect(bestaetigtPerSprache(t), t).toBe(false);
  });
});

describe('Sprach-Erkennung über Lautstärke', () => {
  const blockMs = 50;
  const ruhig = () => { const v = new Vad(); for (let i = 0; i < 10; i++) v.schritt(0.003, blockMs); return v; };
  it('startet bei Sprache und endet nach ~0,8 s Stille', () => {
    const v = new Vad();
    for (let i = 0; i < 20; i++) expect(v.schritt(0.003, blockMs)).toBe('ruhe');
    expect(v.schritt(0.1, blockMs)).toBe('start');
    for (let i = 0; i < 10; i++) expect(v.schritt(0.1, blockMs)).toBe('spricht');
    const ereignisse: string[] = [];
    for (let i = 0; i < 20; i++) ereignisse.push(v.schritt(0.002, blockMs));
    expect(ereignisse.indexOf('ende')).toBe(Math.ceil(VAD_STANDARD.stilleMs / blockMs) - 1);
    expect(v.laeuft).toBe(false);
  });
  it('verwirft kurzes Knacken', () => {
    const v = ruhig();
    v.schritt(0.2, blockMs);
    let e = '';
    for (let i = 0; i < 30 && e !== 'verworfen' && e !== 'ende'; i++) e = v.schritt(0.001, blockMs);
    expect(e).toBe('verworfen');
  });
  it('endet spätestens nach 15 s', () => {
    const v = ruhig();
    v.schritt(0.2, blockMs);
    let e = '', n = 1;
    while (e !== 'ende' && n < 1000) { e = v.schritt(0.2, blockMs); n++; }
    expect(n * blockMs).toBe(VAD_STANDARD.maxMs);
  });
  it('hebt die Schwelle nach Dauergeräusch bis zur Höchstlänge an', () => {
    const v = ruhig();
    let e = '';
    for (let i = 0; i < 400 && e !== 'ende'; i++) e = v.schritt(0.05, blockMs);
    expect(e).toBe('ende');
    expect(v.schritt(0.05, blockMs)).toBe('ruhe');
  });
  it('passt die Schwelle an lautes Grundrauschen an', () => {
    const v = new Vad();
    for (let i = 0; i < 200; i++) v.schritt(0.02, blockMs);
    expect(v.schwelle).toBeGreaterThan(0.05);
    expect(v.schritt(0.03, blockMs)).toBe('ruhe');
  });
  it('rms', () => { expect(rms(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5); expect(rms(new Float32Array())).toBe(0); });
});

describe('WAV', () => {
  it('rechnet 48 kHz auf 16 kHz herunter', () => { expect(herunterrechnen(new Float32Array(4800), 48_000).length).toBe(1600); });
  it('schreibt einen gültigen Kopf', () => {
    const buf = alsWav(new Float32Array([0, 1, -1]), 16_000);
    const v = new DataView(buf);
    expect(String.fromCharCode(...new Uint8Array(buf, 0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...new Uint8Array(buf, 8, 4))).toBe('WAVE');
    expect(v.getUint32(24, true)).toBe(16_000);
    expect(v.getUint32(40, true)).toBe(6);
    expect(v.getInt16(46, true)).toBe(0x7fff);
    expect(v.getInt16(48, true)).toBe(-0x8000);
  });
});

describe('Ereignisse für Chat und Bestätigungs-Karte', () => {
  let m: typeof import('./sprachsteuerung');
  beforeAll(async () => {
    // Minimales „window“ für Node: Ereignisse reichen.
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    m = await import('./sprachsteuerung');
  });

  it('Sprachbefehl geht an den Empfänger, der seine Chat-Id einträgt', () => {
    const gesendet: string[] = [];
    const h = (e: Event) => { const d = (e as CustomEvent).detail; gesendet.push(d.text); d.chatId = 'c-1'; };
    window.addEventListener(m.SPRACHBEFEHL, h);
    const meldungen: [string, boolean][] = [];
    expect(m.verarbeite('Hey AIRIS, öffne Chrome', { befehl: (t, a) => meldungen.push([t, a]), meldung: () => {} })).toBe('befehl');
    window.removeEventListener(m.SPRACHBEFEHL, h);
    expect(gesendet).toEqual(['öffne Chrome']);
    expect(meldungen).toEqual([['öffne Chrome', true]]);
  });

  it('ohne Empfänger: nicht angenommen', () => {
    expect(m.befehlSenden('test')).toBeNull();
  });

  it('nach „Hey AIRIS“ allein zählt die nächste Äußerung', () => {
    const gesendet: string[] = [];
    const h = (e: Event) => { const d = (e as CustomEvent).detail; gesendet.push(d.text); d.chatId = 'c-1'; };
    window.addEventListener(m.SPRACHBEFEHL, h);
    expect(m.verarbeite('Hey AIRIS?', null)).toBe('weckwort');
    expect(m.verarbeite('Wie spät ist es?', null)).toBe('befehl');
    expect(m.verarbeite('Wie spät ist es?', null)).toBe('nichts');
    window.removeEventListener(m.SPRACHBEFEHL, h);
    expect(gesendet).toEqual(['Wie spät ist es?']);
  });

  it('„Ja, bestätigen“ trifft nur die neueste offene Karte', () => {
    expect(m.verarbeite('Ja, bestätigen', null)).toBe('nichts'); // keine Karte offen
    const geklickt: string[] = [];
    const a = { bestaetigen: () => geklickt.push('a') }, b = { bestaetigen: () => geklickt.push('b') };
    // Registrierung wie im Hook (ohne React)
    const offen = m.__offeneKartenFuerTests;
    offen.push(a, b);
    expect(m.offeneBestaetigungen()).toBe(2);
    expect(m.verarbeite('Ja, mach das.', null)).toBe('bestaetigt');
    expect(geklickt).toEqual(['b']);
    offen.length = 0;
  });
});
