// GPU-Planer (Logik in gpuPlanerLogik.ts): führt Teilaufgaben gleichzeitig auf allen freien Grafikkarten aus – je Karte eine,
// die nächste startet, sobald eine Karte frei wird. Freier Arbeitsspeicher begrenzt die Zahl gleichzeitiger Aufgaben.
import { EventEmitter } from 'node:events';
import { freemem } from 'node:os';
import { verteile, type PlanKarte, type Teilaufgabe } from './gpuPlanerLogik.js';

export const planerEvents = new EventEmitter();
/** Laufende Teilaufgaben je Karte (für die GPU-Verbund-Anzeige). */
export const belegung = new Map<number, string>();

async function karten(): Promise<PlanKarte[]> {
  const { gpuStatus } = await import('./system.js');
  const { gpus } = await gpuStatus();
  return gpus.filter((g) => g.totalMiB).map((g) => ({ index: g.index, freiMiB: (g.totalMiB ?? 0) - (g.usedMiB ?? 0), belegt: belegung.has(g.index) }));
}

/**
 * Teilaufgaben ausführen. `start(karte)` startet eine Aufgabe auf der Karte und liefert ihr Ergebnis.
 * Fehlgeschlagene Aufgaben werden einmal auf einer anderen Karte wiederholt. Ergebnis je Aufgabe: Wert oder Fehler.
 */
export async function fuehreVerteiltAus<T>(aufgaben: (Teilaufgabe & { start: (karte: number) => Promise<T> })[]): Promise<Map<string, { ok: true; wert: T; karte: number } | { ok: false; fehler: string }>> {
  const ergebnis = new Map<string, { ok: true; wert: T; karte: number } | { ok: false; fehler: string }>();
  const wartend = [...aufgaben];
  const versuche = new Map<string, number>();
  const laufend = new Set<Promise<void>>();
  while (wartend.length || laufend.size) {
    if (wartend.length) {
      const zuteilung = verteile(wartend, await karten(), Math.round(freemem() / 2 ** 20));
      // nichts passt und nichts läuft → trotzdem eine starten (lieber langsam als gar nicht)
      if (!zuteilung.length && !laufend.size) zuteilung.push({ aufgabe: wartend[0].id, karte: (await karten())[0]?.index ?? 0 });
      for (const z of zuteilung) {
        const a = wartend.splice(wartend.findIndex((x) => x.id === z.aufgabe), 1)[0];
        belegung.set(z.karte, a.id); planerEvents.emit('belegung');
        const p: Promise<void> = a.start(z.karte)
          .then((wert) => { ergebnis.set(a.id, { ok: true, wert, karte: z.karte }); })
          .catch((e) => {
            const n = (versuche.get(a.id) ?? 0) + 1; versuche.set(a.id, n);
            if (n < 2) wartend.push(a); else ergebnis.set(a.id, { ok: false, fehler: String((e as Error).message) });
          })
          .finally(() => { belegung.delete(z.karte); planerEvents.emit('belegung'); laufend.delete(p); });
        laufend.add(p);
      }
    }
    if (laufend.size) await Promise.race(laufend);
    else if (wartend.length) await new Promise((r) => setTimeout(r, 3000));
  }
  return ergebnis;
}
