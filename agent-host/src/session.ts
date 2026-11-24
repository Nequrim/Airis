// Ein Zug (User-Nachricht → Agent-Antwort) als query() mit resume. Rechte-Abfragen gehen an die UI.
import { createSdkMcpServer, query, tool, type CanUseTool, type Options, type Query, type PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve, dirname, join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { claudeEnv, TOOLS, LOCAL_PROMPT_APPEND, DATA_DIR } from './env.js';
import { claudeProgramm, WIN } from './plattform.js';
import { KATALOG } from './katalog.js';
import { kontextVon, nurDiesesModell } from './system.js';
import { modellAufwaermen } from './modellWaechter.js';
import { airisTools } from './tools.js';
import type { Aufwand, PermissionMode, ServerMsg } from './protocol.js';
import { merkeArtefakte } from './galerie.js';
import { ERWACHSEN_SYSTEM } from './schutz.js';
import { fuerSitzung, fuerSitzungSchlank } from './skilltree.js';
import { werkzeugPfade } from './werkzeuge.js';
import { skillHinweis } from './skilltreeLogik.js';
import { platzFuerSprachmodell } from './vorlesen.js';
import { pcRisiko, istPcAktion, type PcArgs } from './pcLogik.js';
import { aufgabeBeschreibung, aufgabeRisiko } from './aufgabeLogik.js';
import { homedir } from 'node:os';
import { harnessHooks } from './codeHarness.js';
import { codeKarte } from './codeKarte.js';
import { lerne, projektLektionen } from './projektGedaechtnis.js';
import { lernwuerdig } from './projektGedaechtnisLogik.js';
import { MAX_ZUEGE } from './codeHarnessLogik.js';
import { einstellungen } from './einstellungen.js';
import { befehlGefaehrlich, imProjekt } from './dauerlaufLogik.js';
import { pruefstandWerkzeugSperre } from './pruefstandLogik.js';
import { AGENTEN_ORDNER, EIGENE_SKILLS_ORDNER, eigeneAgenten, eigeneMcp, eigenePlugins, MCP_DATEI, projektSkills } from './agenten.js';
import { agentenUebersicht, fragenNormalisieren } from './agentenLogik.js';
import { engineFuerSitzung, type EngineSitzung } from './engineMcp.js';
import { engineWerkzeugErlaubt } from './engineMcpLogik.js';
import { editorLiveWerkzeug } from './editorLive.js';
import { unityHooks } from './unityBruecke.js';

/** Zwei Hook-Sätze zusammenführen (je Ereignis beide Matcher-Listen) */
function mitHooks<T extends Record<string, unknown[] | undefined>>(a: T, b: Partial<T>): T {
  const aus = { ...a } as Record<string, unknown[] | undefined>;
  for (const [k, v] of Object.entries(b)) if (v) aus[k] = [...(aus[k] ?? []), ...(v as unknown[])];
  return aus as T;
}

/** Rechte im Dauerlauf mit Befehlen (niemand kann Rückfragen beantworten). */
/** Risiko einer PC-Aktion aus den Werkzeug-Argumenten. */
function pcRisikoVon(input: Record<string, unknown>) {
  const { aktion, ...a } = input as { aktion?: string } & PcArgs;
  return aktion && istPcAktion(aktion) ? pcRisiko(aktion, a) : 'nie';
}

function dauerlaufErlaubt(toolName: string, input: Record<string, unknown>, cwd: string): PermissionResult {
  const nein = (message: string): PermissionResult => ({ behavior: 'deny', message });
  if (toolName === 'mcp__airis__pc_steuern' && pcRisikoVon(input) !== 'frei') return nein('Dauerlauf: Riskante PC-Aktionen nur mit Mensch.');
  if (toolName === 'Bash' || toolName === 'PowerShell') {
    const befehl = String(input.command ?? '');
    if (befehlGefaehrlich(befehl)) return nein('Dauerlauf: Dieser Befehl ist ohne Mensch nicht erlaubt (Löschen außerhalb, git push, Systemeingriffe, Installationen). Finde einen anderen Weg oder notiere es unter „Probleme“ in AIRIS-FORTSCHRITT.md.');
    if (input.run_in_background) return nein('Dauerlauf: Keine Hintergrundprozesse – Server mit mcp__airis__vorschau_starten starten oder Tests direkt ausführen.');
  }
  const pfad = String(input.file_path ?? input.notebook_path ?? input.path ?? '');
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(toolName) && !imProjekt(pfad, cwd)) return nein('Dauerlauf: Nur Dateien im Projektordner ändern.');
  if (/^mcp__airis__(exe_bauen|programm_ausfuehren)$/.test(toolName)) return nein('Dauerlauf: Programmstarts/Installer nur mit Mensch.');
  return { behavior: 'allow', updatedInput: input };
}

/** Echter Pfad (Links/Junctions aufgelöst); für neue Dateien der echte Elternordner + Name. */
function echterPfad(pfad: string, cwd: string): string {
  const abs = resolve(cwd, pfad);
  try { return realpathSync(abs); } catch { /* Datei gibt es noch nicht */ }
  try { return join(realpathSync(dirname(abs)), basename(abs)); } catch { return abs; }
}

/** Rechte des Prüfstand-Test-Agenten (Regeln in pruefstandLogik.ts: keine Shell, Dateien nur im Klon-Ordner). */
function pruefstandErlaubt(toolName: string, input: Record<string, unknown>, cwd: string): PermissionResult {
  const roh = String(input.file_path ?? input.notebook_path ?? input.path ?? '');
  const grund = pruefstandWerkzeugSperre(toolName, roh ? echterPfad(roh, cwd) : '', echterPfad(cwd, cwd));
  return grund ? { behavior: 'deny', message: grund } : { behavior: 'allow', updatedInput: input };
}

/** Skill-Werkzeuge, die nur lesen/ansehen – ohne Rückfrage erlaubt. */
const LESEND = ['Skill', 'WebFetch', 'mcp__airis__code_karte', 'mcp__airis__programme_suchen', 'mcp__airis__blender_vorschau', 'mcp__airis__video_info', 'mcp__airis__video_einzelbilder', 'mcp__airis__web_suche', 'mcp__airis__webseite_lesen'];

const DENKBUDGET: Record<Exclude<Aufwand, 'niedrig'>, number> = { mittel: KATALOG.code.mittel.denkBudget, hoch: KATALOG.code.hoch.denkBudget, max: KATALOG.code.max.denkBudget };
let claudeExe: string | undefined | null = null;
const claudePfad = () => (claudeExe === null ? (claudeExe = claudeProgramm(DATA_DIR)) : claudeExe);

/** Unteragenten für den Code-Agenten: laufen mit DEMSELBEN Modell (kein zweites Modell im Grafikspeicher). */
const UNTERAGENTEN = {
  erkunder: {
    description: 'Durchsucht und liest das Projekt (nur lesend) und fasst zusammen, wo was steht. Für Überblick, Fehlersuche, „wo wird X benutzt?“.',
    prompt: 'Du bist ein Erkunder-Unteragent. Lies nur (Read, Glob, Grep), ändere nichts. Antworte mit einer knappen Zusammenfassung: relevante Dateien mit Zeilennummern und was dort passiert.',
    tools: ['Read', 'Glob', 'Grep'], model: 'inherit',
  },
  tester: {
    description: 'Führt Tests, Builds und Typprüfungen aus und meldet Fehler mit Ursache. Nach Änderungen benutzen.',
    prompt: 'Du bist ein Tester-Unteragent. Finde die passenden Test-/Build-Befehle des Projekts (package.json, Makefile, pyproject …), führe sie aus und melde kurz: was lief, was schlug fehl, vermutete Ursache mit Datei:Zeile. Ändere keinen Code.',
    tools: ['Read', 'Glob', 'Grep', 'Bash'], model: 'inherit',
  },
  pruefer: {
    description: 'Prüft geänderten Code auf Fehler, Sicherheitslücken und Vereinfachungen (Code-Review), ohne selbst zu ändern.',
    prompt: 'Du bist ein Prüfer-Unteragent (Code-Review). Lies die geänderten Dateien, suche echte Fehler (Logik, Grenzfälle, Sicherheit) und unnötige Komplexität. Antworte mit einer priorisierten Liste: Datei:Zeile – Problem – Vorschlag. Ändere nichts.',
    tools: ['Read', 'Glob', 'Grep'], model: 'inherit',
  },
  planer: {
    description: 'Entwirft vor großen Änderungen einen Umsetzungsplan (Dateien, Schritte, Risiken), ohne selbst zu ändern.',
    prompt: 'Du bist ein Planer-Unteragent. Lies die betroffenen Dateien und liefere einen knappen, umsetzbaren Plan: 1) betroffene Dateien mit Zeilen, 2) Schritte in Reihenfolge, 3) Risiken/Grenzfälle, 4) wie man das Ergebnis prüft. Ändere nichts.',
    tools: ['Read', 'Glob', 'Grep'], model: 'inherit',
  },
  rechercheur: {
    description: 'Recherchiert im Web (Doku, Fehlermeldungen, Bibliotheken) und fasst mit Quellen zusammen.',
    prompt: 'Du bist ein Rechercheur-Unteragent. Suche mit mcp__airis__web_suche, lies die besten Treffer mit WebFetch oder mcp__airis__webseite_lesen und antworte mit einer knappen Zusammenfassung samt Links. Ändere keine Dateien.',
    tools: ['WebFetch', 'mcp__airis__web_suche', 'mcp__airis__webseite_lesen', 'Read'], model: 'inherit',
  },
} as const;

/** Wo der Agent neue Skills, Agenten und MCP-Server anlegt (wie Claude Code: skill-creator, /agents, .mcp.json). */
const erweiterbar = () => [
  'To ask the user a question with choice buttons, call mcp__nutzer__rueckfrage (do not guess when the decision is really theirs).',
  'You can extend yourself like Claude Code:',
  `- New skill: write ${EIGENE_SKILLS_ORDNER}/<name>/SKILL.md (YAML front matter "name" + "description" starting with "Use when …", then instructions). Project-only skills: <project>/.claude/skills/<name>/SKILL.md. Load the skill "skill_erstellen" for the format.`,
  `- New sub-agent: write ${AGENTEN_ORDNER}/<name>.md (front matter name, description, optional tools, model: inherit; body = its system prompt). Project-only: <project>/.claude/agents/<name>.md. It is available from the next message on (Agent tool, subagent_type = name).`,
  `- New MCP server: add it to ${MCP_DATEI} ({"mcpServers": {"name": {"command": "...", "args": [...]}}}); active from the next message on.`,
].join('\n');

const PLAN_ZUERST = '\n\n[AIRIS-Vorgehen: 1) Lies die betroffenen Dateien. 2) Schreibe mit TodoWrite einen kurzen Plan, dessen erste Punkte PRÜFBARE Abnahmekriterien sind (z. B. „Test X grün“, „Befehl Y gibt Z aus“). 3) Setze Schritt für Schritt um. 4) Prüfe JEDES Kriterium selbst (ausführen, nicht nur ansehen) und melde erst dann fertig – mit Liste: Kriterium → wie geprüft → Ergebnis.]';

/** Alles, was eine Code-Sitzung einstellt (auch von der Messreihe bench/messreihe.mts genutzt – gleiches Gerüst wie die App). */
export interface CodeOptionenEingabe {
  cwd: string; text: string; model: string; mode: PermissionMode; resume?: string; effort?: Aufwand; erwachsen?: boolean; nurAeste?: string[];
  unbeaufsichtigt?: boolean | 'befehle' | 'pruefstand' | 'aufgabe'; mcp?: Record<string, ReturnType<typeof airisTools>>;
  ctx: number | null; abort: AbortController; aufgabe: boolean; offen: boolean; rueckfrage?: ReturnType<typeof createSdkMcpServer>;
  sk: ReturnType<typeof fuerSitzung>; eigene: ReturnType<typeof eigeneAgenten>; mitUnteragenten: boolean; mitAgent: boolean;
  pruefen: boolean; canUseTool: CanUseTool; melde?: (pruefung: string) => void;
  /** Schlankes Profil (Etappe 2): nur passende Skills/Werkzeuge statt aller */
  schlank?: boolean;
  /** Sitzungsschlüssel (Sicherungspunkte je Sitzung) */
  sitzung?: string;
  /** Prüfer-Rolle: darf lesen, testen, Befehle ausführen – aber keine Dateien ändern */
  pruefer?: boolean;
  /** Spiele-Engine im Projekt (Unity/Godot/Unreal/Roblox): ihr MCP-Server, erlaubte Werkzeuge, Hinweis */
  engine?: EngineSitzung;
}
export function codeOptionen(o: CodeOptionenEingabe): { prompt: string; options: Options } {
  const { aufgabe, rueckfrage, eigene } = o;
  const schlank = o.schlank && !aufgabe && o.unbeaufsichtigt !== 'pruefstand' ? fuerSitzungSchlank(o.text, o.cwd) : null;
  // Engine-Projekt: nur passende Skills und wenige AIRIS-Werkzeuge (Prompt kürzer – Einlesen ist der Engpass)
  const sk = o.engine ? { skills: o.engine.skills, werkzeuge: o.engine.airis.erlaubt } : schlank ? { skills: schlank.skills, werkzeuge: schlank.werkzeuge } : o.sk;
  const basis = o.engine ? o.engine.airis.basis : schlank?.basis;
  // schlank: Agent-Werkzeug nur über die Stufe (nicht über den Skill „unteragenten“)
  // Engine-Sitzung: keine Unteragenten (gemessen 24.11.2026: der Level-Designer ließ einen Unteragenten „einen Plan erstellen“
  // statt sein Bau-Skript zu schreiben – Minuten ohne Ergebnis)
  const mitAgent = o.engine ? false : schlank ? o.mitUnteragenten || eigene.length > 0 : o.mitAgent;
  const mitUnteragenten = o.engine ? false : o.mitUnteragenten;
  // Code-Karte beim Start (nur kleine/mittlere Projekte, max. ~1500 Tokens) – spart viele Glob/Grep/Read-Runden
  const karte = !aufgabe && o.unbeaufsichtigt !== 'pruefstand' ? (() => { try { const k = codeKarte(o.cwd, 5000); return k.dateien && k.dateien <= 200 && k.text ? k.text : ''; } catch { return ''; } })() : '';
  // Plan zuerst (Stufe hoch/max): prüfbare Abnahmekriterien vor dem Umsetzen – Recherche: Planer + „Vertrag“ verhindert Unterumfang
  const planZuerst = (o.effort === 'hoch' || o.effort === 'max') && !aufgabe && o.unbeaufsichtigt !== 'pruefstand' && o.mode !== 'plan' ? PLAN_ZUERST : '';
  const lektionen = !aufgabe && o.unbeaufsichtigt !== 'pruefstand' ? projektLektionen(o.cwd, o.text) : '';
  const prompt = o.text + (o.engine ? `\n\n${o.engine.hinweis}` : '') + planZuerst + skillHinweis(o.text, sk.skills) + (lektionen ? `\n\n${lektionen}` : '') + (karte ? `\n\n[AIRIS-Projektkarte (Datei: Klassen/Funktionen) – mehr mit mcp__airis__code_karte:\n${karte}]` : '') + (eigene.length ? `

(${agentenUebersicht(eigene)} – benutze sie mit dem Agent-Werkzeug, wenn sie passen.)` : '');
  const options: Options = {
    cwd: o.cwd,
    model: o.model,
    // Aufgaben unter Windows: echtes PowerShell-Werkzeug statt Git-Bash (gemessen: in Git-Bash mischte das Modell
    // PowerShell-Befehle mit Bash-Pipes, scheiterte und zog daraus falsche Schlüsse)
    env: { ...claudeEnv(o.model, o.effort === 'niedrig', werkzeugPfade(), o.ctx), ...(aufgabe && WIN ? { CLAUDE_CODE_USE_POWERSHELL_TOOL: '1' } : {}) },
    resume: o.resume,
    permissionMode: o.mode,
    // Prüfstand: nichts automatisch erlauben – jede Nutzung läuft durch pruefstandErlaubt (Pfadgrenze auch fürs Lesen)
    allowedTools: o.unbeaufsichtigt === 'pruefstand' ? [] : [...READ_ONLY, ...LESEND, ...(rueckfrage ? ['mcp__nutzer__rueckfrage'] : []), ...(o.engine?.erlaubt ?? [])],
    // Werkzeuge wie in Claude Code: dazu Notebooks, Webseiten holen, Hintergrund-Befehle beenden
    tools: [...(aufgabe && WIN ? TOOLS.map((t) => (t === 'Bash' ? 'PowerShell' : t)) : TOOLS), 'NotebookEdit', 'WebFetch', 'TaskStop', 'Skill', 'ExitPlanMode', ...(mitAgent ? ['Agent'] : [])],
    ...(mitUnteragenten ? { agents: UNTERAGENTEN as unknown as Record<string, { description: string; prompt: string; tools?: string[]; model?: 'inherit' }> } : {}),
    // alle Skills (mitgelieferte, eigene, Projekt- und Plugin-Skills); im Dauerlauf mit Ast-Auswahl nur die gewählten
    skills: o.nurAeste?.length || schlank || o.engine ? [...sk.skills, ...projektSkills(o.cwd)] : 'all',
    ...(o.offen && eigenePlugins().length ? { plugins: eigenePlugins() } : {}),
    strictMcpConfig: true,
    mcpServers: { ...(o.offen ? eigeneMcp() : {}), airis: airisTools(() => o.cwd, aufgabe ? undefined : sk.werkzeuge, basis), ...(rueckfrage ? { nutzer: rueckfrage } : {}), ...(o.engine?.mcp ?? {}), ...o.mcp } as Record<string, any>,
    settingSources: ['user', 'project'],
    // Harness für lokale Modelle: Prüfung vor „fertig“ (nicht im Prüfstand/bei Aufgaben auf dem PC), Schleifenschutz, Edit-Hilfe
    hooks: mitHooks(harnessHooks({ cwd: o.cwd, pruefen: o.pruefen && !o.pruefer, sitzung: o.sitzung, ...(o.melde ? { melde: o.melde } : {}) }), o.engine?.engine === 'unity' ? unityHooks() : {}),
    includePartialMessages: true,
    abortController: o.abort,
    // harte Grenze je Stufe (Recherche: mehr Runden helfen lokalen Modellen nicht, sie verfangen sich nur länger)
    maxTurns: MAX_ZUEGE[o.effort ?? 'mittel'],
    // „Hey AIRIS“-Aufgaben: keine Entwickler-Werkzeuge (gemessen: der Agent griff nach erledigter Aufgabe zu
    // vorschau_stoppen, das fragte nach Freigabe – und die Aufgabe wartete 8 Minuten)
    // gesperrte Engine-Werkzeuge gar nicht erst zeigen (Firma-Prüfer: zusätzlich keine Dateiänderungen)
    ...(o.pruefer || aufgabe || o.engine || o.sitzung?.startsWith('firma-') ? { disallowedTools: [
      // Firma-Mitglieder starten keine weitere Firma (gemessen: der Projektleiter rief nach dem Plan firma_starten auf)
      ...(o.sitzung?.startsWith('firma-') ? ['mcp__airis__firma_starten', 'mcp__airis__dauerlauf_starten'] : []),
      ...(o.engine ? ['Agent'] : []),
      ...(o.pruefer ? ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] : []),
      ...(aufgabe ? ['mcp__airis__vorschau_starten', 'mcp__airis__vorschau_stoppen', 'mcp__airis__exe_bauen', 'mcp__airis__dauerlauf_starten', 'NotebookEdit', 'ExitPlanMode'] : []),
      ...(o.engine?.ausgeblendet ?? []),
    ] } : {}),
    // Optional: claude.exe von einem kurzen Pfad starten (Windows-Pfadgrenze von 260 Zeichen)
    ...(claudePfad() ? { pathToClaudeCodeExecutable: claudePfad() } : {}),
    // Aufwand → Denkbudget (Ollama reicht das als „think“ an qwen3.x weiter; niedrig = gar nicht denken)
    ...(o.effort === 'niedrig' ? { thinking: { type: 'disabled' as const } }
      : o.effort ? { maxThinkingTokens: DENKBUDGET[o.effort] } : {}),
    systemPrompt: { type: 'preset', preset: 'claude_code', excludeDynamicSections: true, append: [LOCAL_PROMPT_APPEND, erweiterbar(), ...(o.erwachsen ? [ERWACHSEN_SYSTEM] : [])].join('\n') },
    canUseTool: o.canUseTool,
  };
  return { prompt, options };
}

type Send = (m: ServerMsg) => void;
interface Pending { resolve: (r: PermissionResult) => void; key: string; toolName: string; input: Record<string, unknown> }

const READ_ONLY = new Set(['Read', 'Glob', 'Grep', 'TodoWrite']);
/** Sitzung ohne jede Nachricht so lange → abbrechen (lange Prompts senden über includePartialMessages laufend Teilnachrichten) */
const SITZUNG_STILL_MS = 20 * 60_000;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

export class SessionManager {
  private running = new Map<string, { q: Query; abort: AbortController }>();
  private pending = new Map<string, Pending>();
  /** pro Chat-Schlüssel: Tools, die "für diese Sitzung" freigegeben wurden */
  private allowed = new Map<string, Set<string>>();

  /** Wird gerufen, wenn der Nutzer bei einer „Hey AIRIS“-Aufgabe eine Aktion ablehnt (Schlüssel der Sitzung). */
  beiAblehnung?: (key: string) => void;
  private abgelehnt = new Set<string>();

  constructor(private send: Send) {}

  isRunning(key: string) { return this.running.has(key); }

  async run(opts: { key: string; cwd: string; text: string; model: string; mode: PermissionMode; resume?: string; effort?: Aufwand; erwachsen?: boolean; nurAeste?: string[]; unbeaufsichtigt?: boolean | 'befehle' | 'pruefstand' | 'aufgabe'; mcp?: Record<string, ReturnType<typeof airisTools>>; pruefer?: boolean; ohneEngine?: boolean }): Promise<{ text: string; fehler?: string; verlauf?: string }> {
    const { key } = opts;
    // echte Fenstergröße für Claude Code + Grafikspeicher fürs aktive Modell freiräumen (vor der Laufprüfung: keine await-Lücke danach)
    const ctx = await kontextVon(opts.model);
    platzFuerSprachmodell();   // kleine Grafikkarte: Stimme freigeben, damit das Code-Modell ganz auf die GPU passt
    if (!this.running.has(key)) await nurDiesesModell(opts.model);
    // Kriechgang nach dem Hochfahren (RX 580) erkennen: kurzer Probelauf, sonst entladen + neu laden (modellWaechter.ts)
    if (!this.running.has(key)) await modellAufwaermen(opts.model, (t) => console.log(`[sitzung ${key}] ${t}`));
    if (this.running.has(key)) { this.send({ type: 'error', message: 'Es läuft bereits eine Anfrage in diesem Chat.' }); return { text: '', fehler: 'läuft bereits' }; }
    const abort = new AbortController();
    // Alle Skills sind immer aktiv; die KI lädt den passenden mit dem Skill-Werkzeug (Hinweis bei Stichwörtern)
    const sk = fuerSitzung(opts.nurAeste);
    // Unteragenten selbstständig: ab Aufwand „Mittel“ laut Katalog (Erkunder, Tester, Prüfer)
    const mitUnteragenten = KATALOG.code[opts.effort ?? 'mittel'].unteragenten > 0;
    // Wie Claude Code: eigene Agenten (Nutzer: ~/.airis/claude/agents, Projekt: .claude/agents) sind auf jeder Stufe nutzbar
    const eigene = eigeneAgenten(opts.cwd);
    // Agent-Werkzeug nur über die Stufe oder eigene Agenten (nicht mehr über den Skill „unteragenten“ durch die Hintertür)
    const mitAgent = mitUnteragenten || eigene.length > 0;
    // Prüfstand: abgeschottet – keine Plugins, keine eigenen MCP-Server
    const offen = opts.unbeaufsichtigt !== 'pruefstand';
    // Rückfrage mit Auswahlknöpfen (wie Claudes AskUserQuestion, aber nachsichtig: lokale Modelle schicken die Fragen oft als Text)
    const aufgabe = opts.unbeaufsichtigt === 'aufgabe';
    const rueckfrage = opts.unbeaufsichtigt && !aufgabe ? undefined : createSdkMcpServer({
      name: 'nutzer', version: '1.0.0',
      tools: [tool('rueckfrage', 'Stellt dem Nutzer 1–4 Fragen mit Auswahlknöpfen und wartet auf seine Antwort. Benutzen, wenn eine Entscheidung wirklich beim Nutzer liegt (Sprache, Design, Variante). Jede Frage: question, header (kurz), options (2–4, je label + description), multiSelect.',
        { fragen: z.any().describe('Liste der Fragen: [{"question": "…?", "header": "…", "options": [{"label": "…", "description": "…"}], "multiSelect": false}]') },
        async (a) => {
          const fragen = fragenNormalisieren((a as { fragen?: unknown }).fragen ?? a);
          if (!fragen.length) return { content: [{ type: 'text' as const, text: 'Keine gültige Frage erkannt – gib fragen als Liste mit question und options an.' }] };
          const r = await this.ask(key, opts.cwd, 'AskUserQuestion', { questions: fragen }, abort.signal);
          const antworten = r.behavior === 'allow' ? (r.updatedInput as { answers?: Record<string, string> })?.answers : undefined;
          return { content: [{ type: 'text' as const, text: antworten ? `Antworten des Nutzers:\n${Object.entries(antworten).map(([f, x]) => `- ${f} → ${x}`).join('\n')}` : (r.behavior === 'deny' ? r.message : 'Keine Antwort.') }] };
        })],
    });
    // Spiele-Engine im Projekt: MCP-Server des offenen Editors anbinden (nicht im Prüfstand, nicht bei „Hey AIRIS“)
    const eng = offen && !aufgabe && !opts.ohneEngine ? await engineFuerSitzung(opts.cwd, (t) => console.log(`[sitzung ${key}] ${t}`)).catch(() => null) : null;
    if (eng && 'meldung' in eng) console.log(`[sitzung ${key}] ${eng.meldung}`);
    const engine = eng && 'mcp' in eng ? eng : undefined;
    const { prompt, options } = codeOptionen({
      ...opts, ctx, abort, aufgabe, offen, rueckfrage, sk, eigene, mitUnteragenten, mitAgent, engine,
      pruefen: !aufgabe && opts.unbeaufsichtigt !== 'pruefstand' && einstellungen().codePruefen !== false,
      schlank: einstellungen().codeSchlank === true, sitzung: key,
      canUseTool: (toolName, input, { signal }) => engineWerkzeugErlaubt(toolName) === false
        // Engine-Werkzeuge außerhalb der Erlaubnisliste (Cloud-Generatoren, Paket-Installation, freie Code-Ausführung)
        ? Promise.resolve({ behavior: 'deny' as const, message: 'Dieses Engine-Werkzeug ist in AIRIS gesperrt (Cloud/Installation/freie Code-Ausführung). Nutze Skripte und die Szenen-Werkzeuge.' })
        : aufgabe
        // „Hey AIRIS“-Aufgabe auf dem echten PC: Lesen frei, Ändern fragt (Karte an der Figur), Gefährliches nie
        ? this.aufgabeFrage(key, opts.cwd, toolName, input, signal)
        : opts.unbeaufsichtigt === 'pruefstand'
        ? Promise.resolve(pruefstandErlaubt(toolName, input, opts.cwd))
        : opts.unbeaufsichtigt === 'befehle'
        // Dauerlauf mit Befehlen: alles im Projekt erlaubt, gefährliche Shell-Befehle und Dateien außerhalb nie
        ? Promise.resolve(dauerlaufErlaubt(toolName, input, opts.cwd))
        : opts.unbeaufsichtigt
        // Geplanter Auftrag: niemand kann antworten → nur sichere Werkzeuge, alles andere ablehnen
        ? Promise.resolve(/^(Edit|Write|MultiEdit|NotebookEdit|TodoWrite|Skill|mcp__airis__(blender_|video_|ffmpeg|transkribieren|bild_erzeugen|web_suche|webseite_lesen))/.test(toolName)
          ? { behavior: 'allow' as const, updatedInput: input }
          : { behavior: 'deny' as const, message: 'Unbeaufsichtigter Auftrag: Shell-Befehle und Programmstarts sind nicht erlaubt. Arbeite nur mit Dateien und den AIRIS-Werkzeugen.' })
        : this.ask(key, opts.cwd, toolName, input, signal),
    });
    const q = query({ prompt, options });
    this.running.set(key, { q, abort });
    // Wächter: 20 min ohne jede Nachricht (kein Token, kein Werkzeug) → Sitzung abbrechen, statt ewig zu hängen
    // (gemessen 24.11.2026: ein Firma-Paket blieb vor der ersten Anfrage stehen und blockierte das Team 40 min)
    let zuletzt = Date.now();
    const waechter = setInterval(() => {
      if (Date.now() - zuletzt > SITZUNG_STILL_MS) { console.log(`[sitzung ${key}] ${SITZUNG_STILL_MS / 60000} min ohne Lebenszeichen – abgebrochen`); abort.abort(); }
    }, 60_000);
    waechter.unref?.();
    let error: string | undefined;
    let ergebnisText = '';
    const verlauf: string[] = [];   // alle Texte des Assistenten – das Urteil steht manchmal nicht in der letzten Nachricht
    let werkzeugFehler = 0, pruefFehler = 0;
    try {
      for await (const msg of q) {
        zuletzt = Date.now();
        merkeArtefakte(opts.cwd, msg);
        if (msg.type === 'result') { ergebnisText = String((msg as any).result ?? ''); }
        if (msg.type === 'assistant') for (const b of ((msg as any).message?.content ?? [])) {
          if (b?.type === 'text' && b.text) verlauf.push(String(b.text));
          if (b?.type === 'tool_use' && engine) editorLiveWerkzeug(String(b.name), (b.input ?? {}) as Record<string, unknown>, key);
        }
        if (msg.type === 'user') for (const b of ((msg as any).message?.content ?? [])) if (b?.type === 'tool_result' && b.is_error) { werkzeugFehler++; verlauf.push(`[Werkzeugfehler] ${JSON.stringify(b.content).slice(0, 300)}`); }
        if (msg.type !== 'assistant' && msg.type !== 'stream_event' && /vor dem Abschluss geprüft[\s\S]*FEHLGESCHLAGEN/.test(JSON.stringify(msg))) pruefFehler++;
        this.send({ type: 'sdk', key, msg });
      }
    } catch (e) {
      error = abort.signal.aborted ? undefined : String((e as Error)?.message ?? e);
    } finally {
      clearInterval(waechter);
      this.running.delete(key);
      for (const [id, p] of this.pending) if (p.key === key) { this.pending.delete(id); this.send({ type: 'permissionCancelled', id }); }
      this.send({ type: 'turnEnd', key, error });
    }
    // Projektgedächtnis: nach schwierigen Sitzungen 1–2 Lektionen lernen (im Hintergrund, mit dem geladenen Modell)
    if (!aufgabe && opts.unbeaufsichtigt !== 'pruefstand' && lernwuerdig({ werkzeugFehler, pruefFehler, fehler: error })) void lerne(opts.cwd, opts.model, opts.text, verlauf.join('\n'));
    return { text: ergebnisText, fehler: error, verlauf: verlauf.join('\n').slice(-20_000) };
  }

  private aufgabeFrage(key: string, cwd: string, toolName: string, input: Record<string, unknown>, signal: AbortSignal): Promise<PermissionResult> {
    const r = aufgabeRisiko(toolName, input, homedir());
    if (r === 'frei') return Promise.resolve({ behavior: 'allow', updatedInput: input });
    // Nach einem „Nein“: keine weiteren Rückfragen und keine Umwege mehr – nur noch zusammenfassen
    if (this.abgelehnt.has(key)) return Promise.resolve({ behavior: 'deny', message: 'Der Nutzer hat schon Nein gesagt. Keine weiteren Aktionen: beende JETZT mit dem, was du schon herausgefunden hast, und der ERGEBNIS-Zeile.' });
    if (r === 'nie') return Promise.resolve({ behavior: 'deny', message: 'Das macht AIRIS nie (Passwörter, Bankdaten, Sicherheitsfunktionen abschalten, Datenträger/Bootloader). Finde einen anderen Weg oder sag dem Nutzer ehrlich, dass er das selbst tun muss.' });
    // Jede Änderung einzeln bestätigen (kein „für die Sitzung erlauben“ bei Aufgaben auf dem echten PC)
    return this.ask(key, cwd, toolName, { ...input, beschreibung: aufgabeBeschreibung(toolName, input) }, signal)
      .then((x) => {
        if (x.behavior === 'allow') return { behavior: 'allow', updatedInput: input };
        // „Nein“ heißt nein: kein Umweg, kein weiterer Versuch (gemessen: sonst suchte der Agent 13 Minuten nach Umwegen)
        this.abgelehnt.add(key);
        this.beiAblehnung?.(key);
        return { behavior: 'deny', message: 'Der Nutzer hat NEIN gesagt. Versuche keinen Umweg. Beende jetzt mit dem, was du schon herausgefunden hast, und der ERGEBNIS-Zeile.' };
      });
  }

  private ask(key: string, cwd: string, toolName: string, input: Record<string, unknown>, signal: AbortSignal): Promise<PermissionResult> {
    if (toolName === 'mcp__airis__pc_steuern') {
      const r = pcRisikoVon(input);
      if (r === 'nie') return Promise.resolve({ behavior: 'deny', message: 'Das macht AIRIS nie selbst (Passwörter, PINs, Bankdaten).' });
      if (r === 'frei') return Promise.resolve({ behavior: 'allow', updatedInput: input });
    }
    if (this.allowed.get(key)?.has(toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input });
    const id = randomUUID();
    let original: string | null = null;
    if (EDIT_TOOLS.has(toolName) && typeof input.file_path === 'string') {
      try { original = existsSync(input.file_path) ? readFileSync(input.file_path, 'utf8') : null; } catch { original = null; }
    }
    return new Promise((resolve) => {
      this.pending.set(id, { resolve, key, toolName, input });
      signal.addEventListener('abort', () => {
        if (this.pending.delete(id)) { this.send({ type: 'permissionCancelled', id }); resolve({ behavior: 'deny', message: 'abgebrochen', interrupt: true }); }
      });
      this.send({ type: 'permissionRequest', key, id, toolName, input, original });
    });
  }

  answer(id: string, decision: 'allow' | 'allowSession' | 'deny', message?: string, antworten?: Record<string, string>, modus?: PermissionMode) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    if (decision === 'deny') return p.resolve({ behavior: 'deny', message: message || 'Der Nutzer hat diese Aktion abgelehnt.' });
    if (decision === 'allowSession') {
      if (!this.allowed.has(p.key)) this.allowed.set(p.key, new Set());
      // Dateiänderungen gehören zusammen: wer Edit freigibt, will auch Write/MultiEdit nicht einzeln bestätigen
      for (const t of EDIT_TOOLS.has(p.toolName) ? EDIT_TOOLS : [p.toolName]) this.allowed.get(p.key)!.add(t);
    }
    // Rückfrage (AskUserQuestion): Antworten wie in Claude Code als „answers“ zurückgeben
    p.resolve({ behavior: 'allow', updatedInput: antworten ? { ...p.input, answers: antworten } : p.input });
    // Plan freigegeben (ExitPlanMode): Plan-Modus verlassen – wie in Claude Code wahlweise mit automatischen Edits
    if (p.toolName === 'ExitPlanMode') {
      const neu = modus && modus !== 'plan' ? modus : 'default';
      void this.setMode(p.key, neu);
      this.send({ type: 'modusGeaendert', key: p.key, mode: neu });
    }
  }

  async interrupt(key: string) {
    const r = this.running.get(key);
    if (!r) return;
    try { await r.q.interrupt(); } catch { r.abort.abort(); }
  }

  async setMode(key: string, mode: PermissionMode) {
    await this.running.get(key)?.q.setPermissionMode(mode).catch(() => {});
  }
}
