// GPU-Planer (Teilaufgaben auf alle Karten) und Varianten-Runden (nachbessern, Auswahl, Vorlieben).
import { describe, expect, it } from 'vitest';
import { BEDARF, parallelMoeglich, verteile, variantenZahl } from '../../../agent-host/src/gpuPlanerLogik';
import { lerneVorliebe, nachbesserung, naechsteRunde, naechsterSchritt, sortiert, vorliebenText } from '../../../agent-host/src/variantenLogik';

const karten = (n: number, frei = 8000): { index: number; freiMiB: number; belegt?: boolean }[] => Array.from({ length: n }, (_, i) => ({ index: i, freiMiB: frei }));
const auf = (id: string, art: '3d' | 'bild' = '3d') => ({ id, art, ...BEDARF[art] });

describe('GPU-Planer', () => {
  it('verteilt Teilaufgaben auf alle freien Karten, je Karte eine', () => {
    const z = verteile([auf('a'), auf('b'), auf('c'), auf('d')], karten(3), 16000);
    expect(z.map((x) => x.karte).sort()).toEqual([0, 1, 2]);
    expect(z).toHaveLength(3);
  });
  it('8 GB RAM begrenzt: nur so viele, wie in den Arbeitsspeicher passen', () => {
    expect(verteile([auf('a'), auf('b'), auf('c')], karten(3), 4000)).toHaveLength(2);
    expect(parallelMoeglich(BEDARF['3d'], karten(3), 4000)).toBe(2);
  });
  it('belegte Karten (z. B. Sprachmodell) bleiben frei; 5 Karten → mehr parallel', () => {
    const k = karten(3); k[0].belegt = true;
    expect(verteile([auf('a'), auf('b'), auf('c')], k, 16000).map((x) => x.karte).sort()).toEqual([1, 2]);
    expect(parallelMoeglich(BEDARF['3d'], karten(5), 24000)).toBe(5);
    // Pop-PC neu: 6× RX 580, 32 GB RAM (~28 GB frei) → alle 6 Karten gleichzeitig
    expect(parallelMoeglich(BEDARF['3d'], karten(6), 28000)).toBe(6);
    // derselbe PC mit nur 8 GB RAM (~5 GB frei) → RAM begrenzt (trellis.cpp 512 braucht ≈ 1 GB RAM je Lauf)
    expect(parallelMoeglich(BEDARF['3d'], karten(6), 5000)).toBe(3);
  });
  it('zu wenig Grafikspeicher → wartet; Varianten 2–8', () => {
    expect(verteile([auf('a')], karten(2, 3000), 16000)).toEqual([]);
    expect(variantenZahl(1)).toBe(2);
    expect(variantenZahl(6)).toBe(6);  // 6 Karten → 6 Varianten gleichzeitig
    expect(variantenZahl(12)).toBe(8);
  });
});

describe('Varianten-Runden', () => {
  const v = (id: string, note: number, unterschied = 'x') => ({ id, datei: `${id}.glb`, note, unterschied, seed: 1, eingangsbild: 'e.png' });
  it('schlecht → automatisch nochmal (höchstens 2×), dann Auswahl; gewählt → fertig', () => {
    expect(naechsterSchritt([{ nr: 1, automatisch: true, varianten: [v('a', 4)] }])).toBe('nochmal');
    expect(naechsterSchritt([{ nr: 1, automatisch: true, varianten: [v('a', 4)] }, { nr: 2, automatisch: true, varianten: [v('b', 5)] }])).toBe('auswahl');
    expect(naechsterSchritt([{ nr: 1, automatisch: true, varianten: [v('a', 8)] }])).toBe('auswahl');
    expect(naechsterSchritt([{ nr: 1, automatisch: false, varianten: [v('a', 8)], wahl: 'a' }])).toBe('fertig');
  });
  it('nächste Runde behält Eingangsbild und Seed der Wahl, Wunsch wird Änderung', () => {
    const p = naechsteRunde(v('a', 8), 'Griff länger', 3, 100);
    expect(p).toHaveLength(3);
    expect(p[0]).toEqual({ eingangsbild: 'e.png', aenderung: 'Griff länger', seeds: [1] });
    expect(p[1].seeds[0]).not.toBe(1);
  });
  it('Nachbesserung aus Jury-Befunden, Sortierung, Vorlieben', () => {
    expect(nachbesserung(['Hand fehlt', '', 'Textur verschwommen'])).toBe('Verbessere: Hand fehlt; Textur verschwommen');
    expect(sortiert([v('a', 5), v('b', 9)])[0].id).toBe('b');
    const l = lerneVorliebe({ stil: {}, zuletzt: 0 }, v('a', 8, 'detailreich lowpoly'), [v('b', 5, 'glatt')], 'mehr Details');
    expect(vorliebenText(l)).toMatch(/detailreich/);
  });
});
