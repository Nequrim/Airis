// Einrichtungs-Assistent: prüft nach der Installation Treiber, Programme, Werkzeuge und Modelle und richtet sie
// mit Zustimmung des Nutzers ein (jeder Schritt per Knopf; Systemänderungen unter Linux über pkexec mit eigenem Passwortdialog).
import { EventEmitter } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, OLLAMA } from './env.js';
import { verbundEinstellung } from './gpuVerbund.js';
import { WIN, LINUX } from './plattform.js';
import { ladeDatei, bildStatus, installiere as bildInstallieren, bildEvents } from './bildki.js';
import { installiert as werkzeugDa, installiere as werkzeugInstallieren, werkzeugStaende, werkzeugEvents } from './werkzeuge.js';
import { tonInstallieren, stimmenBereit, musikBereit, tonEvents } from './anime/ton.js';
import { trainingInstallieren, trainingStand, trainingEvents } from './anime/training.js';
import { hatNvidia } from './plattform.js';
import { istPaket, paketBereit, paketLaden, paketStaende, modellEvents } from './modelle.js';
import { ollamaPull, pullStaende, einstellungsEvents } from './einstellungen.js';
import { hardware, gpuEinstellung, scanne, plan, herstellerVon, hardwareEvents } from './hardware.js';
import { modellVorschlag, ollamaDienstUmgebung, overrideText } from './hardwareLogik.js';
import { ALLE_SPRACHMODELLE, downloadGb } from './katalog.js';
import { ollamaUmgebung, variantenPruefen } from './system.js';
import type { EinrichtungPunkt, EinrichtungStand } from './protocol.js';
import { stimmeVorbereiten } from './vorlesen.js';
import { spracheEvents, spracheStand, sttInstallieren, weckwortInstallieren } from './spracherkennung.js';
import { sttPunktText } from './hoerenLogik.js';
import { llmWinEinrichten, llmWinMoeglich, llmWinZuOllama } from './llmWin.js';
import { llmDienstSkript, llmEinstellungAus, llmEinstellungText, llmUnitText, LLAMA_CPP, LLAMA_CPP_WIN, LLM_EINSTELLUNG, ollamaRueckfallSkript } from './einrichtungLogik.js';
import { altGefunden, aptBefehl, aptUnbekannt, aufraeumPlan, dropinHinweis, dropinSkript, GRUB_DATEI, OLLAMA_DROPIN, OLLAMA_DROPIN_ALT, OLLAMA_DROPIN_ORDNER, pkexecHindernis, POLKIT_AGENT_MUSTER, runpmEingetragen, runpmSkript, runpmZustand, vulkanOk } from './einrichtungLogik.js';

export const einrichtungEvents = new EventEmitter();
const MERKER = join(DATA_DIR, 'einrichtung.json');
const melde = () => einrichtungEvents.emit('aenderung');

let ollamaLaeuft = false, ollamaVersion = '';
/** Läuft auf Port 11434 AIRIS-LLM (llama.cpp) statt Ollama? */
let llmDienst = false;
async function pruefeOllama() {
  try { const v = await (await fetch(`${OLLAMA}/api/version`, { signal: AbortSignal.timeout(15_000) })).json() as { version: string }; ollamaLaeuft = true; ollamaVersion = v.version; }
  catch { ollamaLaeuft = false; }
  try { llmDienst = ollamaLaeuft && (await (await fetch(`${OLLAMA}/api/airis`, { signal: AbortSignal.timeout(5000) })).json() as { dienst?: string }).dienst === 'airis-llm'; }
  catch { llmDienst = false; }
}
export const llmDienstAktiv = () => llmDienst;
/** Gebündelter AIRIS-LLM-Dienst neben dem Backend (installierte App: sidecar/airis-llm.mjs). */
const LLM_SKRIPT = join(dirname(fileURLToPath(import.meta.url)), 'airis-llm.mjs');
/** Soll-Inhalt der Einstellungsdatei (Karten aus dem GPU-Plan, Parallelität/KV aus dem GPU-Verbund). */
const llmSoll = () => { const v = verbundEinstellung(); return llmEinstellungText(llmEinstellungAus(plan().hauptKarten, { parallel: v.parallel, maxGeladen: v.maxGeladen, kvTyp: v.kvTyp })); };
let modellNamen = new Set<string>();
async function pruefeModelle() {
  try { const j = await (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(15_000) })).json() as { models: { name: string }[] }; modellNamen = new Set(j.models.flatMap((m) => [m.name, m.name.replace(/:latest$/, '')])); } catch { /* Ollama aus */ }
}
const hatBefehl = (b: string) => new Promise<boolean>((ok) => execFile(WIN ? 'where' : 'which', [b], { windowsHide: true }, (e) => ok(!e)));

const laufend = new Map<string, { text: string; fehler?: string }>();
let befehle: Record<string, boolean> = {};

const ausgabe = (exe: string, args: string[]) => new Promise<string>((ok) => execFile(exe, args, { timeout: 15_000, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } }, (_e, out) => ok(String(out ?? ''))));
const lies = (datei: string): string | null => { try { return readFileSync(datei, 'utf8'); } catch { return null; } };

/** Läuft ein grafischer polkit-Agent? (nur für SSH-Sitzungen gefragt) */
const polkitAgent = () => new Promise<boolean>((ok) => execFile('pgrep', ['-f', POLKIT_AGENT_MUSTER.source], { windowsHide: true }, (e) => ok(!e)));

/** Linux: Root-Befehle über pkexec (grafischer Passwortdialog – das Passwort gibt der Nutzer selbst ein). */
async function alsRoot(skript: string): Promise<void> {
  const env = process.env;
  const ssh = env.SSH_CONNECTION || env.SSH_TTY || env.SSH_CLIENT;
  const hindernis = pkexecHindernis({ display: env.DISPLAY, wayland: env.WAYLAND_DISPLAY, ssh, polkitAgent: ssh ? await polkitAgent() : true });
  if (hindernis) throw new Error(hindernis);
  return new Promise((ok, fehler) => {
    // stdin geschlossen und eigene Sitzung: pkexec fällt so nie auf eine Passwortabfrage im Terminal zurück
    const p = spawn('pkexec', ['sh', '-c', skript], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let aus = '';
    p.stdout.on('data', (d) => { aus = (aus + d).slice(-4000); }); p.stderr.on('data', (d) => { aus = (aus + d).slice(-4000); });
    p.on('error', fehler);
    p.on('exit', (c) => (c === 0 ? ok() : fehler(new Error(c === 126 || c === 127 ? 'Abgebrochen (Passwortdialog geschlossen).' : `Fehlgeschlagen (Code ${c}): ${aus.split('\n').slice(-4).join(' ')}`))));
  });
}

/**
 * Ollama-Dienst (Linux) passend zur GPU-Einstellung (siehe ollamaDienstUmgebung): Vulkan, sichtbare Karten,
 * Flash Attention + q8_0-Cache für alle Hersteller, „Zusammen“ mit mehreren Karten: SCHED_SPREAD, NUM_PARALLEL 1,
 * höchstens 2 Modelle geladen. Landet in zz-airis.conf (wird nach fremden Drop-ins wie override.conf gelesen).
 */
export function ollamaOverride(): string {
  const p = plan();
  return overrideText(ollamaDienstUmgebung(p, gpuEinstellung().modus, herstellerVon(p.hauptKarten), verbundEinstellung()));
}
/** apt nur ohne Upgrades; `apt-get update` nur, wenn `apt-cache policy` ein Paket noch nicht kennt. */
async function aptSkript(pakete: string[]): Promise<string> {
  const unbekannt: string[] = [];
  for (const p of pakete) if (aptUnbekannt(await ausgabe('apt-cache', ['policy', p]))) unbekannt.push(p);
  return aptBefehl(pakete, unbekannt);
}

// --- Linux-Zustand (Vulkan-ICDs, amdgpu.runpm, alte selbstgebaute Version) ---
const VULKAN_ICD = ['/usr/share/vulkan/icd.d', '/etc/vulkan/icd.d'];
const vulkanIcds = () => VULKAN_ICD.flatMap((d) => { try { return readdirSync(d); } catch { return []; } });
/** amdgpu.runpm=0 ist für den nächsten Start schon eingetragen (kernelstub-Konfiguration oder eigene GRUB-Datei)? */
let runpmFrisch = false;
const runpmGesetzt = () => runpmFrisch || existsSync(GRUB_DATEI) ||runpmEingetragen(lies('/etc/kernelstub/configuration') ?? '');
const HOME = homedir();
/** Starter kann ein Skript oder ein Symlink in ~/Airis sein – beides prüfen (Binärinhalt wird nur als Text durchsucht). */
const starter = (f: string) => { let t = ''; try { t = readlinkSync(f) + '\n'; } catch { /* kein Symlink */ } return t + (lies(f) ?? '') || null; };
const altDateien = () => ({ launcher: starter(join(HOME, '.local/bin/airis')), desktop: lies(join(HOME, '.local/share/applications/airis.desktop')) });
const daIst = (f: string) => { try { lstatSync(f); return true; } catch { return false; } };
let altVerschoben = '';

const OVERRIDE_DATEI = `${OLLAMA_DROPIN_ORDNER}/${OLLAMA_DROPIN}`;
/** Aktuell = zz-airis.conf passt zur Einstellung und die alte airis.conf (0.11.1) ist weg. */
const overrideAktuell = () => lies(OVERRIDE_DATEI) === ollamaOverride() && !existsSync(`${OLLAMA_DROPIN_ORDNER}/${OLLAMA_DROPIN_ALT}`);
const dropinDateien = () => { try { return readdirSync(OLLAMA_DROPIN_ORDNER); } catch { return []; } };

export function einrichtungStand(): EinrichtungStand {
  const hw = hardware();
  const punkte: EinrichtungPunkt[] = [];
  const st = (id: string, ok: boolean): Pick<EinrichtungPunkt, 'status' | 'text'> => {
    const l = laufend.get(id);
    if (l && !l.fehler) return { status: 'laeuft', text: l.text };
    if (l?.fehler) return { status: 'fehler', text: l.fehler };
    return { status: ok ? 'ok' : 'fehlt' };
  };
  // --- System / Treiber ---
  if (llmDienst) punkte.push({ id: 'ollama', gruppe: 'system', name: 'Sprachmodell-Dienst', zweck: 'Läuft die Sprachmodelle lokal', empfohlen: true, status: 'ok', text: `AIRIS-LLM mit llama.cpp ${LLAMA_CPP.version} (Ollama ist aus, bleibt als Rückfall installiert)` });
  // Windows mit AIRIS-LLM-Paket: Ollama wird nicht mehr gebraucht (nur als Rückfall)
  else if (!(WIN && llmWinMoeglich())) punkte.push({ id: 'ollama', gruppe: 'system', name: 'Ollama', zweck: 'Läuft die Sprachmodelle lokal', empfohlen: true, ...st('ollama', ollamaLaeuft), ...(ollamaLaeuft ? { text: `Version ${ollamaVersion}` } : {}) });
  if (WIN) {
    const nv = hw?.gpus.find((g) => g.hersteller === 'nvidia');
    const alt = nv?.treiber && Number(nv.treiber.split('.')[0]) < 570;
    if (nv) punkte.push({ id: 'treiber', gruppe: 'system', name: `NVIDIA-Treiber (${nv.treiber ?? '?'})`, zweck: 'Für CUDA/Vulkan der Bild-, Video- und Sprach-KI', empfohlen: true, status: alt ? 'manuell' : 'ok', text: alt ? 'Veraltet – bitte über die NVIDIA-App aktualisieren' : 'Aktuell genug', link: 'https://www.nvidia.com/de-de/software/nvidia-app/' });
    if (llmWinMoeglich()) {
      // llama.cpp (CUDA) statt Ollama: ≈ 2,5× schneller mit großen MoE-Modellen (Experten in den RAM), Prompt-Cache
      punkte.push({ id: 'llm-dienst', gruppe: 'system', name: 'llama.cpp statt Ollama', zweck: `AIRIS-LLM: llama.cpp ${LLAMA_CPP_WIN.version} (CUDA) mit Ollama-Schnittstelle – schneller, Modelle aus .ollama bleiben. Ollama wird beendet, sein Autostart abgeschaltet.`, empfohlen: true, ...st('llm-dienst', llmDienst) });
      if (llmDienst) punkte.push({ id: 'ollama-rueckfall', gruppe: 'system', name: 'Zurück zu Ollama', zweck: 'Nur falls mit llama.cpp etwas nicht läuft: AIRIS-LLM aus, Ollama-Autostart wieder an', empfohlen: false, status: 'fehlt' });
    } else {
      const tempo = ollamaUmgebung('OLLAMA_FLASH_ATTENTION') === '1' && /^q(8|4)_0$/i.test(ollamaUmgebung('OLLAMA_KV_CACHE_TYPE') ?? '');
      punkte.push({ id: 'ollama-tempo', gruppe: 'system', name: 'Ollama-Tempo', zweck: 'Flash Attention + kleiner KV-Cache: doppelter Kontext im Grafikspeicher', empfohlen: true, ...st('ollama-tempo', tempo) });
    }
  }
  if (LINUX) {
    const amd = hw?.gpus.some((g) => g.hersteller === 'amd');
    punkte.push({ id: 'vulkan', gruppe: 'system', name: 'Vulkan-Treiber (Mesa)', zweck: amd ? 'Damit Ollama und die Bild-KI deine AMD-Karten nutzen' : 'Grafikkarten-Schnittstelle für Bild-/Video-KI', empfohlen: true, ...st('vulkan', vulkanOk(vulkanIcds())) });
    const runpm = runpmZustand(hw?.gpus ?? [], lies('/sys/module/amdgpu/parameters/runpm'), runpmGesetzt());
    if (runpm !== 'ok' || laufend.has('amd-runpm')) {
      const zweck = 'Verhindert Abstürze leerlaufender AMD-Karten ohne Bildschirm (Kernel-Parameter amdgpu.runpm=0)';
      punkte.push(runpm === 'neustart' && !laufend.has('amd-runpm')
        ? { id: 'amd-runpm', gruppe: 'system', name: 'AMD-Mehrkarten-Stabilität', zweck, empfohlen: true, status: 'manuell', text: 'Neustart nötig – danach ist die Einstellung aktiv.' }
        : { id: 'amd-runpm', gruppe: 'system', name: 'AMD-Mehrkarten-Stabilität', zweck, empfohlen: true, ...st('amd-runpm', runpm === 'ok') });
    }
    // llama.cpp statt Ollama (AIRIS-LLM): nur mit gebündeltem Dienst (installierte App)
    if (existsSync(LLM_SKRIPT) || llmDienst) {
      const aktuell = llmDienst && lies(LLM_EINSTELLUNG) === llmSoll();
      const v = verbundEinstellung();
      punkte.push({ id: 'llm-dienst', gruppe: 'system', name: 'llama.cpp statt Ollama', zweck: `AIRIS-LLM: llama.cpp ${LLAMA_CPP.version} (Vulkan) mit Ollama-Schnittstelle – AIRIS, KID, BauBot laufen unverändert. Karten ${plan().hauptKarten.join(', ') || '–'}, ${v.parallel} Anfrage(n) gleichzeitig, KV ${v.kvTyp}`, empfohlen: true, ...st('llm-dienst', aktuell), ...(llmDienst && !aktuell ? { text: 'Einstellung geändert – „Einrichten“ übernimmt sie (Dienst startet neu).' } : {}) });
      if (llmDienst) punkte.push({ id: 'ollama-rueckfall', gruppe: 'system', name: 'Zurück zu Ollama', zweck: 'Nur falls mit llama.cpp etwas nicht läuft: AIRIS-LLM aus, Ollama wieder an', empfohlen: false, ...st('ollama-rueckfall', false) });
    }
    const dienst = st('ollama-dienst', overrideAktuell());
    const fremd = dienst.status === 'ok' || dienst.status === 'fehlt' ? dropinHinweis(dropinDateien()) : null;
    if (!llmDienst) punkte.push({ id: 'ollama-dienst', gruppe: 'system', name: 'Ollama für deine Grafikkarten', zweck: `Vulkan an, Flash Attention + Cache q8_0, Karten ${plan().hauptKarten.join(', ') || '–'} (${gpuEinstellung().modus === 'zusammen' ? (plan().hauptKarten.length > 1 ? 'zusammen wie eine GPU, über alle Karten verteilt' : 'zusammen wie eine GPU') : 'Aufgaben verteilt'})`, empfohlen: true, ...dienst, ...(fremd ? { text: fremd } : {}) });
    punkte.push({ id: 'pakete', gruppe: 'system', name: 'Systemprogramme', zweck: 'ffmpeg, ripgrep, GitHub CLI (Updates), zenity (Dialoge), vulkan-tools', empfohlen: true, ...st('pakete', ['ffmpeg', 'rg', 'gh', 'zenity', 'vulkaninfo'].every((b) => befehle[b])) });
    if (altGefunden(altDateien(), HOME) || altVerschoben || laufend.has('alt-aufraeumen')) {
      punkte.push({ id: 'alt-aufraeumen', gruppe: 'system', name: 'Alte Version aufräumen', zweck: 'Eine alte selbstgebaute AIRIS (~/Airis) verdeckt im Menü die neue – wird nur nach ~/airis-alt verschoben, nichts gelöscht', empfohlen: true,
        ...st('alt-aufraeumen', !!altVerschoben), ...(altVerschoben && !laufend.has('alt-aufraeumen') ? { text: `Verschoben nach ${altVerschoben}` } : {}) });
    }
  }
  // --- Sprachmodelle (Vorschlag nach Hardware) ---
  const vorschlag = hw ? modellVorschlag(hw, gpuEinstellung()).modelle : ALLE_SPRACHMODELLE.slice(0, 1);
  for (const m of ALLE_SPRACHMODELLE) {
    const da = modellNamen.has(m.quelle) || modellNamen.has(m.variante);
    const pull = pullStaende().find((x) => x.tag === m.quelle);
    punkte.push({ id: `llm:${m.quelle}`, gruppe: 'modell', name: m.name, zweck: `${m.code ? 'Code-Fenster' : 'Chat-Fenster'}${m.zweck ? ` · ${m.zweck}` : ''}${downloadGb(m, [...modellNamen]) === 0 ? ' · teilt die Gewichte mit einem vorhandenen Modell' : ''}`, gb: downloadGb(m, [...modellNamen]), empfohlen: vorschlag.includes(m),
      status: da ? 'ok' : pull?.laeuft ? 'laeuft' : pull?.fehler ? 'fehler' : 'fehlt', text: pull?.laeuft ? pull.text : pull?.fehler, geladen: pull?.geladen, gesamt: pull?.gesamt });
  }
  // --- Bild/Video ---
  const b = bildStatus();
  punkte.push({ id: 'bild', gruppe: 'modell', name: 'Bild-KI (Z-Image Turbo)', zweck: 'Bilder – Stufe Niedrig/Mittel', gb: 9, empfohlen: true, ...st('bild', b.installiert), ...(b.installation.laeuft ? { status: 'laeuft' as const, text: b.installation.datei, geladen: b.installation.geladen, gesamt: b.installation.gesamt } : {}) });
  punkte.push({ id: 'video', gruppe: 'modell', name: 'Video-KI (Wan 2.2 5B)', zweck: 'Videos – Stufe Niedrig/Mittel', gb: 11, empfohlen: true, ...st('video', b.video.installiert) });
  for (const p of paketStaende()) {
    // gesperrt (z. B. TRELLIS.2 ohne NVIDIA/unter Linux): sichtbar mit Grund, aber nicht installierbar
    punkte.push({ id: `paket:${p.id}`, gruppe: 'modell', name: p.name, zweck: p.zweck, gb: p.gb, empfohlen: p.id === 'flux2' || p.id === 'seedvr2' || p.id === 'ltx',
      status: p.gesperrt ? 'manuell' : p.bereit ? 'ok' : p.laeuft ? 'laeuft' : p.fehler ? 'fehler' : 'fehlt', text: p.gesperrt ?? (p.laeuft ? p.datei : p.fehler), geladen: p.geladen, gesamt: p.gesamt });
  }
  // --- Werkzeuge ---
  const w = werkzeugStaende();
  for (const id of ['ffmpeg', 'whisper', 'blender', 'godot'] as const) {
    const x = w[id];
    punkte.push({ id: `werkzeug:${id}`, gruppe: 'werkzeug', name: { ffmpeg: 'ffmpeg (Videoschnitt)', whisper: 'Spracherkennung (Whisper)', blender: 'Blender (3D)', godot: 'Godot 4.7 (Spiele)' }[id], zweck: { ffmpeg: 'Videos schneiden, zusammenfügen', whisper: 'Untertitel, Diktat', blender: '3D-Modelle', godot: 'Spiele bauen und testen' }[id], gb: x.gb, empfohlen: id === 'ffmpeg' || id === 'whisper',
      status: x.installiert ? 'ok' : x.laeuft ? 'laeuft' : x.fehler ? 'fehler' : 'fehlt', text: x.laeuft ? x.text : x.fehler, geladen: x.geladen, gesamt: x.gesamt });
  }
  // --- Spracherkennung nach Hardware + Weckwort-Detektor (0.21) ---
  const sp = spracheStand();
  const sttText = sttPunktText(sp.empfehlung);
  punkte.push({ id: 'sprache:stt', gruppe: 'werkzeug', name: sttText.name, zweck: `${sttText.zweck} · aktiv: ${sp.wahl.engine} ${sp.wahl.modell} (${sp.wahl.geraet === 'cuda' ? 'GPU' : `CPU, ${sp.wahl.threads} Threads`})`, gb: sttText.gb, empfohlen: true,
    status: sp.stt.laeuft ? 'laeuft' : sp.stt.fehler ? 'fehler' : sp.sttOk ? 'ok' : 'fehlt',
    text: sp.stt.laeuft ? sp.stt.text : sp.stt.fehler ?? (sp.qwenKaputt ? (sp.sttOk ? 'Whisper large-v3 (Qwen3-ASR scheiterte)' : `Qwen3-ASR scheiterte: ${sp.qwenKaputt.slice(0, 120)}`) : undefined) });
  const test = sp.weckwortInfo?.test?.['0.5'];
  punkte.push({ id: 'sprache:weckwort', gruppe: 'werkzeug', name: 'Weckwort „Hey AIRIS“ (openWakeWord)', zweck: 'Eigener Detektor vor der Erkennung – „Hey Iris“ und normales Reden lösen nichts mehr aus. Wird lokal mit Piper-Stimmen trainiert (einige Minuten).', gb: 0.4, empfohlen: true,
    status: sp.weckwort.laeuft ? 'laeuft' : sp.weckwort.fehler ? 'fehler' : sp.weckwortOk ? 'ok' : 'fehlt',
    text: sp.weckwort.laeuft ? sp.weckwort.text : sp.weckwort.fehler ?? (test ? `Treffer ${Math.round(test.trefferquote * 100)} % · Fehlalarme ${Math.round(Math.max(test.fehlalarmeVerwechsler, test.fehlalarmeSaetze) * 100)} %` : undefined) });
  punkte.push({ id: 'ton:stimmen', gruppe: 'werkzeug', name: 'Stimmen (Qwen3-TTS)', zweck: 'Vorlesen im Chat, Anime-Stimmen', gb: 8, empfohlen: true, ...st('ton:stimmen', stimmenBereit()) });
  punkte.push({ id: 'ton:musik', gruppe: 'werkzeug', name: 'Musik (ACE-Step)', zweck: 'Anime-Musik', gb: 6, empfohlen: false, ...st('ton:musik', musikBereit()) });
  if (hatNvidia()) {
    const t = trainingStand();
    punkte.push({ id: 'training', gruppe: 'werkzeug', name: 'Training (musubi-tuner)', zweck: 'Eigene Figuren/Stile als LoRA trainieren (NVIDIA)', gb: 20, empfohlen: false,
      status: t.bereit ? 'ok' : t.installiertLaeuft ? 'laeuft' : t.fehler ? 'fehler' : 'fehlt', text: t.installiertLaeuft ? t.text : t.fehler });
  }
  let erledigt = false;
  try { erledigt = JSON.parse(readFileSync(MERKER, 'utf8')).erledigt === true; } catch { /* erster Start */ }
  return { punkte, erledigt, laeuft: [...laufend.values()].some((l) => !l.fehler) || punkte.some((p) => p.status === 'laeuft') };
}

async function ausfuehren(id: string) {
  laufend.set(id, { text: 'Startet …' }); melde();
  const text = (t: string) => { laufend.set(id, { text: t }); melde(); };
  try {
    if (id === 'ollama') {
      if (WIN) {
        const ziel = join(DATA_DIR, 'downloads', 'OllamaSetup.exe');
        mkdirSync(join(DATA_DIR, 'downloads'), { recursive: true });
        await ladeDatei('https://ollama.com/download/OllamaSetup.exe', ziel, (g, t) => text(`Lade Ollama … ${t ? Math.round((g / t) * 100) : 0} %`));
        text('Installiert Ollama …');
        await new Promise<void>((ok, f) => { const p = spawn(ziel, ['/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES'], { windowsHide: true }); p.on('exit', (c) => (c === 0 ? ok() : f(new Error(`Installer-Code ${c}`)))); p.on('error', f); });
      } else {
        text('Installiert Ollama (Passwortdialog) …');
        await alsRoot('curl -fsSL https://ollama.com/install.sh | sh');
      }
      for (let i = 0; i < 30 && !ollamaLaeuft; i++) { await new Promise((r) => setTimeout(r, 1000)); await pruefeOllama(); }
    } else if (id === 'ollama-tempo' && WIN) {
      for (const [k, v] of [['OLLAMA_FLASH_ATTENTION', '1'], ['OLLAMA_KV_CACHE_TYPE', 'q8_0']]) await new Promise<void>((ok, f) => execFile('setx', [k, v], { windowsHide: true }, (e) => (e ? f(e) : ok())));
      laufend.set(id, { text: '', fehler: 'Gesetzt – bitte Ollama einmal beenden (Symbol unten rechts) und neu starten.' }); melde(); return;
    } else if (id === 'vulkan') {
      text('Installiert Mesa-Vulkan (Passwortdialog) …');
      await alsRoot(await aptSkript(['mesa-vulkan-drivers', 'libvulkan1']));
      await scanne();
    } else if (id === 'amd-runpm') {
      text('Setzt amdgpu.runpm=0 (Passwortdialog) …');
      await alsRoot(runpmSkript(!!befehle.kernelstub));
      runpmFrisch = true;                                   // Punkt zeigt jetzt „Neustart nötig“
    } else if (id === 'alt-aufraeumen') {
      text('Verschiebt die alte Version …');
      const auf = aufraeumPlan(HOME, daIst);
      mkdirSync(auf.ziel, { recursive: true });
      for (const s of auf.schritte) renameSync(s.von, s.nach);          // nur verschieben, nie löschen
      altVerschoben = auf.ziel.replace(HOME, '~');
    } else if (id === 'llm-dienst' && WIN) {
      await llmWinEinrichten(text);
      await pruefeOllama();
      variantenPruefen();
    } else if (id === 'ollama-rueckfall' && WIN) {
      text('Schaltet Ollama wieder ein …');
      await llmWinZuOllama();
      for (let i = 0; i < 30 && (llmDienst || !ollamaLaeuft); i++) { await new Promise((r) => setTimeout(r, 1000)); await pruefeOllama(); }
    } else if (id === 'llm-dienst') {
      if (!existsSync(LLM_SKRIPT)) throw new Error('AIRIS-LLM ist in dieser Version nicht enthalten (nur in der installierten App).');
      text(`Installiert llama.cpp ${LLAMA_CPP.version} und den Dienst (Passwortdialog) …`);
      await alsRoot(llmDienstSkript(llmSoll(), llmUnitText(process.execPath, LLM_SKRIPT)));
      for (let i = 0; i < 30 && !llmDienst; i++) { await new Promise((r) => setTimeout(r, 1000)); await pruefeOllama(); }
      if (!llmDienst) throw new Error('AIRIS-LLM antwortet nicht – Protokoll: journalctl -u airis-llm');
      variantenPruefen();
    } else if (id === 'ollama-rueckfall') {
      text('Schaltet Ollama wieder ein (Passwortdialog) …');
      await alsRoot(ollamaRueckfallSkript());
      for (let i = 0; i < 30 && (llmDienst || !ollamaLaeuft); i++) { await new Promise((r) => setTimeout(r, 1000)); await pruefeOllama(); }
    } else if (id === 'ollama-dienst') {
      text('Richtet den Ollama-Dienst ein (Passwortdialog) …');
      await alsRoot(dropinSkript(ollamaOverride()));
    } else if (id === 'pakete') {
      text('Installiert Systemprogramme (Passwortdialog) …');
      await alsRoot(await aptSkript(['ffmpeg', 'ripgrep', 'gh', 'zenity', 'vulkan-tools']));
    } else if (id.startsWith('llm:')) {
      const quelle = id.slice(4);
      laufend.delete(id); melde();
      const f = await ollamaPull(quelle, 'einrichtung', async () => { variantenPruefen(); });
      if (f) throw new Error(f);
    } else if (id === 'bild' || id === 'video') {
      laufend.delete(id); melde();
      await bildInstallieren(id);
      const s = bildStatus();
      if (id === 'bild' ? !s.installiert : !s.video.installiert) throw new Error(s.installation.fehler || 'nicht vollständig');
    } else if (id.startsWith('paket:')) {
      const p = id.slice(6);
      if (!istPaket(p)) throw new Error('Unbekanntes Paket');
      const gesperrt = paketStaende().find((x) => x.id === p)?.gesperrt;
      if (gesperrt) throw new Error(gesperrt);
      laufend.delete(id); melde();
      paketLaden(p);
      await new Promise((r) => setTimeout(r, 300));   // TRELLIS.2 meldet „läuft“ erst nach dem Start
      while (paketStaende().find((x) => x.id === p)?.laeuft) await new Promise((r) => setTimeout(r, 1500));
      if (!paketBereit(p)) throw new Error(paketStaende().find((x) => x.id === p)?.fehler ?? 'nicht vollständig');
    } else if (id.startsWith('werkzeug:')) {
      const w = id.slice(9) as 'ffmpeg' | 'whisper' | 'blender';
      laufend.delete(id); melde();
      await werkzeugInstallieren(w);
      if (!werkzeugDa(w)) throw new Error(werkzeugStaende()[w].fehler ?? 'nicht vollständig');
    } else if (id === 'training') {
      laufend.delete(id); melde();
      await trainingInstallieren();
      const t = trainingStand();
      if (!t.bereit) throw new Error(t.fehler ?? 'nicht vollständig');
    } else if (id === 'sprache:stt' || id === 'sprache:weckwort') {
      laufend.delete(id); melde();
      await (id === 'sprache:stt' ? sttInstallieren() : weckwortInstallieren());
      const s = spracheStand();
      const f = id === 'sprache:stt' ? s.stt.fehler : s.weckwort.fehler;
      if (f) throw new Error(f);
    } else if (id.startsWith('ton:')) {
      text('Richtet die Python-Umgebung ein (mehrere GB) …');
      await tonInstallieren(id.slice(4) as 'stimmen' | 'musik');
      if (id === 'ton:stimmen') {
        // Stimme gleich mit vorbereiten (lädt einmalig das Stimmmodell) – sonst blockiert das erste Vorlesen Chat und Grafikkarte
        text('Bereitet die Anime-Stimme vor (lädt einmalig das Stimmmodell, ≈4 GB) …');
        await stimmeVorbereiten();
      }
    } else throw new Error(`Unbekannter Schritt ${id}`);
    laufend.delete(id);
  } catch (e) {
    laufend.set(id, { text: '', fehler: String((e as Error).message) });
  } finally {
    await aktualisieren();
  }
}

let kette: Promise<void> = Promise.resolve();
/** Einen Schritt (id) oder „alles“ (optionen.ids = Liste) nacheinander ausführen – Downloads blockieren sich nicht gegenseitig. */
export async function einrichtungSchritt(schritt: string, optionen?: Record<string, unknown>) {
  if (schritt === 'fertig') { writeFileSync(MERKER, JSON.stringify({ erledigt: true, zeit: Date.now() })); melde(); return; }
  if (schritt === 'pruefen') { await scanne(); await aktualisieren(); return; }
  const ids = schritt === 'alles' ? (Array.isArray(optionen?.ids) ? (optionen!.ids as string[]) : []) : [schritt];
  for (const id of ids) { laufend.set(id, { text: 'Wartet …' }); }
  melde();
  for (const id of ids) kette = kette.then(() => ausfuehren(id));
  await kette;
}

async function aktualisieren() {
  await Promise.all([pruefeOllama(), pruefeModelle()]);
  if (LINUX) befehle = Object.fromEntries(await Promise.all(['vulkaninfo', 'ffmpeg', 'rg', 'gh', 'zenity', 'kernelstub'].map(async (b) => [b, await hatBefehl(b)] as const)));
  melde();
}
void aktualisieren();
// Ollama kann beim Start kurz beschäftigt sein (Varianten anlegen) – solange nicht erreichbar, regelmäßig neu prüfen
setInterval(() => { if (!ollamaLaeuft || !modellNamen.size) void aktualisieren(); }, 10_000).unref();
// Fortschritt aller Installer zusammenführen (gedrosselt), damit Assistent und Downloads-Seite live mitlaufen
let drossel: NodeJS.Timeout | undefined;
const gedrosselt = () => { if (!drossel) drossel = setTimeout(() => { drossel = undefined; melde(); }, 500); };
// hardwareEvents: neue Kartenwahl/Arbeitsweise → „Ollama für deine Grafikkarten“ sofort neu mit dem Override vergleichen
for (const e of [einstellungsEvents, bildEvents, modellEvents, werkzeugEvents, trainingEvents, tonEvents, hardwareEvents, spracheEvents]) for (const n of ['aenderung', 'status', 'pull', 'modelle', 'stand']) e.on(n, gedrosselt);
einstellungsEvents.on('modelle', () => void pruefeModelle().then(melde));
setInterval(() => { if ([...laufend.values()].some((l) => !l.fehler)) melde(); }, 1500).unref();
