// 0.19 Paket 4: Ereignis-Bus und Verhaltens-Engine der Figur.
import { describe, expect, it } from 'vitest';
import { DOPPELT_MS, erzeugeBus, VERLAUF_MAX, type Ereignis, type EreignisDaten, type EreignisTyp } from '../begleiter/verhalten/ereignisse';
import { altern, AUFGABE_VERWAIST_MS, entscheide, GESPRAECH_MAX_MS, GESTE_ABSTAND_MS, sollEinschlafen, startKontext, verarbeite, type Kontext } from '../begleiter/verhalten/verhaltenLogik';
import { CLIPS } from '../begleiter/rig/clips';

/** Kleiner Ablauf: Ereignisse zu festen Zeiten einspielen, Gesten sammeln. */
function ablauf(start = 1_000_000) {
  let k = startKontext(start), nr = 0;
  const gesten: string[] = [];
  return {
    ein<T extends EreignisTyp>(zeit: number, typ: T, daten?: EreignisDaten[T]) {
      const r = verarbeite(k, { typ, daten: daten ?? {}, zeit: start + zeit, nr: ++nr } as unknown as Ereignis);
      k = r.k; gesten.push(...r.gesten); return r.gesten;
    },
    ist: (zeit: number) => entscheide(k, start + zeit),
    altern: (zeit: number, dt = 0.25) => { k = altern(k, start + zeit, dt); },
    get k(): Kontext { return k; },
    gesten,
  };
}

describe('Ereignis-Bus', () => {
  it('nummeriert, stempelt die Zeit, verwirft Doppelte und hält den Verlauf begrenzt', () => {
    let t = 0;
    const bus = erzeugeBus(() => t);
    const gesehen: Ereignis[] = [];
    bus.abonniere((e) => gesehen.push(e));
    expect(bus.sende('TASK_STARTED', { id: 'a', art: 'aufgabe' })).toBe(true);
    t = 100; expect(bus.sende('TASK_STARTED', { id: 'a', art: 'aufgabe' })).toBe(false);   // doppelt
    expect(bus.sende('TASK_STARTED', { id: 'b', art: 'aufgabe' })).toBe(true);             // andere Daten
    t = 100 + DOPPELT_MS; expect(bus.sende('TASK_STARTED', { id: 'a', art: 'aufgabe' })).toBe(true);
    expect(gesehen.map((e) => [e.nr, e.zeit])).toEqual([[1, 0], [2, 100], [3, 350]]);
    expect(bus.verworfen()).toBe(1);
    // Streaming: je Typ nur alle 500 ms
    t = 1000; bus.sende('AI_RESPONSE_STREAMING'); t = 1300; expect(bus.sende('AI_RESPONSE_STREAMING')).toBe(false);
    for (let i = 0; i < VERLAUF_MAX + 20; i++) { t += 1000; bus.sende('USER_INTERACTED', { art: 'maus' }); }
    expect(bus.verlauf()).toHaveLength(VERLAUF_MAX);
  });
});

describe('Verhaltens-Engine', () => {
  it('„Hey AIRIS, öffne YouTube“: aufhorchen → zuhören → verstehen → antworten → zeigen → Erfolg', () => {
    const a = ablauf();
    a.ein(0, 'VOICE_WAKE_WORD_DETECTED');
    expect(a.ist(0).stimmung).toBe('freut');                              // natürliche Reaktion aufs Weckwort
    expect(a.gesten).toContain('ohrZucken');
    expect(a.ist(1500)).toEqual({ stimmung: 'ruhe', taetigkeit: 'hoeren' });   // schaut dich an, Ohren aufmerksam
    a.ein(1600, 'VOICE_INPUT_STARTED'); a.ein(3000, 'VOICE_INPUT_FINISHED');
    expect(a.ist(3000).stimmung).toBe('denkt');                           // versteht den Befehl
    a.ein(3100, 'AI_THINKING_STARTED', { quelle: 'sprache' });
    a.ein(4000, 'USER_INTENT_DETECTED', { art: 'oeffnen', ziel: 'YouTube' });
    a.ein(4000, 'AI_RESPONSE_STARTED', { stimme: true });
    expect(a.ist(4000).stimmung).toBe('spricht');
    a.ein(4200, 'AI_RESPONSE_FINISHED');                                  // Text fertig, Stimme spricht noch
    expect(a.ist(4300).stimmung).toBe('spricht');
    a.ein(6000, 'AI_RESPONSE_FINISHED', { stimme: true });
    a.ein(6000, 'TASK_STARTED', { id: 'o1', art: 'oeffnen', taetigkeit: 'zeigen' });
    expect(a.ist(6100)).toEqual({ stimmung: 'arbeitet', taetigkeit: 'zeigen' });
    a.ein(8000, 'TASK_COMPLETED', { id: 'o1' });                          // Ergebnis geprüft: wirklich offen
    expect(a.ist(8100).stimmung).toBe('freut');
    expect(a.gesten.at(-1)).toBe('nicken');
    expect(a.ist(11_000)).toEqual({ stimmung: 'ruhe', taetigkeit: null });
  });

  it('Fehlschlag: Schulterzucken, beim zweiten enttäuscht; Erfolg danach wird gefeiert', () => {
    const a = ablauf();
    a.ein(0, 'TASK_STARTED', { id: 'x', art: 'aufgabe' }); a.ein(1000, 'TASK_FAILED', { id: 'x' });
    expect(a.gesten.at(-1)).toBe('schulterzucken');
    a.ein(10_000, 'TASK_STARTED', { id: 'y', art: 'aufgabe' }); a.ein(11_000, 'TASK_FAILED', { id: 'y' });
    expect(a.gesten.at(-1)).toBe('enttaeuscht');
    expect(a.k.laune).toBeLessThan(0);
    a.ein(20_000, 'TASK_STARTED', { id: 'z', art: 'aufgabe' }); a.ein(21_000, 'TASK_COMPLETED', { id: 'z' });
    expect(a.gesten.at(-1)).toBe('begeistert');
    expect(a.k.fehlschlaege).toBe(0);
    // technischer Fehler: Glitch statt Schulterzucken
    a.ein(30_000, 'TASK_STARTED', { id: 'b', art: 'bild' }); a.ein(31_000, 'TASK_FAILED', { id: 'b', technisch: true });
    expect(a.ist(31_100).stimmung).toBe('glitch');
  });

  it('Aufgabe: Werkzeug bestimmt die Tätigkeit; gescheiterter Versuch → verwirrt, neu überlegen; Rückfrage → wartet', () => {
    const a = ablauf();
    a.ein(0, 'TASK_PROGRESS_UPDATED', { id: 'aufgabe', taetigkeit: 'tippen' });     // legt die Aufgabe an
    expect(a.ist(0)).toEqual({ stimmung: 'arbeitet', taetigkeit: 'tippen' });
    a.ein(2000, 'TASK_PROGRESS_UPDATED', { id: 'aufgabe', schwierig: true });
    expect(a.ist(2000)).toEqual({ stimmung: 'denkt', taetigkeit: 'ueberlegen' });
    expect(a.gesten).toEqual(['verwirrt']);
    a.ein(3000, 'TASK_PROGRESS_UPDATED', { id: 'aufgabe', schwierig: true });       // nicht nochmal verwirrt
    expect(a.gesten).toEqual(['verwirrt']);
    a.ein(5000, 'TASK_PROGRESS_UPDATED', { id: 'aufgabe', taetigkeit: 'lesen' });
    expect(a.ist(5000)).toEqual({ stimmung: 'arbeitet', taetigkeit: 'lesen' });
    a.ein(9000, 'TASK_WAITING_FOR_USER', { id: 'aufgabe', wartet: true });
    expect(a.ist(9000).stimmung).toBe('wartet');
    a.ein(12_000, 'TASK_WAITING_FOR_USER', { id: 'aufgabe', wartet: false });
    expect(a.ist(12_000).stimmung).toBe('arbeitet');
    a.ein(15_000, 'TASK_CANCELLED', { id: 'aufgabe' });
    expect(a.ist(15_000)).toEqual({ stimmung: 'ruhe', taetigkeit: null });
  });

  it('keine widersprüchlichen Zustände: Ziehen schlägt alles, Laufen behält die Stimmung, Stopp beendet Reden', () => {
    const a = ablauf();
    a.ein(0, 'TASK_STARTED', { id: 'a', art: 'aufgabe', taetigkeit: 'tippen' });
    a.ein(100, 'AI_RESPONSE_STREAMING');
    a.ein(200, 'AVATAR_POSITION_CHANGED', { art: 'gezogen' });
    expect(a.ist(200).stimmung).toBe('gezogen');
    a.ein(1000, 'AVATAR_POSITION_CHANGED', { art: 'faellt' });
    expect(a.ist(1000).stimmung).toBe('faellt');
    a.ein(1400, 'AVATAR_POSITION_CHANGED', { art: 'gelandet' });
    expect(a.ist(1500).stimmung).toBe('freut');                            // gelandet
    expect(a.ist(3000).stimmung).toBe('spricht');                          // dann wieder, was vorher war
    a.ein(3000, 'AVATAR_POSITION_CHANGED', { art: 'laeuft' });
    expect(a.ist(3000)).toEqual({ stimmung: 'spricht', taetigkeit: 'laufen' });
    a.ein(4000, 'AVATAR_POSITION_CHANGED', { art: 'steht' });
    a.ein(4000, 'USER_INTERRUPTED', { art: 'stopp' });
    expect(a.ist(4000)).toEqual({ stimmung: 'arbeitet', taetigkeit: 'tippen' });   // Reden aus, Aufgabe läuft weiter
  });

  it('keine Gesten-Flut: Sperre je Geste und Mindestabstand; keine Gesten beim Ziehen', () => {
    const a = ablauf();
    a.ein(0, 'TASK_WAITING_FOR_USER', { id: 'a', wartet: true });          // kopfneigen
    a.ein(300, 'USER_INTERRUPTED', { art: 'stopp' });                      // nicken – zu früh
    expect(a.gesten).toEqual(['kopfneigen']);
    a.ein(300 + GESTE_ABSTAND_MS, 'USER_INTERRUPTED', { art: 'stopp' });
    a.ein(3000, 'USER_INTERRUPTED', { art: 'neu' });                       // kopfneigen gesperrt (5 s)
    expect(a.gesten).toEqual(['kopfneigen', 'nicken']);
    a.ein(9000, 'AVATAR_POSITION_CHANGED', { art: 'gezogen' });
    a.ein(9500, 'TASK_FAILED', { id: 'a' });
    expect(a.gesten).toEqual(['kopfneigen', 'nicken']);
  });

  it('Schlafen: erst nach langer Ruhe, nie bei Arbeit/Gespräch; Weckwort, Streicheln und Ziehen wecken', () => {
    const a = ablauf();
    const lang = 10 * 60_000;
    expect(sollEinschlafen(a.k, 1_000_000 + lang, 60_000)).toBe(true);
    a.ein(0, 'TASK_STARTED', { id: 'a', art: 'agent' });
    expect(sollEinschlafen(a.k, 1_000_000 + lang, 60_000)).toBe(false);
    a.ein(1000, 'AVATAR_SLEEP');
    expect(a.k.schlaeft).toBe(false);                                      // nicht während der Arbeit
    a.ein(2000, 'TASK_COMPLETED', { id: 'a', leise: true });
    a.ein(70_000, 'AVATAR_SLEEP');
    expect(a.ist(70_000).stimmung).toBe('schlaeft');
    a.ein(80_000, 'USER_INTERACTED', { art: 'maus' });                     // Maus: still aufwachen
    expect(a.ist(80_000).stimmung).toBe('ruhe');
    expect(a.gesten.at(-1)).toBe('aufwachen');
    a.ein(200_000, 'AVATAR_SLEEP');
    a.ein(210_000, 'USER_INTERACTED', { art: 'streicheln' });
    expect(a.ist(210_000).stimmung).toBe('freut');
  });

  it('Sicherheitsnetz: hängendes Zuhören/Denken fällt zurück, Laune klingt ab', () => {
    const a = ablauf();
    a.ein(0, 'VOICE_WAKE_WORD_DETECTED');
    a.altern(GESPRAECH_MAX_MS.hoert + 10);
    expect(a.ist(GESPRAECH_MAX_MS.hoert + 10)).toEqual({ stimmung: 'ruhe', taetigkeit: null });
    a.ein(20_000, 'TASK_STARTED', { id: 'a', art: 'aufgabe' }); a.ein(21_000, 'TASK_COMPLETED', { id: 'a' });
    const vorher = a.k.laune;
    a.altern(25_000, 120);
    expect(a.k.laune).toBeCloseTo(vorher / 2, 3);
    // „nimmt“ ohne Weckwort (Geräusch im Raum) ändert nichts
    const b = ablauf();
    b.ein(0, 'VOICE_INPUT_STARTED'); b.ein(500, 'VOICE_INPUT_FINISHED');
    expect(b.ist(600)).toEqual({ stimmung: 'ruhe', taetigkeit: null });
    // Code-Agent meldet nie „fertig“ (Verbindung weg): nach 15 min ohne Meldung verwaist → sie arbeitet nicht ewig
    const c = ablauf();
    c.ein(0, 'TASK_PROGRESS_UPDATED', { id: 'agent', art: 'agent' });
    c.altern(AUFGABE_VERWAIST_MS - 1000);
    expect(c.ist(AUFGABE_VERWAIST_MS - 1000).stimmung).toBe('arbeitet');
    c.ein(AUFGABE_VERWAIST_MS - 500, 'TASK_PROGRESS_UPDATED', { id: 'agent' });   // neue Meldung hält sie am Leben
    c.altern(AUFGABE_VERWAIST_MS + 1000);
    expect(c.ist(AUFGABE_VERWAIST_MS + 1000).stimmung).toBe('arbeitet');
    c.altern(2 * AUFGABE_VERWAIST_MS);
    expect(c.ist(2 * AUFGABE_VERWAIST_MS).stimmung).toBe('ruhe');
  });

  it('jede Geste und Tätigkeit der Engine gibt es als Clip', () => {
    const namen = ['ohrZucken', 'verwirrt', 'kopfneigen', 'nicken', 'zufrieden', 'begeistert', 'schulterzucken', 'enttaeuscht', 'aufwachen', 'hoeren', 'ueberlegen', 'suchen', 'zeigen', 'laufen', 'tippen', 'lesen'];
    expect(namen.filter((n) => !CLIPS[n])).toEqual([]);
  });
});
