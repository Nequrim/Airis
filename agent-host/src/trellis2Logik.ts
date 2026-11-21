// TRELLIS.2 4B (Microsoft, MIT): Bild → texturiertes 3D-Modell (GLB). Reine Logik ohne Node-Seiteneffekte (testbar):
// Verfügbarkeit (nur Windows + NVIDIA), Stufe passend zum freien Grafikspeicher, Installationsplan, Pfade,
// Ablauf Text → Bild → 3D, Fortschritt aus der Ausgabe des Python-Läufers, verständliche Fehler.
//
// Offiziell ist TRELLIS.2 nur unter Linux mit 24 GB getestet. Unter Windows nutzen wir die fertig gebauten CUDA-Erweiterungen
// aus visualbruno/ComfyUI-Trellis2 (Windows 11, Python 3.11, Torch 2.7.0 + cu128) und den Sparmodus (low_vram, Stufe 512).

export type Stufe3D = 'schnell' | 'normal' | 'fein';
export type PipelineTyp = '512' | '1024' | '1024_cascade' | '1536_cascade';

export const TRELLIS2 = {
  id: 'trellis2' as const,
  name: 'TRELLIS.2 4B (Bild → 3D)',
  zweck: 'Macht aus einem Bild (oder Text → Bild) ein texturiertes 3D-Modell (GLB). Nur Windows + NVIDIA, ab 8 GB Grafikspeicher',
  /** Python-Umgebung ≈ 7 GB + Modelle ≈ 18 GB (TRELLIS.2-4B, DINOv3 ViT-L, BiRefNet) */
  gb: 25,
  hf: 'microsoft/TRELLIS.2-4B',
  /** DINOv3 ist auf Hugging Face zugangsbeschränkt: Lizenz einmal annehmen, dann Token in AIRIS eintragen */
  dinov3: 'facebook/dinov3-vitl16-pretrain-lvd1689m',
  /** briaai/RMBG-2.0 (Standard im pipeline.json) ist zugangsbeschränkt und nicht frei – stattdessen BiRefNet (MIT) */
  freistellen: 'ZhengPeng7/BiRefNet',
  python: '3.11',
  torch: ['torch==2.7.0+cu128', 'torchvision==0.22.0+cu128'],
  torchIndex: 'https://download.pytorch.org/whl/cu128',
  xformers: 'xformers==0.0.30',
  // fester Commit statt „main“ (Lieferkette: kein unbemerkter Wechsel des Codes)
  code: 'https://codeload.github.com/microsoft/TRELLIS.2/zip/75fbf0183001ed9876c8dbb35de6b68552ee08bd',
  utils3d: 'https://github.com/EasternJournalist/utils3d/archive/9a4eb15e4021b67b12c460c7057d642626897ec8.zip',
  // fertig gebaute CUDA-Erweiterungen aus einem Fremd-Repo: fester Commit + SHA-256 je Datei (uv --require-hashes)
  wheelBasis: 'https://github.com/visualbruno/ComfyUI-Trellis2/raw/b0e84c0f29857a444e8bcb5b9be2ea218e96efd0/wheels/Windows/Torch270',
  wheels: ['cumesh-1.0', 'nvdiffrast-0.4.0', 'nvdiffrec_render-0.0.0', 'flex_gemm-0.0.1', 'o_voxel-0.0.1'],
  wheelHashes: {
    'cumesh-1.0': 'f6ec70f31fa24ebef0026ea5d622fce4314e22e2c56979219598fdd6e4df3b28',
    'nvdiffrast-0.4.0': '6d273cc912143a306389ec7b5e0fa44efbe45ea7577f86d8f13ce6b209c56c3e',
    'nvdiffrec_render-0.0.0': 'c0e4bf4ea6622ddff0eea0ca8b9be75a48318db62a7184891bcb0f1da65d1f8c',
    'flex_gemm-0.0.1': '3a1b8ef109735cc8f19729a007abb48b9a91815f350bc10cc513f5c7e27608f2',
    'o_voxel-0.0.1': 'da17f251f05ea31c1d0ad2fa3e4b7e025463cb9a12a66fb8ddb3b28634ad1636',
  } as Record<string, string>,
  basis: ['imageio', 'imageio-ffmpeg', 'tqdm', 'easydict', 'opencv-python-headless', 'ninja', 'trimesh', 'transformers<5', 'zstandard',
    'kornia', 'timm', 'pillow', 'huggingface_hub', 'safetensors', 'accelerate', 'einops', 'scipy', 'triton-windows<3.4'],
};

/** Ab so viel freiem Grafikspeicher (GB) läuft die Stufe (gemessen/abgeschätzt mit low_vram; 512 ≈ 6,5–8 GB). */
export const STUFEN: Record<Stufe3D, { pipelineTyp: PipelineTyp; textur: number; dreiecke: number; abGB: number; text: string }> = {
  schnell: { pipelineTyp: '512', textur: 1024, dreiecke: 150_000, abGB: 6.5, text: 'Schnell (512³, Textur 1K)' },
  normal: { pipelineTyp: '512', textur: 2048, dreiecke: 300_000, abGB: 8, text: 'Normal (512³, Textur 2K)' },
  fein: { pipelineTyp: '1024_cascade', textur: 2048, dreiecke: 500_000, abGB: 14, text: 'Fein (1024³, Textur 2K)' },
};
const REIHE: Stufe3D[] = ['fein', 'normal', 'schnell'];

/** Aufwand-Regler von AIRIS → 3D-Stufe. */
export const stufeAusAufwand = (a: string): Stufe3D => (a === 'niedrig' ? 'schnell' : a === 'hoch' || a === 'max' ? 'fein' : 'normal');

export interface GpuKurz { hersteller: string; vramMiB: number; name?: string }

/** Läuft TRELLIS.2 auf diesem Rechner? Grund = klarer Hinweis für die Einrichtung. */
export function verfuegbarkeit(plattform: string, gpus: GpuKurz[]): { ok: boolean; grund?: string } {
  const nv = gpus.filter((g) => g.hersteller === 'nvidia').sort((a, b) => b.vramMiB - a.vramMiB)[0];
  if (!nv) return { ok: false, grund: plattform === 'linux' && gpus.some((g) => g.hersteller === 'amd')
    ? 'Nur mit NVIDIA-Grafikkarte (CUDA). AMD-Karten wie die RX 580 (nur Vulkan) können TRELLIS.2 nicht ausführen – 3D-Modelle baut AIRIS hier weiter mit Blender.'
    : 'Nur mit NVIDIA-Grafikkarte (CUDA). 3D-Modelle baut AIRIS hier weiter mit Blender.' };
  if (plattform !== 'win32') return { ok: false, grund: 'Bisher nur unter Windows eingerichtet (die CUDA-Erweiterungen gibt es fertig gebaut nur für Windows). 3D-Modelle baut AIRIS hier weiter mit Blender.' };
  if (nv.vramMiB > 0 && nv.vramMiB < 8 * 1024) return { ok: false, grund: `${nv.name ?? 'Die Grafikkarte'} hat nur ${(nv.vramMiB / 1024).toFixed(0)} GB Grafikspeicher – TRELLIS.2 braucht mindestens 8 GB.` };
  return { ok: true };
}

/**
 * Wählt die Stufe passend zum freien Grafikspeicher (nach dem Entladen der Sprachmodelle). Reicht er nicht für den Wunsch,
 * eine Stufe kleiner (mit Hinweis); reicht er nicht einmal für „schnell“, gibt es einen Fehler statt eines Absturzes.
 * freiGB = 0/unbekannt → Wunsch unverändert (nvidia-smi nicht lesbar).
 */
export function stufeWaehlen(wunsch: Stufe3D, freiGB: number): { stufe: Stufe3D; hinweis?: string; fehler?: string } {
  if (!(freiGB > 0)) return { stufe: wunsch };
  for (const s of REIHE.slice(REIHE.indexOf(wunsch))) {
    if (freiGB >= STUFEN[s].abGB) return s === wunsch ? { stufe: s } : { stufe: s, hinweis: `Nur ${freiGB.toFixed(1)} GB Grafikspeicher frei – Stufe „${STUFEN[s].text}“ statt „${STUFEN[wunsch].text}“.` };
  }
  return { stufe: 'schnell', fehler: `Zu wenig Grafikspeicher frei (${freiGB.toFixed(1)} GB, nötig ≥ ${STUFEN.schnell.abGB} GB). Schließe Programme, die die Grafikkarte nutzen (Spiele, Videoschnitt, viele Browser-Tabs), und versuche es noch einmal.` };
}

/** nvidia-smi --query-gpu=memory.free,memory.total --format=csv,noheader,nounits → größte Karte in GB. */
export function nvidiaSpeicher(ausgabe: string): { freiGB: number; gesamtGB: number } {
  let best = { freiGB: 0, gesamtGB: 0 };
  for (const z of ausgabe.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(z);
    if (m && Number(m[2]) / 1024 > best.gesamtGB) best = { freiGB: Number(m[1]) / 1024, gesamtGB: Number(m[2]) / 1024 };
  }
  return best;
}

// --- Installation ---

export interface InstallSchritt { id: string; text: string; uv?: string[] }
/** Python-Version im Wheel-Namen (cp311). */
const cp = (py: string) => `cp${py.replace('.', '')}`;
export const wheelUrls = (py = TRELLIS2.python) => TRELLIS2.wheels.map((w) => `${TRELLIS2.wheelBasis}/${w}-${cp(py)}-${cp(py)}-win_amd64.whl`);
/** requirements-Text mit Prüfsummen (nur für cp311 geprüft) – uv pip install --require-hashes -r <datei>. */
export function wheelAnforderungen(py = TRELLIS2.python): string {
  if (cp(py) !== 'cp311') throw new Error(`Für Python ${py} sind keine geprüften TRELLIS.2-Erweiterungen hinterlegt.`);
  return TRELLIS2.wheels.map((w, i) => `${w.split('-')[0]} @ ${wheelUrls(py)[i]} --hash=sha256:${TRELLIS2.wheelHashes[w]}`).join('\n') + '\n';
}

/** Reihenfolge der Einrichtung (uv-Argumente ohne „--python <venv>“; das hängt trellis2.ts an). */
export function installPlan(): InstallSchritt[] {
  return [
    { id: 'venv', text: `Python ${TRELLIS2.python}-Umgebung wird angelegt …` },
    { id: 'torch', text: 'PyTorch mit CUDA 12.8 wird geladen (≈ 3 GB) …', uv: ['pip', 'install', ...TRELLIS2.torch, TRELLIS2.xformers, '--index-url', TRELLIS2.torchIndex, '--extra-index-url', 'https://pypi.org/simple', '--index-strategy', 'unsafe-best-match'] },
    { id: 'basis', text: 'Python-Pakete für TRELLIS.2 …', uv: ['pip', 'install', ...TRELLIS2.basis, TRELLIS2.utils3d] },
    // fertig gebaute CUDA-Erweiterungen (Windows, Torch 2.7.0, cp311); --no-deps: sie würden sonst Torch neu auflösen
    { id: 'wheels', text: 'CUDA-Erweiterungen (CuMesh, nvdiffrast, FlexGEMM, O-Voxel, Prüfsummen geprüft) …' },
    { id: 'code', text: 'TRELLIS.2-Programmcode wird geladen …' },
    { id: 'modelle', text: 'Modelle werden geladen (TRELLIS.2-4B, DINOv3, BiRefNet; ≈ 18 GB) …' },
    { id: 'pruefen', text: 'Probelauf: lädt alles einmal auf die Grafikkarte …' },
  ];
}

/** Hugging-Face-Token (Lesen reicht): hf_ + mindestens 30 Zeichen. */
export const hfTokenGueltig = (t: string) => /^hf_[A-Za-z0-9]{30,}$/.test(t.trim());

/** Umgebung für den Python-Läufer (Freistellen mit BiRefNet statt RMBG-2.0 setzt der Läufer selbst um). */
export function laeuferUmgebung(o: { code: string; hfHome: string; token?: string }): Record<string, string> {
  return {
    AIRIS_TRELLIS_CODE: o.code, AIRIS_TRELLIS_MODELL: TRELLIS2.hf, AIRIS_FREISTELLEN: TRELLIS2.freistellen,
    HF_HOME: o.hfHome, HF_HUB_DISABLE_SYMLINKS_WARNING: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1',
    ...(o.token ? { HF_TOKEN: o.token } : {}),
  };
}

// --- Pfade ---

/** Dateiname aus einer Beschreibung: klein, ohne Sonderzeichen, mit Zeitstempel, immer .glb. */
export function dateiName(text: string, zeit = Date.now()): string {
  const s = text.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/\.[a-z0-9]{2,4}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'modell';
  const d = new Date(zeit);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${s}_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.glb`;
}

/** Ausgabeordner: immer ~/AIRIS/3D (nie „Documents“ – Windows' überwachter Ordnerzugriff blockiert dort python). */
export const ordner3D = (home: string, sep = '/') => [home.replace(/[\\/]+$/, ''), 'AIRIS', '3D'].join(sep);

/** Liegt ein Pfad in einem von Windows überwachten Ordner (Documents/Dokumente des Systems, auch unter OneDrive)? */
export function istGeschuetzterOrdner(pfad: string, home: string): boolean {
  const p = pfad.replace(/\\/g, '/').toLowerCase(), h = home.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (!p.startsWith(h + '/')) return false;
  return /^(onedrive[^/]*\/)?(documents|dokumente|pictures|bilder|desktop)(\/|$)/.test(p.slice(h.length + 1));
}

// --- Ablauf ---

export interface Auftrag3D { bild?: string; prompt?: string; stufe?: Stufe3D; blender?: boolean; name?: string }
export interface Schritt3D { id: 'bild' | 'speicher' | 'laden' | 'struktur' | 'form' | 'textur' | 'glb' | 'blender'; text: string; anteil: number }

/** Bild für 3D: ein Objekt, ganz im Bild, neutraler Hintergrund – sonst rät TRELLIS die verdeckten Seiten schlecht. */
export function bildPromptFuer3D(prompt: string): string {
  const p = prompt.trim().replace(/[.\s]+$/, '');
  return `${p}, single object, centered, full view from a slight three-quarter angle, entire object visible, plain light grey background, soft even studio lighting, no text, no other objects`;
}

/** Schritte eines Auftrags (mit Anteil am Gesamtfortschritt). Ohne Bild und ohne Text → Fehler. */
export function planen(a: Auftrag3D): { schritte: Schritt3D[]; fehler?: string } {
  if (!a.bild?.trim() && !a.prompt?.trim()) return { schritte: [], fehler: 'Gib ein Bild oder eine Beschreibung an.' };
  const s: Omit<Schritt3D, 'anteil'>[] = [];
  if (!a.bild?.trim()) s.push({ id: 'bild', text: 'Bild wird erzeugt' });
  s.push({ id: 'speicher', text: 'Grafikspeicher wird freigemacht' }, { id: 'laden', text: 'TRELLIS.2 wird geladen' },
    { id: 'struktur', text: 'Grobe Form (Struktur)' }, { id: 'form', text: 'Feine Form' }, { id: 'textur', text: 'Textur' }, { id: 'glb', text: 'GLB wird gebaut' });
  if (a.blender) s.push({ id: 'blender', text: 'Blender räumt auf' });
  const gewicht: Record<Schritt3D['id'], number> = { bild: 15, speicher: 2, laden: 13, struktur: 15, form: 20, textur: 20, glb: 12, blender: 8 };
  const summe = s.reduce((n, x) => n + gewicht[x.id], 0);
  return { schritte: s.map((x) => ({ ...x, anteil: gewicht[x.id] / summe })) };
}

/** Gesamtfortschritt 0..1: fertige Schritte + Anteil des laufenden. */
export function fortschritt(schritte: Schritt3D[], aktuell: Schritt3D['id'] | '', teil = 0): number {
  const i = schritte.findIndex((s) => s.id === aktuell);
  if (i < 0) return 0;
  const vorher = schritte.slice(0, i).reduce((n, s) => n + s.anteil, 0);
  return Math.min(1, vorher + schritte[i].anteil * Math.max(0, Math.min(1, teil)));
}

export interface LaeuferZeile { phase?: Schritt3D['id'] | 'fertig'; schritt?: number; schritte?: number; text?: string; fehler?: string; datei?: string; info?: Record<string, unknown> }

/**
 * Eine Zeile des Python-Läufers lesen: eigene Meldungen „AIRIS3D {json}“ oder tqdm-Fortschritt („Sampling: 40%|██ | 5/12 [..]“).
 * Alles andere → null (geht nur ins Protokoll).
 */
export function zeileLesen(z: string): LaeuferZeile | null {
  const eigen = /AIRIS3D\s+(\{.*\})\s*$/.exec(z);
  if (eigen) { try { return JSON.parse(eigen[1]) as LaeuferZeile; } catch { return null; } }
  const t = /(\d+)\/(\d+)\s*\[/.exec(z);
  if (t && Number(t[2]) > 1 && Number(t[1]) <= Number(t[2])) return { schritt: Number(t[1]), schritte: Number(t[2]) };
  return null;
}

/**
 * Phase aus der Zahl fertiger Sampler (falls der Läufer die internen Stufen nicht umwickeln konnte):
 * 1. Struktur, 2. Form (bei der Kaskade zwei), danach Textur.
 */
export function phaseAusSampler(fertig: number, kaskade: boolean): 'struktur' | 'form' | 'textur' {
  if (fertig <= 0) return 'struktur';
  if (fertig === 1 || (kaskade && fertig === 2)) return 'form';
  return 'textur';
}

/** Rohe Python-Fehler in verständliche Hinweise übersetzen. */
export function fehlerText(roh: string): string {
  if (/out of memory|CUDA error: out of memory|OutOfMemoryError/i.test(roh)) return 'Zu wenig Grafikspeicher. Wähle die Stufe „Schnell“ oder schließe Programme, die die Grafikkarte nutzen.';
  if (/gated|GatedRepoError|401 Client Error|403 Client Error|Access to model .* is restricted|Cannot access gated repo/i.test(roh)) {
    return `Kein Zugriff auf ${TRELLIS2.dinov3} (Hugging Face). Einmal auf huggingface.co/${TRELLIS2.dinov3} die Lizenz annehmen und unter Bilder → 3D deinen Hugging-Face-Token (Lesen) eintragen.`;
  }
  if (/No module named|ImportError|DLL load failed/i.test(roh)) return `TRELLIS.2 ist unvollständig installiert (${(/No module named '([^']+)'/.exec(roh)?.[1] ?? /DLL load failed[^\n]*/.exec(roh)?.[0] ?? 'Import-Fehler').slice(0, 120)}). Unter Einstellungen → Modelle & Downloads neu einrichten.`;
  if (/CUDA (is )?not available|no CUDA GPUs|Torch not compiled with CUDA/i.test(roh)) return 'PyTorch findet die NVIDIA-Grafikkarte nicht (CUDA). NVIDIA-Treiber aktualisieren (≥ 570) und AIRIS neu starten.';
  const z = roh.trim().split(/\r?\n/).filter(Boolean);
  return (z.slice(-3).join(' ') || 'Unbekannter Fehler').slice(0, 400);
}

/** Text für das Sprachmodell nach einem fertigen Modell. */
export function ergebnisText(datei: string, o: { stufe: Stufe3D; sekunden: number; dreiecke?: number; blender?: string }): string {
  return `3D-Modell fertig (${STUFEN[o.stufe].text}, ${Math.round(o.sekunden)} s${o.dreiecke ? `, ${o.dreiecke.toLocaleString('de-DE')} Dreiecke` : ''}): ${datei}${o.blender ? `\nBlender: ${o.blender}` : ''}`;
}
