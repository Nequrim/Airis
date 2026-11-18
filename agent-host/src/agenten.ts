// Eigene Agenten, Projekt-Skills, Plugins und MCP-Server von der Platte lesen (wie Claude Code):
//   Nutzer-Agenten  ~/.airis/claude/agents/<name>.md      Projekt-Agenten  <projekt>/.claude/agents/<name>.md
//   Nutzer-Skills   ~/.airis/claude/skills/<name>/SKILL.md Projekt-Skills   <projekt>/.claude/skills/<name>/SKILL.md
//   Plugins         ~/.airis/claude/plugins/<name>/.claude-plugin/plugin.json
//   MCP-Server      ~/.airis/mcp.json  ({"mcpServers": {...}}, Format wie Claudes .mcp.json)
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLAUDE_HOME, DATA_DIR } from './env.js';
import { agentDateiText, agentenZusammenfuehren, mcpAusJson, parseAgentDatei, type EigenerAgent, type McpServer } from './agentenLogik.js';

export const AGENTEN_ORDNER = join(CLAUDE_HOME, 'agents');
export const EIGENE_SKILLS_ORDNER = join(CLAUDE_HOME, 'skills');
export const PLUGIN_ORDNER = join(CLAUDE_HOME, 'plugins');
export const MCP_DATEI = join(DATA_DIR, 'mcp.json');

function agentenIn(ordner: string): EigenerAgent[] {
  try {
    return readdirSync(ordner).filter((f) => f.toLowerCase().endsWith('.md'))
      .map((f) => { try { return parseAgentDatei(readFileSync(join(ordner, f), 'utf8'), f); } catch { return null; } })
      .filter((a): a is EigenerAgent => !!a);
  } catch { return []; }
}

/** Eigene Agenten des Nutzers und (falls angegeben) des Projekts. */
export function eigeneAgenten(cwd?: string): EigenerAgent[] {
  return agentenZusammenfuehren(agentenIn(AGENTEN_ORDNER), cwd ? agentenIn(join(cwd, '.claude', 'agents')) : []);
}

/** Agent speichern (Einstellungen oder KI). */
export function agentSpeichern(a: EigenerAgent): string {
  mkdirSync(AGENTEN_ORDNER, { recursive: true });
  const datei = join(AGENTEN_ORDNER, `${a.name}.md`);
  writeFileSync(datei, agentDateiText(a));
  return datei;
}

/** Skill-Namen im Projekt (`.claude/skills/<name>/SKILL.md`). */
export function projektSkills(cwd: string): string[] {
  const o = join(cwd, '.claude', 'skills');
  try { return readdirSync(o, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(o, e.name, 'SKILL.md'))).map((e) => e.name); } catch { return []; }
}

/** Lokale Plugins (Claude-Code-Format). */
export function eigenePlugins(): { type: 'local'; path: string }[] {
  try {
    return readdirSync(PLUGIN_ORDNER, { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(PLUGIN_ORDNER, e.name, '.claude-plugin', 'plugin.json')))
      .map((e) => ({ type: 'local' as const, path: join(PLUGIN_ORDNER, e.name) }));
  } catch { return []; }
}

/** Eigene MCP-Server aus ~/.airis/mcp.json (fehlt die Datei: keine). */
export function eigeneMcp(): Record<string, McpServer> {
  try { return mcpAusJson(JSON.parse(readFileSync(MCP_DATEI, 'utf8'))); } catch { return {}; }
}

/** Agent löschen (nur Nutzer-Agenten; Name wird bereinigt). */
export function agentLoeschen(name: string) {
  const n = name.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (n) rmSync(join(AGENTEN_ORDNER, `${n}.md`), { force: true });
}

/** Eigene Skills (von Nutzer/KI angelegt, nicht mitgeliefert) mit Beschreibung. */
export function eigeneSkillsListe(mitgeliefert: Set<string>): { name: string; beschreibung: string }[] {
  try {
    return readdirSync(EIGENE_SKILLS_ORDNER, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !mitgeliefert.has(e.name) && existsSync(join(EIGENE_SKILLS_ORDNER, e.name, 'SKILL.md')))
      .map((e) => {
        const t = readFileSync(join(EIGENE_SKILLS_ORDNER, e.name, 'SKILL.md'), 'utf8');
        return { name: e.name, beschreibung: (/^description:\s*"?(.*?)"?\s*$/m.exec(t)?.[1] ?? '').slice(0, 200) };
      });
  } catch { return []; }
}

/** Eigenen Skill löschen – mitgelieferte nie. */
export function skillLoeschen(name: string, mitgeliefert: Set<string>) {
  const n = name.replace(/[^\w-]/g, '');
  if (!n || mitgeliefert.has(n)) throw new Error('Mitgelieferte Skills können nicht gelöscht werden.');
  rmSync(join(EIGENE_SKILLS_ORDNER, n), { recursive: true, force: true });
}

/** mcp.json als Text (zum Bearbeiten). */
export function mcpText(): string {
  try { return readFileSync(MCP_DATEI, 'utf8'); } catch { return '{\n  "mcpServers": {}\n}\n'; }
}

/** mcp.json speichern – nur gültiges JSON; meldet zurück, welche Einträge AIRIS übernimmt. */
export function mcpSpeichern(text: string): string[] {
  const j = JSON.parse(text);   // wirft bei kaputtem JSON → Fehlermeldung in der Oberfläche
  const gueltig = Object.keys(mcpAusJson(j));
  writeFileSync(MCP_DATEI, JSON.stringify(j, null, 2) + '\n');
  return gueltig;
}

/** Eigene Slash-Befehle wie in Claude Code: <projekt>/.claude/commands/*.md und ~/.airis/claude/commands/*.md. */
export function eigeneBefehle(cwd?: string): { cmd: string; desc: string }[] {
  const aus = new Map<string, string>();
  for (const ordner of [join(CLAUDE_HOME, 'commands'), ...(cwd ? [join(cwd, '.claude', 'commands')] : [])]) {
    try {
      for (const f of readdirSync(ordner).filter((x) => x.toLowerCase().endsWith('.md'))) {
        const t = readFileSync(join(ordner, f), 'utf8');
        const desc = /^description:\s*"?(.*?)"?\s*$/m.exec(t)?.[1] ?? t.replace(/^---[\s\S]*?---\s*/, '').split(/\r?\n/).find((z) => z.trim())?.trim() ?? '';
        aus.set(`/${f.replace(/\.md$/i, '')}`, desc.slice(0, 100) || 'eigener Befehl');
      }
    } catch { /* Ordner fehlt */ }
  }
  return [...aus].map(([cmd, desc]) => ({ cmd, desc }));
}
