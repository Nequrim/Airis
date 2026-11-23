// CAD für technische Teile – reine Logik (testbar). Das lokale Code-Modell schreibt OpenSCAD (laut P3D-Bench viel
// zuverlässiger als CadQuery), AIRIS rendert headless (Manifold-Backend), misst nach (druck3d_dienst.py) und lässt
// bei Abweichungen 1–2 Mal mit konkreten Zahlen korrigieren – geprüft wird gemessen, nicht nach Bild.
import type { DienstBericht } from './druck3dLogik.js';

/** Feste Version: OpenSCAD 2026.11-RC0 (7.11.2026, Manifold ist Standard-Backend). SHA-256 aus den GitHub-Release-Digests. */
export const OPENSCAD = {
  version: '2026.11-RC0',
  linux: { datei: 'OpenSCAD-2026.11-RC0-x86_64.AppImage', sha256: '78c2050aedcf52cca0186151cdcda1118a771491e3bec934b3172d0b03a9de96', mb: 84 },
  windows: { datei: 'OpenSCAD-2026.11-RC0-x86-64.zip', sha256: 'bc43fe44712bd063b7d8065fc6ca051daf7271f03379f25bdb0f5bbfeed56f63', mb: 71 },
} as const;
export const openscadUrl = (datei: string) => `https://github.com/openscad/openscad/releases/download/openscad-${OPENSCAD.version}/${datei}`;
export function openscadPaket(plattform: string): { datei: string; sha256: string; mb: number } | null {
  return plattform === 'win32' ? OPENSCAD.windows : plattform === 'linux' ? OPENSCAD.linux : null;
}

/** Kommandozeile (geprüft an src/openscad.cc des Tags): binäres STL, Manifold, Zusammenfassung als JSON. */
export function openscadArgumente(scad: string, stl: string, zusammenfassung?: string): string[] {
  return ['-o', stl, '--export-format', 'binstl', '--backend', 'Manifold', ...(zusammenfassung ? ['--summary', 'all', '--summary-file', zusammenfassung] : []), scad];
}

/** Fehler-/Warnzeilen aus der OpenSCAD-Ausgabe (für die Korrektur-Runde). */
export function openscadMeldungen(ausgabe: string): { fehler: string[]; warnungen: string[] } {
  const zeilen = ausgabe.split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
  return {
    fehler: zeilen.filter((z) => /^(ERROR|Parser error|syntax error)|: ERROR|Current top level object is empty|No top level geometry/i.test(z)).slice(0, 6),
    warnungen: zeilen.filter((z) => /^WARNING/i.test(z)).slice(0, 6),
  };
}

// ---------------------------------------------------------------- Maße aus dem Wunsch

export interface SollMasse {
  /** Außenmaße (mm), falls als A × B × C angegeben */
  box?: [number, number, number];
  /** einzelne Angaben: Höhe, Breite, Durchmesser … */
  einzeln: { art: 'hoehe' | 'breite' | 'laenge' | 'tiefe' | 'durchmesser' | 'wand' | 'mass'; mm: number }[];
}

const zahl = (s: string) => Number(s.replace(',', '.'));
const inMm = (x: number, einheit?: string) => (einheit && /^cm$/i.test(einheit) ? x * 10 : x);

/** Liest Maßangaben aus dem Wunsch („Box 80 x 40 x 25 mm, Wand 2 mm, Loch Ø 5“). */
export function masseAus(wunsch: string): SollMasse {
  const t = wunsch.replace(/×/g, 'x');
  const erg: SollMasse = { einzeln: [] };
  const box = /(\d+(?:[.,]\d+)?)\s*(mm|cm)?\s*x\s*(\d+(?:[.,]\d+)?)\s*(mm|cm)?\s*x\s*(\d+(?:[.,]\d+)?)\s*(mm|cm)?/i.exec(t);
  if (box) {
    const e = box[6] ?? box[4] ?? box[2] ?? 'mm';
    erg.box = [inMm(zahl(box[1]), e), inMm(zahl(box[3]), e), inMm(zahl(box[5]), e)];
  }
  const muster: [SollMasse['einzeln'][number]['art'], RegExp][] = [
    ['wand', /wand(?:st(?:ä|ae)rke)?\s*(?:von\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm)?/gi],
    ['durchmesser', /(?:durchmesser|ø|⌀|dm\.?)\s*(?:von\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm)?/gi],
    ['durchmesser', /(\d+(?:[.,]\d+)?)\s*(mm|cm)?\s*(?:durchmesser|ø)/gi],
    ['hoehe', /(\d+(?:[.,]\d+)?)\s*(mm|cm)\s*hoch|h(?:ö|oe)he\s*(?:von\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm)?/gi],
    ['breite', /(\d+(?:[.,]\d+)?)\s*(mm|cm)\s*breit|breite\s*(?:von\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm)?/gi],
    ['laenge', /(\d+(?:[.,]\d+)?)\s*(mm|cm)\s*lang|l(?:ä|ae)nge\s*(?:von\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm)?/gi],
    ['tiefe', /(\d+(?:[.,]\d+)?)\s*(mm|cm)\s*tief|tiefe\s*(?:von\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm)?/gi],
  ];
  for (const [art, re] of muster) {
    for (const m of t.matchAll(re)) {
      const wert = m[1] ?? m[3], einheit = m[2] ?? m[4];
      if (wert === undefined) continue;
      const mmw = inMm(zahl(wert), einheit);
      if (!erg.einzeln.some((x) => x.art === art && x.mm === mmw)) erg.einzeln.push({ art, mm: mmw });
    }
  }
  return erg;
}

/** Erwartete Außenmaße (für den Vergleich): Box, oder aus Höhe/Breite/Länge/Durchmesser zusammengesetzt. */
export function sollAussen(s: SollMasse): number[] {
  if (s.box) return [...s.box];
  const w = (a: string) => s.einzeln.find((x) => x.art === a)?.mm;
  const d = w('durchmesser');
  const l = [w('laenge') ?? (d && !w('breite') ? d : undefined), w('breite') ?? (d && !w('laenge') ? d : undefined), w('tiefe'), w('hoehe')].filter((x): x is number => x !== undefined);
  return l.slice(0, 3);
}

// ---------------------------------------------------------------- Vergleich Soll/Ist

/**
 * Vergleicht gewünschte Außenmaße mit den gemessenen (Achsen unabhängig von der Lage: sortiert zugeordnet).
 * Toleranz: max(0,3 mm, 1 %).
 */
export function masseVergleichen(soll: number[], ist: number[]): { ok: boolean; abweichungen: string[] } {
  if (!soll.length) return { ok: true, abweichungen: [] };
  const frei = [...ist];
  const abw: string[] = [];
  for (const s of [...soll].sort((a, b) => b - a)) {
    let bi = 0;
    for (let i = 1; i < frei.length; i++) if (Math.abs(frei[i] - s) < Math.abs(frei[bi] - s)) bi = i;
    const x = frei.splice(bi, 1)[0];
    const tol = Math.max(0.3, s * 0.01);
    if (x === undefined || Math.abs(x - s) > tol) abw.push(`Soll ${fmt(s)} mm, gemessen ${x === undefined ? '–' : `${fmt(x)} mm`}`);
  }
  return { ok: abw.length === 0, abweichungen: abw };
}
const fmt = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');

export interface CadPruefung { ok: boolean; gruende: string[] }

/** Messbericht + Soll → Mängel, die eine Korrektur-Runde auslösen. */
export function cadPruefen(b: DienstBericht, soll: SollMasse, minWandMm: number): CadPruefung {
  const gruende: string[] = [];
  if (!b.wasserdicht || !b.manifold) gruende.push('Der Körper ist nicht geschlossen/manifold (z. B. sich nur berührende Teile oder Flächen ohne Dicke).');
  if (b.teile > 1) gruende.push(`Es sind ${b.teile} getrennte Körper – alle Teile müssen sich überlappen (union) oder es soll genau ein Teil sein.`);
  const v = masseVergleichen(sollAussen(soll), b.masse_mm);
  if (!v.ok) gruende.push(`Außenmaße stimmen nicht (gemessen ${b.masse_mm.map(fmt).join(' × ')} mm): ${v.abweichungen.join('; ')}.`);
  const wand = soll.einzeln.find((x) => x.art === 'wand')?.mm;
  if (b.min_wand_mm !== undefined && (b.wand_p5_mm ?? b.min_wand_mm) < Math.min(minWandMm, wand ?? minWandMm) * 0.75 && (b.duenn_anteil ?? 0) > 0.02)
    gruende.push(`Wände zu dünn: dünnste ${fmt(b.min_wand_mm)} mm, ${Math.round((b.duenn_anteil ?? 0) * 100)} % der Oberfläche unter ${fmt(minWandMm)} mm (Minimum für den Druck).`);
  if (wand && b.wand_median_mm !== undefined && b.wand_median_mm < wand * 0.7) gruende.push(`Wandstärke soll ${fmt(wand)} mm sein, gemessen typisch ${fmt(b.wand_median_mm)} mm.`);
  if (b.volumen_mm3 <= 0) gruende.push('Volumen ist 0 – es entsteht kein Körper.');
  return { ok: gruende.length === 0, gruende };
}

// ---------------------------------------------------------------- Prompts

export const CAD_SYSTEM = `You are an expert OpenSCAD engineer writing parametric, 3D-printable parts.
Rules:
- Output ONLY one \`\`\`openscad code block, nothing else.
- Units are millimetres. The part sits on the bed: lowest point at z = 0, centred on x/y.
- Put every dimension as a named variable at the top (e.g. width = 80;), then build the geometry from them.
- Exactly ONE solid: overlapping parts joined with union(), holes made with difference() and cutters 0.01 mm longer than the material (no coincident faces).
- Use $fn = 64 for round shapes. No import(), include, use, surface() or external libraries.
- Minimum wall thickness for printing: WALL_MIN mm. Avoid overhangs steeper than 45° where possible (chamfers instead of horizontal ceilings).`;

/** Erste Anfrage: Wunsch + erkannte Maße als Pflicht-Vorgaben. */
export function cadPrompt(wunsch: string, soll: SollMasse, minWandMm: number): { system: string; nutzer: string } {
  const vorgaben: string[] = [];
  if (soll.box) vorgaben.push(`overall outer size exactly ${soll.box.join(' x ')} mm (X x Y x Z)`);
  for (const e of soll.einzeln) vorgaben.push(`${{ hoehe: 'height', breite: 'width', laenge: 'length', tiefe: 'depth', durchmesser: 'diameter', wand: 'wall thickness', mass: 'dimension' }[e.art]} ${e.mm} mm`);
  return {
    system: CAD_SYSTEM.replace('WALL_MIN', String(minWandMm)),
    nutzer: `Part request (German): ${wunsch}${vorgaben.length ? `\nHard requirements: ${vorgaben.join('; ')}.` : ''}\nWrite the OpenSCAD file.`,
  };
}

/** Korrektur-Runde mit konkreten Zahlen (Fehler von OpenSCAD oder Mess-Abweichungen). */
export function korrekturPrompt(code: string, probleme: string[], gemessen?: DienstBericht): string {
  const mess = gemessen ? `\nMeasured result: bounding box ${gemessen.masse_mm.map(fmt).join(' x ')} mm, volume ${Math.round(gemessen.volumen_mm3)} mm³, watertight ${gemessen.wasserdicht ? 'yes' : 'no'}, bodies ${gemessen.teile}${gemessen.min_wand_mm !== undefined ? `, thinnest wall ${fmt(gemessen.min_wand_mm)} mm` : ''}.` : '';
  return `Your OpenSCAD file has problems (German notes):\n${probleme.map((p) => `- ${p}`).join('\n')}${mess}\n\nCurrent file:\n\`\`\`openscad\n${code}\n\`\`\`\nFix exactly these problems, keep everything else. Output ONLY the corrected \`\`\`openscad block.`;
}

/** Code aus der Modell-Antwort holen (```openscad … ``` oder ``` … ```; sonst der ganze Text, ohne Denk-Blöcke). */
export function codeAus(antwort: string): string {
  const ohne = antwort.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const bloecke = [...ohne.matchAll(/```(?:openscad|scad)?[^\n]*\n([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const code = bloecke.sort((a, b) => b.length - a.length)[0] ?? ohne.trim();
  return code.replace(/\r\n/g, '\n').trim() + '\n';
}

/** Sicherheits- und Plausibilitätsprüfung vor dem Rendern: keine Dateizugriffe, überhaupt Geometrie. */
export function codePruefen(code: string): string | null {
  if (!code.trim()) return 'Leere Antwort – kein OpenSCAD-Code.';
  if (/\b(import|surface)\s*\(|^\s*(include|use)\s*</m.test(code)) return 'import()/include/use/surface() sind nicht erlaubt – alles im Code selbst modellieren.';
  if (!/\b(cube|cylinder|sphere|polyhedron|linear_extrude|rotate_extrude|hull|minkowski)\s*\(/.test(code)) return 'Der Code erzeugt keine 3D-Geometrie (kein cube/cylinder/sphere/polyhedron/extrude).';
  if (code.length > 60_000) return 'Code zu lang.';
  return null;
}

/** Dateiname aus dem Wunsch. */
export function cadName(wunsch: string): string {
  const s = wunsch.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').split('_').slice(0, 5).join('_');
  return s || 'teil';
}

export interface CadRunde { runde: number; ok: boolean; probleme: string[]; masse?: number[] }
export function cadErgebnisText(o: { scad: string; stl?: string; runden: CadRunde[]; ok: boolean; masse?: number[] }): string {
  const letzte = o.runden[o.runden.length - 1];
  const kopf = o.ok ? `✅ CAD-Teil erzeugt (${o.runden.length} ${o.runden.length === 1 ? 'Runde' : 'Runden'}), gemessen ${o.masse?.map(fmt).join(' × ') ?? '–'} mm.`
    : `⚠️ CAD-Teil nach ${o.runden.length} Runden noch nicht ganz richtig: ${letzte?.probleme.join(' ') ?? ''}`;
  return `${kopf}\nOpenSCAD-Quelle: ${o.scad}${o.stl ? `\nSTL: ${o.stl}` : ''}`;
}
