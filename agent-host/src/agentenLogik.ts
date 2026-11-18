// Eigene Agenten, Plugins und MCP-Server wie bei Claude Code – reine Logik (testbar).
// Agenten-Dateien haben dasselbe Format wie Claude Codes `.claude/agents/<name>.md`:
//   ---
//   name: uebersetzer
//   description: Übersetzt Texte ins Englische. Benutzen, wenn …
//   tools: Read, Write
//   model: inherit
//   ---
//   Systemprompt des Agenten …

export interface EigenerAgent { name: string; description: string; prompt: string; tools?: string[]; model?: string; quelle?: 'nutzer' | 'projekt' }

/** Liest eine Agenten-Datei (YAML-Kopf + Prompt). Ungültig (kein Kopf, keine Beschreibung, kein Prompt) → null. */
export function parseAgentDatei(text: string, dateiname = ''): EigenerAgent | null {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const kopf: Record<string, string> = {};
  let letzter = '';
  for (const zeile of m[1].split(/\r?\n/)) {
    const z = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(zeile);
    const punkt = /^\s+-\s+(.+)$/.exec(zeile);          // YAML-Liste („tools:“ und darunter „  - Read“)
    if (z) { letzter = z[1].toLowerCase(); kopf[letzter] = z[2].trim().replace(/^["']|["']$/g, ''); }
    else if (punkt && letzter) kopf[letzter] = [kopf[letzter], punkt[1].trim()].filter(Boolean).join(', ');
  }
  const name = (kopf.name || dateiname.replace(/\.md$/i, '')).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const prompt = m[2].trim();
  if (!name || !kopf.description || !prompt) return null;
  const tools = kopf.tools ? kopf.tools.replace(/^\[|\]$/g, '').split(',').map((t) => t.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : undefined;
  return { name, description: kopf.description, prompt, ...(tools?.length ? { tools } : {}), ...(kopf.model ? { model: kopf.model } : {}) };
}

/** Agenten-Datei schreiben (Gegenstück zu parseAgentDatei). */
export function agentDateiText(a: EigenerAgent): string {
  const kopf = [`name: ${a.name}`, `description: ${a.description.replace(/\r?\n/g, ' ')}`];
  if (a.tools?.length) kopf.push(`tools: ${a.tools.join(', ')}`);
  if (a.model) kopf.push(`model: ${a.model}`);
  return `---\n${kopf.join('\n')}\n---\n\n${a.prompt.trim()}\n`;
}

/** Projekt-Agenten überschreiben gleichnamige Nutzer-Agenten (wie bei Claude Code). */
export function agentenZusammenfuehren(nutzer: EigenerAgent[], projekt: EigenerAgent[]): EigenerAgent[] {
  const m = new Map<string, EigenerAgent>();
  for (const a of nutzer) m.set(a.name, { ...a, quelle: 'nutzer' });
  for (const a of projekt) m.set(a.name, { ...a, quelle: 'projekt' });
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Passender eigener Agent zu einer Rolle aus dem Chat („Übersetzer“ → uebersetzer). */
export function agentFuerRolle(agenten: EigenerAgent[], rolle: string): EigenerAgent | undefined {
  const n = rolle.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return agenten.find((a) => a.name === n) ?? agenten.find((a) => a.name.replace(/[-_]/g, '') === n.replace(/[-_]/g, ''));
}

export type McpServer =
  | { type?: 'stdio'; command: string; args?: string[]; env?: Record<string, string> }
  | { type: 'http' | 'sse'; url: string; headers?: Record<string, string> };

/**
 * Eigene MCP-Server aus ~/.airis/mcp.json – gleiches Format wie Claudes `.mcp.json` ({"mcpServers": {...}}).
 * Nur gültige Einträge; der Name „airis“ ist reserviert.
 */
export function mcpAusJson(j: unknown): Record<string, McpServer> {
  const roh = (j && typeof j === 'object' && 'mcpServers' in (j as object) ? (j as { mcpServers: unknown }).mcpServers : j) as Record<string, unknown> | undefined;
  const aus: Record<string, McpServer> = {};
  if (!roh || typeof roh !== 'object') return aus;
  const textListe = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : undefined);
  const textMap = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, v]) => typeof v === 'string')) as Record<string, string> : undefined);
  for (const [name, wert] of Object.entries(roh)) {
    if (!/^[\w-]{1,40}$/.test(name) || name.toLowerCase() === 'airis' || !wert || typeof wert !== 'object') continue;
    const w = wert as Record<string, unknown>;
    if ((w.type === 'http' || w.type === 'sse') && typeof w.url === 'string' && /^https?:\/\//.test(w.url)) {
      aus[name] = { type: w.type, url: w.url, ...(textMap(w.headers) ? { headers: textMap(w.headers)! } : {}) };
    } else if (typeof w.command === 'string' && w.command.trim() && (w.type === undefined || w.type === 'stdio')) {
      aus[name] = { command: w.command, ...(textListe(w.args) ? { args: textListe(w.args)! } : {}), ...(textMap(w.env) ? { env: textMap(w.env)! } : {}) };
    }
  }
  return aus;
}

/** Kurze Liste für Systemprompts: welche eigenen Agenten es gibt. */
export function agentenUebersicht(agenten: EigenerAgent[]): string {
  if (!agenten.length) return '';
  return `Eigene Agenten (als Unteragent nutzbar): ${agenten.slice(0, 20).map((a) => `${a.name} – ${a.description.slice(0, 120)}`).join('; ')}`;
}

/** Will der Nutzer einen Agenten oder Skill ANLEGEN (→ Wächter im Chat: Werkzeug muss wirklich aufgerufen werden)? */
export function willErstellen(text: string): 'agent_erstellen' | 'skill_erstellen' | undefined {
  const t = text.toLowerCase();
  if (/^(was|wie|warum|wieso|welche|erklär|erklaer)\b/.test(t.trim())) return undefined;
  const machen = /(erstell|leg\w* .*an\b|anleg|bau|mach|schreib|speicher|create|make)/;
  if (machen.test(t) && /\bagent(en)?\b/.test(t)) return 'agent_erstellen';
  if ((machen.test(t) && /\bskill/.test(t)) || /merk dir,? wie/.test(t)) return 'skill_erstellen';
  return undefined;
}

export interface Rueckfrage { question: string; header: string; multiSelect: boolean; options: { label: string; description: string }[] }

/**
 * Fragen für die Rückfrage-Karte aus dem, was ein lokales Modell liefert: Liste, JSON-Text (Qwen schickt `questions`
 * als String – Claudes AskUserQuestion lehnte das 6× ab), einzelnes Objekt oder nur Text; Optionen auch als Strings.
 */
export function fragenNormalisieren(x: unknown): Rueckfrage[] {
  let roh: unknown = x;
  for (let i = 0; i < 2 && typeof roh === 'string'; i++) { try { roh = JSON.parse(roh as string); } catch { break; } }
  if (typeof roh === 'string') roh = [{ question: roh }];
  if (roh && typeof roh === 'object' && !Array.isArray(roh)) roh = 'questions' in (roh as object) ? fragenNormalisieren((roh as { questions: unknown }).questions) : [roh];
  if (!Array.isArray(roh)) return [];
  return roh.slice(0, 4).map((f): Rueckfrage | null => {
    if (typeof f === 'string') return { question: f, header: '', multiSelect: false, options: [] };
    if (!f || typeof f !== 'object') return null;
    const o = f as Record<string, unknown>;
    const frage = String(o.question ?? o.frage ?? o.text ?? '').trim();
    if (!frage) return null;
    const optionen = (Array.isArray(o.options ?? o.optionen) ? (o.options ?? o.optionen) as unknown[] : []).slice(0, 6)
      .map((p) => (typeof p === 'string' ? { label: p, description: '' } : p && typeof p === 'object' ? { label: String((p as Record<string, unknown>).label ?? (p as Record<string, unknown>).name ?? ''), description: String((p as Record<string, unknown>).description ?? '') } : null))
      .filter((p): p is { label: string; description: string } => !!p && !!p.label.trim());
    return { question: frage, header: String(o.header ?? '').slice(0, 20), multiSelect: o.multiSelect === true || o.multiSelect === 'true', options: optionen };
  }).filter((f): f is Rueckfrage => !!f);
}
