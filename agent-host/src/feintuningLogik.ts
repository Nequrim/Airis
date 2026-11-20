// Sprachmodell feintunen (0.21), reine Logik ohne Node-Abhängigkeiten (testbar in ui/src/lib/feintuning.test.ts):
//  - Trainingsdaten (JSONL im Chat-Format) prüfen und aus anderen Formaten umwandeln (ShareGPT, Alpaca, prompt/completion)
//  - Gedächtnis + Lektionen von AIRIS in Chat-Beispiele verwandeln
//  - Trainingsplan je Grafikspeicher (bf16-LoRA, wenn sie passt, sonst QLoRA 4 Bit; 14B ist auf 12 GB knapp)
//  - Namen (airis-ft-<name>), Export-Dateiname und die Bodies für Ollamas /api/create
// Trainiert wird auf dem Windows-PC (NVIDIA/CUDA, Unsloth). Unter Linux (RX 580, nur Vulkan) gibt es nur den Hinweis und
// das Einbinden fertiger Adapter – Begründung in docs/CHANGELOG-0.21.md.
import { sauber, type Fakt } from './gedaechtnisLogik.js';
import type { Lektion } from './lektionenLogik.js';

// ---------- Datensatz ----------

export type Rolle = 'system' | 'user' | 'assistant';
export interface Nachricht { role: Rolle; content: string }
export interface Beispiel { messages: Nachricht[] }
export interface ZeilenFehler { zeile: number; grund: string }
export interface DatensatzPruefung {
  beispiele: Beispiel[];
  /** fehlerhafte Zeilen (höchstens FEHLER_MAX werden einzeln aufgeführt) */ fehler: ZeilenFehler[];
  fehlerAnzahl: number;
  doppelt: number;
  /** grobe Token-Schätzung aller Beispiele (Zeichen / 3,5) */ token: number;
  /** erkannte Formate mit Anzahl, z. B. { chat: 120, alpaca: 3 } */ formate: Record<string, number>;
}

export const MIN_BEISPIELE = 10;
export const EMPFOHLEN_BEISPIELE = 100;
export const MAX_BEISPIELE = 50_000;
export const FEHLER_MAX = 20;
/** Längere Beispiele werden beim Training ohnehin abgeschnitten; extrem lange Zeilen sind meist kaputte Daten. */
export const MAX_ZEICHEN_BEISPIEL = 60_000;

const ROLLEN: Record<string, Rolle | null> = {
  system: 'system', user: 'user', human: 'user', nutzer: 'user', prompter: 'user',
  assistant: 'assistant', gpt: 'assistant', model: 'assistant', bot: 'assistant', airis: 'assistant',
  // Werkzeug-Aufrufe/-Ergebnisse lassen sich nicht sinnvoll als reiner Text lernen → werden ausgelassen
  tool: null, function: null, ipython: null,
};

/** Inhalt als Text: String oder OpenAI-Teile [{type:'text', text}] (Bilder werden ausgelassen). */
function textVon(c: unknown): string | null {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    const teile = c.map((t) => (typeof t === 'string' ? t : t && typeof t === 'object' && typeof (t as { text?: unknown }).text === 'string' ? (t as { text: string }).text : '')).filter(Boolean);
    return teile.length ? teile.join('\n') : null;
  }
  return null;
}

/**
 * Ein Objekt (eine JSONL-Zeile) → Chat-Beispiel. Unterstützt:
 *  - Chat:     {"messages":[{"role":"user","content":"…"},{"role":"assistant","content":"…"}]}  (BauBot, OpenAI, Unsloth)
 *  - ShareGPT: {"conversations":[{"from":"human","value":"…"},{"from":"gpt","value":"…"}]}
 *  - Alpaca:   {"instruction":"…","input":"…","output":"…"}
 *  - Paare:    {"prompt":"…","completion":"…"} bzw. {"prompt":"…","response":"…"} / {"question":"…","answer":"…"}
 * Regeln: nur system/user/assistant, System nur am Anfang, gleiche Rollen hintereinander werden zusammengefasst,
 * mindestens eine Nutzer-Nachricht, am Ende eine Antwort (folgt danach nichts mehr, wird der Rest abgeschnitten).
 */
export function zuBeispiel(o: unknown): { beispiel: Beispiel; format: string } | { fehler: string } {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { fehler: 'kein JSON-Objekt' };
  const x = o as Record<string, unknown>;
  let roh: { rolle: unknown; inhalt: unknown }[];
  let format: string;
  if (Array.isArray(x.messages)) {
    format = 'chat';
    roh = x.messages.map((m) => ({ rolle: (m as Record<string, unknown>)?.role, inhalt: (m as Record<string, unknown>)?.content }));
  } else if (Array.isArray(x.conversations)) {
    format = 'sharegpt';
    roh = x.conversations.map((m) => { const n = m as Record<string, unknown>; return { rolle: n?.from ?? n?.role, inhalt: n?.value ?? n?.content }; });
  } else if (typeof x.instruction === 'string' && typeof x.output === 'string') {
    format = 'alpaca';
    const eingabe = typeof x.input === 'string' && x.input.trim() ? `${x.instruction}\n\n${x.input}` : x.instruction;
    roh = [...(typeof x.system === 'string' ? [{ rolle: 'system', inhalt: x.system }] : []), { rolle: 'user', inhalt: eingabe }, { rolle: 'assistant', inhalt: x.output }];
  } else if (typeof (x.prompt ?? x.question) === 'string' && typeof (x.completion ?? x.response ?? x.answer) === 'string') {
    format = 'paar';
    roh = [{ rolle: 'user', inhalt: x.prompt ?? x.question }, { rolle: 'assistant', inhalt: x.completion ?? x.response ?? x.answer }];
  } else return { fehler: 'unbekanntes Format (erwartet "messages", "conversations", "instruction/output" oder "prompt/completion")' };

  const msgs: Nachricht[] = [];
  for (const [i, r] of roh.entries()) {
    const name = typeof r.rolle === 'string' ? r.rolle.toLowerCase().trim() : '';
    if (!(name in ROLLEN)) return { fehler: `Nachricht ${i + 1}: unbekannte Rolle „${String(r.rolle).slice(0, 20)}“` };
    const rolle = ROLLEN[name];
    if (!rolle) continue;
    const text = textVon(r.inhalt);
    if (text === null) return { fehler: `Nachricht ${i + 1}: Inhalt ist kein Text` };
    const t = text.replace(/\r\n/g, '\n').trim();
    if (!t) continue;
    if (rolle === 'system' && msgs.some((m) => m.role !== 'system')) return { fehler: `Nachricht ${i + 1}: System-Nachricht nur am Anfang erlaubt` };
    const letzte = msgs[msgs.length - 1];
    if (letzte && letzte.role === rolle) letzte.content += `\n\n${t}`;
    else msgs.push({ role: rolle, content: t });
  }
  if (!msgs.some((m) => m.role === 'user')) return { fehler: 'keine Nutzer-Nachricht' };
  while (msgs.length && msgs[msgs.length - 1].role !== 'assistant') msgs.pop();
  if (!msgs.some((m) => m.role === 'user') || !msgs.length) return { fehler: 'keine Antwort (assistant) nach der Nutzer-Nachricht' };
  const erste = msgs.findIndex((m) => m.role !== 'system');
  if (msgs[erste].role !== 'user') return { fehler: 'das Gespräch beginnt mit einer Antwort statt mit dem Nutzer' };
  if (msgs.reduce((s, m) => s + m.content.length, 0) > MAX_ZEICHEN_BEISPIEL) return { fehler: `Beispiel länger als ${MAX_ZEICHEN_BEISPIEL} Zeichen` };
  return { beispiel: { messages: msgs }, format };
}

export const tokenSchaetzung = (b: Beispiel) => Math.ceil(b.messages.reduce((s, m) => s + m.content.length + 12, 0) / 3.5);
const schluessel = (b: Beispiel) => JSON.stringify(b.messages.map((m) => [m.role, m.content.toLowerCase().replace(/\s+/g, ' ')]));

/** JSONL-Text prüfen und umwandeln. Leere Zeilen und #-Kommentare werden übersprungen, Doppelte entfernt. */
export function pruefeJsonl(text: string): DatensatzPruefung {
  const r: DatensatzPruefung = { beispiele: [], fehler: [], fehlerAnzahl: 0, doppelt: 0, token: 0, formate: {} };
  const gesehen = new Set<string>();
  const zeilen = text.replace(/^﻿/, '').split(/\r?\n/);
  const fehler = (zeile: number, grund: string) => { r.fehlerAnzahl++; if (r.fehler.length < FEHLER_MAX) r.fehler.push({ zeile, grund }); };
  for (const [i, z] of zeilen.entries()) {
    const t = z.trim();
    if (!t || t.startsWith('#') || t.startsWith('//')) continue;
    if (r.beispiele.length >= MAX_BEISPIELE) { fehler(i + 1, `mehr als ${MAX_BEISPIELE} Beispiele – Rest ausgelassen`); break; }
    let o: unknown;
    try { o = JSON.parse(t); } catch { fehler(i + 1, 'kein gültiges JSON'); continue; }
    const b = zuBeispiel(o);
    if ('fehler' in b) { fehler(i + 1, b.fehler); continue; }
    const k = schluessel(b.beispiel);
    if (gesehen.has(k)) { r.doppelt++; continue; }
    gesehen.add(k);
    r.beispiele.push(b.beispiel);
    r.formate[b.format] = (r.formate[b.format] ?? 0) + 1;
    r.token += tokenSchaetzung(b.beispiel);
  }
  return r;
}

export const AIRIS_SYSTEM = 'Du bist AIRIS, die lokale KI-Assistentin deines Menschen. Antworte auf Deutsch, freundlich und knapp.';

const FRAGEN: Record<string, string[]> = {
  person: ['Was weißt du über mich?', 'Erzähl mir, was du über mich weißt.', 'Kennst du mich?'],
  vorliebe: ['Was mag ich?', 'Weißt du, was ich bevorzuge?', 'Was sind meine Vorlieben?'],
  projekt: ['Woran arbeite ich gerade?', 'Was weißt du über meine Projekte?', 'Welche Projekte habe ich?'],
  notiz: ['Was hast du dir notiert?', 'Woran soll ich denken?', 'Was hast du dir gemerkt?'],
};

/**
 * Gedächtnis (Fakten) und Lektionen → Chat-Beispiele. Fakten werden wörtlich übernommen (sie sind schon sauber und in
 * der dritten Person gespeichert) – das Modell lernt so, das Wissen über seinen Menschen ohne Prompt-Block zu kennen.
 * Lektionen werden als „Worauf achtest du bei …?“ gelernt. Alles bleibt lokal.
 */
export function gedaechtnisBeispiele(fakten: Fakt[], lektionen: Lektion[]): Beispiel[] {
  const sys: Nachricht = { role: 'system', content: AIRIS_SYSTEM };
  const aus: Beispiel[] = [];
  const saubere = fakten.map((f) => ({ ...f, text: sauber(f.text) })).filter((f) => f.text.length >= 4);
  for (const [i, f] of saubere.entries()) {
    const fragen = FRAGEN[f.art ?? 'notiz'] ?? FRAGEN.notiz;
    aus.push({ messages: [sys, { role: 'user', content: fragen[i % fragen.length] }, { role: 'assistant', content: `Ich habe mir gemerkt: ${f.text}` }] });
  }
  if (saubere.length >= 2) {
    aus.push({ messages: [sys, { role: 'user', content: 'Was weißt du alles über mich?' }, { role: 'assistant', content: `Das habe ich mir gemerkt:\n${saubere.slice(-30).map((f) => `- ${f.text}`).join('\n')}` }] });
  }
  for (const l of lektionen) {
    const text = sauber(l.text);
    if (!text || !l.schluessel) continue;
    const frage = l.art === 'oeffnen' ? `Öffne ${l.schluessel}.` : `Worauf achtest du, wenn ich sage: „${l.schluessel}“?`;
    const antwort = l.art === 'oeffnen' ? `Aus Erfahrung: ${text}` : `Daraus habe ich gelernt: ${text}`;
    aus.push({ messages: [sys, { role: 'user', content: frage }, { role: 'assistant', content: antwort }] });
  }
  return aus;
}

/** Deterministischer Zufall (gleiche Daten → gleiche Mischung, Tests und Wiederholungen bleiben gleich). */
function mischer(saat: number) {
  let s = saat >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; };
}

/** Mehrere Quellen zusammenführen (ohne Doppelte), mischen und 5 % (höchstens 200) zur Prüfung abzweigen. */
export function aufteilen(quellen: Beispiel[][], saat = 42): { training: Beispiel[]; pruefung: Beispiel[] } {
  const gesehen = new Set<string>();
  const alle: Beispiel[] = [];
  for (const q of quellen) for (const b of q) { const k = schluessel(b); if (!gesehen.has(k)) { gesehen.add(k); alle.push(b); } }
  const zufall = mischer(saat);
  for (let i = alle.length - 1; i > 0; i--) { const j = Math.floor(zufall() * (i + 1)); [alle[i], alle[j]] = [alle[j], alle[i]]; }
  const n = alle.length >= 40 ? Math.min(200, Math.max(2, Math.round(alle.length * 0.05))) : 0;
  return { pruefung: alle.slice(0, n), training: alle.slice(n) };
}

export const alsJsonl = (b: Beispiel[]) => b.map((x) => JSON.stringify(x)).join('\n') + (b.length ? '\n' : '');

// ---------- Basismodelle + Trainingsplan ----------

export type BasisId = 'qwen3.5-4b' | 'qwen3.5-9b' | 'qwen3-14b';
export interface BasisModell {
  id: BasisId; name: string;
  /** Hugging-Face-Repo, das Unsloth lädt (erster Lauf lädt es herunter) */ hf: string;
  /** Repo mit config.json für convert_lora_to_gguf.py */ hfBasis: string;
  /** Modell in Ollama/AIRIS-LLM, auf das der Adapter gesetzt wird (muss dieselbe Architektur haben) */ ollama: string;
  milliarden: number; downloadGB: number;
  /** Grafikspeicher fürs Training (Unsloth-Angaben, Batch 1, Gradient-Checkpointing) */ vramLoraGB: number; vramQloraGB: number;
  /** bf16-LoRA empfohlen statt QLoRA (Unsloth rät bei Qwen3.5 von 4-Bit-Training ab: größere Quantisierungsabweichung) */ qloraAbgeraten: boolean;
  hinweis?: string;
}

export const BASIS_MODELLE: BasisModell[] = [
  { id: 'qwen3.5-4b', name: 'Qwen3.5 4B', hf: 'unsloth/Qwen3.5-4B', hfBasis: 'Qwen/Qwen3.5-4B', ollama: 'qwen3.5:4b', milliarden: 4, downloadGB: 9.3, vramLoraGB: 10, vramQloraGB: 5.5, qloraAbgeraten: true, hinweis: 'Empfohlen für 12 GB: passt als bf16-LoRA (beste Qualität).' },
  { id: 'qwen3.5-9b', name: 'Qwen3.5 9B', hf: 'unsloth/Qwen3.5-9B', hfBasis: 'Qwen/Qwen3.5-9B', ollama: 'qwen3.5:9b', milliarden: 9, downloadGB: 19.3, vramLoraGB: 22, vramQloraGB: 9, qloraAbgeraten: true, hinweis: 'Auf 12 GB nur als QLoRA (4 Bit) – Unsloth rät bei Qwen3.5 davon ab, die Qualität kann leiden.' },
  { id: 'qwen3-14b', name: 'Qwen3 14B', hf: 'unsloth/Qwen3-14B-unsloth-bnb-4bit', hfBasis: 'Qwen/Qwen3-14B', ollama: 'qwen3:14b', milliarden: 14, downloadGB: 10.2, vramLoraGB: 32, vramQloraGB: 11, qloraAbgeraten: false, hinweis: 'Knapp auf 12 GB: QLoRA mit kurzen Beispielen (1024 Token). Qwen3.5 gibt es nicht in 14B.' },
];
export const basisModell = (id: string) => BASIS_MODELLE.find((b) => b.id === id);

export interface TrainingsPlan {
  ok: boolean; basis: BasisId; art: 'lora' | 'qlora'; knapp: boolean;
  seqLaenge: number; batch: number; gradAkk: number; rang: number; alpha: number; epochen: number; lernrate: number; schritte: number;
  /** geschätzter Grafikspeicher in GB */ vramGB: number;
  warnungen: string[]; grund?: string;
}

/** Was Treiber, Desktop und CUDA-Kontext ohnehin belegen. */
export const VRAM_RESERVE_GB = 0.5;

/**
 * Plan je Grafikspeicher: bf16-LoRA, wenn sie mit ≥ 1 GB Luft passt, sonst QLoRA 4 Bit. Unter 2 GB Luft nur 1024 Token je
 * Beispiel; unter 1 GB Luft gilt der Plan als „knapp“; passt nicht einmal QLoRA, ist ok = false.
 */
export function trainingsPlan(basisId: BasisId, vramGB: number, o: { beispiele: number; epochen?: number; rang?: number; token?: number }): TrainingsPlan {
  const b = basisModell(basisId) ?? BASIS_MODELLE[0];
  const warnungen: string[] = [];
  const frei = Math.max(0, vramGB - VRAM_RESERVE_GB);
  const art: 'lora' | 'qlora' = frei - b.vramLoraGB >= 1 ? 'lora' : 'qlora';
  const bedarf = art === 'lora' ? b.vramLoraGB : b.vramQloraGB;
  const luft = frei - bedarf;
  const epochen = Math.max(1, Math.min(10, Math.round(o.epochen ?? (o.beispiele < 100 ? 3 : o.beispiele < 1000 ? 2 : 1))));
  const batch = 1, gradAkk = 8;
  const plan: TrainingsPlan = {
    ok: true, basis: b.id, art, knapp: luft < 1, seqLaenge: luft >= 2 ? 2048 : 1024, batch, gradAkk,
    rang: o.rang ?? 16, alpha: o.rang ?? 16, epochen, lernrate: 2e-4,
    schritte: Math.max(1, Math.ceil((o.beispiele * epochen) / (batch * gradAkk))), vramGB: bedarf, warnungen,
  };
  if (vramGB <= 0) return { ...plan, ok: false, grund: 'Keine NVIDIA-Grafikkarte gefunden – das Training braucht CUDA.' };
  if (luft < 0) return { ...plan, ok: false, grund: `${b.name} braucht als QLoRA etwa ${b.vramQloraGB} GB Grafikspeicher, frei sind etwa ${frei.toFixed(1)} GB.` };
  if (art === 'qlora' && b.qloraAbgeraten) warnungen.push(`${b.name} passt nur als QLoRA (4 Bit). Unsloth rät bei Qwen3.5 davon ab – die Qualität kann leiden. Mehr Qualität: das 4B-Modell als bf16-LoRA.`);
  if (plan.knapp) warnungen.push(`Knapp: nur ~${luft.toFixed(1)} GB Luft. Andere Programme (Spiele, Bild-KI) vorher schließen; lange Beispiele werden auf ${plan.seqLaenge} Token gekürzt.`);
  if (o.beispiele < MIN_BEISPIELE) return { ...plan, ok: false, grund: `Mindestens ${MIN_BEISPIELE} Beispiele nötig (besser ${EMPFOHLEN_BEISPIELE}+).` };
  if (o.beispiele < EMPFOHLEN_BEISPIELE) warnungen.push(`Nur ${o.beispiele} Beispiele – für spürbare Wirkung besser ${EMPFOHLEN_BEISPIELE} oder mehr.`);
  if (o.token && o.beispiele && o.token / o.beispiele > plan.seqLaenge) warnungen.push(`Die Beispiele sind im Schnitt länger als ${plan.seqLaenge} Token und werden gekürzt.`);
  return plan;
}

/** Grobe Dauer in Minuten (RTX 4070 Ti, gemessen an Unsloth-Angaben; nur für die Anzeige). */
export function dauerMinuten(plan: TrainingsPlan): number {
  const b = basisModell(plan.basis) ?? BASIS_MODELLE[0];
  const sekundenJeSchritt = (plan.seqLaenge / 1024) * b.milliarden * (plan.art === 'qlora' ? 0.9 : 0.6) * (plan.gradAkk / 8);
  return Math.max(1, Math.round((plan.schritte * sekundenJeSchritt) / 60));
}

// ---------- Plattform ----------

export interface Moeglichkeit { training: boolean; grund?: string; hinweis?: string }

/**
 * Darf auf diesem Rechner trainiert werden? Nur mit NVIDIA (CUDA). Unter Linux mit AMD (RX 580, gfx803) gibt es kein ROCm,
 * Unsloth/bitsandbytes brauchen CUDA, und llama.cpps „llama-finetune“ kann (Stand b12590) nur Voll-Feintuning in F32:
 * schon ein 0,8B-Modell bräuchte ~13 GB RAM (Gewichte + Gradienten + Adam) – der Linux-PC hat 8 GB. LoRA-Training mit
 * Vulkan gibt es nur im Fork „qvac-fabric-llm.cpp“, auf gfx803 ungetestet. Deshalb: dort nur Adapter einbinden.
 */
export function trainingMoeglich(o: { plattform: string; nvidia: boolean; vramGB: number }): Moeglichkeit {
  if (o.nvidia && o.vramGB >= 6 && o.plattform !== 'darwin') return { training: true };
  const amdLinux = o.plattform === 'linux' && !o.nvidia;
  return {
    training: false,
    grund: o.nvidia ? `Zu wenig Grafikspeicher (${o.vramGB.toFixed(1)} GB, mindestens 6 GB).` : amdLinux
      ? 'GPU-Training ist auf diesem Rechner nicht sinnvoll: Die AMD-Karten (RX 580) haben kein ROCm, die Trainingswerkzeuge brauchen CUDA. llama.cpp kann hier nur Voll-Feintuning auf der CPU – selbst ein 0,8B-Modell bräuchte dafür über 12 GB Arbeitsspeicher.'
      : 'Training braucht eine NVIDIA-Grafikkarte (CUDA).',
    hinweis: 'Trainiere auf dem Windows-PC (RTX 4070 Ti), exportiere dort den Adapter und binde ihn hier unter „Adapter einbinden“ ein – er läuft dann mit demselben Basismodell.',
  };
}

// ---------- Namen + Ollama ----------

export const FT_PRAEFIX = 'airis-ft-';

/** „Mein Stil!“ → „airis-ft-mein-stil“ (Ollama-tauglich: klein, a–z 0–9 -, höchstens 40 Zeichen hinter dem Präfix). */
export function adapterName(eingabe: string): string {
  const s = eingabe.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss')
    .replace(/^airis-ft-/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return FT_PRAEFIX + (s || 'modell');
}

/** Exportierte Adapter-Datei: Name und Basis stehen im Dateinamen, damit der Linux-PC weiß, worauf er gehört. */
export const exportDateiname = (modell: string, basis: BasisId) => `${adapterName(modell)}.${basis}.gguf`;
export function ausExportDateiname(datei: string): { name: string; basis?: BasisId } {
  const n = datei.split(/[\\/]/).pop() ?? '';
  const m = /^(.+?)\.(qwen3\.5-4b|qwen3\.5-9b|qwen3-14b)\.gguf$/i.exec(n);
  if (m) return { name: adapterName(m[1]), basis: m[2].toLowerCase() as BasisId };
  return { name: adapterName(n.replace(/\.gguf$/i, '')) };
}

export const digestGueltig = (d: string) => /^sha256:[0-9a-f]{64}$/.test(d);

/** /api/create: Basismodell + LoRA-Adapter (Ollama und AIRIS-LLM verstehen beide „adapters“). */
export function createAdapterBody(name: string, basis: BasisModell, digest: string, system?: string) {
  if (!digestGueltig(digest)) throw new Error('Ungültige Prüfsumme des Adapters.');
  return { model: adapterName(name), from: basis.ollama, adapters: { 'adapter.gguf': digest }, ...(system?.trim() ? { system: system.trim() } : {}), stream: false };
}

/**
 * /api/create für ein zusammengeführtes Modell (Adapter eingebacken, Q8_0-GGUF): Vorlage und Parameter vom Basismodell
 * übernehmen (/api/show), damit Chat-Format, Denken und Werkzeuge gleich bleiben.
 */
export function createGgufBody(name: string, digest: string, show: { template?: string; parameters?: string; renderer?: string; parser?: string; system?: string }) {
  if (!digestGueltig(digest)) throw new Error('Ungültige Prüfsumme des Modells.');
  const parameter: Record<string, (string | number)[]> = {};
  for (const z of (show.parameters ?? '').split('\n')) {
    const m = /^\s*(\S+)\s+(.+?)\s*$/.exec(z);
    if (!m) continue;
    const w = m[2].replace(/^"(.*)"$/, '$1');
    const zahl = Number(w);
    (parameter[m[1]] ??= []).push(w !== '' && Number.isFinite(zahl) ? zahl : w);
  }
  const p = Object.fromEntries(Object.entries(parameter).map(([k, v]) => [k, k === 'stop' ? v : v[v.length - 1]]));
  return {
    model: adapterName(name), files: { 'model.gguf': digest }, stream: false,
    ...(show.template ? { template: show.template } : {}), ...(Object.keys(p).length ? { parameters: p } : {}),
    ...(show.renderer ? { renderer: show.renderer } : {}), ...(show.parser ? { parser: show.parser } : {}), ...(show.system ? { system: show.system } : {}),
  };
}

/** Fortschrittszeile des Trainingsskripts („AIRIS {json}“) lesen. */
export interface SkriptMeldung { phase?: string; text?: string; schritt?: number; schritte?: number; verlust?: number; datei?: string; fehler?: string }
export function skriptMeldung(zeile: string): SkriptMeldung | null {
  const t = zeile.trim();
  if (!t.startsWith('AIRIS ')) return null;
  try { const m = JSON.parse(t.slice(6)); return m && typeof m === 'object' ? m as SkriptMeldung : null; } catch { return null; }
}

/** Typische Fehlermeldungen von PyTorch/Unsloth in verständliches Deutsch. */
export function fehlerKlartext(text: string): string {
  if (/out of memory|CUDA error: out of memory|OutOfMemoryError/i.test(text)) return 'Der Grafikspeicher reicht nicht. Andere Programme schließen, ein kleineres Basismodell wählen oder kürzere Beispiele verwenden.';
  if (/401|gated|access to model|Repository Not Found/i.test(text)) return 'Das Basismodell ließ sich von Hugging Face nicht laden (Zugriff verweigert oder nicht gefunden).';
  if (/No space left|Errno 28/i.test(text)) return 'Kein Speicherplatz mehr frei (das Basismodell braucht bis zu 20 GB).';
  if (/loras? (?:are )?not (?:yet )?(?:supported|implemented)/i.test(text)) return 'Dieses Basismodell kann in Ollama keine Adapter laden. Bitte erneut mit „Adapter einbacken“ trainieren.';
  return text.slice(0, 400);
}

// ---------- Typen für Protokoll und UI ----------

export interface FeintuningQuellen { /** eigene JSONL-Datei */ datei?: string; /** BauBot training.jsonl */ baubot?: string; /** Gedächtnis + Lektionen von AIRIS */ gedaechtnis: boolean }
export interface FeintuningAuftrag { name: string; basis: BasisId; quellen: FeintuningQuellen; epochen?: number; /** zusätzlich Modell mit eingerechnetem Adapter (Q8_0) erzeugen */ einbacken?: boolean; system?: string }
export interface QuellenBericht { name: string; beispiele: number; fehler: ZeilenFehler[]; fehlerAnzahl: number; doppelt: number; formate: Record<string, number> }
export interface DatenUebersicht { quellen: QuellenBericht[]; gesamt: number; pruefung: number; token: number; plaene: Record<BasisId, TrainingsPlan>; fehler?: string }
export interface FtModell {
  modell: string; basis: BasisId; erstellt: number; beispiele: number;
  /** GGUF-Adapter (für Export) */ adapter?: string; /** Modell mit eingebackenem Adapter? */ eingebacken?: boolean;
  /** in Ollama/AIRIS-LLM vorhanden */ vorhanden?: boolean; export?: string; herkunft: 'trainiert' | 'eingebunden';
}
export interface FeintuningStand {
  plattform: string; moeglichkeit: Moeglichkeit; vramGB: number; gpu?: string;
  bereit: boolean; installation: { laeuft: boolean; text: string; fehler?: string };
  laeuft: boolean; phase: string; text: string; schritt: number; schritte: number; verlust?: number; pruefverlust?: number; start?: number;
  fehler?: string; ergebnis?: string; modelle: FtModell[];
  /** Basismodelle, die in Ollama schon da sind */ basisDa: Partial<Record<BasisId, boolean>>;
  /** gefundene BauBot training.jsonl */ baubot?: string;
}
