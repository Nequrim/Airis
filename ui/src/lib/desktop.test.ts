// 0.19 Paket 6: Desktop & Fenster – mehrere Monitore, eigenes Fenster, Vollbild-Rücksicht, Auflösungswechsel.
import { describe, expect, it } from 'vitest';
import { ausserhalb, bereichGeaendert, fensterAufMonitor, fensterUnterIhr, istEigenesFenster, istVollbild, perchWiederfinden, rueckzugSchritt, type FensterRect, type StapelFenster } from '../begleiter/desktopLogik';
import { landePosition, naechstesZiel } from '../begleiter/begleiterLogik';

// Zwei Monitore nebeneinander: links 1920×1080 (Taskleiste 48 px), rechts 2560×1440 ab x = 1920
const LINKS = { x: 0, y: 0, b: 1920, h: 1032 }, LINKS_VOLL = { x: 0, y: 0, b: 1920, h: 1080 };
const RECHTS = { x: 1920, y: 0, b: 2560, h: 1392 };

describe('Fenster auf ihrem Monitor', () => {
  it('Fenster auf dem anderen Monitor zählt nicht; über zwei Monitore nur der Teil auf ihrem', () => {
    expect(fensterAufMonitor([2200, 300, 3000, 900], LINKS)).toBeNull();
    expect(fensterAufMonitor([1500, 300, 2600, 900], LINKS)).toEqual([1500, 300, 1920, 900]);
    expect(fensterAufMonitor([1800, 300, 2600, 900], LINKS)).toBeNull();          // nur 120 px auf ihrem Monitor
    expect(fensterAufMonitor([1800, 300, 2600, 900], RECHTS)).toEqual([1920, 300, 2600, 900]);
    expect(fensterAufMonitor([100, -20, 900, 600], LINKS)).toBeNull();            // Oberkante über dem Bildschirm
    expect(fensterAufMonitor(null, LINKS)).toBeNull();
  });

  it('vorher: ein Fenster auf dem Nachbarmonitor schickte sie in die falsche Höhe – jetzt bleibt sie unten', () => {
    const figur = { x: 1500, y: 552, b: 300, h: 480 };
    const fremd: FensterRect = [2100, 700, 3000, 1300];                         // auf dem rechten Monitor
    const alt = naechstesZiel(figur, LINKS, fremd, false, 8, () => 0, true);
    expect(alt).toMatchObject({ art: 'hinauf', y: 228, x: 1620 });        // alter Fehler: links in der Luft, auf Höhe eines Fensters vom rechten Monitor
    const neu = naechstesZiel(figur, LINKS, fensterAufMonitor(fremd, LINKS), false, 8, () => 0, true);
    expect(neu).toMatchObject({ art: 'laufen', y: 552, sitzt: false });
  });

  it('ihr eigenes Fenster (angeklickt) ist kein Platz zum Draufsetzen', () => {
    const pos = { x: 800, y: 552 }, gr = { width: 300, height: 480 };
    expect(istEigenesFenster([800, 552, 1100, 1032], pos, gr)).toBe(true);
    expect(istEigenesFenster([802, 550, 1101, 1033], pos, gr)).toBe(true);
    expect(istEigenesFenster([700, 300, 1400, 900], pos, gr)).toBe(false);
    expect(istEigenesFenster(null, pos, gr)).toBe(false);
    // nach dem Ziehen: ohne Filter würde landePosition ihr eigenes Fenster prüfen; mit Filter landet sie sauber unten
    expect(landePosition({ x: 800, y: 100, b: 300, h: 480 }, null, LINKS, 8)).toEqual({ x: 800, y: 552, sitzt: false });
  });
});

describe('Vollbild, Auflösung, Monitor weg', () => {
  it('Vollbild = ganzer Monitor; maximiert (Taskleiste frei) oder normales Fenster nicht', () => {
    expect(istVollbild([0, 0, 1920, 1080], LINKS_VOLL)).toBe(true);
    expect(istVollbild([-1, -1, 1921, 1081], LINKS_VOLL)).toBe(true);
    expect(istVollbild([0, 0, 1920, 1032], LINKS_VOLL)).toBe(false);
    expect(istVollbild([1920, 0, 4480, 1440], LINKS_VOLL)).toBe(false);          // Vollbild auf dem anderen Monitor
    expect(istVollbild(null, LINKS_VOLL)).toBe(false);
  });

  it('Rückzug entprellt: erst nach 2 Messungen in Folge, kurzes Vollbild lässt sie nicht flackern', () => {
    let z = { aktiv: false, zaehler: 0 };
    z = rueckzugSchritt(z, true); expect(z.aktiv).toBe(false);
    z = rueckzugSchritt(z, false); expect(z).toEqual({ aktiv: false, zaehler: 0 });   // Alt-Tab: zurückgesetzt
    z = rueckzugSchritt(z, true); z = rueckzugSchritt(z, true); expect(z.aktiv).toBe(true);
    z = rueckzugSchritt(z, false); expect(z.aktiv).toBe(true);
    z = rueckzugSchritt(z, false); expect(z.aktiv).toBe(false);
  });

  it('Auflösung/Taskleiste geändert und Monitor abgesteckt werden erkannt', () => {
    expect(bereichGeaendert(LINKS, { ...LINKS, h: 1040 })).toBe(true);
    expect(bereichGeaendert(LINKS, { ...LINKS })).toBe(false);
    expect(bereichGeaendert(null, LINKS)).toBe(false);                           // erste Messung
    expect(ausserhalb({ x: 2500, y: 600 }, { width: 300, height: 480 }, LINKS)).toBe(true);   // stand auf dem abgesteckten rechten Monitor
    expect(ausserhalb({ x: 1500, y: 552 }, { width: 300, height: 480 }, LINKS)).toBe(false);
  });
});

describe('Auf dem Fenster unter ihr sitzen (Stapel-Reihenfolge)', () => {
  // oberstes zuerst: Editor vorn (rechts unten), dahinter Browser, ganz hinten ein maximiertes Fenster
  const EDITOR: StapelFenster = [900, 600, 1500, 1000, 0], BROWSER: StapelFenster = [200, 300, 1300, 1000, 0], VOLL: StapelFenster = [0, 0, 1920, 1032, 1];
  const stapel = [EDITOR, BROWSER, VOLL];

  it('nach dem Ziehen: das Fenster unter den Füßen, auch wenn es nicht das aktive ist', () => {
    expect(fensterUnterIhr(stapel, 500, 320, LINKS)).toEqual({ fenster: [200, 300, 1300, 1000], roh: [200, 300, 1300, 1000] });
    expect(fensterUnterIhr(stapel, 1200, 610, LINKS)?.fenster).toEqual([900, 600, 1500, 1000]);   // vorderes zuerst
  });
  it('nicht auf verdeckte Oberkanten, maximierte, zu ferne oder fremde Monitore', () => {
    expect(fensterUnterIhr([[100, 100, 1000, 900, 0], [300, 300, 800, 900, 0]], 500, 310, LINKS)).toBeNull();   // hinteres, Oberkante dort verdeckt
    expect(fensterUnterIhr([VOLL], 500, 10, LINKS)).toBeNull();
    expect(fensterUnterIhr(stapel, 500, 600, LINKS)).toBeNull();                                               // Füße 300 px unter der Kante
    expect(fensterUnterIhr([[2100, 300, 3000, 900, 0]], 2400, 310, LINKS)).toBeNull();
    // über zwei Monitore: nur ihr Teil, aber das rohe Rechteck bleibt fürs Wiederfinden
    expect(fensterUnterIhr([[1500, 300, 2600, 900, 0]], 1700, 310, LINKS)).toEqual({ fenster: [1500, 300, 1920, 900], roh: [1500, 300, 2600, 900] });
  });
  it('wiederfinden: unverändert, verschoben (mitfahren), weg, maximiert oder an ihrer Stelle verdeckt', () => {
    expect(perchWiederfinden(stapel, [200, 300, 1300, 1000], 500)).toEqual({ fenster: [200, 300, 1300, 1000], verschoben: false });
    expect(perchWiederfinden([[260, 340, 1360, 1040, 0]], [200, 300, 1300, 1000], 500)).toEqual({ fenster: [260, 340, 1360, 1040], verschoben: true });
    expect(perchWiederfinden([EDITOR], [200, 300, 1300, 1000], 500)).toBeNull();                               // geschlossen
    expect(perchWiederfinden([[200, 300, 1300, 1000, 1]], [200, 300, 1300, 1000], 500)).toBeNull();           // maximiert
    expect(perchWiederfinden([[300, 100, 900, 800, 0], [200, 300, 1300, 1000, 0]], [200, 300, 1300, 1000], 500)).toBeNull();   // ein anderes Fenster liegt jetzt darüber
    expect(perchWiederfinden([[300, 100, 900, 800, 0], [200, 300, 1300, 1000, 0]], [200, 300, 1300, 1000], 1100)).not.toBeNull();   // daneben frei
  });
});
