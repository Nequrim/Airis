// Lippensynchron mit Mundformen (Visemes) – reine, testbare Logik.
// Qwen3-TTS liefert keine Phonem-Zeiten. Darum liest AIRIS die Mundform in Echtzeit aus dem Klang ihrer Stimme:
// die zwei stärksten Resonanzen (Formanten F1/F2) im Spektrum → nächster Vokal; Zischlaute (f, s, sch) → „F“.
// Der Text des Satzes gibt einen Hinweis (welche Vokale kommen überhaupt vor). Die Öffnung bleibt die Lautstärke.

export type Visem = 'ruhe' | 'A' | 'E' | 'I' | 'O' | 'U' | 'M' | 'F';
/** Form des Mundes: offen 0–1 (Anteil der Lautstärke-Öffnung), breite ~0,4–1,2, rund 0–1 (Lippen gespitzt) */
export interface MundForm { offen: number; breite: number; rund: number; zaehne: number }

export const FORMEN: Record<Visem, MundForm> = {
  ruhe: { offen: 0, breite: 0.85, rund: 0, zaehne: 0 },
  A: { offen: 1, breite: 0.9, rund: 0.15, zaehne: 0 },
  E: { offen: 0.6, breite: 1.1, rund: 0, zaehne: 0.4 },
  I: { offen: 0.35, breite: 1.2, rund: 0, zaehne: 0.6 },
  O: { offen: 0.75, breite: 0.6, rund: 0.85, zaehne: 0 },
  U: { offen: 0.4, breite: 0.45, rund: 1, zaehne: 0 },
  M: { offen: 0, breite: 0.8, rund: 0.1, zaehne: 0 },
  F: { offen: 0.18, breite: 0.95, rund: 0, zaehne: 1 },
};

/** Formanten-Vorlagen einer hellen Frauenstimme (Hz) */
const VORLAGEN: [Visem, number, number][] = [['A', 900, 1500], ['E', 520, 2300], ['I', 340, 2750], ['O', 540, 950], ['U', 370, 820]];
const VOKALE: Visem[] = ['A', 'E', 'I', 'O', 'U'];

/** Häufigkeit der Vokal-Mundformen im Text (Summe 1; leer → gleich verteilt). Umlaute: ä→E, ö→O/E, ü→U/I. */
export function textHinweis(text: string): Record<string, number> {
  const z: Record<string, number> = { A: 0, E: 0, I: 0, O: 0, U: 0 };
  const t = (text ?? '').toLowerCase().replace(/ie/g, 'i').replace(/ei|ai/g, 'a').replace(/au/g, 'a').replace(/eu|äu/g, 'o');
  for (const c of t) {
    if (c === 'a') z.A++; else if (c === 'e' || c === 'ä') z.E++; else if (c === 'i' || c === 'y') z.I++;
    else if (c === 'o') z.O++; else if (c === 'ö') { z.O += 0.5; z.E += 0.5; } else if (c === 'u') z.U++; else if (c === 'ü') { z.U += 0.5; z.I += 0.5; }
  }
  const summe = Object.values(z).reduce((a, b) => a + b, 0);
  for (const k of VOKALE) z[k] = summe ? z[k] / summe : 0.2;
  return z;
}

const bin = (hz: number, sr: number, n: number) => Math.max(0, Math.min(n - 1, Math.round((hz / (sr / 2)) * n)));

/** Hüllkurve: Leistung über ±`breiteHz` gemittelt – glättet die Obertöne der Grundfrequenz weg, die Formanten bleiben. */
export function huelle(lin: Float32Array, sr: number, breiteHz = 160): Float32Array {
  const n = lin.length, w = Math.max(1, Math.round((breiteHz / (sr / 2)) * n)), aus = new Float32Array(n);
  let summe = 0;
  for (let i = 0; i < Math.min(n, w); i++) summe += lin[i];
  for (let i = 0; i < n; i++) {
    if (i + w < n) summe += lin[i + w];
    if (i - w - 1 >= 0) summe -= lin[i - w - 1];
    aus[i] = summe / (Math.min(n - 1, i + w) - Math.max(0, i - w) + 1);
  }
  return aus;
}

/** Stärkste Resonanz zwischen `von` und `bis` Hz in der Hüllkurve. */
function spitze(h: Float32Array, sr: number, von: number, bis: number): { hz: number; kraft: number } {
  const n = h.length, a = bin(von, sr, n), b = bin(bis, sr, n);
  let best = a, kraft = -1;
  for (let i = a; i <= b; i++) if (h[i] > kraft) { kraft = h[i]; best = i; }
  return { hz: (best * (sr / 2)) / n, kraft: Math.max(0, kraft) };
}
function energie(lin: Float32Array, sr: number, von: number, bis: number) {
  const n = lin.length; let s = 0;
  for (let i = bin(von, sr, n); i <= bin(bis, sr, n); i++) s += lin[i];
  return s;
}

/**
 * Mundform aus einem Spektrum (dB je Bin wie AnalyserNode.getFloatFrequencyData, 0 … Nyquist).
 * `hinweis` = textHinweis(Satz) – gewichtet die Vokale, die im Satz vorkommen.
 */
export function visemAusSpektrum(db: Float32Array, sr: number, hinweis?: Record<string, number>): { visem: Visem; sicher: number } {
  const lin = new Float32Array(db.length);
  for (let i = 0; i < db.length; i++) lin[i] = Number.isFinite(db[i]) ? 10 ** (db[i] / 10) : 0;
  const stimme = energie(lin, sr, 200, 3200), zisch = energie(lin, sr, 4000, 9000);
  if (stimme + zisch < 1e-9) return { visem: 'ruhe', sicher: 1 };
  // Zischlaut (f, s, sch, z): oben mehr Energie als im Stimmbereich
  if (zisch > stimme * 0.9) return { visem: 'F', sicher: Math.min(1, zisch / (stimme + 1e-12) - 0.4) };
  // Vorbetonung (+6 dB/Oktave): Stimmen werden nach oben leiser – ohne Ausgleich ginge F2 unter (gemessen: zu viele „U“)
  const betont = lin.map((v, i) => v * ((i + 1) * (sr / 2) / lin.length / 1000) ** 2);
  // Summen (m, n): selbst vorbetont kaum etwas über 600 Hz (bei „i“ ist F2 dort kräftig)
  if (energie(betont, sr, 600, 3200) < energie(betont, sr, 80, 450) * 0.5) return { visem: 'M', sicher: 0.7 };
  const h = huelle(betont, sr);
  const f1 = spitze(h, sr, 300, 1100);
  const f2 = spitze(h, sr, Math.max(750, f1.hz + 300), 3200);
  let best: Visem = 'A', bestWert = -1, summe = 0;
  for (const [v, t1, t2] of VORLAGEN) {
    const d = Math.hypot((Math.log(f1.hz) - Math.log(t1)) * 1.4, Math.log(f2.hz) - Math.log(t2));
    const wert = Math.exp(-(d * d) / 0.08) * (hinweis ? 0.5 + hinweis[v] * 2.5 : 1);
    summe += wert;
    if (wert > bestWert) { bestWert = wert; best = v; }
  }
  return { visem: best, sicher: summe ? bestWert / summe : 0 };
}

/** Zwischen zwei Formen mischen (0 = a, 1 = b). */
export const mischeForm = (a: MundForm, b: MundForm, t: number): MundForm => ({
  offen: a.offen + (b.offen - a.offen) * t, breite: a.breite + (b.breite - a.breite) * t,
  rund: a.rund + (b.rund - a.rund) * t, zaehne: a.zaehne + (b.zaehne - a.zaehne) * t,
});

/** Weicher Übergang zur Ziel-Form (Zeitkonstante ≈ 60 ms) – keine springenden Lippen. */
export function formGlaetten(alt: MundForm, ziel: MundForm, dt: number, tau = 0.06): MundForm {
  return mischeForm(alt, ziel, 1 - Math.exp(-dt / tau));
}

/** Unsichere Erkennung zur neutralen Sprechform hin abschwächen (lieber ein „halbes A“ als ein falsches U). */
export function formAus(v: { visem: Visem; sicher: number }): MundForm {
  const neutral: MundForm = { offen: 0.8, breite: 0.9, rund: 0.2, zaehne: 0.1 };
  return v.visem === 'ruhe' || v.visem === 'M' || v.visem === 'F' ? FORMEN[v.visem] : mischeForm(neutral, FORMEN[v.visem], Math.min(1, 0.35 + v.sicher));
}
