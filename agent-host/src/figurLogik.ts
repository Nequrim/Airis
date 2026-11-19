// Figur der Desktop-Figur: Kanäle, Grenzen und Prüfung von Animations-Clips – rein und testbar.
// Gemeinsam genutzt von der Oberfläche (ui/src/begleiter/rig) und dem Backend (selbst erfundene Clips speichern).

export const KANAELE = [
  'figur.x', 'figur.y', 'koerper.rot', 'koerper.sy', 'kopf.rot', 'kopf.x', 'kopf.y',
  'armL.rot', 'armR.rot', 'beinL.y', 'beinR.y', 'beinL.rot', 'beinR.rot', 'schwanz.rot', 'mund', 'augen',
  // Mimik (0–1) und Blickrichtung (-1 links … 1 rechts)
  'freude', 'trauer', 'wut', 'staunen', 'nachdenken', 'blickX',
  // Ohren (0.18): positiv = angelegt (nach außen/hinten), negativ = aufgestellt (nach vorn/innen)
  'ohrL.rot', 'ohrR.rot',
] as const;
export type Kanal = (typeof KANAELE)[number];
export type Pose = Record<Kanal, number>;

/** Grenzen je Kanal – auch für selbst erfundene Clips (nichts reißt ab, nichts dreht sich durch). */
export const GRENZEN: Record<Kanal, [number, number]> = {
  'figur.x': [-40, 40], 'figur.y': [-60, 20], 'koerper.rot': [-12, 12], 'koerper.sy': [-0.06, 0.06],
  'kopf.rot': [-18, 18], 'kopf.x': [-10, 10], 'kopf.y': [-10, 12],
  // Arme (gespiegelt): 0 = hängt, positiv = seitlich nach außen/oben (90 = waagrecht, 170 = fast senkrecht), negativ = vor den Körper
  'armL.rot': [-35, 170], 'armR.rot': [-35, 170],
  'beinL.y': [-24, 4], 'beinR.y': [-24, 4], 'beinL.rot': [-20, 20], 'beinR.rot': [-20, 20],
  'schwanz.rot': [-35, 35], 'mund': [0, 1], 'augen': [0, 1],
  'freude': [0, 1], 'trauer': [0, 1], 'wut': [0, 1], 'staunen': [0, 1], 'nachdenken': [0, 1], 'blickX': [-1, 1],
  'ohrL.rot': [-15, 30], 'ohrR.rot': [-15, 30],
};

export const ruhePose = (): Pose => Object.fromEntries(KANAELE.map((k) => [k, 0])) as Pose;
const klemme = (k: Kanal, v: number) => Math.min(GRENZEN[k][1], Math.max(GRENZEN[k][0], v));

// ---------- Clips ----------

export type Spur = [zeit: number, wert: number][];
export interface Clip { name: string; dauer: number; schleife?: boolean; spuren: Partial<Record<Kanal, Spur>>; beschreibung?: string;
  /** Endet in einer Haltung statt in Ruhe: danach läuft diese Schleife weiter (z. B. hinsetzen → sitzen) */ uebergang?: string }

/** Weiche Übergänge zwischen Keyframes (smoothstep). */
export function wertBei(spur: Spur, t: number): number {
  if (!spur.length) return 0;
  if (t <= spur[0][0]) return spur[0][1];
  for (let i = 1; i < spur.length; i++) {
    const [t1, v1] = spur[i];
    if (t <= t1) {
      const [t0, v0] = spur[i - 1];
      const u = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
      return v0 + (v1 - v0) * u * u * (3 - 2 * u);
    }
  }
  return spur[spur.length - 1][1];
}

/** Clip prüfen (z. B. von der KI erfunden): Kanäle bekannt, Zeiten aufsteigend, Werte in den Grenzen (werden geklemmt). */
export function clipPruefen(roh: unknown): { ok: true; clip: Clip } | { ok: false; fehler: string } {
  const c = roh as Partial<Clip>;
  if (!c || typeof c !== 'object') return { ok: false, fehler: 'Kein Objekt' };
  const name = String(c.name ?? '').trim().toLowerCase().replace(/[^a-z0-9äöüß_-]+/g, '-').slice(0, 40);
  if (!name) return { ok: false, fehler: 'Name fehlt' };
  const dauer = Number(c.dauer);
  if (!(dauer >= 0.2 && dauer <= 20)) return { ok: false, fehler: 'dauer muss zwischen 0.2 und 20 Sekunden liegen' };
  if (!c.spuren || typeof c.spuren !== 'object') return { ok: false, fehler: 'spuren fehlen' };
  const spuren: Partial<Record<Kanal, Spur>> = {};
  for (const [k, s] of Object.entries(c.spuren)) {
    if (!(KANAELE as readonly string[]).includes(k)) return { ok: false, fehler: `Unbekannter Kanal: ${k} (erlaubt: ${KANAELE.join(', ')})` };
    if (!Array.isArray(s) || !s.length || s.length > 64) return { ok: false, fehler: `Spur ${k}: 1–64 Keyframes [zeit, wert]` };
    const spur: Spur = [];
    for (const p of s) {
      const [t, v] = Array.isArray(p) ? p.map(Number) : [NaN, NaN];
      if (!Number.isFinite(t) || !Number.isFinite(v) || t < 0 || t > dauer) return { ok: false, fehler: `Spur ${k}: Keyframe ${JSON.stringify(p)} ungültig (Zeit 0–${dauer})` };
      if (spur.length && t < spur[spur.length - 1][0]) return { ok: false, fehler: `Spur ${k}: Zeiten müssen aufsteigen` };
      spur.push([t, klemme(k as Kanal, v)]);
    }
    spuren[k as Kanal] = spur;
  }
  if (!Object.keys(spuren).length) return { ok: false, fehler: 'Mindestens eine Spur' };
  return { ok: true, clip: { name, dauer, schleife: !!c.schleife, spuren, ...(c.beschreibung ? { beschreibung: String(c.beschreibung).slice(0, 200) } : {}) } };
}

/** Anleitung für das Modell: Kanäle, Grenzen, Bedeutung, ein Beispiel. */
export function erfindePrompt(wunsch: string | undefined, vorhanden: string[]): string {
  return [
    'Du bist AIRIS und erfindest eine neue Bewegung für deine Desktop-Figur (Pixel-Wolfsmädchen, von vorne gesehen, 309×725 Pixel).',
    wunsch ? `Wunsch: ${wunsch}` : 'Dir ist langweilig – denk dir etwas Eigenes, Verspieltes aus (einen kleinen Tanz, eine Geste, eine Übung …).',
    `Schon vorhanden (nicht wiederholen): ${vorhanden.join(', ') || 'nichts'}.`,
    '',
    'Kanäle (Werte werden ADDIERT zur Ruhepose; Grenzen in Klammern):',
    ...KANAELE.map((k) => `- ${k} [${GRENZEN[k][0]} … ${GRENZEN[k][1]}]`),
    'Bedeutung: armL.rot/armR.rot = Arm seitlich heben in Grad (0 hängt, 90 waagrecht nach außen, 160 fast senkrecht hoch, negativ vor den Körper);',
    'kopf.rot = Kopf neigen (Grad); figur.y = ganze Figur hoch (negativ) / runter (Pixel); figur.x = zur Seite; beinL.y/beinR.y = Bein anheben (negativ);',
    'koerper.rot = Oberkörper neigen; koerper.sy = Brust strecken (+0.03); schwanz.rot = Schwanz; mund = 0 zu … 1 offen; augen = 0 offen … 1 zu;',
    'Mimik 0–1: freude (lächelnde Augen), trauer, wut, staunen (weite Augen), nachdenken; blickX = Blick nach links (-1) oder rechts (1).',
    'Jede Spur ist eine Liste [zeit_in_sekunden, wert], Zeiten aufsteigend von 0 bis dauer; am Ende sollte jeder Wert wieder 0 sein.',
    '',
    'Beispiel (winken): {"name":"winken","beschreibung":"rechte Pfote hoch und winken","dauer":2.4,"schleife":false,"spuren":{"armR.rot":[[0,0],[0.35,150],[0.7,125],[1,150],[1.3,125],[1.6,150],[2.4,0]],"kopf.rot":[[0,0],[0.4,7],[2,7],[2.4,0]]}}',
    '',
    'Antworte NUR mit dem JSON-Objekt (name kurz, deutsch, ohne Leerzeichen; dauer 1–6 s; 2–6 Spuren).',
  ].join('\n');
}
