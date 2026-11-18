// Eigene Agenten, Projekt-Skills, Plugins und MCP-Server von der Platte lesen (wie Claude Code):
//   Nutzer-Agenten  ~/.airis/claude/agents/<name>.md      Projekt-Agenten  <projekt>/.claude/agents/<name>.md
//   Nutzer-Skills   ~/.airis/claude/skills/<name>/SKILL.md Projekt-Skills   <projekt>/.claude/skills/<name>/SKILL.md
//   Plugins         ~/.airis/claude/plugins/<name>/.claude-plugin/plugin.json
//   MCP-Server      ~/.airis/mcp.json  ({"mcpServers": {...}}, Format wie Claudes .mcp.json)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
