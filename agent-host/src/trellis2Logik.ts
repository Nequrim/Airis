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

// --- trellis.cpp (GGML: Vulkan/CUDA, ohne Python) – TRELLIS.2 auch auf AMD/Linux (RX 580) ---

/** Fest eingetragene Ausgabe von trellis.cpp (MIT) und die TRELLIS.2-GGUF-Gewichte in F16 (beste Qualität), mit SHA-256. */
export const TRELLIS_CPP = {
  version: 'v0.8.1',
  pakete: {
    'linux-vulkan': { datei: 'trellis-vulkan-linux-x64.tar.gz', sha256: '8c2ed7f76ab9f09d3e24dae82b1a52a75d308e853bdfd289e26d57b1f422f33b' },
    'win32-vulkan': { datei: 'trellis-vulkan-windows-x64.zip', sha256: 'd6c70678635f5367f9aa93261e9310e7c0c327ca8395399cf2ef869ccc2e72ba' },
    'linux-cuda': { datei: 'trellis-cuda12-linux-x64.tar.gz', sha256: '00e7e459284af23bb529794d2fadffacb5905cd6400f2db43380c0f99f727656' },
    'win32-cuda': { datei: 'trellis-cuda12-windows-x64.zip', sha256: '8b948b62fc857cab0e064d0962b9f7961a246620bddabbc8a0c00521db78dfb5' },
  } as Record<string, { datei: string; sha256: string }>,
  gewichteHf: 'ilintar/trellis2-gguf',
  /** F16 = ohne Qualitätsverlust (≈ 16,5 GB); jeder Schritt braucht nur ein Fluss-Modell (2,6 GB) gleichzeitig. */
  gewichte: {
    'birefnet.gguf': '10c5dd4dcac904cf81c9a16180eb66f167dd52ab55867f54a44567b0b2babbc1',
    'dinov3.gguf': 'b2e84087aebeb06440da4f5970413153f7f27f71ede7bab993e82accd839d936',
    'shape_dec.gguf': 'd3230b649031b55728da2d8818f092eab9ad6f1e72fd01f6cbff6bfada5d7d47',
    'shape_flow_1024.gguf': '7d0e9903bf132a5d78f289eaa2fa4050bcd52c689716406cbf66b76cdfa4656c',
    'shape_flow_512.gguf': 'fef397f3600e2fab327a98b3edd3cc8377e9741eef870f3ea3f40235875828fb',
    'ss_dec.gguf': '2790b5eecb261cc877d9bf175ce2bd6dd48cd65be8c042c5f5bc023dfca01cf7',
    'ss_flow.gguf': '1dfbef1b80ddea422a6189ff9ac29a244c4482cfbaa01870a0c0ea76d3fb9ae6',
    'tex_dec.gguf': '858d1e0079254e1d1f0596d7fa3a747d21bfe80f83d810e735a1e0b9db550322',
    'tex_flow_1024.gguf': 'c0a51917c1e5a9dad4d8a49cdf47553e21fd47716d46e53c5f44fcc7bf7f3af1',
    'tex_flow_512.gguf': '0e81b8213191369dc023eb270650f0ccded29f39bf0bbb7a1fe5d4bcefc15b79',
  } as Record<string, string>,
};
export const cppUrl = (datei: string) => `https://github.com/pwilkin/trellis.cpp/releases/download/${TRELLIS_CPP.version}/${datei}`;
export const gewichtUrl = (datei: string) => `https://huggingface.co/${TRELLIS_CPP.gewichteHf}/resolve/main/${datei}`;
/** Paket für diesen Rechner: NVIDIA → CUDA, sonst Vulkan (AMD/Intel). */
export const cppPaket = (plattform: string, nvidia: boolean) => TRELLIS_CPP.pakete[`${plattform === 'win32' ? 'win32' : 'linux'}-${nvidia ? 'cuda' : 'vulkan'}`];

/** Stufen für trellis.cpp: 512 = leichter Weg, 1024 = Kaskade (schärfere Form). Atlas = Texturgröße. */
export const CPP_STUFEN: Record<Stufe3D, { res: 512 | 1024; atlas: number; abMiB: number }> = {
  // 512: gemessen 24.11.2026 auf einer RX 580 (Vulkan, F16): ≈ 2,7 GB Grafikspeicher, 0,5 GB RAM, 11 min inkl. Textur
  schnell: { res: 512, atlas: 1024, abMiB: 3500 },
  normal: { res: 512, atlas: 2048, abMiB: 3500 },
  fein: { res: 1024, atlas: 2048, abMiB: 7500 },
};

export type Motor3D = 'python' | 'cpp' | 'keiner';
/**
 * Welcher Motor? Windows + NVIDIA mit eingerichtetem Python-TRELLIS.2 → python (Referenz). Sonst trellis.cpp, wenn eine
 * Karte mit ≥ 7,5 GB da ist (RX 580 8 GB, RTX …). Sonst keiner (Blender-Weg).
 */
export function motorWahl(plattform: string, gpus: GpuKurz[], pythonBereit: boolean): Motor3D {
  if (plattform === 'win32' && pythonBereit && gpus.some((g) => g.hersteller === 'nvidia')) return 'python';
  if (gpus.some((g) => g.vramMiB === 0 || g.vramMiB >= 7.5 * 1024)) return 'cpp';
  return 'keiner';
}

/**
 * Kommandozeile für trellis-cli. `ohneBirefnet`: Freistellen per Schwellwert statt BiRefNet – auf AMD/Vulkan (RX 580,
 * gemessen 24.11.2026) bremst BiRefNet alle folgenden Schritte um das Hundertfache aus und lässt die Karte hängen. Die
 * Eingangsbilder erzeugt AIRIS ohnehin auf schlichtem Hintergrund (bildPromptFuer3D); Bilder mit Alpha bleiben unverändert.
 */
export function cppArgumente(o: { bild: string; ziel: string; modelle: string; stufe: Stufe3D; seed: number; ohneTextur?: boolean; ohneBirefnet?: boolean }): string[] {
  const s = CPP_STUFEN[o.stufe];
  // --verbose: Herzschlag „dit.forward still running, Ns“ alle 10 s – den braucht cppWaechter
  return [o.bild, o.ziel, '--models', o.modelle, '--res', String(s.res), '--atlas', String(s.atlas), '--seed', String(o.seed), '--require-gpu',
    ...(o.ohneBirefnet ? ['--bg-removal', 'threshold'] : []), ...(o.ohneTextur ? ['--no-texture'] : []), '--verbose'];
}

/** Dreiecke aus einer GLB-Datei (JSON-Teil: Index-Accessoren der Primitive; ohne Indizes Ecken/3). trellis-cli gibt die Zahl nicht aus. */
export function glbDreiecke(glb: Uint8Array): number | undefined {
  try {
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    if (dv.getUint32(0, true) !== 0x46546c67) return undefined;          // „glTF“
    const len = dv.getUint32(12, true);
    const j = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len))) as { accessors?: { count: number }[]; meshes?: { primitives: { indices?: number; attributes: { POSITION?: number } }[] }[] };
    let n = 0;
    for (const m of j.meshes ?? []) for (const p of m.primitives) {
      const a = p.indices !== undefined ? j.accessors?.[p.indices] : p.attributes.POSITION !== undefined ? j.accessors?.[p.attributes.POSITION] : undefined;
      if (a) n += Math.floor(a.count / 3);
    }
    return n || undefined;
  } catch { return undefined; }
}

/**
 * Wächter für den ersten Rechenschritt: Auf den RX 580 hängt der erste trellis.cpp-Lauf nach dem Hochfahren (oder nach
 * gefallenem Speichertakt) – der erste dit.forward des Strukturflusses dauert dann Minuten statt ≈ 9 s, die Karte zieht nur
 * 40–60 W. Abbrechen und neu starten behebt es (gemessen 24.11.2026, 6× RX 580). Beobachtet wird nur der ERSTE dit.forward
 * nach „load ss_flow“ (unabhängig von 512/1024); spätere, legitim lange Schritte lösen nichts aus.
 */
export function cppWaechter(grenzeS = 60) {
  let ssFlow = false, ersterFertig = false;
  return {
    zeile(z: string): 'ok' | 'haengt' {
      if (/load\s+ss_flow/i.test(z)) ssFlow = true;
      else if (ssFlow && !ersterFertig && /dit\.forward\s+done in/i.test(z)) ersterFertig = true;
      else if (ssFlow && !ersterFertig) {
        const m = /dit\.forward\s+still running,\s*(\d+)\s*s/i.exec(z);
        if (m && Number(m[1]) >= grenzeS) return 'haengt';
      }
      return 'ok';
    },
  };
}

/**
 * Umgebung, damit ein trellis.cpp-Lauf GENAU eine Karte nutzt. NVIDIA: CUDA_VISIBLE_DEVICES. Linux/Mesa: nur die Karte
 * mit dieser PCI-Adresse sichtbar machen (DRI_PRIME + FORCE_DEFAULT_DEVICE) – GGML_VK_VISIBLE_DEVICES allein reicht nicht:
 * trellis-cli öffnet dann trotzdem alle Karten und schickt Arbeit an die letzte; hängt die, reißt die Treiber-Erholung die
 * rechnende Karte mit (gemessen mit 6× RX 580). Sonst (Windows/Vulkan): Vulkan-Index.
 */
export function cppUmgebung(o: { nvidia: boolean; karte: number; bdf?: string; linux: boolean }): Record<string, string> {
  if (o.nvidia) return { CUDA_VISIBLE_DEVICES: String(o.karte) };
  if (o.linux && o.bdf && /^[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$/i.test(o.bdf)) {
    return { DRI_PRIME: `pci-${o.bdf.replace(/[:.]/g, '_')}`, MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE: '1' };
  }
  return { GGML_VK_VISIBLE_DEVICES: String(o.karte) };
}

/** Karte für einen Lauf: die mit dem meisten freien Grafikspeicher, die die Stufe trägt (sonst eine Stufe kleiner). */
export function cppKarteWaehlen(karten: { index: number; freiMiB: number }[], wunsch: Stufe3D): { karte: number; stufe: Stufe3D; hinweis?: string } | null {
  const beste = [...karten].sort((a, b) => b.freiMiB - a.freiMiB)[0];
  if (!beste) return null;
  for (const st of REIHE.slice(REIHE.indexOf(wunsch))) {
    if (beste.freiMiB >= CPP_STUFEN[st].abMiB) return { karte: beste.index, stufe: st, ...(st !== wunsch ? { hinweis: `Nur ${(beste.freiMiB / 1024).toFixed(1)} GB frei – Stufe „${STUFEN[st].text}“.` } : {}) };
  }
  return null;
}

/**
 * Fortschritt aus einer Zeile von trellis-cli (Stufen: Bild/DINOv3 → ss_flow → shape → tex → GLB). Gibt die Phase und,
 * wenn erkennbar, den Anteil innerhalb der Phase zurück; sonst null.
 */
export function cppPhase(zeile: string): { phase: Schritt3D['id']; teil?: number } | null {
  const z = zeile.toLowerCase();
  if (z.includes('trellis:dbg')) return null;   // Debug-/Herzschlagzeilen von --verbose („dit.forward -> Vulkan0“) sind keine Phase
  const m = /(\d+)\s*\/\s*(\d+)/.exec(z);
  const teil = m && Number(m[2]) > 0 && Number(m[2]) <= 200 ? Number(m[1]) / Number(m[2]) : undefined;
  if (/load|weights|backend|vulkan|device/.test(z) && !/flow|dec/.test(z)) return { phase: 'laden' };
  if (/ss[_ ]?flow|sparse|structure/.test(z)) return { phase: 'struktur', teil };
  if (/shape/.test(z)) return { phase: 'form', teil };
  if (/tex/.test(z) && !/texture size|atlas/.test(z)) return { phase: 'textur', teil };
  if (/glb|xatlas|atlas|bake|uv|export|mesh|decim|simplif/.test(z)) return { phase: 'glb', teil };
  return null;
}
