// Eingebaute Bewegungen der Figur (Keyframe-Clips) und der Verhaltensplaner – rein, testbar.
// Arme: positiv = seitlich nach außen/oben (90 = waagrecht). Versätze in Bildpixeln (Figur ist 309×725 px groß).
import type { Clip } from './rigLogik';
import type { Stimmung } from '../begleiterLogik';

const schwing = (dauer: number, schritte: number, a: number, b: number): [number, number][] =>
  Array.from({ length: schritte + 1 }, (_, i) => [(dauer * i) / schritte, i % 2 ? b : a]);

export const CLIPS: Record<string, Clip> = {
  winken: {
    name: 'winken', dauer: 2.4, beschreibung: 'rechte Pfote hoch und winken',
    spuren: {
      'armR.rot': [[0, 0], [0.35, 150], ...schwing(1.6, 6, 150, 125).map(([t, v]) => [t + 0.4, v] as [number, number]), [2.4, 0]],
      'kopf.rot': [[0, 0], [0.4, 7], [2.0, 7], [2.4, 0]],
      'mund': [[0, 0], [0.4, 0.35], [2.0, 0.35], [2.4, 0]],
    },
  },
  freuen: {
    name: 'freuen', dauer: 1.1, beschreibung: 'kleiner Freudensprung mit Armen hoch',
    spuren: {
      'figur.y': [[0, 0], [0.12, 4], [0.3, -20], [0.5, 0], [0.62, -9], [0.8, 0]],
      'armL.rot': [[0, 0], [0.25, 55], [0.75, 55], [1.1, 0]], 'armR.rot': [[0, 0], [0.25, 55], [0.75, 55], [1.1, 0]],
      'beinL.y': [[0, 0], [0.3, -6], [0.5, 0]], 'beinR.y': [[0, 0], [0.3, -6], [0.5, 0]],
      'mund': [[0, 0], [0.2, 0.6], [0.9, 0.6], [1.1, 0]],
    },
  },
  tanzen: {
    name: 'tanzen', dauer: 1.2, schleife: true, beschreibung: 'hin und her tanzen',
    spuren: {
      'koerper.rot': [[0, -7], [0.6, 7], [1.2, -7]], 'kopf.rot': [[0, 9], [0.6, -9], [1.2, 9]],
      'armL.rot': [[0, 70], [0.6, 20], [1.2, 70]], 'armR.rot': [[0, 20], [0.6, 70], [1.2, 20]],
      'figur.y': [[0, 0], [0.3, -8], [0.6, 0], [0.9, -8], [1.2, 0]], 'figur.x': [[0, -6], [0.6, 6], [1.2, -6]],
      'beinL.y': [[0, 0], [0.3, -9], [0.6, 0], [1.2, 0]], 'beinR.y': [[0, 0], [0.6, 0], [0.9, -9], [1.2, 0]],
    },
  },
  gaehnen: {
    name: 'gaehnen', dauer: 2.8, beschreibung: 'strecken und gähnen',
    spuren: {
      'armL.rot': [[0, 0], [0.8, 155], [1.9, 160], [2.6, 0]], 'armR.rot': [[0, 0], [0.8, 155], [1.9, 160], [2.6, 0]],
      'kopf.y': [[0, 0], [0.8, -5], [1.9, -5], [2.6, 0]], 'kopf.rot': [[0, 0], [1.0, -6], [2.0, 4], [2.6, 0]],
      'mund': [[0, 0], [0.6, 1], [1.7, 1], [2.1, 0]], 'augen': [[0, 0], [0.6, 0.85], [1.9, 0.85], [2.3, 0]],
      'koerper.sy': [[0, 0], [0.8, 0.03], [1.9, 0.03], [2.6, 0]], 'figur.y': [[0, 0], [0.8, -4], [1.9, -4], [2.6, 0]],
    },
  },
  umschauen: {
    name: 'umschauen', dauer: 3.2, beschreibung: 'neugierig nach links und rechts schauen',
    spuren: { 'kopf.rot': [[0, 0], [0.6, -14], [1.4, -14], [2.0, 13], [2.7, 13], [3.2, 0]], 'kopf.x': [[0, 0], [0.6, -5], [1.4, -5], [2.0, 5], [2.7, 5], [3.2, 0]] },
  },
  nachdenken: {
    name: 'nachdenken', dauer: 3, schleife: true, beschreibung: 'Kopf schief, wippt nachdenklich',
    spuren: { 'kopf.rot': [[0, 11], [1.5, 7], [3, 11]], 'armL.rot': [[0, 18], [1.5, 22], [3, 18]], 'augen': [[0, 0.25], [3, 0.25]], 'schwanz.rot': [[0, 6], [1.5, -6], [3, 6]] },
  },
  hoeren: {
    name: 'hoeren', dauer: 2, schleife: true, beschreibung: 'Kopf schief, hört aufmerksam zu',
    spuren: { 'kopf.rot': [[0, -10], [1, -12], [2, -10]], 'kopf.x': [[0, -3], [2, -3]] },
  },
  arbeiten: {
    name: 'arbeiten', dauer: 0.6, schleife: true, beschreibung: 'tippt eifrig',
    spuren: { 'armL.rot': [[0, -18], [0.15, -12], [0.3, -18], [0.6, -18]], 'armR.rot': [[0, -18], [0.3, -18], [0.45, -12], [0.6, -18]], 'kopf.y': [[0, 3], [0.6, 3]], 'kopf.rot': [[0, 2], [0.3, -2], [0.6, 2]] },
  },
  sprechen: {
    name: 'sprechen', dauer: 2.2, schleife: true, beschreibung: 'kleine Gesten beim Sprechen',
    spuren: { 'armR.rot': [[0, 8], [0.7, 26], [1.4, 12], [2.2, 8]], 'kopf.rot': [[0, -2], [1.1, 3], [2.2, -2]] },
  },
  erschrecken: {
    name: 'erschrecken', dauer: 1.0, beschreibung: 'zuckt zusammen',
    spuren: {
      'figur.y': [[0, 0], [0.1, -16], [0.35, 0]], 'armL.rot': [[0, 0], [0.1, 75], [0.7, 60], [1.0, 0]], 'armR.rot': [[0, 0], [0.1, 75], [0.7, 60], [1.0, 0]],
      'mund': [[0, 0], [0.1, 0.8], [0.6, 0.6], [1.0, 0]], 'schwanz.rot': [[0, 0], [0.1, 30], [1.0, 0]],
    },
  },
  zappeln: {
    name: 'zappeln', dauer: 0.5, schleife: true, beschreibung: 'zappelt beim Hochheben',
    spuren: { 'armL.rot': [[0, 40], [0.25, 80], [0.5, 40]], 'armR.rot': [[0, 80], [0.25, 40], [0.5, 80]], 'beinL.y': [[0, -10], [0.25, 0], [0.5, -10]], 'beinR.y': [[0, 0], [0.25, -10], [0.5, 0]], 'mund': [[0, 0.5], [0.5, 0.5]] },
  },
  fallen: {
    name: 'fallen', dauer: 0.4, schleife: true, beschreibung: 'Arme hoch im Fallen',
    spuren: { 'armL.rot': [[0, 120], [0.2, 135], [0.4, 120]], 'armR.rot': [[0, 120], [0.2, 135], [0.4, 120]], 'beinL.y': [[0, -6], [0.4, -6]], 'beinR.y': [[0, -4], [0.4, -4]], 'mund': [[0, 0.7], [0.4, 0.7]] },
  },
  laufen: {
    name: 'laufen', dauer: 0.56, schleife: true, beschreibung: 'trippelt zur Seite',
    spuren: {
      'beinL.y': [[0, 0], [0.14, -10], [0.28, 0], [0.56, 0]], 'beinR.y': [[0, 0], [0.28, 0], [0.42, -10], [0.56, 0]],
      'figur.y': [[0, 0], [0.14, -4], [0.28, 0], [0.42, -4], [0.56, 0]],
      'armL.rot': [[0, 12], [0.28, -6], [0.56, 12]], 'armR.rot': [[0, -6], [0.28, 12], [0.56, -6]], 'schwanz.rot': [[0, 10], [0.28, -10], [0.56, 10]],
    },
  },
  zeigen: {
    name: 'zeigen', dauer: 2.2, beschreibung: 'zeigt zur Seite',
    spuren: { 'armL.rot': [[0, 0], [0.4, 92], [1.8, 92], [2.2, 0]], 'kopf.rot': [[0, 0], [0.4, -10], [1.8, -10], [2.2, 0]], 'blickX': [[0, 0], [0.4, -0.8], [1.8, -0.8], [2.2, 0]] },
  },
  // ---- Gesten beim Sprechen (0.17) ----
  nicken: {
    name: 'nicken', dauer: 0.9, beschreibung: 'nickt zustimmend',
    spuren: { 'kopf.y': [[0, 0], [0.18, 5], [0.36, -1], [0.54, 4], [0.72, 0], [0.9, 0]], 'kopf.rot': [[0, 0], [0.18, 2], [0.54, 2], [0.9, 0]] },
  },
  kopfschuetteln: {
    name: 'kopfschuetteln', dauer: 1.0, beschreibung: 'schüttelt den Kopf',
    spuren: { 'kopf.rot': [[0, 0], [0.15, -9], [0.35, 9], [0.55, -8], [0.75, 6], [1.0, 0]], 'kopf.x': [[0, 0], [0.15, -3], [0.35, 3], [0.55, -3], [0.75, 2], [1.0, 0]], 'blickX': [[0, 0], [0.15, -0.6], [0.35, 0.6], [0.55, -0.5], [1.0, 0]] },
  },
  kopfneigen: {
    name: 'kopfneigen', dauer: 1.6, beschreibung: 'neigt fragend den Kopf',
    spuren: { 'kopf.rot': [[0, 0], [0.35, 12], [1.2, 12], [1.6, 0]], 'kopf.x': [[0, 0], [0.35, 3], [1.2, 3], [1.6, 0]], 'staunen': [[0, 0], [0.35, 0.35], [1.2, 0.35], [1.6, 0]] },
  },
  armgeste: {
    name: 'armgeste', dauer: 1.3, beschreibung: 'Geste mit dem Arm beim Betonen',
    spuren: { 'armL.rot': [[0, 0], [0.3, 55], [0.6, 40], [0.9, 50], [1.3, 0]], 'koerper.rot': [[0, 0], [0.3, -3], [0.9, -3], [1.3, 0]], 'kopf.rot': [[0, 0], [0.3, -4], [0.9, 2], [1.3, 0]] },
  },
  handBrust: {
    name: 'handBrust', dauer: 1.6, beschreibung: 'Pfote zur Brust („ich“)',
    spuren: { 'armL.rot': [[0, 0], [0.35, -32], [1.2, -32], [1.6, 0]], 'kopf.rot': [[0, 0], [0.35, -5], [1.2, -5], [1.6, 0]], 'kopf.y': [[0, 0], [0.35, 2], [1.2, 2], [1.6, 0]] },
  },
  schulterzucken: {
    name: 'schulterzucken', dauer: 1.4, beschreibung: 'zuckt mit den Schultern',
    spuren: { 'armL.rot': [[0, 0], [0.3, 35], [0.9, 35], [1.4, 0]], 'armR.rot': [[0, 0], [0.3, 35], [0.9, 35], [1.4, 0]], 'kopf.y': [[0, 0], [0.3, 4], [0.9, 4], [1.4, 0]], 'kopf.rot': [[0, 0], [0.3, 8], [0.9, 8], [1.4, 0]], 'koerper.sy': [[0, 0], [0.3, 0.02], [0.9, 0.02], [1.4, 0]] },
  },
  // ---- Tätigkeiten während einer Aufgabe (Dauer-Schleifen, 0.17.1-Nachtrag) ----
  tippen: {
    name: 'tippen', dauer: 0.5, schleife: true, beschreibung: 'tippt konzentriert, Kopf leicht gesenkt',
    spuren: {
      'armL.rot': [[0, -24], [0.12, -15], [0.25, -24], [0.37, -17], [0.5, -24]], 'armR.rot': [[0, -18], [0.25, -12], [0.5, -18]],
      'kopf.y': [[0, 4], [0.5, 4]], 'kopf.rot': [[0, 3], [0.25, 1], [0.5, 3]], 'blickX': [[0, -0.25], [0.5, -0.25]], 'nachdenken': [[0, 0.25], [0.5, 0.25]],
    },
  },
  lesen: {
    name: 'lesen', dauer: 3.0, schleife: true, beschreibung: 'liest aufmerksam, Pfote am Kinn, Blick wandert',
    spuren: {
      'armL.rot': [[0, -30], [1.5, -27], [3, -30]], 'kopf.rot': [[0, 8], [1.5, 6], [3, 8]], 'kopf.y': [[0, 4], [3, 4]],
      'blickX': [[0, -0.4], [1.4, 0.4], [1.6, -0.4], [3, 0.4]], 'augen': [[0, 0.2], [3, 0.2]], 'nachdenken': [[0, 0.5], [3, 0.5]],
    },
  },
  suchen: {
    name: 'suchen', dauer: 3.2, schleife: true, beschreibung: 'Pfote an der Stirn, späht suchend umher',
    spuren: {
      'armL.rot': [[0, 145], [3.2, 145]], 'kopf.rot': [[0, -10], [1.0, -10], [1.6, 10], [2.6, 10], [3.2, -10]],
      'kopf.x': [[0, -3], [1.0, -3], [1.6, 3], [2.6, 3], [3.2, -3]], 'blickX': [[0, -0.8], [1.0, -0.8], [1.6, 0.8], [2.6, 0.8], [3.2, -0.8]],
      'staunen': [[0, 0.2], [3.2, 0.2]], 'koerper.rot': [[0, -2], [1.6, 2], [3.2, -2]],
    },
  },
  ueberlegen: {
    name: 'ueberlegen', dauer: 2.0, beschreibung: 'überlegt kurz, Blick nach oben',
    spuren: { 'kopf.rot': [[0, 0], [0.4, 9], [1.6, 9], [2.0, 0]], 'kopf.y': [[0, 0], [0.4, -3], [1.6, -3], [2.0, 0]], 'blickX': [[0, 0], [0.4, 0.7], [1.6, 0.7], [2.0, 0]], 'nachdenken': [[0, 0], [0.4, 0.8], [1.6, 0.8], [2.0, 0]] },
  },
};

/** Clip-Name zu einer Sprech-Geste (siehe sprachGesten.ts). */
export const GESTEN_CLIP: Record<string, string> = {
  nicken: 'nicken', kopfschuetteln: 'kopfschuetteln', kopfneigen: 'kopfneigen', winken: 'winken', armgeste: 'armgeste',
  zeigen: 'zeigen', handBrust: 'handBrust', schulterzucken: 'schulterzucken', nachdenken: 'ueberlegen',
};

/** Mimik für einen Satz: Emotion weich ein, halten, aus – dazu passende Körperhaltung. */
export function emotionsClip(emotion: string, staerke: number, dauer: number): Clip | null {
  if (emotion === 'neutral' || staerke <= 0) return null;
  const d = Math.max(0.8, dauer), s = Math.min(1, staerke);
  const huelle = (wert: number): [number, number][] => [[0, 0], [0.25, wert], [d - 0.3, wert], [d, 0]];
  const spuren: Clip['spuren'] = {};
  if (emotion === 'freude') { spuren['freude'] = huelle(s); spuren['schwanz.rot'] = huelle(8 * s); spuren['kopf.rot'] = huelle(-3 * s); }
  if (emotion === 'trauer') { spuren['trauer'] = huelle(s); spuren['kopf.y'] = huelle(5 * s); spuren['kopf.rot'] = huelle(6 * s); }
  if (emotion === 'wut') { spuren['wut'] = huelle(s); spuren['koerper.rot'] = huelle(-2 * s); spuren['kopf.y'] = huelle(2 * s); }
  if (emotion === 'staunen') { spuren['staunen'] = huelle(s); spuren['kopf.y'] = huelle(-3 * s); spuren['mund'] = huelle(0.35 * s); }
  if (emotion === 'nachdenken') { spuren['nachdenken'] = huelle(0.8 * s); spuren['blickX'] = huelle(0.6 * s); }
  return { name: `emotion-${emotion}`, dauer: d, spuren };
}

/** Welche Bewegung gehört zu welcher Stimmung? (dauerhaft, solange die Stimmung gilt) */
export function clipFuerStimmung(s: Stimmung): string | null {
  switch (s) {
    case 'winkt': return 'winken';
    case 'tanzt': return 'tanzen';
    case 'freut': return 'freuen';
    case 'denkt': return 'nachdenken';
    case 'arbeitet': return 'arbeiten';
    case 'spricht': return 'sprechen';
    case 'wartet': return 'hoeren';
    case 'gezogen': return 'zappeln';
    case 'faellt': return 'fallen';
    default: return null; // ruhe, schlaeft, glitch: Grundbewegung bzw. Effekt im Zeichner
  }
}

// ---------- Verhaltensplaner: was macht sie von selbst? ----------

export interface VerhaltensLage {
  stimmung: Stimmung;
  /** Sekunden seit der letzten eigenen Bewegung */
  seitBewegung: number;
  /** Sekunden, die der Nutzer schon nichts gemacht hat (Maus/Eingaben in AIRIS) */
  nutzerWeg: number;
  /** Der Nutzer ist gerade nach längerer Abwesenheit zurückgekommen */
  nutzerZurueck: boolean;
  musik: boolean;
  /** Maus ist nah an der Figur */
  mausNah: boolean;
  stunde: number;
  eigeneClips: string[];
  /** Sekunden seit sie zuletzt selbst eine Bewegung erfunden hat */
  seitErfunden: number;
}

export type Entscheidung = { art: 'clip'; name: string } | { art: 'erfinden' } | null;

/**
 * Wählt das nächste eigene Verhalten. Nur in Ruhe (sonst bestimmt die Stimmung). `zufall` ∈ [0,1).
 * Reihenfolge: Nutzer begrüßen > Musik > Maus nah > ab und zu etwas tun (müde nachts) > selten selbst etwas erfinden.
 */
export function waehleVerhalten(l: VerhaltensLage, zufall: number): Entscheidung {
  if (l.stimmung !== 'ruhe') return null;
  if (l.nutzerZurueck) return { art: 'clip', name: 'winken' };
  if (l.musik && l.seitBewegung > 12 && zufall < 0.5) return { art: 'clip', name: 'tanzen' };
  if (l.mausNah && l.seitBewegung > 8 && zufall < 0.25) return { art: 'clip', name: zufall < 0.12 ? 'winken' : 'umschauen' };
  if (l.seitBewegung < 35) return null;
  // Langeweile: nach 10 Minuten ohne Nutzer, höchstens einmal pro Stunde, etwas Neues ausdenken
  if (l.nutzerWeg > 600 && l.seitErfunden > 3600 && zufall < 0.3) return { art: 'erfinden' };
  const nachts = l.stunde >= 22 || l.stunde < 6;
  const auswahl: [string, number][] = [
    ['umschauen', 3], ['gaehnen', nachts ? 4 : 1], ['zeigen', 0.6], ['freuen', 0.6], ['nachdenken', 0.8],
    ...l.eigeneClips.map((n) => [n, 2.5 / Math.max(1, l.eigeneClips.length)] as [string, number]),
  ];
  const summe = auswahl.reduce((s, [, g]) => s + g, 0);
  let x = zufall * summe;
  for (const [n, g] of auswahl) { if ((x -= g) < 0) return { art: 'clip', name: n }; }
  return { art: 'clip', name: 'umschauen' };
}
