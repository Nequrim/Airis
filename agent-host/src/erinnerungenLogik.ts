// Erinnerungen und Timer (Idee nach Capri: „remind me … / set a timer“) – reine Logik.

export interface Erinnerung { id: string; text: string; zeit: number; erstellt: number }

/**
 * Zeitpunkt aus den Angaben des Modells: minuten (Timer), uhrzeit „HH:MM“ (heute, sonst morgen) und optional
 * datum „YYYY-MM-DD“ oder „TT.MM.(JJJJ)“. null, wenn nichts Brauchbares oder in der Vergangenheit.
 */
export function erinnerungsZeit(a: { minuten?: unknown; uhrzeit?: unknown; datum?: unknown }, jetzt = Date.now()): number | null {
  const min = Number(a.minuten);
  if (Number.isFinite(min) && min > 0 && !a.uhrzeit && !a.datum) return jetzt + Math.round(min * 60_000);
  const u = /^(\d{1,2})[:.](\d{2})$/.exec(String(a.uhrzeit ?? '').trim());
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(a.datum ?? '').trim());
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/.exec(String(a.datum ?? '').trim());
  if (!u && !iso && !de) return null;
  const d = new Date(jetzt);
  if (iso) d.setFullYear(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  else if (de) d.setFullYear(de[3] ? Number(de[3]) : d.getFullYear(), Number(de[2]) - 1, Number(de[1]));
  if (u) { const h = Number(u[1]), m = Number(u[2]); if (h > 23 || m > 59) return null; d.setHours(h, m, 0, 0); }
  else d.setHours(9, 0, 0, 0);                                   // nur Datum: morgens um 9
  let t = d.getTime();
  if (t <= jetzt && u && !iso && !de) t += 24 * 3600_000;         // Uhrzeit schon vorbei → morgen
  return t > jetzt ? t : null;
}

/** „in 10 Minuten“, „heute um 09:00“, „am 05.12. um 09:00“ – für die Bestätigung im Chat. */
export function wannText(zeit: number, jetzt = Date.now()): string {
  const d = new Date(zeit), h = new Date(jetzt);
  const uhr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const min = Math.round((zeit - jetzt) / 60_000);
  if (min < 60) return `in ${min} Minute${min === 1 ? '' : 'n'} (${uhr})`;
  const morgen = new Date(jetzt + 24 * 3600_000);
  if (d.toDateString() === h.toDateString()) return `heute um ${uhr}`;
  if (d.toDateString() === morgen.toDateString()) return `morgen um ${uhr}`;
  return `am ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} um ${uhr}`;
}
