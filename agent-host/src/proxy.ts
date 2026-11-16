// Durchleiter zwischen Claude Code und Ollama (Anthropic-Schnittstelle) für den Aufwand „Niedrig“:
// Claude Code lässt den thinking-Parameter weg, wenn Denken aus ist – qwen3.x denkt dann standardmäßig.
// Hier wird bei Anfragen ohne thinking-Angabe explizit {"type":"disabled"} eingesetzt.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { OLLAMA } from './env.js';

export const PROXY_PREFIX = '/ollama-ohne-denken';

export function ohneDenken(body: string): string {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    if (j && typeof j === 'object' && Array.isArray(j.messages) && !('thinking' in j)) {
      j.thinking = { type: 'disabled' };
      return JSON.stringify(j);
    }
  } catch { /* kein JSON → unverändert */ }
  return body;
}

export async function leiteWeiter(req: IncomingMessage, res: ServerResponse, pfad: string) {
  const teile: Buffer[] = [];
  for await (const d of req) teile.push(d as Buffer);
  let body = Buffer.concat(teile).toString('utf8');
  if (req.method === 'POST' && /\/messages(\?|$)/.test(pfad)) body = ohneDenken(body);
  if (process.env.AIRIS_PROXY_LOG) { try { console.error('[proxy]', pfad, JSON.stringify(JSON.parse(body).thinking)); } catch { /* */ } }
  const kopf: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && !/^(host|content-length|connection|authorization|cookie)$/i.test(k)) kopf[k] = v;
  kopf.authorization = 'Bearer ollama';
  try {
    const r = await fetch(OLLAMA + pfad, { method: req.method, headers: kopf, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body });
    const aus: Record<string, string> = {};
    r.headers.forEach((v, k) => { if (!/^(content-length|content-encoding|transfer-encoding|connection)$/i.test(k)) aus[k] = v; });
    res.writeHead(r.status, aus);
    if (r.body) for await (const s of r.body as unknown as AsyncIterable<Uint8Array>) res.write(s);
    res.end();
  } catch (e) {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: `Ollama nicht erreichbar: ${(e as Error).message}` } }));
  }
}
