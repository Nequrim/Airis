import { describe, expect, it } from 'vitest';
import { ergebnisPrompt, ergebnisRueckfall, figurAntwortAus, figurNachrichten, figurSystem, gesprochen, kommentarErlaubt, KOMMENTAR_ABSTAND_MS, programmAus, VERLAUF_MAX, zwischenKommentar } from '../../../agent-host/src/figurPersona';
import { kommentarAnlass, laufWeg, naechstesZiel, werkzeugAnimation, werkzeugText } from '../begleiter/begleiterLogik';
import { CLIPS } from '../begleiter/rig/clips';
import { clipPruefen } from '../begleiter/rig/rigLogik';

describe('Eigenes Modell „airis-figur“: Antwort auswerten', () => {
  it('liest Entscheidung, Gefühl und Geste', () => {
    const a = figurAntwortAus('{"sagen":"Klar, mach ich dir auf!","art":"handeln","ziel":"Taschenrechner öffnen","gefuehl":"freude","geste":"nicken"}', 'öffne den Rechner');
    expect(a).toEqual({ sagen: 'Klar, mach ich dir auf!', art: 'handeln', ziel: 'Taschenrechner öffnen', programm: 'Rechner', gefuehl: 'freude', geste: 'nicken' });
    expect(figurAntwortAus('{"sagen":"Klar!","art":"handeln","ziel":"Rechner öffnen","programm":"Rechner"}', 'x').programm).toBe('Rechner');
    // Programm nur beim Handeln
    expect(figurAntwortAus('{"sagen":"Hi","art":"reden","programm":"Rechner"}', 'x').programm).toBe('');
  });
  it('kaputtes oder fremdes JSON → sicherer Rückfall', () => {
    expect(figurAntwortAus('Hallo du!', 'hi')).toMatchObject({ sagen: 'Hallo du!', art: 'reden', gefuehl: 'neutral', geste: 'keine' });
    expect(figurAntwortAus('Antwort: {"sagen":"Okay","art":"zaubern","gefuehl":"wild"} danke', 'x')).toMatchObject({ sagen: 'Okay', art: 'reden', gefuehl: 'neutral' });
    // handeln ohne Ziel: die Äußerung selbst ist das Ziel; leeres „sagen“ bekommt einen Satz
    expect(figurAntwortAus('{"art":"handeln"}', 'installier VLC')).toMatchObject({ art: 'handeln', ziel: 'installier VLC', sagen: 'Okay, mach ich!' });
  });
  it('nur „öffne X“ → Programm direkt (mit deutschen Alltagswörtern), Mehrschritt-Aufträge nicht', () => {
    expect(programmAus('Öffne den Taschenrechner.')).toBe('Rechner');
    expect(programmAus('öffne mir bitte Spotify')).toBe('Spotify');
    expect(programmAus('mach mir den Browser auf')).toBe('https://www.google.de');
    expect(programmAus('starte die Einstellungen')).toBe('ms-settings:');
    expect(programmAus('Hey AIRIS, öffne YouTube!')).toBe('https://www.youtube.com');
    expect(programmAus('starte Google Chrome')).toBe('Google Chrome');
    for (const t of ['such mir ein Rezept und öffne es', 'installier VLC', 'mach Musik lauter', 'wie geht es dir?', 'schließ den Rechner']) expect(programmAus(t), t).toBe('');
    // auch wenn das Modell falsch entscheidet oder das Feld leer lässt
    expect(figurAntwortAus('{"sagen":"Moment.","art":"nachschlagen","ziel":"Rechner"}', 'Öffne den Taschenrechner.')).toMatchObject({ art: 'handeln', programm: 'Rechner' });
    expect(figurAntwortAus('{"sagen":"Klar!","art":"handeln","ziel":"Taschenrechner öffnen","programm":""}', 'öffne den Taschenrechner').programm).toBe('Rechner');
  });
  it('Verlauf behält ihre echte Entscheidung', () => {
    const n = figurNachrichten([{ nutzer: 'öffne Spotify', airis: 'Klar!', antwort: { art: 'handeln', ziel: 'Spotify öffnen', programm: 'Spotify', gefuehl: 'freude', geste: 'nicken' } }], 'danke');
    expect(JSON.parse(n[1].content)).toMatchObject({ art: 'handeln', programm: 'Spotify' });
  });
  it('gesprochen: kein Markdown, keine Emojis, keine Tags', () => {
    expect(gesprochen('**Klar!** 😊 Mach ich `sofort` [emotion:freude]')).toBe('Klar! Mach ich sofort');
  });
  it('Persona: Zeit im Prompt, Verlauf höchstens 6 Wechsel', () => {
    expect(figurSystem(new Date(2026, 10, 19, 16, 5))).toContain('Donnerstag, 19.11.2026, 16:05 Uhr');
    const verlauf = Array.from({ length: 9 }, (_, i) => ({ nutzer: `n${i}`, airis: `a${i}` }));
    const n = figurNachrichten(verlauf, 'jetzt');
    expect(n).toHaveLength(VERLAUF_MAX * 2 + 1);
    expect(n[0].content).toBe('n3');
    expect(n.at(-1)).toEqual({ role: 'user', content: 'jetzt' });
  });
  it('Ergebnis: ehrlicher Prompt und Rückfall', () => {
    expect(ergebnisPrompt('VLC installieren', 'gescheitert', 'winget fehlt')).toContain('NICHT geschafft');
    expect(ergebnisRueckfall('erledigt', 'Der Rechner ist offen. Details: …')).toMatchObject({ sagen: 'Der Rechner ist offen. Details: …', gefuehl: 'freude', geste: 'nicken' });
    expect(ergebnisRueckfall('gescheitert', '')).toMatchObject({ sagen: 'Das hat leider nicht geklappt.', geste: 'schulterzucken' });
  });
  it('Zwischenkommentare: Varianten, höchstens alle 8 s, nicht zweimal derselbe Anlass', () => {
    expect(zwischenKommentar('suchen', 0)).toMatch(/Netz/);
    expect(zwischenKommentar('unbekannt', 0.5)).toBeNull();
    expect(kommentarErlaubt(null, 'tippen', 0)).toBe(true);
    expect(kommentarErlaubt({ zeit: 0, anlass: 'tippen' }, 'lesen', KOMMENTAR_ABSTAND_MS - 1)).toBe(false);
    expect(kommentarErlaubt({ zeit: 0, anlass: 'tippen' }, 'lesen', KOMMENTAR_ABSTAND_MS)).toBe(true);
    expect(kommentarErlaubt({ zeit: 0, anlass: 'tippen' }, 'tippen', 60_000)).toBe(false);
  });
});

describe('Animationen je Werkzeug', () => {
  it('Werkzeuge der Aufgabe → passende Tätigkeit', () => {
    expect(werkzeugAnimation('PowerShell')).toBe('tippen');
    expect(werkzeugAnimation('Write')).toBe('tippen');
    expect(werkzeugAnimation('Read')).toBe('lesen');
    expect(werkzeugAnimation('mcp__airis__web_suche')).toBe('suchen');
    expect(werkzeugAnimation('WebFetch')).toBe('suchen');
    expect(werkzeugAnimation('mcp__airis__programm_installieren')).toBe('arbeiten');
    expect(werkzeugAnimation('mcp__airis__airis_pc')).toBe('zeigen');
    expect(werkzeugAnimation('etwasNeues')).toBeNull();
    expect(kommentarAnlass('mcp__airis__programm_installieren')).toBe('installieren');
    expect(werkzeugText('PowerShell')).toBe('Führe einen Befehl aus');
    expect(werkzeugText('mcp__airis__programm_installieren')).toBe('Installiere ein Programm');
  });
  it('neue Clips sind gültig und laufen in Schleife', () => {
    for (const n of ['tippen', 'lesen', 'suchen', 'laufen']) {
      expect(clipPruefen(CLIPS[n]).ok, n).toBe(true);
      expect(CLIPS[n].schleife, n).toBe(true);
    }
  });
});

describe('Frei laufen', () => {
  const arbeit = { x: 0, y: 0, b: 1920, h: 1040 };
  const figur = { x: 800, y: 1040 - 480, b: 300, h: 480 };
  const folge = (...werte: number[]) => { let i = 0; return () => werte[i++ % werte.length]; };
  it('unten: läuft ein Stück, bleibt im Bildschirm, dreht am Rand um', () => {
    const z = naechstesZiel(figur, arbeit, null, false, 8, folge(0.9, 0.9, 0.9));
    expect(z.art).toBe('laufen'); expect(z.y).toBe(560); expect(z.x).toBeGreaterThan(800);
    const rand = naechstesZiel({ ...figur, x: 1600 }, arbeit, null, false, 8, folge(0.9, 0.99, 0.9));
    expect(rand.x).toBeLessThan(1600); expect(rand.x).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 50; i++) {
      const r = naechstesZiel({ ...figur, x: (i * 97) % 1620 }, arbeit, null, false, 8, Math.random);
      expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x).toBeLessThanOrEqual(1920 - 300);
    }
  });
  it('bei der Arbeit: hinauf aufs aktive Fenster (Fuß auf der Oberkante)', () => {
    const z = naechstesZiel(figur, arbeit, [400, 600, 1400, 900], false, 8, folge(0.5), true);
    expect(z).toMatchObject({ art: 'hinauf', sitzt: true, y: 600 - (480 - 8) });
    // zu kleines Fenster oder zu weit oben: nicht hinauf
    expect(naechstesZiel(figur, arbeit, [400, 600, 500, 900], false, 8, folge(0.1), true).art).toBe('laufen');
    expect(naechstesZiel(figur, arbeit, [400, 100, 1400, 900], false, 8, folge(0.1), true).art).toBe('laufen');
  });
  it('auf dem Fenster: darauf laufen oder wieder hinunter', () => {
    expect(naechstesZiel({ ...figur, y: 128 }, arbeit, [400, 600, 1400, 900], true, 8, folge(0.1, 0.4, 0.5)).art).toBe('hinunter');
    expect(naechstesZiel({ ...figur, y: 128 }, arbeit, [400, 600, 1400, 900], true, 8, folge(0.9, 0.4, 0.5)).art).toBe('laufen');
  });
  it('Weg: sanft anfahren und abbremsen, Sprung im Bogen', () => {
    const w = laufWeg({ x: 0, y: 500 }, { x: 280, y: 500, art: 'laufen', sitzt: false }, 140);
    expect(w.at(-1)).toEqual({ x: 280, y: 500 });
    expect(w.length).toBeGreaterThan(100);                        // 2 s bei 16 ms
    expect(w[1].x - w[0].x).toBeLessThan(w[Math.floor(w.length / 2)].x - w[Math.floor(w.length / 2) - 1].x);
    const s = laufWeg({ x: 0, y: 500 }, { x: 200, y: 200, art: 'hinauf', sitzt: true });
    expect(Math.min(...s.map((p) => p.y))).toBeLessThan(200);      // Bogen über die Kante
    expect(s.at(-1)).toEqual({ x: 200, y: 200 });
    expect(laufWeg({ x: 5, y: 5 }, { x: 5, y: 5, art: 'laufen', sitzt: false })).toEqual([]);
  });
});
