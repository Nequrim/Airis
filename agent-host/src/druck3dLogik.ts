// 3D-Druck vorbereiten – reine Logik (testbar, ohne Node-Abhängigkeiten; auch von der UI genutzt).
// Geometrie rechnet druck3d_dienst.py (trimesh + manifold3d), hier: Einheiten, Material-Regeln, Bewertung auf Deutsch,
// OrcaSlicer (feste Version mit SHA-256, Profile aus dem Quelltext desselben Commits, CLI-Aufruf, Ergebnis lesen).

// ---------------------------------------------------------------- Python-Umgebung

/** Pakete der eigenen uv-Umgebung (trimesh/manifold3d fest, der Rest in kompatiblen Bereichen für Python 3.12). */
export const DRUCK_PAKETE = ['trimesh==4.12.2', 'manifold3d==3.5.5', 'numpy>=2.0,<3', 'scipy>=1.13,<2', 'rtree>=1.3,<2', 'scikit-image>=0.24,<0.27', 'networkx>=3.2,<4'];
export const DRUCK_PYTHON = '3.12';

// ---------------------------------------------------------------- Einheiten

export type Einheit = 'auto' | 'mm' | 'cm' | 'm' | 'zoll';
const FAKTOR: Record<Exclude<Einheit, 'auto'>, number> = { mm: 1, cm: 10, m: 1000, zoll: 25.4 };

/** Umrechnung der Datei-Einheit in mm. glTF/GLB ist laut Spezifikation in Metern (TRELLIS, Blender), STL/OBJ/3MF meist mm. */
export function einheitFaktor(datei: string, einheit: Einheit = 'auto'): number {
  if (einheit !== 'auto') return FAKTOR[einheit];
  return /\.(glb|gltf)$/i.test(datei) ? 1000 : 1;
}

export const MODELL_ENDUNGEN = /\.(glb|gltf|stl|obj|3mf|ply|off)$/i;

// ---------------------------------------------------------------- Material

export type Verfahren = 'fdm' | 'harz';
export type Material = 'PLA' | 'PETG' | 'ABS' | 'ASA' | 'TPU' | 'PA' | 'PC' | 'HARZ';
export const MATERIALIEN: Material[] = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PA', 'PC', 'HARZ'];

/** Wände in Vielfachen der Düse: TPU braucht mehr (weich), technische Kunststoffe etwas mehr (Verzug). */
const WAND_FAKTOR: Record<Material, number> = { PLA: 2, PETG: 2, ABS: 2.5, ASA: 2.5, TPU: 3, PA: 2.5, PC: 2.5, HARZ: 0 };

export function verfahrenVon(material: Material): Verfahren { return material === 'HARZ' ? 'harz' : 'fdm'; }

/** Kleinste sinnvolle Wandstärke in mm: FDM ≥ 2 Perimeter (× Material), Harz ≥ 0,6 mm (frei stehend). */
export function minWand(material: Material = 'PLA', duese = 0.4): number {
  if (material === 'HARZ') return 0.6;
  const d = duese > 0 ? duese : 0.4;
  return Math.round(Math.max(0.8, WAND_FAKTOR[material] * d) * 100) / 100;
}

/** Freitext („petg“, „Resin“, „Nylon“) → Material. */
export function materialAus(text?: string): Material {
  const t = (text ?? '').toLowerCase();
  if (/harz|resin|sla|msla|dlp/.test(t)) return 'HARZ';
  if (/petg/.test(t)) return 'PETG';
  if (/\basa\b/.test(t)) return 'ASA';
  if (/\babs\b/.test(t)) return 'ABS';
  if (/tpu|flex/.test(t)) return 'TPU';
  if (/nylon|\bpa\b|pa6|pa12/.test(t)) return 'PA';
  if (/\bpc\b|polycarbonat/.test(t)) return 'PC';
  return 'PLA';
}

/** Dichte g/cm³ – für die Gewichtsschätzung ohne Slicer. */
export const DICHTE: Record<Material, number> = { PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, PA: 1.14, PC: 1.2, HARZ: 1.12 };

// ---------------------------------------------------------------- Auftrag an den Python-Dienst

export interface DruckWunsch {
  datei: string;
  /** Zielgröße in mm (längste Seite oder die gewählte Achse) */
  zielMm?: number;
  achse?: 'max' | 'x' | 'y' | 'z';
  einheit?: Einheit;
  material?: Material;
  duese?: number;
  orientieren?: boolean;
  /** Harz: aushöhlen mit Wand (mm) und Ablauflöchern */
  aushoehlen?: boolean | { wandMm?: number; lochMm?: number; loecher?: number };
  ueberhangGrad?: number;
}

export interface DienstAuftrag {
  aktion: 'vorbereiten' | 'messen'; eingabe: string; ausgabe: string; name: string; faktor: number;
  ziel_mm?: number; ziel_achse: string; orientieren: boolean; ueberhang_grad: number; min_wand_mm: number;
  aushoehlen?: { wand_mm: number; loch_mm: number; loecher: number }; formate: string[]; strahlen: number; boden_abflachen: boolean;
}

/** Dateiname ohne Pfad/Endung, nur sichere Zeichen (für 3MF/STL neben dem Original). */
export function druckName(datei: string, zusatz = '_druck'): string {
  const basis = (datei.split(/[\\/]/).pop() ?? 'modell').replace(/\.[^.]+$/, '');
  const s = basis.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'modell';
  return `${s}${zusatz}`;
}

export function dienstAuftrag(w: DruckWunsch, ausgabe: string, aktion: 'vorbereiten' | 'messen' = 'vorbereiten'): DienstAuftrag {
  const material = w.material ?? 'PLA';
  const harz = verfahrenVon(material) === 'harz';
  const hohl = w.aushoehlen ? (typeof w.aushoehlen === 'object' ? w.aushoehlen : {}) : null;
  const ziel = w.zielMm && w.zielMm > 0 ? Math.min(w.zielMm, 2000) : undefined;
  return {
    aktion, eingabe: w.datei, ausgabe, name: druckName(w.datei), faktor: einheitFaktor(w.datei, w.einheit),
    ...(ziel ? { ziel_mm: ziel } : {}), ziel_achse: w.achse ?? 'max',
    orientieren: w.orientieren ?? true, ueberhang_grad: w.ueberhangGrad ?? 45, min_wand_mm: minWand(material, w.duese),
    ...(hohl ? { aushoehlen: { wand_mm: hohl.wandMm ?? (harz ? 2 : 1.6), loch_mm: hohl.lochMm ?? 3, loecher: hohl.loecher ?? 2 } } : {}),
    formate: ['3mf', 'stl'], strahlen: 1500, boden_abflachen: true,
  };
}

/** Zeile des Dienstes lesen: „AIRISDRUCK {json}“. */
export function dienstZeile(z: string): { phase?: string; text?: string; ergebnis?: DienstBericht; fehler?: string } | null {
  const i = z.indexOf('AIRISDRUCK ');
  if (i < 0) return null;
  try { return JSON.parse(z.slice(i + 11)); } catch { return null; }
}

// ---------------------------------------------------------------- Bericht

/** Was druck3d_dienst.py zurückgibt (Zahlen, keine Bewertung). */
export interface DienstBericht {
  wasserdicht: boolean; manifold: boolean; volumen_mm3: number; flaeche_mm2: number; masse_mm: [number, number, number];
  dreiecke: number; ueberhang_anteil: number; ueberhang_flaeche_mm2: number; boden_flaeche_mm2: number; teile: number;
  min_wand_mm?: number; wand_p5_mm?: number; wand_median_mm?: number; duenn_anteil?: number;
  dateien?: { stl?: string; '3mf'?: string };
  eingabe_masse_mm?: number[]; eingabe_dreiecke?: number; eingabe_wasserdicht?: boolean;
  inseln_entfernt?: number; loecher_gefuellt?: number; reparatur?: string[]; voxel_rueckfall?: boolean;
  skalierung?: number; abgeflacht_mm?: number;
  hohl?: { hohl: boolean; grund?: string; wand_mm?: number; loch_mm?: number; loecher?: number; volumen_vorher_mm3?: number };
}

export type Ampel = 'gruen' | 'gelb' | 'rot';
export interface DruckBericht extends DienstBericht {
  material: Material; duese: number; minWandSoll: number; gewichtG: number;
  probleme: string[]; hinweise: string[]; ampel: Ampel; quelle: string;
}

const mm = (x: number) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10).toLocaleString('de-DE');
const prozent = (x: number) => `${Math.round(x * 1000) / 10} %`.replace('.', ',');

/** Bewertet den Dienst-Bericht für Material/Düse: Probleme (rot/gelb) und Hinweise auf Deutsch. */
export function bewerten(b: DienstBericht, o: { material?: Material; duese?: number; quelle?: string; bauraumMm?: [number, number, number] } = {}): DruckBericht {
  const material = o.material ?? 'PLA', duese = o.duese ?? 0.4, soll = minWand(material, duese);
  const probleme: string[] = [], hinweise: string[] = [];
  let rot = false, gelb = false;
  if (!b.wasserdicht || !b.manifold) { probleme.push('Das Modell ist nicht geschlossen (nicht wasserdicht) – der Slicer kann Lücken oder fehlende Wände erzeugen.'); rot = true; }
  if (b.teile > 1) { probleme.push(`Das Modell besteht aus ${b.teile} getrennten Teilen – prüfen, ob das gewollt ist (sonst lose Teile auf dem Bett).`); gelb = true; }
  if (b.min_wand_mm !== undefined) {
    const p5 = b.wand_p5_mm ?? b.min_wand_mm, anteil = b.duenn_anteil ?? 0;
    if (p5 < soll * 0.75 && anteil > 0.02) { probleme.push(`Zu dünne Wände: ${prozent(anteil)} der Oberfläche unter ${mm(soll)} mm (dünnste ${mm(b.min_wand_mm)} mm) – mit ${duese} mm Düse und ${material} bricht das oder wird gar nicht gedruckt. Größer skalieren oder Wände verstärken.`); rot = true; }
    else if (anteil > 0.01) { probleme.push(`Stellenweise dünne Wände (${prozent(anteil)} unter ${mm(soll)} mm, dünnste ${mm(b.min_wand_mm)} mm).`); gelb = true; }
  }
  if (b.ueberhang_anteil > 0.15) { probleme.push(`Viele Überhänge über 45° (${prozent(b.ueberhang_anteil)} der Oberfläche) – Stützen einschalten.`); gelb = true; }
  else if (b.ueberhang_anteil > 0.02) hinweise.push(`Überhänge über 45°: ${prozent(b.ueberhang_anteil)} der Oberfläche – Stützen nur dort nötig.`);
  const grund = b.masse_mm[0] * b.masse_mm[1];
  if (grund > 0 && b.boden_flaeche_mm2 / grund < 0.02 && verfahrenVon(material) === 'fdm') { probleme.push('Sehr kleine Auflagefläche – Brim einschalten, sonst kann das Teil umfallen.'); gelb = true; }
  if (Math.max(...b.masse_mm) < 3) { probleme.push(`Sehr klein (${b.masse_mm.map(mm).join(' × ')} mm) – Maßstab prüfen.`); rot = true; }
  if (o.bauraumMm && b.masse_mm.some((x, i) => x > o.bauraumMm![i])) { probleme.push(`Passt nicht in den Bauraum (${o.bauraumMm.map(mm).join(' × ')} mm) – kleiner skalieren oder teilen.`); rot = true; }
  if (b.voxel_rueckfall) { hinweise.push('Das Netz war stark beschädigt und wurde über ein Voxelraster neu aufgebaut – feinste Details können fehlen.'); gelb = true; }
  if (b.hohl && !b.hohl.hohl && b.hohl.grund) hinweise.push(`Nicht ausgehöhlt: ${b.hohl.grund}.`);
  if (b.hohl?.hohl) hinweise.push(`Ausgehöhlt: Wand ${mm(b.hohl.wand_mm ?? 2)} mm, ${b.hohl.loecher} Ablauflöcher Ø ${mm(b.hohl.loch_mm ?? 3)} mm.`);
  for (const r of b.reparatur ?? []) hinweise.push(r);
  const gewichtG = Math.round((b.volumen_mm3 / 1000) * DICHTE[material] * 10) / 10;
  return { ...b, material, duese, minWandSoll: soll, gewichtG, probleme, hinweise, ampel: rot ? 'rot' : gelb ? 'gelb' : 'gruen', quelle: o.quelle ?? '' };
}

/** Kurztext für Chat/Werkzeug-Ergebnis. */
export function berichtText(b: DruckBericht): string {
  const z = [
    `${b.ampel === 'gruen' ? '✅ Druckbereit' : b.ampel === 'gelb' ? '⚠️ Druckbar mit Hinweisen' : '❌ Nicht druckbereit'} – ${b.masse_mm.map(mm).join(' × ')} mm, ${mm(b.volumen_mm3 / 1000)} cm³ (≈ ${b.gewichtG.toLocaleString('de-DE')} g ${b.material} bei 100 % Füllung), ${b.dreiecke.toLocaleString('de-DE')} Dreiecke.`,
    `Wasserdicht: ${b.wasserdicht && b.manifold ? 'ja' : 'nein'} · dünnste Wand: ${b.min_wand_mm !== undefined ? `${mm(b.min_wand_mm)} mm` : '–'} (Soll ≥ ${mm(b.minWandSoll)} mm) · Überhang > 45°: ${prozent(b.ueberhang_anteil)}`,
  ];
  if (b.probleme.length) z.push(`Probleme:\n${b.probleme.map((p) => `- ${p}`).join('\n')}`);
  if (b.hinweise.length) z.push(`Hinweise:\n${b.hinweise.map((p) => `- ${p}`).join('\n')}`);
  if (b.dateien) z.push(`Dateien: ${[b.dateien['3mf'], b.dateien.stl].filter(Boolean).join(', ')}`);
  return z.join('\n');
}

// ---------------------------------------------------------------- „Druck mir …“: CAD oder Netz?

/** Technische Teile (Maße, Halter, Gehäuse …) → OpenSCAD; organische Formen (Figur, Tier, Büste …) → TRELLIS/Blender + Reparatur. */
export function druckWeg(wunsch: string): 'cad' | 'netz' {
  const t = wunsch.toLowerCase();
  const technisch = /\d+(?:[.,]\d+)?\s*(mm|cm)\b|ø|durchmesser|bohrung|loch|schraube|gewinde|m[2-8]\b|halter|halterung|gehäuse|gehaeuse|box|kiste|deckel|adapter|winkel|platte|zahnrad|clip|haken|abstandshalter|distanz|hülse|huelse|rohr|flansch|scharnier|wandhalter|ersatzteil|bracket|mount|spacer|knopf|dübel|duebel|schiene|lager/.test(t);
  const organisch = /figur|tier|drache|katze|hund|vogel|pferd|büste|bueste|kopf|gesicht|statue|skulptur|monster|charakter|person|mensch|pflanze|blume|baum|totenkopf|schädel|schaedel|miniatur|minifigur|organisch|realistisch/.test(t);
  if (technisch && !organisch) return 'cad';
  if (organisch) return 'netz';
  return /\d+\s*(mm|cm)/.test(t) ? 'cad' : 'netz';
}

// ---------------------------------------------------------------- OrcaSlicer

/** Feste Version: OrcaSlicer 2.5.1 (14.11.2026). SHA-256 aus den GitHub-Release-Digests. Profile vom gleichen Commit. */
export const ORCA = {
  version: '2.5.1',
  commit: 'eef7710cb102fdb51a9bcdbd9efd61047f44774a',
  linux: { datei: 'OrcaSlicer_Linux_AppImage_Ubuntu2404_V2.5.1.AppImage', sha256: '073b8105c928356141db0ddbce88b81d52c7a9e2442f9baae0a9089c89ff04eb', mb: 201 },
  windows: { datei: 'OrcaSlicer_Windows_V2.5.1_x64_portable.zip', sha256: 'f73194789c9a114974e3587f646bb627fa69c7686d949bf040fdb710c41515e8', mb: 202 },
} as const;
export const orcaUrl = (datei: string) => `https://github.com/OrcaSlicer/OrcaSlicer/releases/download/v${ORCA.version}/${datei}`;
export function orcaPaket(plattform: string): { datei: string; sha256: string; mb: number } | null {
  if (plattform === 'win32') return ORCA.windows;
  if (plattform === 'linux') return ORCA.linux;
  return null;
}
/** Profile (JSON) aus dem Quelltext desselben Commits – die Programm-Pakete enthalten sie seit 2.5 nur als Binär-Cache (.opc). */
/**
 * Profilpfad (Hersteller aus UI/Werkzeug, sub_path aus einem geladenen Manifest) nur als harmloser relativer Pfad:
 * Segmente aus Buchstaben/Ziffern/Leerzeichen/._@+()-, kein „.“/„..“, kein \, kein absoluter Pfad, Endung .json.
 */
export function profilPfadSicher(pfad: string): boolean {
  if (typeof pfad !== 'string' || !pfad || pfad.length > 300 || !/\.json$/i.test(pfad) || /[\\:\0]/.test(pfad) || pfad.startsWith('/')) return false;
  return pfad.split('/').every((t) => t !== '' && t !== '.' && t !== '..' && /^[\p{L}\p{N} ._@+()&,'-]+$/u.test(t));
}

export const orcaProfilUrl = (pfad: string) => `https://raw.githubusercontent.com/OrcaSlicer/OrcaSlicer/${ORCA.commit}/resources/profiles/${pfad.split('/').map(encodeURIComponent).join('/')}`;

/** Hersteller aus den installierten Profil-Dateien (Vendor.opc oder Vendor.json in resources/profiles). */
export function herstellerAusDateien(dateien: string[]): string[] {
  const s = new Set<string>();
  for (const d of dateien) {
    const m = /^(.+)\.(opc|json)$/i.exec(d);
    if (m && !/^(blacklist|OrcaFilamentLibrary)$/i.test(m[1])) s.add(m[1]);
  }
  return [...s].sort((a, b) => a.localeCompare(b));
}

export interface HerstellerIndex {
  name: string;
  drucker: { name: string; sub_path: string }[];
  prozesse: { name: string; sub_path: string }[];
  filamente: { name: string; sub_path: string }[];
}
type Eintrag = { name: string; sub_path: string };
const istVorlage = (n: string) => /^fdm_|common|template|\bbase\b|^process_|^filament_/i.test(n);

/** Hersteller-Manifest (resources/profiles/<Vendor>.json) → wählbare Profile (ohne Basis-/Vorlagen-Profile). */
export function herstellerIndex(manifest: { name?: string; machine_list?: Eintrag[]; process_list?: Eintrag[]; filament_list?: Eintrag[] }): HerstellerIndex {
  const w = (l?: Eintrag[]) => (l ?? []).filter((e) => e?.name && e.sub_path && !istVorlage(e.name));
  return { name: manifest.name ?? '', drucker: w(manifest.machine_list), prozesse: w(manifest.process_list), filamente: w(manifest.filament_list) };
}

/** Alle Einträge (auch Basis-Profile) für die Auflösung von „inherits“. */
export function eintragFinden(manifest: { machine_list?: Eintrag[]; process_list?: Eintrag[]; filament_list?: Eintrag[] }, name: string): Eintrag | undefined {
  return [...(manifest.machine_list ?? []), ...(manifest.process_list ?? []), ...(manifest.filament_list ?? [])].find((e) => e.name === name);
}

const woerter = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim().split(/\s+/).filter(Boolean);

/** Freitext („prusa mk4 0.4“) → bester Druckername. */
export function druckerWaehlen(namen: string[], wunsch: string, duese?: number): string | null {
  const w = woerter(wunsch);
  let beste: { n: string; p: number } | null = null;
  for (const n of namen) {
    const nw = woerter(n);
    let p = 0;
    for (const x of w) if (nw.includes(x)) p += 3; else if (nw.some((y) => y.startsWith(x) || x.startsWith(y))) p += 1;
    if (n.toLowerCase() === wunsch.toLowerCase()) p += 100;
    if (p <= 0) continue; // ohne Worttreffer kein Kandidat (sonst gewinnt nur die Düse)
    const d = /(\d+(?:\.\d+)?) nozzle/i.exec(n)?.[1];
    if (d) p += Number(d) === (duese ?? 0.4) ? 2 : -1;
    p -= nw.length * 0.05; // bei Gleichstand das kürzere (Grundmodell statt HF/MMU-Varianten)
    if (!beste || p > beste.p) beste = { n, p };
  }
  return beste && beste.p > 0 ? beste.n : null;
}

/** Modell-Teil eines Druckernamens („Prusa MK4 0.4 nozzle“ → „Prusa MK4“). */
export const druckerModell = (drucker: string) => drucker.replace(/\s+\d+(?:\.\d+)?\s*nozzle$/i, '').trim();

/**
 * Kandidaten für Prozess (Qualität) oder Filament, beste zuerst. Passt das Suffix nach „@“ zum Drucker, zählt das viel;
 * die endgültige Prüfung macht profilPasst() mit compatible_printers aus der Datei.
 */
export function profilKandidaten(namen: string[], drucker: string, wunsch: string): string[] {
  const dw = woerter(druckerModell(drucker)), ww = woerter(wunsch);
  const hersteller = dw[0];
  const bewertet = namen.map((n) => {
    const [vorne, hinten = ''] = n.split('@');
    const hw = woerter(hinten), vw = woerter(vorne);
    let p = 0;
    // Suffix passt zum Druckermodell (z. B. „@MK4“, „@Prusa MK4“, „@BBL X1C“)
    const treffer = hw.filter((x) => x !== hersteller && dw.includes(x)).length;
    p += treffer * 4;
    if (hw.length && treffer === 0 && !hw.every((x) => x === hersteller || x === 'system' || x === 'base')) p -= 3;
    if (hw.length && dw.length && hw.filter((x) => x !== hersteller).every((x) => dw.includes(x))) p += 2;
    for (const x of ww) if (vw.includes(x)) p += 5; else if (vw.some((y) => y.includes(x))) p += 2;
    if (/standard|generic/i.test(vorne)) p += 1;
    if (/0\.20mm/.test(vorne)) p += 0.5;
    return { n, p };
  });
  return bewertet.filter((b) => b.p > 0).sort((a, b) => b.p - a.p).map((b) => b.n);
}

/**
 * Reihenfolge zum Ausprobieren (mit compatible_printers geprüft): erst die 6 besten Namens-Treffer, dann alle Profile,
 * deren Name die Wunschwörter enthält (kürzeste zuerst). Nötig z. B. bei Bambu: der P1S nutzt die Prozesse „@BBL X1C“.
 */
export function profilReihenfolge(namen: string[], drucker: string, wunsch: string, max = 30): string[] {
  const erst = profilKandidaten(namen, drucker, wunsch);
  const ww = woerter(wunsch);
  const vorne = (n: string) => n.split('@')[0];
  const rest = namen.filter((n) => ww.every((x) => woerter(vorne(n)).some((y) => y.includes(x)))).sort((a, b) => vorne(a).length - vorne(b).length || a.length - b.length);
  return [...new Set([...erst.slice(0, 6), ...rest, ...erst.slice(6)])].slice(0, max);
}

/** Qualitätswunsch → Suchwörter für den Prozess. */
export function qualitaetWort(q?: string): string {
  const t = (q ?? '').toLowerCase();
  if (/fein|fine|detail|hoch|0\.1/.test(t)) return '0.12mm fine';
  if (/schnell|draft|grob|0\.28|0\.3/.test(t)) return '0.28mm draft';
  if (/stabil|fest|strength|funktion/.test(t)) return '0.20mm strength';
  return '0.20mm standard';
}

/** Prüft compatible_printers eines (aufgelösten) Profils. Leere Liste = für alle. */
export function profilPasst(profil: Record<string, unknown>, drucker: string): boolean {
  const l = profil.compatible_printers;
  if (!Array.isArray(l) || l.length === 0) return true;
  return l.includes(drucker);
}

/**
 * Löst Vererbung auf: `kette` = [Profil, Elternteil, Großelternteil …] (so wie über „inherits“ geladen),
 * `includes` = bereits aufgelöste Einbindungen (liegen unter den eigenen Werten). Ergebnis ist flach, ohne inherits,
 * „from: User“ – die CLI muss dann nichts mehr nachschlagen.
 */
export function profilVerschmelzen(kette: Record<string, unknown>[], includes: Record<string, unknown>[] = []): Record<string, unknown> {
  if (!kette.length) throw new Error('Leeres Profil');
  const eigen = kette[0];
  const erg: Record<string, unknown> = {};
  for (const p of [...kette.slice(1)].reverse()) Object.assign(erg, p);
  for (const p of includes) Object.assign(erg, p);
  Object.assign(erg, eigen);
  const typ = kette.map((p) => p.type).find(Boolean);
  delete erg.inherits; delete erg.include; delete erg.includes; delete erg.renamed_from;
  return { ...erg, type: typ, name: eigen.name, from: 'User', inherits: '', instantiation: 'true' };
}

/** Kommandozeile für OrcaSlicer 2.5.1 (geprüft am Quelltext des Tags: PrintConfig.cpp CLI*ConfigDef, OrcaSlicer.cpp). */
export function orcaArgumente(o: { modell: string; drucker: string; prozess: string; filament: string; ausgabe: string; datadir: string; gcode3mf?: string }): string[] {
  return [
    '--datadir', o.datadir,
    '--load-settings', `${o.drucker};${o.prozess}`,
    '--load-filaments', o.filament,
    '--arrange', '1', '--orient', '0', '--ensure-on-bed',
    '--slice', '0',
    '--export-statistics',
    '--outputdir', o.ausgabe,
    ...(o.gcode3mf ? ['--export-3mf', o.gcode3mf] : []),
    o.modell,
  ];
}

export interface SliceErgebnis { gcode: string; gcode3mf?: string; sekunden?: number; gramm?: number; meter?: number; schichten?: number; drucker: string; prozess: string; filament: string }

/** plate_N.statistics.json (seit 2.5: summary.time [s], summary.weight [g], filaments[].length [mm]). */
export function statistikLesen(json: string): { sekunden?: number; gramm?: number; meter?: number; schichten?: number } {
  try {
    const s = JSON.parse(json).summary ?? {};
    const laenge = Array.isArray(s.filaments) ? s.filaments.reduce((a: number, f: { length?: number }) => a + (Number(f.length) || 0), 0) : 0;
    return { sekunden: num(s.time), gramm: num(s.weight), meter: laenge ? Math.round(laenge / 10) / 100 : undefined, schichten: num(s.layer_count) };
  } catch { return {}; }
}
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

/** „1d 2h 3m 4s“ → Sekunden. */
export function dauerSekunden(t: string): number | undefined {
  let s = 0, ok = false;
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/g)) { ok = true; s += Number(m[1]) * { d: 86400, h: 3600, m: 60, s: 1 }[m[2] as 'd']; }
  return ok ? Math.round(s) : undefined;
}

/** Rückfall: Kommentare im G-Code-Kopf/-Ende (Orca/Bambu/Prusa-Stil). */
export function gcodeLesen(text: string): { sekunden?: number; gramm?: number; meter?: number } {
  const zeit = /total estimated time:\s*([^;\n]+)/i.exec(text)?.[1] ?? /estimated printing time \(normal mode\)\s*=\s*([^\n]+)/i.exec(text)?.[1];
  const g = /total filament used \[g\]\s*[:=]\s*([\d.]+)/i.exec(text)?.[1] ?? /filament used \[g\]\s*[:=]\s*([\d.]+)/i.exec(text)?.[1];
  const mmv = /filament used \[mm\]\s*[:=]\s*([\d.]+)/i.exec(text)?.[1];
  return { sekunden: zeit ? dauerSekunden(zeit) : undefined, gramm: g ? Number(g) : undefined, meter: mmv ? Math.round(Number(mmv) / 10) / 100 : undefined };
}

export function dauerText(sek?: number): string {
  if (sek === undefined) return '–';
  const h = Math.floor(sek / 3600), m = Math.round((sek % 3600) / 60);
  return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
}

export function sliceText(e: SliceErgebnis): string {
  return `🧵 Geslict mit OrcaSlicer ${ORCA.version}: ${e.drucker} · ${e.prozess} · ${e.filament}\nDruckzeit ≈ ${dauerText(e.sekunden)}, Filament ≈ ${e.gramm !== undefined ? `${Math.round(e.gramm * 10) / 10} g` : '–'}${e.meter !== undefined ? ` (${e.meter} m)` : ''}${e.schichten ? `, ${e.schichten} Schichten` : ''}.\nG-Code: ${e.gcode}${e.gcode3mf ? `\nProjekt (.gcode.3mf): ${e.gcode3mf}` : ''}\nAIRIS sendet nie selbst an den Drucker – Datei per USB-Stick, SD-Karte oder im Drucker-Webinterface übertragen.`;
}

/** result.json der CLI (nur Linux) → Fehlermeldung. */
export function orcaFehler(ausgabe: string, resultJson?: string): string {
  try {
    if (resultJson) { const r = JSON.parse(resultJson); if (r.return_code && r.error_string) return `OrcaSlicer: ${r.error_string} (Code ${r.return_code})`; }
  } catch { /* egal */ }
  const z = ausgabe.split(/\r?\n/).filter((l) => /error|fail|can not|cannot|invalid|unprintable/i.test(l)).slice(-3);
  return `OrcaSlicer ist fehlgeschlagen${z.length ? `: ${z.join(' · ').slice(0, 400)}` : '.'}`;
}

// ---------------------------------------------------------------- Stand für die UI

export interface DruckStand {
  dienstBereit: boolean; slicerBereit: boolean; openscadBereit: boolean;
  /** Slicer gibt es für dieses System (Linux/Windows) */
  slicerMoeglich: boolean;
  installiertLaeuft: boolean; installText: string; installFehler?: string;
  laeuft: boolean; phase: string; text: string; fehler?: string;
  bericht?: DruckBericht; slice?: SliceErgebnis;
}
export interface DruckProfile { hersteller: string[]; gewaehlt?: string; drucker: string[]; prozesse: string[]; filamente: string[]; fehler?: string }
