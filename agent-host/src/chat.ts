// Chat-Modus: normales Gespräch ohne Werkzeuge, direkt über Ollama /api/chat (Streaming).
// Verläufe liegen als JSON in ~/.airis/chats/<id>.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, OLLAMA } from './env.js';
import { faehigkeiten, maxKontext } from './system.js';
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

const SYSTEM = [
  'Du bist AIRIS, ein hilfreicher Assistent, der komplett lokal auf dem PC des Nutzers läuft.',
  'Antworte in der Sprache des Nutzers, klar und gut strukturiert (Markdown erlaubt, Code in ```-Blöcken).',
].join(' ');

const kontextCache = new Map<string, number | null>();
async function kontextFuer(modell: string): Promise<number | undefined> {
  if (/^lc(18)?-/.test(modell)) return undefined;                   // AIRIS-Varianten haben das Maximum schon eingebaut
  if (!kontextCache.has(modell)) kontextCache.set(modell, await maxKontext(modell));
  return kontextCache.get(modell) ?? undefined;
}

function bildBase64(pfad: string): string | null {
  try { return readFileSync(pfad).toString('base64'); } catch { return null; }
}

const laufend = new Map<string, AbortController>();

export function chatStopp(id: string) { laufend.get(id)?.abort(); }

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
  }
  c.modell = o.modell; c.aktualisiert = Date.now();
  schreib(c);
  senden({ type: 'chatListe', chats: chatListe() });

  const sieht = faehigkeiten(o.modell).includes('vision');
  const denkt = faehigkeiten(o.modell).includes('thinking');
  const nachrichten = [
    { role: 'system', content: o.erwachsen ? `${SYSTEM}
${ERWACHSEN_SYSTEM}` : SYSTEM },
    ...c.nachrichten.filter((n) => !n.fehler).map((n) => {
      const bilder = sieht && n.bilder ? n.bilder.map(bildBase64).filter((b): b is string => !!b) : [];
      return { role: n.rolle, content: n.text, ...(bilder.length ? { images: bilder } : {}) };
    }),
  ];
  const num_ctx = await kontextFuer(o.modell);
  const abort = new AbortController();
  laufend.set(o.id, abort);
  const start = Date.now();
  const antwort: ChatNachricht = { rolle: 'assistant', text: '', denken: '', modell: o.modell };
  try {
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST', signal: abort.signal,
      body: JSON.stringify({
        model: o.modell, messages: nachrichten, stream: true, keep_alive: '30m',
        ...(denkt ? { think: o.aufwand !== 'niedrig' } : {}),
        ...(num_ctx ? { options: { num_ctx } } : {}),
      }),
    });
    if (!r.ok || !r.body) throw new Error(`Ollama: ${r.status} ${await r.text().catch(() => '')}`.trim());
    const dec = new TextDecoder();
    let puffer = '';
    for await (const stueck of r.body as unknown as AsyncIterable<Uint8Array>) {
      puffer += dec.decode(stueck, { stream: true });
      let nl: number;
      while ((nl = puffer.indexOf('\n')) >= 0) {
        const zeile = puffer.slice(0, nl).trim(); puffer = puffer.slice(nl + 1);
        if (!zeile) continue;
        const d = JSON.parse(zeile) as { message?: { content?: string; thinking?: string }; done?: boolean; eval_count?: number; eval_duration?: number; error?: string };
        if (d.error) throw new Error(d.error);
        const t = d.message?.content ?? '', th = d.message?.thinking ?? '';
        if (t || th) {
          antwort.text += t; antwort.denken += th;
          senden({ type: 'chatDelta', id: o.id, text: t || undefined, denken: th || undefined });
        }
        if (d.done && d.eval_count && d.eval_duration) antwort.tps = Math.round(d.eval_count / (d.eval_duration / 1e9));
      }
    }
  } catch (e) {
    if (!abort.signal.aborted) antwort.fehler = String((e as Error).message ?? e);
  } finally {
    laufend.delete(o.id);
    antwort.sekunden = +((Date.now() - start) / 1000).toFixed(1);
    if (!antwort.denken) delete antwort.denken;
    if (antwort.text || antwort.denken || antwort.fehler) c.nachrichten.push(antwort);
    c.aktualisiert = Date.now();
    schreib(c);
    senden({ type: 'chatEnde', id: o.id, nachricht: antwort, fehler: antwort.fehler });
    senden({ type: 'chatListe', chats: chatListe() });
  }
}
