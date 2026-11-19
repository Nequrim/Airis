// „Hey AIRIS, …“-Aufgaben: reine, testbare Logik (keine Node-Abhängigkeiten).
// Ablauf je Aufgabe: Versuch (Agent mit Werkzeugen) → Ergebnis prüfen → bei Misserfolg nachdenken (Ursache, andere Wege,
// Suchanfrage) → nächster Versuch mit anderer Strategie. Höchstens MAX_VERSUCHE; danach ehrlich sagen, was fehlt.
// Rechte (Entscheidung des Nutzers): Lesen/Suchen/Öffnen/Recherche frei, Ändern (Installieren, Löschen, Systemänderungen,
// Dateien außerhalb von ~/AIRIS) nur nach „Ja“, Passwörter/Bankdaten/Sicherheit abschalten nie.
import { istPcAktion, pcRisiko, type PcArgs } from './pcLogik.js';
import type { Aufwand } from './protocol.js';

export const MAX_VERSUCHE = 4;

export type Risiko = 'frei' | 'fragen' | 'nie';

// ---------- Frage oder Handlung? ----------

const FRAGEWORT = /^(wer|was|wie|wann|wo|wohin|woher|warum|wieso|weshalb|welche[rsmn]?|wieviel|wie viel|kannst du mir sagen|weißt du|weisst du|erzähl|erzaehl|erklär|erklaer|ist|sind|hast du|gibt es)\b/i;
const HANDLUNG = /(?<!\p{L})(öffne|oeffne|starte|schließ|schliess|beende|installier|deinstallier|lad\w* (herunter|runter)|download|erstell|leg\w* an|mach|schreib|kopier|verschieb|lösch|loesch|räum|raeum|benenn|such\w* (nach|mir)|find\w*|richte? .*ein|aktualisier|update|konfigurier|stell\w* .*(ein|um)|spiel\w*|pausier|lauter|leiser|zeig|aufnehm|nimm .*auf|speicher|sende|schick|druck|organisier|sortier|bau|programmier|repar|behebe?|fix)/iu;

/** Handlung (→ Aufgabe mit Werkzeugen) oder nur eine Frage/Plauderei (→ Chat)? */
export function istHandlung(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (HANDLUNG.test(t)) return true;
  if (FRAGEWORT.test(t) || t.endsWith('?')) return false;
  return false;
}

// ---------- Rechte ----------

/** Shell-Befehle, die nur lesen oder etwas öffnen (Windows PowerShell/cmd und Linux). */
const NUR_LESEN = [
  /^(get-[\w-]+|test-path|resolve-path|select-string|measure-object|format-\w+|out-string|where-object|sort-object|select-object|write-output|echo|dir|ls|ll|cat|type|more|head|tail|pwd|cd|whoami|hostname|date|time|systeminfo|ipconfig|ifconfig|ip a|ping|tracert|traceroute|nslookup|tasklist|ps|top -bn1|free|df|du|uname|lsblk|lspci|lsusb|nvidia-smi|ollama (list|ps|--version)|where|which|whereis|file|stat|wc|grep|rg|findstr|find|tree|code --version|node -v|node --version|npm -v|python --version|py --version|git (status|log|diff|show|branch|remote -v)|winget (search|list|show)|choco (search|list)|apt (search|list|show)|flatpak (search|list|info)|dpkg -l|systemctl (status|is-active|list-units)|journalctl|reg query|wmic \w+ get|powercfg \/(list|query|getactivescheme)|netstat|curl -s(I)? |wget -qO-)\b/i,
  // Programme/Seiten öffnen – aber keine Konsolen oder Skript-Hosts (die führen beliebigen Code aus)
  /^(start|start-process|invoke-item|ii|explorer(\.exe)?|xdg-open|open)\s+(?!(-\w+\s+)*["']?(powershell|pwsh|cmd|wscript|cscript|mshta|rundll32|regsvr32|bash|sh|python|py|node)\b)/i,
];
/** Umleitungen ins Nichts (2>nul, >$null, 2>/dev/null) sind harmlos. */
const NULL_UMLEITUNG = /\s*\d?>\s*(\$null|nul|\/dev\/null)(?![\w.])|\s*\d>&\d/gi;
/** Schreibt/führt aus, egal in welchem Teil: Umleitung in Dateien, Befehlsersetzung, Datei-Ausgabe, find -exec/-delete … */
const SCHREIBT = /`|\$\(|<\(|>|\bset-content\b|\badd-content\b|\bout-file\b|\btee\b|\s-exec\b|\s-delete\b|\bxargs\b|\s(-o|--output|-OutFile)\b/i;
/** Sicherheit abschalten, Passwörter, Bootloader, Datenträger formatieren: macht AIRIS nie. */
const NIE = [
  /set-mppreference\b.*-disable\w*\s+\$?true/i, /\bdisable-?windowsdefender|\bdefender\b.*\b(off|aus|disable)/i,
  /netsh\s+advfirewall\s+set\s+\w+\s+state\s+off/i, /set-netfirewallprofile\b.*-enabled\s+\$?false/i,
  /\bbcdedit\b/i, /\bformat(-volume)?\s+[a-z]:/i, /\bdiskpart\b/i, /\bcipher\s+\/w/i, /\bmkfs\b/i, /\bdd\s+if=.*of=\/dev\//i,
  /\b(ufw\s+disable|setenforce\s+0)\b/i, /\bnet\s+user\s+\w+\s+\S+/i, /\b(password|passwort|kennwort)\b/i,
  /consentpromptbehavioradmin|enablelua/i, /\brm\s+-rf\s+\/(\s|$)/, /remove-item\b.*\b[a-z]:\\(windows|program files)/i,
];

/** Pfad im erlaubten Arbeitsordner ~/AIRIS? (Pfade normalisiert, ohne Ausbruch per ..) */
export function imArbeitsordner(pfad: string, home: string): boolean {
  if (!pfad) return false;
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const p = norm(pfad);
  if (/(^|\/)\.\.(\/|$)/.test(p)) return false;
  const basis = norm(`${home}/AIRIS`);
  return p === basis || p.startsWith(basis + '/');
}

/** Risiko eines Shell-Befehls. */
export function befehlRisiko(befehl: string): Risiko {
  // „powershell -NoProfile -Command "…"“ / „cmd /c …“ / „pwsh -c '…'“: den inneren Befehl prüfen
  const huelle = /^(?:powershell(?:\.exe)?|pwsh(?:\.exe)?)\s+(?:-(?:NoProfile|NoLogo|NonInteractive|ExecutionPolicy\s+\w+)\s+)*-(?:Command|c)\s+(.+)$/is.exec(befehl.trim())
    ?? /^cmd(?:\.exe)?\s+\/[cs]\s+(.+)$/is.exec(befehl.trim());
  if (huelle) {
    let innen = huelle[1].trim();
    if (/^(["']).*\1$/s.test(innen)) innen = innen.slice(1, -1);
    if (innen.trim()) return befehlRisiko(innen);
  }
  const b = befehl.trim();
  if (!b) return 'frei';
  if (NIE.some((r) => r.test(b))) return 'nie';
  const ohne = b.replace(NULL_UMLEITUNG, ' ');
  if (SCHREIBT.test(ohne)) return 'fragen';
  // Pipes und Ketten: frei nur, wenn JEDER Teil nur liest (dir … | findstr ist frei, Get-ChildItem | Remove-Item nicht)
  const teile = ohne.split(/\s*(?:\|\||&&|\||;|&)\s*/).map((t) => t.trim().replace(/^["']+/, '').replace(/["']+$/, '').trim()).filter(Boolean);
  return teile.length && teile.every((t) => NUR_LESEN.some((r) => r.test(t))) ? 'frei' : 'fragen';
}

const FREIE_WERKZEUGE = new Set([
  'Read', 'Glob', 'Grep', 'TodoWrite', 'WebFetch', 'Skill', 'TaskStop',
  'mcp__airis__web_suche', 'mcp__airis__webseite_lesen', 'mcp__airis__programme_suchen', 'mcp__airis__prozesse',
  'mcp__airis__video_info', 'mcp__airis__bild_erzeugen', 'mcp__nutzer__rueckfrage',
  // AIRIS' eigener PC (Sandbox/VM): dort darf sie alles – der PC des Nutzers ist davon nicht betroffen
  'mcp__airis__airis_pc',
]);

/** Darf AIRIS dieses Werkzeug in einer Aufgabe auf dem echten PC ohne Nachfrage benutzen? */
export function aufgabeRisiko(toolName: string, input: Record<string, unknown>, home: string): Risiko {
  if (FREIE_WERKZEUGE.has(toolName)) return 'frei';
  if (toolName === 'mcp__airis__pc_steuern') {
    const { aktion, ...a } = input as { aktion?: string } & PcArgs;
    return aktion && istPcAktion(aktion) ? pcRisiko(aktion, a) : 'nie';
  }
  if (toolName === 'Bash' || toolName === 'PowerShell') return befehlRisiko(String(input.command ?? ''));
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(toolName)) {
    return imArbeitsordner(String(input.file_path ?? input.notebook_path ?? ''), home) ? 'frei' : 'fragen';
  }
  return 'fragen';   // Installieren, Programme ausführen, alles Unbekannte
}

/** Kurzer Text für die Bestätigungskarte der Figur. */
export function aufgabeBeschreibung(toolName: string, input: Record<string, unknown>): string {
  const kurz = (s: unknown, n = 140) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
  if (toolName === 'mcp__airis__programm_installieren') return `Programm installieren: ${kurz(input.paket)}`;
  if (toolName === 'Bash' || toolName === 'PowerShell') return `Befehl ausführen: ${kurz(input.command)}`;
  if (/^(Edit|Write|MultiEdit)$/.test(toolName)) return `Datei ändern: ${kurz(input.file_path)}`;
  if (toolName === 'mcp__airis__pc_steuern') return `PC: ${kurz(input.aktion)} ${kurz(input.name ?? input.pfad ?? input.text ?? '', 80)}`.trim();
  return `${toolName.replace(/^mcp__\w+__/, '')}: ${kurz(JSON.stringify(input), 100)}`;
}

// ---------- Strategie und Prompts ----------

/** Erste Versuche schnell (kleines Modell ganz auf der GPU), danach gründlicher (großes Modell). */
export const stufeFuer = (versuch: number): Aufwand => (versuch < 2 ? 'mittel' : 'hoch');

export interface Versuch {
  nr: number;
  strategie: string;
  bericht: string;
  erreicht: boolean;
  problem?: string;
}

export interface Erfahrung { ziel: string; erfolg: boolean; weg: string; zeit: number }

export interface Reflexion { ursache: string; strategien: string[]; suche?: string }

const woerter = (t: string) => new Set(t.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

/** Ähnliche frühere Aufgaben (Wortüberlappung), beste zuerst. */
export function aehnliche(liste: Erfahrung[], ziel: string, n = 3): Erfahrung[] {
  const z = woerter(ziel);
  if (!z.size) return [];
  return liste
    .map((e) => { const w = woerter(e.ziel); let g = 0; for (const x of w) if (z.has(x)) g++; return { e, s: g / Math.max(1, Math.min(w.size, z.size)) }; })
    .filter((x) => x.s >= 0.5)
    .sort((a, b) => b.s - a.s || b.e.zeit - a.e.zeit)
    .slice(0, n)
    .map((x) => x.e);
}

/** Erfahrung anhängen (höchstens `max` Einträge, älteste fliegen raus). */
export function erfahrungMerken(liste: Erfahrung[], e: Erfahrung, max = 300): Erfahrung[] {
  return [...liste, { ...e, weg: e.weg.slice(0, 600), ziel: e.ziel.slice(0, 300) }].slice(-max);
}

export function aufgabePrompt(o: { ziel: string; versuch: number; bisher: Versuch[]; erfahrungen: Erfahrung[]; system: 'windows' | 'linux' | 'mac'; home: string; strategie?: string; suche?: string }): string {
  const teile = [
    `Du bist AIRIS und erledigst eine Aufgabe direkt auf dem PC des Nutzers (${o.system === 'windows' ? 'Windows' : o.system === 'linux' ? 'Linux' : 'macOS'}, Benutzerordner ${o.home}).`,
    ...(o.system === 'windows' ? ['Dein Shell-Werkzeug heißt „PowerShell“: schreibe normale PowerShell-Befehle (z. B. Get-CimInstance Win32_VideoController | Select-Object Name; nvidia-smi --query-gpu=temperature.gpu --format=csv). Nie Befehle per Tastatur eintippen.'] : []),
    `AUFGABE (gesprochen vom Nutzer): „${o.ziel}“`,
    '',
    'Regeln:',
    '- Handle mit Werkzeugen statt zu beschreiben. Kleine Schritte, nach jedem Schritt prüfen, ob es geklappt hat.',
    '- Weißt du nicht, wie es geht, recherchiere zuerst mit mcp__airis__web_suche und lies die beste Anleitung mit mcp__airis__webseite_lesen.',
    `- Nimm ZUERST Bordmittel und schon Installiertes (${o.system === 'windows' ? 'PowerShell: Get-CimInstance, Get-Process, Get-ItemProperty; nvidia-smi bei NVIDIA; Start-Process für Programme und ms-settings:-Seiten' : 'nvidia-smi/rocm-smi, sensors, lspci, xdg-open, gsettings'}). Installiere nur, wenn es wirklich nicht anders geht.`,
    '- Programme fehlen? Mit mcp__airis__programm_installieren installieren (der Nutzer bestätigt das). Installiertes findest du mit mcp__airis__programme_suchen.',
    '- Wenn der Nutzer etwas ablehnt, hör sofort auf – keine Umwege.',
    '- Du hast einen EIGENEN PC (mcp__airis__airis_pc: Windows Sandbox/VM). Sagt der Nutzer „auf deinem PC“, oder ist etwas riskant/unbekannt (fremde Programme testen), arbeite dort – dort ist alles erlaubt.',
    '- Führe Befehle direkt mit dem Shell-Werkzeug aus und lies die Ausgabe selbst – öffne dafür keine neuen Konsolenfenster.',
    '- Lesen, Suchen und Öffnen darfst du frei. Ändern, Installieren und Löschen fragt AIRIS automatisch beim Nutzer nach – lehnt er ab, such einen anderen Weg oder höre auf.',
    `- Eigene Dateien legst du in ${o.home}${o.system === 'windows' ? '\\' : '/'}AIRIS an.`,
    '- Tippe nie Passwörter, PINs oder Bankdaten und schalte nie Sicherheitsfunktionen ab.',
    '- Prüfe am Ende mit einem echten Beweis (Befehlsausgabe, Datei vorhanden, Fenster offen, Bildschirmfoto mit pc_steuern + Read).',
    ...(o.system === 'windows' ? [
      // gemessen 19.11.2026: „Get-Process calc“ fand den offenen Rechner nicht (Store-App „CalculatorApp“, Fenster „Rechner“) –
      // der Agent startete ihn deshalb mehrfach und verlor sich dann in fremden Werkzeugen
      '- Programm-Start prüfen: Store-Apps heißen als Prozess anders (Rechner = CalculatorApp, Spotify = Spotify, Fotos = Photos) und Fenstertitel sind deutsch. Prüfe so: Get-Process | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object ProcessName, MainWindowTitle – und suche darin nach Teilen des Namens.',
      '- Starte ein Programm nur EINMAL. Ist die Prüfung unklar, prüfe anders (Fensterliste, Bildschirmfoto) statt es erneut zu starten.',
    ] : []),
    '- Nutze nur Werkzeuge, die zur Aufgabe gehören. Ist sie erledigt und geprüft, höre sofort auf und schreib die ERGEBNIS-Zeile.',
    '',
    'Beende deine Antwort IMMER mit genau einer letzten Zeile:',
    'ERGEBNIS: {"erreicht": true|false, "beweis": "woran du es geprüft hast", "problem": "was fehlt (nur wenn nicht erreicht)", "antwort": "ein kurzer Satz für den Nutzer"}',
  ];
  const gut = o.erfahrungen.filter((e) => e.erfolg), schlecht = o.erfahrungen.filter((e) => !e.erfolg);
  if (gut.length) teile.push('', 'Früher hat bei ähnlichen Aufgaben funktioniert:', ...gut.map((e) => `- „${e.ziel}“: ${e.weg}`));
  if (schlecht.length) teile.push('', 'Früher ist bei ähnlichen Aufgaben gescheitert (nicht wiederholen):', ...schlecht.map((e) => `- „${e.ziel}“: ${e.weg}`));
  if (o.bisher.length) {
    teile.push('', `Dies ist Versuch ${o.versuch + 1} von ${MAX_VERSUCHE}. Bisherige Versuche sind GESCHEITERT:`);
    for (const v of o.bisher) teile.push(`- Versuch ${v.nr + 1} (${v.strategie}): ${v.problem ?? 'nicht erreicht'}`);
    teile.push('Mach es diesmal ANDERS – wiederhole keinen gescheiterten Weg.');
  }
  if (o.strategie) teile.push('', `Strategie für diesen Versuch: ${o.strategie}`);
  if (o.suche) teile.push(`Recherchiere zuerst: mcp__airis__web_suche mit „${o.suche}“.`);
  return teile.join('\n');
}

export interface Ergebnis { erreicht: boolean; beweis?: string; problem?: string; antwort?: string }

/** Liest die ERGEBNIS-Zeile (nachsichtig: Code-Zäune, einfache Anführungszeichen, fehlende Zeile). */
export function ergebnisAus(text: string): Ergebnis | null {
  const i = text.lastIndexOf('ERGEBNIS');
  if (i < 0) return null;
  const rest = text.slice(i);
  const a = rest.indexOf('{'), b = rest.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  const roh = rest.slice(a, b + 1);
  for (const versuch of [roh, roh.replace(/'/g, '"')]) {
    try {
      const j = JSON.parse(versuch) as Record<string, unknown>;
      const e = j.erreicht;
      return {
        erreicht: e === true || e === 'true' || e === 'ja',
        beweis: typeof j.beweis === 'string' ? j.beweis : undefined,
        problem: typeof j.problem === 'string' && j.problem ? j.problem : undefined,
        antwort: typeof j.antwort === 'string' ? j.antwort : undefined,
      };
    } catch { /* nächster Versuch */ }
  }
  return null;
}

/** Text ohne ERGEBNIS-Zeile (für die Sprechblase). */
export const ohneErgebnis = (text: string) => text.replace(/\n?ERGEBNIS:[\s\S]*$/, '').trim();

export function reflexionPrompt(ziel: string, bisher: Versuch[]): string {
  return [
    `Ein KI-Agent sollte auf dem PC des Nutzers diese Aufgabe erledigen: „${ziel}“. Es hat nicht geklappt.`,
    '',
    ...bisher.map((v) => `Versuch ${v.nr + 1} – Strategie: ${v.strategie}\nBericht (gekürzt): ${v.bericht.slice(-1500)}\nProblem: ${v.problem ?? 'unbekannt'}`),
    '',
    'Denke nach: Was ist die wahrscheinliche Ursache? Welche 2–3 GRUNDLEGEND ANDEREN Wege gibt es (anderes Programm, andere Methode, erst etwas installieren, Einstellung statt Befehl …)? Welche Websuche würde helfen?',
    'Antworte NUR mit JSON: {"ursache": "…", "strategien": ["…", "…"], "suche": "Suchanfrage"}',
  ].join('\n');
}

export function reflexionAus(text: string): Reflexion | null {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try {
    const j = JSON.parse(text.slice(a, b + 1)) as Record<string, unknown>;
    const strategien = Array.isArray(j.strategien) ? j.strategien.filter((s): s is string => typeof s === 'string' && !!s.trim()).slice(0, 3) : [];
    if (!strategien.length) return null;
    return { ursache: String(j.ursache ?? ''), strategien, suche: typeof j.suche === 'string' && j.suche.trim() ? j.suche.trim() : undefined };
  } catch { return null; }
}

/** Nächste Strategie, die noch nicht probiert wurde. */
export function naechsteStrategie(r: Reflexion | null, bisher: Versuch[]): string {
  const probiert = new Set(bisher.map((v) => v.strategie.toLowerCase()));
  return r?.strategien.find((s) => !probiert.has(s.toLowerCase())) ?? (bisher.length ? 'Recherchiere gründlich, wie man genau diese Aufgabe auf diesem System löst, und folge der besten Anleitung Schritt für Schritt.' : 'direkter Weg');
}

/** Kurze Zusammenfassung des Weges für das Erfahrungsgedächtnis. */
export function wegAus(v: Versuch, e: Ergebnis | null): string {
  return `${v.strategie}${e?.beweis ? ` – geprüft: ${e.beweis}` : ''}${!v.erreicht && v.problem ? ` – Problem: ${v.problem}` : ''}`;
}

// ---------- Installieren ----------

/** Paketname plausibel? (Winget-Id, Flatpak-Id oder einfacher Name – keine Shell-Zeichen) */
export const paketGueltig = (p: string) => /^[\w.+-]{2,100}$/.test(p.trim());

export function installBefehl(paket: string, system: 'windows' | 'linux' | 'mac'): { programm: string; argumente: string[] } | null {
  if (!paketGueltig(paket)) return null;
  const p = paket.trim();
  if (system === 'windows') return { programm: 'winget', argumente: ['install', '--exact', '--id', p, '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'] };
  if (system === 'linux') return { programm: 'flatpak', argumente: ['install', '--user', '-y', '--noninteractive', 'flathub', p] };
  return { programm: 'brew', argumente: ['install', p] };
}
