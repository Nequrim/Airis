// Anime-Studio – Drehbuch: Schema, Zeitplanung, Untertitel (reine Logik, testbar).
import { z } from 'zod';

const kurz = (max: number) => z.string().trim().min(1).max(max);

export const ZeileSchema = z.object({
  figur: kurz(40),                         // id der Figur
  ja: kurz(300),                           // japanischer Text (wird gesprochen)
  de: kurz(300),                           // deutsche Untertitel
  emotion: z.string().trim().max(40).default('neutral'),
});

export const EinstellungSchema = z.object({
  dauer: z.coerce.number().min(1).max(20).default(4),
  kamera: z.string().trim().max(60).default('medium shot'),
  handlung: kurz(600),                     // englische Bildbeschreibung (für Bild- und Video-KI)
  bewegung: z.string().trim().max(200).default(''),   // Kamera-/Figurenbewegung für die Video-KI
  figuren: z.array(kurz(40)).max(5).default([]),
  dialog: z.array(ZeileSchema).max(6).default([]),
  wichtig: z.boolean().default(false),     // Figurenauftritt/Höhepunkt → „Beste Qualität“
});

export const SzeneSchema = z.object({
  ort: kurz(40),
  musik: z.string().trim().max(80).default('calm'),
  einstellungen: z.array(EinstellungSchema).min(1).max(30),
});

export const FigurSchema = z.object({
  id: kurz(40).regex(/^[a-z0-9_-]+$/i, 'id nur aus Buchstaben, Zahlen, _ oder -'),
  name: kurz(60),
  aussehen: kurz(400),                     // englische Tags: Haar, Augen, Kleidung …
  charakter: z.string().trim().max(300).default(''),
  stimme: kurz(200),                       // englische Stimmbeschreibung für die Stimm-KI
});

export const OrtSchema = z.object({ id: kurz(40), name: kurz(60), beschreibung: kurz(400) });

export const DrehbuchSchema = z.object({
  titel: kurz(80),
  titelJa: z.string().trim().max(80).default(''),
  logline: kurz(400),
  stil: z.string().trim().max(120).default('anime'),
  figuren: z.array(FigurSchema).min(1).max(8),
  orte: z.array(OrtSchema).min(1).max(12),
  szenen: z.array(SzeneSchema).min(1).max(60),
});

export type Drehbuch = z.infer<typeof DrehbuchSchema>;
export type Einstellung = z.infer<typeof EinstellungSchema>;

export interface PruefErgebnis { ok: boolean; drehbuch?: Drehbuch; fehler: string[] }

/** Prüft ein Drehbuch inkl. Querverweisen (Figuren/Orte existieren). Fehlertexte gehen zur Reparatur zurück an die KI. */
export function pruefeDrehbuch(roh: unknown): PruefErgebnis {
  const r = DrehbuchSchema.safeParse(roh);
  if (!r.success) return { ok: false, fehler: r.error.issues.slice(0, 12).map((i) => `${i.path.join('.')}: ${i.message}`) };
  const d = r.data;
  const fehler: string[] = [];
  const figuren = new Set(d.figuren.map((f) => f.id));
  const orte = new Set(d.orte.map((o) => o.id));
  if (figuren.size !== d.figuren.length) fehler.push('figuren: doppelte id');
  d.szenen.forEach((s, si) => {
    if (!orte.has(s.ort)) fehler.push(`szenen.${si}.ort: unbekannter Ort „${s.ort}“ (erlaubt: ${[...orte].join(', ')})`);
    s.einstellungen.forEach((e, ei) => {
      for (const f of e.figuren) if (!figuren.has(f)) fehler.push(`szenen.${si}.einstellungen.${ei}.figuren: unbekannte Figur „${f}“`);
      for (const z of e.dialog) if (!figuren.has(z.figur)) fehler.push(`szenen.${si}.einstellungen.${ei}.dialog: unbekannter Sprecher „${z.figur}“`);
    });
  });
  return fehler.length ? { ok: false, fehler: fehler.slice(0, 12) } : { ok: true, drehbuch: d, fehler: [] };
}

// ---------------- Zeitplanung ----------------

/** Geschätzte Sprechdauer einer japanischen Zeile (≈ 7 Zeichen/s inkl. Kanji, plus kurze Atempause). */
export function sprechDauer(ja: string): number {
  const zeichen = [...ja.replace(/[\s「」『』（）()…・]/g, '')].length;
  const pausen = (ja.match(/[、。！？!?]/g) ?? []).length * 0.15;
  return +(zeichen / 7 + pausen + 0.3).toFixed(2);
}

/** Mindestdauer einer Einstellung: Dialog muss hineinpassen (+ Luft vorne/hinten). */
export function mindestDauer(e: Einstellung): number {
  const dialog = e.dialog.reduce((s, z) => s + sprechDauer(z.ja) + 0.25, 0);
  return Math.max(2, +(dialog + 0.6).toFixed(2));
}

/** Empfohlene Anzahl Einstellungen für eine Ziellänge (Anime: ~4,5 s pro Einstellung). */
export const empfohleneEinstellungen = (zielSek: number) => Math.max(3, Math.round(zielSek / 4.5));

export const alleEinstellungen = (d: Drehbuch) => d.szenen.flatMap((s, si) => s.einstellungen.map((e, ei) => ({ szene: si, nr: ei, e })));
export const gesamtDauer = (d: Drehbuch) => +alleEinstellungen(d).reduce((s, x) => s + x.e.dauer, 0).toFixed(2);

/**
 * Passt die Dauern so an, dass der Film genau `zielSek` lang wird – ohne eine Einstellung kürzer als ihren Dialog zu machen.
 * Dialog-Einstellungen bekommen mindestens ihre Sprechdauer, der Rest wird proportional verteilt (max. 12 s pro Einstellung).
 */
export function planeDauer(d: Drehbuch, zielSek: number): Drehbuch {
  const liste = alleEinstellungen(d);
  const min = liste.map((x) => mindestDauer(x.e));
  const summeMin = min.reduce((a, b) => a + b, 0);
  const wunsch = liste.map((x) => Math.max(x.e.dauer, 0.5));
  let dauern: number[];
  if (summeMin >= zielSek) dauern = min;                        // Dialog geht vor – Film wird etwas länger
  else {
    // Wasserfüllung: Überschuss proportional zum Wunsch verteilen, Obergrenze 12 s
    dauern = [...min];
    let rest = zielSek - summeMin;
    for (let runde = 0; runde < 20 && rest > 1e-6; runde++) {
      const offen = dauern.map((v, i) => (v < 12 ? i : -1)).filter((i) => i >= 0);
      if (!offen.length) break;
      const gewicht = offen.reduce((s, i) => s + wunsch[i], 0);
      let verteilt = 0;
      for (const i of offen) {
        const plus = Math.min(12 - dauern[i], (rest * wunsch[i]) / gewicht);
        dauern[i] += plus; verteilt += plus;
      }
      rest -= verteilt;
    }
  }
  let k = 0;
  const kopie = structuredClone(d);
  for (const s of kopie.szenen) for (const e of s.einstellungen) e.dauer = +dauern[k++].toFixed(2);
  return kopie;
}

// ---------------- Untertitel ----------------

export interface Untertitel { start: number; ende: number; text: string; figur: string; einstellung: number }

/**
 * Untertitel-Zeiten über den ganzen Film. `gemessen[i][j]` = echte Länge der TTS-Datei für Zeile j in Einstellung i
 * (sonst Schätzung). Zeilen folgen in der Einstellung mit 0,25 s Abstand ab 0,3 s.
 */
export function untertitel(d: Drehbuch, gemessen?: number[][], startOffset = 0): Untertitel[] {
  const namen = new Map(d.figuren.map((f) => [f.id, f.name]));
  const out: Untertitel[] = [];
  let t0 = startOffset;
  alleEinstellungen(d).forEach(({ e }, i) => {
    let t = t0 + 0.3;
    e.dialog.forEach((z, j) => {
      const laenge = gemessen?.[i]?.[j] ?? sprechDauer(z.ja);
      const ende = Math.min(t + laenge, t0 + e.dauer - 0.05);
      out.push({ start: +t.toFixed(3), ende: +Math.max(ende, t + 0.5).toFixed(3), text: z.de, figur: namen.get(z.figur) ?? z.figur, einstellung: i });
      t += laenge + 0.25;
    });
    t0 += e.dauer;
  });
  return out;
}
