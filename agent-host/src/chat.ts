// Chat-Modus: Gespräch mit Werkzeugen (Bild, Web, Dateien, Gedächtnis), direkt über Ollama /api/chat (Streaming).
// Verläufe liegen als JSON in ~/.airis/chats/<id>.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, hostname, release, userInfo } from 'node:os';
import { DATA_DIR, OLLAMA } from './env.js';
import { faehigkeiten, passenderKontext } from './system.js';
import { fakten, automatischMerken } from './gedaechtnis.js';
import { CHAT_WERKZEUGE, fuehreAus } from './chatWerkzeuge.js';
import { quellenZusatz } from './quellen.js';
import type { Aufwand, ChatInfo, ChatNachricht, ServerMsg } from './protocol.js';
import { ERWACHSEN_SYSTEM } from './schutz.js';

const ORDNER = join(DATA_DIR, 'chats');
mkdirSync(ORDNER, { recursive: true });

interface ChatDatei { id: string; titel: string; aktualisiert: number; modell?: string; nachrichten: ChatNachricht[] }

const datei = (id: string) => {
  if (!/^[a-z0-9-]{4,64}$/i.test(id)) throw new Error('Ungültige Chat-ID');
  return join(ORDNER, `${id}.json`);
};
function lies(id: string): ChatDatei | null {
  const f = datei(id);
  try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; }
}
const schreib = (c: ChatDatei) => writeFileSync(datei(c.id), JSON.stringify(c, null, 1));

export function chatListe(): ChatInfo[] {
  const out: ChatInfo[] = [];
  for (const f of readdirSync(ORDNER)) {
    if (!f.endsWith('.json')) continue;
    const c = lies(f.slice(0, -5));
    if (c) out.push({ id: c.id, titel: c.titel, aktualisiert: c.aktualisiert, modell: c.modell });
  }
  return out.sort((a, b) => b.aktualisiert - a.aktualisiert);
}
export const chatVerlauf = (id: string) => lies(id)?.nachrichten ?? [];
export function chatUmbenennen(id: string, titel: string) { const c = lies(id); if (c) { c.titel = titel.slice(0, 120) || c.titel; schreib(c); } }
export function chatLoeschen(id: string) { rmSync(datei(id), { force: true }); }

/** Systemprompt mit allem, was eine „schlaue“ Assistentin wissen sollte: Zeit, PC, Gedächtnis, Werkzeuge. */
function systemPrompt(werkzeuge: boolean): string {
  const jetzt = new Date();
  const datum = jetzt.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const uhr = jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const f = fakten();
  return [
    'Du bist AIRIS, eine kluge, freundliche Assistentin, die komplett lokal auf dem PC des Nutzers läuft.',
    'Antworte in der Sprache des Nutzers – kurz und direkt bei einfachen Fragen, gründlich und gut gegliedert bei komplexen (Markdown erlaubt, Code in ```-Blöcken).',
    'Wenn du nachdenkst, denke auf Deutsch.',
    `Heute ist ${datum}, es ist ${uhr} Uhr (${zone}).`,
    `PC: ${hostname()}, Windows ${release()}, Benutzer ${userInfo().username}, Benutzerordner ${homedir()}.`,
    f.length ? `Was du über den Nutzer weißt:\n${f.map((x) => `- ${x.text}`).join('\n')}` : '',
    werkzeuge
      ? 'Du hast Werkzeuge: Bilder erzeugen, im Web suchen und Seiten lesen, Dateien/Ordner lesen, Fakten merken/vergessen. Nutze sie selbstständig, wenn sie helfen (z. B. Websuche für aktuelle Infos, merken, wenn der Nutzer etwas Persönliches erzählt). Erfinde keine Fakten – suche lieber.'
      : '',
  ].filter(Boolean).join('\n');
}

/** Denken lohnt sich nur bei echten Aufgaben – bei „Hallo“ oder „Wie heiße ich?“ kostet es nur Zeit. */
export function sollDenken(text: string, aufwand: Aufwand): boolean {
  if (aufwand === 'niedrig') return false;
  if (aufwand === 'hoch' || aufwand === 'max') return true;
  const t = text.toLowerCase();
  if (t.length > 280 || /```/.test(t)) return true;
  return /\b(warum|wieso|erkl[äa]r|beweis|berechne|rechne|l[öo]se|analys|vergleich|plan|strategie|optimier|debug|fehler|schritt f[üu]r schritt|code|programm|funktion|algorithm|r[äa]tsel|logik)/.test(t);
}

const kontextCache = new Map<string, number | null>();
async function kontextFuer(modell: string): Promise<number | undefined> {
  if (/^lc(18)?-/.test(modell)) return undefined;                   // AIRIS-Varianten haben den passenden Kontext eingebaut
  if (!kontextCache.has(modell)) kontextCache.set(modell, await passenderKontext(modell));
  return kontextCache.get(modell) ?? undefined;
}

function bildBase64(pfad: string): string | null {
  try { return readFileSync(pfad).toString('base64'); } catch { return null; }
}

/** Kleine Modelle „erfinden“ gern Markdown-Bilder mit fremden URLs – die würden beim Anzeigen fremde Server kontaktieren. */
export const ohneFremdbilder = (t: string) => t.replace(/!\[[^\]]*\]\((?:https?:)?\/\/[^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim();

const laufend = new Map<string, AbortController>();

export function chatStopp(id: string) { laufend.get(id)?.abort(); }

interface OllamaZeile {
  message?: { content?: string; thinking?: string; tool_calls?: { function: { name: string; arguments: Record<string, any> } }[] };
  done?: boolean; eval_count?: number; eval_duration?: number; error?: string;
}

export async function chatSenden(
  o: { id: string; text: string; modell: string; aufwand: Aufwand; bilder?: string[]; neuErzeugen?: boolean; erwachsen?: boolean },
  senden: (m: ServerMsg) => void,
) {
  if (laufend.has(o.id)) throw new Error('In diesem Chat läuft schon eine Antwort.');
  const c: ChatDatei = lies(o.id) ?? { id: o.id, titel: o.text.split('\n')[0].slice(0, 60) || 'Neuer Chat', aktualisiert: Date.now(), nachrichten: [] };
  if (o.neuErzeugen) {
    while (c.nachrichten.length && c.nachrichten[c.nachrichten.length - 1].rolle === 'assistant') c.nachrichten.pop();
  } else {
    c.nachrichten.push({ rolle: 'user', text: o.text, bilder: o.bilder?.length ? o.bilder : undefined });
    automatischMerken(o.text);
  }
  c.modell = o.modell; c.aktualisiert = Date.now();
  schreib(c);
  senden({ type: 'chatListe', chats: chatListe() });

  const kann = faehigkeiten(o.modell);
  const sieht = kann.includes('vision');
  const letzteFrage = [...c.nachrichten].reverse().find((n) => n.rolle === 'user')?.text ?? '';
  const denken = kann.includes('thinking') && sollDenken(letzteFrage, o.aufwand);
  const mitWerkzeugen = kann.includes('tools');
  const sys = systemPrompt(mitWerkzeugen);
  const nachrichten: any[] = [
    { role: 'system', content: o.erwachsen ? `${sys}\n${ERWACHSEN_SYSTEM}` : sys },
    ...c.nachrichten.filter((n) => !n.fehler).map((n) => {
      const bilder = sieht && n.rolle === 'user' && n.bilder ? n.bilder.map(bildBase64).filter((b): b is string => !!b) : [];
      return { role: n.rolle, content: n.text, ...(bilder.length ? { images: bilder } : {}) };
    }),
  ];
  const num_ctx = await kontextFuer(o.modell);
  const abort = new AbortController();
  laufend.set(o.id, abort);
  const start = Date.now();
  const antwort: ChatNachricht = { rolle: 'assistant', text: '', denken: '', modell: o.modell };
  /** Quellen aus Websuche/Webseiten – werden angehängt, falls die Antwort sie nicht nennt */
  const quellen: string[] = [];
  try {
    // Werkzeug-Schleife: höchstens 6 Runden (Modell → Werkzeug → Modell …)
    for (let runde = 0; runde < 6; runde++) {
      const r = await fetch(`${OLLAMA}/api/chat`, {
        method: 'POST', signal: abort.signal,
        body: JSON.stringify({
          model: o.modell, messages: nachrichten, stream: true, keep_alive: '30m',
          ...(kann.includes('thinking') ? { think: denken } : {}),
          ...(mitWerkzeugen ? { tools: CHAT_WERKZEUGE } : {}),
          ...(num_ctx ? { options: { num_ctx } } : {}),
        }),
      });
      if (!r.ok || !r.body) throw new Error(`Ollama: ${r.status} ${await r.text().catch(() => '')}`.trim());
      const dec = new TextDecoder();
      let puffer = '', text = '', gedacht = '';
      const aufrufe: { name: string; arguments: Record<string, any> }[] = [];
      for await (const stueck of r.body as unknown as AsyncIterable<Uint8Array>) {
        puffer += dec.decode(stueck, { stream: true });
        let nl: number;
        while ((nl = puffer.indexOf('\n')) >= 0) {
          const zeile = puffer.slice(0, nl).trim(); puffer = puffer.slice(nl + 1);
          if (!zeile) continue;
          const d = JSON.parse(zeile) as OllamaZeile;
          if (d.error) throw new Error(d.error);
          const t = d.message?.content ?? '', th = d.message?.thinking ?? '';
          if (t || th) {
            text += t; gedacht += th;
            antwort.text += t; antwort.denken += th;
            senden({ type: 'chatDelta', id: o.id, text: t || undefined, denken: th || undefined });
          }
          for (const k of d.message?.tool_calls ?? []) aufrufe.push(k.function);
          if (d.done && d.eval_count && d.eval_duration) antwort.tps = Math.round(d.eval_count / (d.eval_duration / 1e9));
        }
      }
      if (!aufrufe.length) break;
      nachrichten.push({ role: 'assistant', content: text, ...(gedacht ? { thinking: gedacht } : {}), tool_calls: aufrufe.map((f) => ({ function: f })) });
      for (const f of aufrufe) {
        senden({ type: 'chatDelta', id: o.id, werkzeug: { name: f.name, info: '…', laeuft: true } });
        const e = await fuehreAus(f.name, f.arguments ?? {}, !!o.erwachsen);
        if (e.ok && f.name === 'web_suche') quellen.push(...(e.text.match(/https?:\/\/[^\s)\]]+/g) ?? []).slice(0, 3));
        if (e.ok && f.name === 'webseite_lesen' && typeof f.arguments?.url === 'string') quellen.unshift(f.arguments.url);
        (antwort.werkzeuge ??= []).push({ name: f.name, info: e.info, ok: e.ok });
        if (e.bild) (antwort.bilder ??= []).push(e.bild);
        senden({ type: 'chatDelta', id: o.id, werkzeug: { name: f.name, info: e.info, ok: e.ok }, bild: e.bild });
        nachrichten.push({ role: 'tool', tool_name: f.name, content: e.text });
      }
      if (antwort.text && !antwort.text.endsWith('\n')) { antwort.text += '\n\n'; senden({ type: 'chatDelta', id: o.id, text: '\n\n' }); }
    }
    const zusatz = quellenZusatz(antwort.text, quellen);
    if (zusatz) { antwort.text += zusatz; senden({ type: 'chatDelta', id: o.id, text: zusatz }); }
  } catch (e) {
    if (!abort.signal.aborted) antwort.fehler = String((e as Error).message ?? e);
  } finally {
    laufend.delete(o.id);
    antwort.text = ohneFremdbilder(antwort.text);
    antwort.sekunden = +((Date.now() - start) / 1000).toFixed(1);
    if (!antwort.denken) delete antwort.denken;
    if (antwort.text || antwort.denken || antwort.fehler || antwort.bilder) c.nachrichten.push(antwort);
    c.aktualisiert = Date.now();
    schreib(c);
    senden({ type: 'chatEnde', id: o.id, nachricht: antwort, fehler: antwort.fehler });
    senden({ type: 'chatListe', chats: chatListe() });
  }
}
