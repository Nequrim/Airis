// Ollama-Modelle, GPU-Status, Projektliste.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { WIN, LINUX, linuxDialog } from './plattform.js';
import { cpuAnteil, gpuGesamt, nurGewaehlte, nvidiaLast, sysfsLast } from './hardwareLogik.js';
import { drmKarten, gpuEinstellung, hardware, hardwareBereit } from './hardware.js';
import { airisModellNamen, istAirisModell, MODELLE_18 } from './modelle18.js';
import { ALLE_SPRACHMODELLE, SPRACHMODELLE } from './katalog.js';
import { bemesseKontext, gemerkterKontext, kleinereStufe, kontextSchluessel, KONTEXT_GROSSE_MODELLE, liegtPraktischAufGpu, modellMasseAus, type KontextMerker, type KontextModus } from './kontextLogik.js';
import { readFileSync, writeFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { OLLAMA, DATA_DIR } from './env.js';
import type { GpuLast, ModelInfo, StatusInfo } from './protocol.js';
import { offloadArt, verbundMasseAus, hostAnteil, hatNumGpu, type VerbundMasse } from './gpuVerbundLogik.js';

// Ergebnis des Benchmarks auf RTX 4070 Ti / 32 GB (bench/results): 9B = schnell und zuverlässig,
// 35B-MoE = gründlicher, aber 1–3 min pro Aufgabe. Per AIRIS_RECOMMENDED überschreibbar.
const RECOMMENDED: Record<string, 'default' | 'quality'> = JSON.parse(
  process.env.AIRIS_RECOMMENDED ?? JSON.stringify({ [SPRACHMODELLE.chatSchnell.variante]: 'default', [SPRACHMODELLE.chatGross.variante]: 'quality', [SPRACHMODELLE.codeSchnell.variante]: 'default', [SPRACHMODELLE.codeGross.variante]: 'quality' }),
);

/** Varianten mit großem Kontext (so viel, wie in die GPU passt) – Ollamas Standard ist für Claude Code viel zu klein. */
const VARIANTS = [
  // Katalog-Modelle (Chat/Code, je Aufwand ein Modell – siehe katalog.ts)
  ...ALLE_SPRACHMODELLE.map((m) => ({ name: m.variante, from: m.quelle })),
  // 18+-Varianten ebenfalls passend bemessen (sonst bleibt ein alter, zu großer Kontext stehen)
  ...Object.values(MODELLE_18).map((m) => ({ name: m.variante, from: m.tag })),
];
let variantsChecked = false;

async function zeige(model: string): Promise<{ parameters?: string; model_info?: Record<string, unknown> } | null> {
  try { const r = await fetch(`${OLLAMA}/api/show`, { method: 'POST', body: JSON.stringify({ model }) }); return r.ok ? await r.json() : null; } catch { return null; }
}

/** Trainierte maximale Kontextlänge eines Modells (model_info.<arch>.context_length). */
export async function maxKontext(model: string): Promise<number | null> {
  const s = await zeige(model);
  const e = Object.entries(s?.model_info ?? {}).find(([k]) => k.endsWith('.context_length'));
  return e ? Number(e[1]) : null;
}

let kontextModus: KontextModus = 'schnell';
/** Vom Einstellungs-Modul gesetzt (Schnell = flüssig, Maximum = Modellmaximum). */
export function setzeKontextModus(m: KontextModus) { kontextModus = m; variantsChecked = false; }
/** Nach einem neuen Download: Varianten beim nächsten listModels() neu prüfen. */
export function variantenPruefen() { variantsChecked = false; }
export const aktuellerKontextModus = () => kontextModus;

/** AIRIS-LLM-Einstellung, wenn der Dienst läuft (30 s zwischengespeichert – wird bei jeder Statusabfrage gefragt). */
let llmCache: { zeit: number; wert: { parallel?: number; kvTyp?: string; maxGeladen?: number } | null } = { zeit: 0, wert: null };
function llmEinstellung() {
  if (Date.now() - llmCache.zeit < 30_000) return llmCache.wert;
  let wert = null;
  try {
    const l = JSON.parse(readFileSync('/etc/airis-llm/einstellungen.json', 'utf8'));
    if (execFileSync('systemctl', ['is-active', 'airis-llm'], { encoding: 'utf8' }).trim() === 'active') wert = l;
  } catch { /* kein AIRIS-LLM oder nicht aktiv */ }
  llmCache = { zeit: Date.now(), wert };
  return wert;
}

/** OLLAMA_KV_CACHE_TYPE – aus der eigenen Umgebung oder (falls AIRIS vor dem Setzen gestartet wurde) aus HKCU\Environment. */
let kvTypCache: string | undefined | null = null;
export function ollamaUmgebung(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  if (!WIN) {
    // Linux mit AIRIS-LLM (llama.cpp statt Ollama): Werte aus dessen Einstellung
    const l = llmEinstellung();
    if (l) { const wert = ({ OLLAMA_NUM_PARALLEL: l.parallel, OLLAMA_KV_CACHE_TYPE: l.kvTyp, OLLAMA_MAX_LOADED_MODELS: l.maxGeladen } as Record<string, unknown>)[name]; if (wert !== undefined) return String(wert); }
    // Linux: Ollama läuft als systemd-Dienst – Variablen stehen in dessen Override-Dateien
    for (const d of ['/etc/systemd/system/ollama.service.d', '/etc/systemd/system']) {
      try {
        for (const f of readdirSync(d).filter((x) => x.startsWith('ollama') || x.endsWith('.conf'))) {
          const m = new RegExp(`${name}=([^"\\s]+)`).exec(readFileSync(join(d, f), 'utf8'));
          if (m) return m[1];
        }
      } catch { /* Ordner fehlt */ }
    }
    return undefined;
  }
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], { encoding: 'utf8', windowsHide: true });
    return out.match(new RegExp(`${name}\\s+REG_\\w+\\s+(\\S+)`))?.[1];
  } catch { return undefined; }
}
const kvTyp = () => (kvTypCache === null ? (kvTypCache = ollamaUmgebung('OLLAMA_KV_CACHE_TYPE')) : kvTypCache);

/**
 * Größter Kontext, der flüssig läuft (siehe kontextLogik.ts, an deiner RTX 4070 Ti gemessen).
 * Überschreibbar mit AIRIS_KONTEXT=<Tokens>.
 */
export async function passenderKontext(model: string): Promise<number | null> {
  const fest = Number(process.env.AIRIS_KONTEXT);
  const info = (await zeige(model))?.model_info ?? {};
  const gewichte = (await tags().catch(() => [])).find((m) => m.name === model || m.name === `${model}:latest`)?.size ?? 0;
  const masse = modellMasseAus(info, gewichte);
  if (!masse.max) return null;
  if (fest > 0) return Math.min(fest, masse.max);
  const { gpu } = await gpuStatus();
  // OLLAMA_NUM_PARALLEL (z. B. „Zusammen“ mit 4 Karten = 4): jede parallele Anfrage bekommt ihren eigenen Cache
  const parallel = Math.max(1, Number(ollamaUmgebung('OLLAMA_NUM_PARALLEL')) || 1);
  return bemesseKontext(masse, gpu ?? null, kvTyp(), kontextModus, parallel);
}

// Nachgeprüfte Kontexte (siehe kontextLogik.gemerkterKontext) – damit die Nachprüfung nicht bei jedem Start neu läuft
const MERKER_DATEI = join(DATA_DIR, 'kontext.json');
let merkerCache: KontextMerker | null = null;
function merker(): KontextMerker {
  if (!merkerCache) { try { merkerCache = JSON.parse(readFileSync(MERKER_DATEI, 'utf8')); } catch { merkerCache = {}; } }
  return merkerCache!;
}
function merke(name: string, from: string, berechnet: number, geprueft: number, schluessel: string) {
  merker()[name] = { from, berechnet, geprueft, schluessel };
  try { writeFileSync(MERKER_DATEI, JSON.stringify(merkerCache, null, 1)); } catch { /* nur ein Merker */ }
}
async function aktuellerSchluessel(): Promise<string> {
  const { gpu } = await gpuStatus();
  return kontextSchluessel(gpu?.totalMiB, kvTyp(), Math.max(1, Number(ollamaUmgebung('OLLAMA_NUM_PARALLEL')) || 1), kontextModus);
}

/** Lädt das Modell kurz und prüft, ob es komplett im Grafikspeicher liegt. */
async function liegtKomplettAufGpu(name: string): Promise<boolean | null> {
  try {
    await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: name, prompt: '', keep_alive: '1m' }) });
    const { models } = (await (await fetch(`${OLLAMA}/api/ps`)).json()) as { models: { name: string; size: number; size_vram: number }[] };
    const m = models.find((x) => x.name === name || x.name === `${name}:latest`);
    return m ? liegtPraktischAufGpu(m.size, m.size_vram) : null;
  } catch { return null; }
}

// ---------- GPU-Verbund: Modellmaße und Varianten ----------
const masseCache = new Map<string, VerbundMasse>();
/** Maße eines Modells für den Speicherplaner (aus /api/show + Größe aus /api/tags), zwischengespeichert. */
export async function verbundMasse(name: string): Promise<VerbundMasse | null> {
  const da = masseCache.get(name) ?? masseCache.get(`${name}:latest`);
  if (da) return da;
  const info = (await zeige(name))?.model_info;
  if (!info) return null;
  const gewichte = (await tags().catch(() => [])).find((m) => m.name === name || m.name === `${name}:latest`)?.size ?? 0;
  const m = verbundMasseAus(info, modellMasseAus(info, gewichte));
  masseCache.set(name, m); masseCache.set(name.includes(':') ? name : `${name}:latest`, m);
  return m;
}
/** Quelle einer AIRIS-Variante (lc-*) oder null. */
export function varianteQuelle(name: string): string | null {
  const n = name.replace(/:latest$/, '');
  return VARIANTS.find((v) => v.name === n)?.from ?? null;
}
/** Variante mit neuem Kontext anlegen (GPU-Verbund: verkleinern statt auf die CPU auszuweichen). */
export async function legeVariante(name: string, ctx: number): Promise<boolean> {
  const from = varianteQuelle(name);
  return from ? lege(name.replace(/:latest$/, ''), from, ctx) : false;
}
/** Alle installierten Modelle (Name + Größe). */
export const installierteModelle = () => tags();

/** GPU-Verbund (gpuVerbund.ts meldet sich an): alle Schichten fest auf die Grafikkarten? */
let gpuVollFrage: () => Promise<boolean> = async () => false;
export function registriereGpuVoll(f: () => Promise<boolean>) { gpuVollFrage = f; }
const gpuVoll = () => gpuVollFrage().catch(() => false);

async function lege(name: string, from: string, ctx: number) {
  const voll = await gpuVoll();
  const r = await fetch(`${OLLAMA}/api/create`, {
    method: 'POST',
    body: JSON.stringify({ model: name, from, parameters: { num_ctx: ctx, ...(voll ? { num_gpu: 999 } : {}) }, stream: false }),
  }).catch(() => null);
  ctxCache.delete(name); ctxCache.delete(`${name}:latest`);
  return !!r?.ok;
}

/** Legt eine AIRIS-Variante (lc-*, lc18-*) mit passendem Kontext an bzw. passt sie an. */
export async function stelleVarianteSicher(name: string, from: string, vorhanden: boolean): Promise<boolean> {
  const berechnet = await passenderKontext(from);
  if (!berechnet) return vorhanden;
  const schluessel = await aktuellerSchluessel();
  const gemerkt = gemerkterKontext(merker(), name, from, berechnet, schluessel);
  let ziel = gemerkt ?? berechnet;
  if (vorhanden) {
    const par = (await zeige(name))?.parameters;
    const ist = Number(par?.match(/num_ctx\s+(\d+)/)?.[1] ?? 0);
    if (ist === ziel && hatNumGpu(par) === (await gpuVoll())) return true;
  }
  if (!(await lege(name, from, ziel))) return vorhanden;
  // Nachprüfung (nur „Schnell“ und nur bei Modellen, die laut Rechnung in die GPU passen): sonst eine Stufe kleiner
  if (!gemerkt && kontextModus === 'schnell' && ziel !== KONTEXT_GROSSE_MODELLE && !process.env.AIRIS_KONTEXT) {
    let passt: boolean | null = null;
    for (let i = 0; i < 4; i++) {
      passt = await liegtKomplettAufGpu(name);
      if (passt !== false) break;
      const kleiner = kleinereStufe(ziel);
      if (!kleiner) break;
      ziel = kleiner;
      await lege(name, from, ziel);
    }
    await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: name, keep_alive: 0 }) }).catch(() => null);
    if (passt === true) merke(name, from, berechnet, ziel, schluessel);   // nur echt Geprüftes merken
  }
  return true;
}

/** Varianten neu bemessen (z. B. nach Umschalten Schnell/Maximum). */
export async function variantenNeuBemessen() {
  variantsChecked = false;
  await ensureVariants(new Set((await tags()).flatMap((m) => [m.name, m.name.replace(/:latest$/, '')])));
}

/** Echte Kontextgröße eines Modells (num_ctx der Variante bzw. Modellmaximum). */
export async function kontextVon(model: string): Promise<number | null> {
  for (const k of [model, `${model}:latest`]) if (ctxCache.has(k)) return ctxCache.get(k) ?? null;
  const s = await zeige(model);
  const hit = s?.parameters?.match(/num_ctx\s+(\d+)/);
  const max = Object.entries(s?.model_info ?? {}).find(([k]) => k.endsWith('.context_length'))?.[1];
  const ctx = hit ? Number(hit[1]) : max ? Number(max) : null;
  ctxCache.set(model, ctx);
  return ctx;
}

async function ensureVariants(names: Set<string>) {
  if (variantsChecked) return;
  variantsChecked = true;
  await hardwareBereit();   // sonst rechnet die Kontext-Bemessung ohne Grafikkarte (Linux, direkt nach dem Start)
  for (const v of VARIANTS) {
    if (!names.has(v.from) && !names.has(`${v.from}:latest`)) continue;
    await stelleVarianteSicher(v.name, v.from, names.has(`${v.name}:latest`) || names.has(v.name));
  }
}

/**
 * Windows: Läuft Ollama nicht (z. B. Autostart von Ollama abgeschaltet), startet AIRIS die Ollama-App selbst und wartet
 * bis zu 30 s. Vorher brach der erste Chat mit „nicht erreichbar“ ab. Linux: Ollama ist ein systemd-Dienst (nicht anfassen).
 */
let ollamaStart: Promise<boolean> | null = null;
export function ollamaSicherstellen(): Promise<boolean> {
  const erreichbar = () => fetch(`${OLLAMA}/api/version`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
  if (ollamaStart) return ollamaStart;
  ollamaStart = (async () => {
    if (await erreichbar()) return true;
    if (!WIN || !/127\.0\.0\.1|localhost/.test(OLLAMA)) return false;
    // Windows mit AIRIS-LLM (llama.cpp CUDA): das statt Ollama starten
    const { llmWinAktiv, llmWinStarten } = await import('./llmWin.js');
    if (llmWinAktiv()) return llmWinStarten();
    const app = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama app.exe');
    const exe = existsSync(app) ? app : 'ollama';
    try { spawn(exe, exe === app ? [] : ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch { return false; }
    for (let i = 0; i < 30; i++) { await new Promise((r) => setTimeout(r, 1000)); if (await erreichbar()) return true; }
    return false;
  })().finally(() => { setTimeout(() => { ollamaStart = null; }, 5000); });
  return ollamaStart;
}

async function tags() {
  let r = await fetch(`${OLLAMA}/api/tags`).catch(() => null);
  if (!r && (await ollamaSicherstellen())) r = await fetch(`${OLLAMA}/api/tags`).catch(() => null);
  if (!r) throw new Error(`Ollama ist unter ${OLLAMA} nicht erreichbar${WIN ? ' und ließ sich nicht starten' : ''}. Starte die Ollama-App (Linux: sudo systemctl start ollama) und lade die Seite neu.`);
  return ((await r.json()) as { models: { name: string; size: number }[] }).models;
}

const ctxCache = new Map<string, number | null>();
const capCache = new Map<string, string[]>();
/** Fähigkeiten laut Ollama (completion, tools, thinking, vision …). */
export function faehigkeiten(model: string) { return capCache.get(model) ?? capCache.get(`${model}:latest`) ?? capCache.get(model.replace(/:latest$/, "")) ?? []; }
/**
 * Wie faehigkeiten(), fragt aber Ollama, wenn das Modell noch nicht in der Liste war (direkt nach dem Start, Planer,
 * 18+-Modelle). Vorher lief der Chat dann ganz ohne Werkzeuge – z. B. „Bau mir ein 3D-Modell“ ergab nur Python-Code.
 */
export async function faehigkeitenSicher(model: string): Promise<string[]> {
  const da = faehigkeiten(model);
  if (da.length) return da;
  try {
    const r = await fetch(`${OLLAMA}/api/show`, { method: 'POST', body: JSON.stringify({ model }) });
    const cap = r.ok ? (((await r.json()) as { capabilities?: string[] }).capabilities ?? []) : [];
    if (cap.length) capCache.set(model, cap);
    return cap;
  } catch { return []; }
}

export async function listModels(): Promise<ModelInfo[]> {
  let models = await tags();
  if (!variantsChecked) {
    await ensureVariants(new Set(models.map((m) => m.name)));
    models = await tags();
  }
  // /api/show parallel abfragen (sequenziell dauert das bei vielen Modellen >10 s)
  const out: ModelInfo[] = await Promise.all(models.filter((m) => !/embed/i.test(m.name)).map(async (m) => {
    let ctx: number | null = ctxCache.get(m.name) ?? null;
    if (!ctxCache.has(m.name)) {
      try {
        const s = (await (await fetch(`${OLLAMA}/api/show`, { method: 'POST', body: JSON.stringify({ model: m.name }) })).json()) as { parameters?: string; capabilities?: string[]; model_info?: Record<string, unknown> };
        const hit = s.parameters?.match(/num_ctx\s+(\d+)/);
        const max = Object.entries(s.model_info ?? {}).find(([k]) => k.endsWith('.context_length'))?.[1];
        ctx = hit ? Number(hit[1]) : max ? Number(max) : null;
        ctxCache.set(m.name, ctx);
        capCache.set(m.name, s.capabilities ?? []);
      } catch { /* ignore */ }
    }
    const cap = capCache.get(m.name) ?? [];
    return {
      name: m.name, sizeGB: +(m.size / 1e9).toFixed(1), ctx, recommended: RECOMMENDED[m.name] ?? RECOMMENDED[m.name.replace(/:latest$/, '')],
      denkt: cap.includes('thinking'), sieht: cap.includes('vision'), werkzeuge: cap.includes('tools'),
    };
  }));
  // AIRIS-Varianten (lc-*) und Empfehlungen zuerst
  return out.sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended) || Number(b.name.startsWith('lc-')) - Number(a.name.startsWith('lc-')) || a.name.localeCompare(b.name));
}

/** Rohausgabe von nvidia-smi (alle Karten) – leer, wenn kein NVIDIA-Treiber da ist. */
function nvidiaAbfrage(): Promise<string> {
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=index,name,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], { timeout: 5000, windowsHide: true }, (err, out) => resolve(err ? '' : String(out ?? '')));
  });
}
const liesSysfs = (datei: string): string | null => { try { return readFileSync(datei, 'utf8'); } catch { return null; } };
/** hwmon-Ordner einer Karte (Nummer je Karte verschieden: hwmon2…5). */
function hwmonOrdner(dev: string): string | null {
  try { const h = readdirSync(`${dev}/hwmon`).find((x) => x.startsWith('hwmon')); return h ? `${dev}/hwmon/${h}` : null; } catch { return null; }
}
function pciAdresse(dev: string): string | undefined {
  try { return realpathSync(dev).split('/').pop(); } catch { return undefined; }
}

/**
 * Auslastung aller Grafikkarten: NVIDIA über nvidia-smi (jede Zeile), unter Linux AMD/Intel über sysfs
 * (/sys/class/drm/cardN/device/gpu_busy_percent, mem_info_vram_used/_total) – nur die in AIRIS gewählten Karten.
 */
export async function gpuStatus(): Promise<{ gpu: StatusInfo['gpu']; gpus: GpuLast[] }> {
  let gpus = nvidiaLast(await nvidiaAbfrage());
  if (!gpus.length && LINUX) {
    const scan = hardware()?.gpus ?? [];
    gpus = nurGewaehlte([...drmKarten()].map(([index, karte]) => {
      const dev = `/sys/class/drm/${karte}/device`;
      const laufzeit = liesSysfs(`${dev}/power/runtime_status`);
      const schlaeft = laufzeit?.trim() === 'suspended';   // schlafende Karte nicht wecken (RX 580 ohne Bildschirm)
      const g = scan.find((x) => x.index === index);
      const hwmon = schlaeft ? null : hwmonOrdner(dev);
      return sysfsLast({
        index, name: g?.name ?? karte, vramMiB: g?.vramMiB, laufzeit,
        busy: schlaeft ? null : liesSysfs(`${dev}/gpu_busy_percent`),
        used: schlaeft ? null : liesSysfs(`${dev}/mem_info_vram_used`),
        total: liesSysfs(`${dev}/mem_info_vram_total`),
        // GPU-Verbund: Temperatur, Leistung, Grenze, PCIe-Link (alles Dateien – weckt keine Karte)
        temp: hwmon && liesSysfs(`${hwmon}/temp1_input`), leistung: hwmon && (liesSysfs(`${hwmon}/power1_input`) ?? liesSysfs(`${hwmon}/power1_average`)),
        grenze: hwmon && liesSysfs(`${hwmon}/power1_cap`),
        linkTempo: schlaeft ? null : liesSysfs(`${dev}/current_link_speed`), linkBreite: schlaeft ? null : liesSysfs(`${dev}/current_link_width`),
        bdf: pciAdresse(dev),
      });
    }), gpuEinstellung().karten).sort((a, b) => a.index - b.index);
  }
  return { gpu: gpuGesamt(gpus), gpus };
}

/** AIRIS-LLM (llama.cpp) oder Ollama? AIRIS-LLM meldet sich unter /api/airis (gibt sich sonst als Ollama aus). */
let dienstCache: { name: 'llama.cpp' | 'Ollama'; zeit: number } | null = null;
async function dienstName(): Promise<'llama.cpp' | 'Ollama'> {
  if (dienstCache && Date.now() - dienstCache.zeit < 30_000) return dienstCache.name;
  const name = await fetch(`${OLLAMA}/api/airis`, { signal: AbortSignal.timeout(2000) })
    .then(async (r) => (r.ok && (await r.json() as { dienst?: string }).dienst === 'airis-llm' ? 'llama.cpp' : 'Ollama') as 'llama.cpp' | 'Ollama', () => 'Ollama' as const);
  dienstCache = { name, zeit: Date.now() };
  return name;
}

export async function status(): Promise<StatusInfo> {
  const { gpu, gpus } = await gpuStatus();
  const dienst = await dienstName();
  try {
    const r = await fetch(`${OLLAMA}/api/ps`);
    const { models } = (await r.json()) as { models: { name: string; size: number; size_vram: number; context_length?: number }[] };
    return {
      ollama: true, dienst, gpu, gpus,
      loaded: models.map((m) => {
        // GPU-Verbund: Token-Embeddings im RAM sind technisch bedingt (keine Warnung), alles darüber ist echtes Offloading
        const masse = masseCache.get(m.name);
        if (!masse) void verbundMasse(m.name);
        const o = offloadArt(m.size, m.size_vram, masse ? hostAnteil(masse) : 0);
        return { name: m.name, sizeGB: +(m.size / 1e9).toFixed(1), sizeVramGB: +(m.size_vram / 1e9).toFixed(1), ctx: m.context_length ?? 0, cpuProzent: o.art === 'offload' ? cpuAnteil(m.size, m.size_vram) : 0, offload: o.art, cpuMiB: o.cpuMiB };
      }),
    };
  } catch {
    return { ollama: false, gpu, gpus, loaded: [] };
  }
}

export async function warmup(model: string) {
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model, prompt: '', keep_alive: '30m' }) });
}

/** Nativer Windows-Ordnerdialog (läuft im Backend, funktioniert daher auch im Tauri-Fenster). */
export function pickFolder(): Promise<string | null> {
  if (!WIN) return linuxDialog('ordner');
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
    "$d.Description = 'Projektordner für AIRIS wählen'; $d.UseDescriptionForTitle = $true;",
    '$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true};',
    'if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.SelectedPath }',
  ].join(' ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true }, (err, out) => resolve(err ? null : out.trim() || null));
  });
}

/** Nativer Datei-Öffnen-Dialog. */
export function pickFile(nurBilder = false): Promise<string | null> {
  if (!WIN) return linuxDialog(nurBilder ? 'bild' : 'datei');
  const filter = nurBilder ? 'Bilder|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp' : 'Alle Dateien|*.*|Bilder|*.png;*.jpg;*.jpeg;*.webp;*.gif';
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$d = New-Object System.Windows.Forms.OpenFileDialog;',
    `$d.Filter = '${filter}'; $d.Title = 'Datei an AIRIS anhängen';`,
    '$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true};',
    'if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.FileName }',
  ].join(' ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true }, (err, out) => resolve(err ? null : out.trim() || null));
  });
}

const projectsFile = join(DATA_DIR, 'projects.json');
export function getProjects(): string[] {
  return existsSync(projectsFile) ? JSON.parse(readFileSync(projectsFile, 'utf8')) : [];
}
export function setProjects(p: string[]) {
  writeFileSync(projectsFile, JSON.stringify([...new Set(p)], null, 2));
}

/** Entlädt andere Sprachmodelle, damit das aktive Modell den Grafikspeicher allein hat (12 GB reichen nicht für zwei). */
export async function nurDiesesModell(model: string) {
  try {
    const { models } = (await (await fetch(`${OLLAMA}/api/ps`)).json()) as { models: { name: string }[] };
    const ziel = model.replace(/:latest$/, '');
    await Promise.all(models.filter((m) => m.name.replace(/:latest$/, '') !== ziel)
      .map((m) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }) })));
  } catch { /* Ollama nicht erreichbar – der Lauf meldet das selbst */ }
}

/** Alle Ollama-Modelle mit Größe und ob AIRIS sie braucht (Einstellungen → Speicherplatz). */
export async function modellInventar(): Promise<{ name: string; gb: number; airis: boolean }[]> {
  const namen = airisModellNamen();
  return (await tags()).map((m) => ({ name: m.name, gb: +(m.size / 1e9).toFixed(1), airis: istAirisModell(m.name, namen) }))
    .sort((a, b) => Number(a.airis) - Number(b.airis) || b.gb - a.gb);
}

/** Ein Modell löschen – nur Modelle, die AIRIS NICHT braucht (die eigenen bleiben geschützt). */
export async function modellLoeschen(name: string): Promise<void> {
  if (istAirisModell(name, airisModellNamen())) throw new Error(`„${name}“ braucht AIRIS selbst – es wird nicht gelöscht.`);
  const r = await fetch(`${OLLAMA}/api/delete`, { method: 'DELETE', body: JSON.stringify({ model: name }) });
  if (!r.ok) throw new Error(`Ollama konnte „${name}“ nicht löschen (${r.status}).`);
  ctxCache.delete(name); capCache.delete(name);
}
