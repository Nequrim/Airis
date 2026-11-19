// Unterbrechen, während AIRIS spricht: Echo erkennen, Stopp-Wörter, neues Anliegen, Schwelle beim Sprechen.
import { beforeAll, describe, expect, it } from 'vitest';
import { echoAnteil, istUnterbrechung, Vad, VAD_BEIM_SPRECHEN } from './sprachsteuerungLogik';

const IHR = 'Klar, ich mach dir den Taschenrechner auf! Einen Moment noch.';

describe('istUnterbrechung', () => {
  it('ihr eigenes Echo (auch verstümmelt) wird ignoriert', () => {
    expect(istUnterbrechung('Klar, ich mach dir den Taschenrechner auf.', IHR).art).toBe('echo');
    expect(istUnterbrechung('mach dir den Taschenrechner', IHR).art).toBe('echo');
    // „Moment“ aus ihrem eigenen Satz ist KEIN Stopp
    expect(istUnterbrechung('Einen Moment noch.', IHR).art).toBe('echo');
    expect(echoAnteil('ganz andere Worte hier', IHR)).toBe(0);
  });
  it('Stopp-Wörter halten sie an', () => {
    for (const t of ['Stopp!', 'Warte mal.', 'Halt, halt.', 'Nein, stopp.', 'Hör auf bitte', 'Sei mal still.', 'Okay, schon gut.', 'Moment!'])
      expect(istUnterbrechung(t, 'Heute wird es sonnig mit bis zu zwanzig Grad.').art, t).toBe('stopp');
    expect(istUnterbrechung('Hey AIRIS, warte!', IHR)).toEqual({ art: 'stopp', text: 'warte!' });
  });
  it('„Hey AIRIS“ allein: anhalten und zuhören; mit Anliegen: das Neue tun', () => {
    expect(istUnterbrechung('Hey AIRIS?', IHR).art).toBe('weckwort');
    expect(istUnterbrechung('Hey AIRIS, öffne lieber Spotify.', IHR)).toEqual({ art: 'neu', befehl: 'öffne lieber Spotify.' });
  });
  it('eigenes Anliegen ohne Weckwort (≥ 3 Wörter, kein Echo) zählt', () => {
    expect(istUnterbrechung('Nein, ich meinte Spotify, nicht den Rechner.', IHR)).toMatchObject({ art: 'neu' });
    expect(istUnterbrechung('Wie spät ist es eigentlich?', IHR)).toMatchObject({ art: 'neu' });
  });
  it('Kurzes/Unklares und Whisper-Halluzinationen werden ignoriert', () => {
    for (const t of ['', 'Ähm.', 'Ja.', 'Untertitel der Amara.org-Community', 'Vielen Dank fürs Zuschauen!'])
      expect(istUnterbrechung(t, IHR).art, t).toBe('nichts');
  });
});

describe('Sprach-Erkennung beim Sprechen (höhere Schwelle)', () => {
  const block = 2048 / 48_000 * 1000;
  it('gleichmäßiges Rest-Echo löst nichts aus, deutliche Stimme schon', () => {
    const v = new Vad(VAD_BEIM_SPRECHEN);
    v.neuLernen();
    const ereignisse: string[] = [];
    // ihr Echo nach der Echo-Unterdrückung: leise, aber über der normalen Schwelle (0,012)
    for (let i = 0; i < 60; i++) ereignisse.push(v.schritt(0.02 + (i % 3) * 0.003, block));
    expect(ereignisse).not.toContain('start');
    // der Mensch spricht laut dazwischen
    for (let i = 0; i < 12; i++) ereignisse.push(v.schritt(0.12, block));
    for (let i = 0; i < 16; i++) ereignisse.push(v.schritt(0.02, block));
    expect(ereignisse).toContain('start');
    expect(ereignisse).toContain('ende');
  });
});

describe('unterbrechungVerarbeiten', () => {
  let m: typeof import('./sprachsteuerung');
  beforeAll(async () => {
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    m = await import('./sprachsteuerung');
  });
  const rueck = () => {
    const log: string[] = [];
    return { log, r: {
      befehl: (t: string) => log.push(`befehl:${t}`), meldung: () => {},
      ausfuehren: (t: string) => { log.push(`aus:${t}`); return true; },
      ohneWeckwort: (t: string) => { log.push(`ohne:${t}`); return true; },
      weckwort: () => log.push('weckwort'),
      unterbrochen: (u: { art: string }) => log.push(`unterbrochen:${u.art}`),
    } };
  };
  it('Echo: nichts passiert', () => {
    const { log, r } = rueck();
    expect(m.unterbrechungVerarbeiten('ich mach dir den Taschenrechner auf', IHR, r)).toBe('echo');
    expect(log).toEqual([]);
  });
  it('Stopp: erst Bescheid (Aktion verwerfen), dann Stopp-Weg wie bisher (Aufgabe anhalten)', () => {
    const { log, r } = rueck();
    expect(m.unterbrechungVerarbeiten('Stopp!', IHR, r)).toBe('stopp');
    expect(log).toEqual(['unterbrochen:stopp', 'ohne:Stopp!']);
  });
  it('Neues Anliegen geht als Befehl an die Figur', () => {
    const { log, r } = rueck();
    expect(m.unterbrechungVerarbeiten('Nein, öffne lieber Spotify.', IHR, r)).toBe('neu');
    expect(log).toEqual(['unterbrochen:neu', 'aus:Nein, öffne lieber Spotify.', 'befehl:Nein, öffne lieber Spotify.']);
  });
});
