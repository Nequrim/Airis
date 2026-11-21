// Code-Agent-Harness (SDK-Hooks): Prüfung vor „fertig“, Schleifenschutz, Edit-Reparatur. Logik in codeHarnessLogik.ts.
import { exec, execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { HookCallbackMatcher, HookEvent } from '@anthropic-ai/claude-agent-sdk';
import { aufrufSignatur, dateiPruefung, diagnoseMeldung, editHinweis, editReparatur, ergebnisKurz, festgefahren, festMeldung, pruefBefehle, pruefMeldung, SCHLEIFE_AB, schleifenMeldung, wiederholungen, type ProjektInfo, type Schritt } from './codeHarnessLogik.js';
import { punktSetzen } from './sicherung.js';

const MAX_PRUEFRUNDEN = 3;
const PRUEF_MS = 180_000;

function projektInfo(cwd: string): ProjektInfo {
  let packageJson: ProjektInfo['packageJson'] = null;
  try { packageJson = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')); } catch { /* kein Node-Projekt */ }
  return {
    packageJson,
    tsconfig: existsSync(join(cwd, 'tsconfig.json')),
    cargo: existsSync(join(cwd, 'Cargo.toml')),
    pyTests: (existsSync(join(cwd, 'pyproject.toml')) || existsSync(join(cwd, 'pytest.ini')) || existsSync(join(cwd, 'setup.py'))) && (existsSync(join(cwd, 'tests')) || existsSync(join(cwd, 'test'))),
    goMod: existsSync(join(cwd, 'go.mod')),
  };
}

function lauf(befehl: string, cwd: string): Promise<{ ok: boolean; aus: string }> {
  return new Promise((ok) => {
    exec(befehl, { cwd, timeout: PRUEF_MS, windowsHide: true, maxBuffer: 8_000_000, env: { ...process.env, CI: '1', FORCE_COLOR: '0' } },
      (e, out, err) => ok({ ok: !e, aus: `${out ?? ''}\n${err ?? ''}` }));
  });
}

/**
 * Hooks für eine Agent-Sitzung.
 * - pruefen: Hat der Agent Dateien geändert, laufen vor „fertig“ Typprüfung/Tests des Projekts (höchstens 3 Runden).
 * - Schleifenschutz und Edit-Reparatur gelten immer.
 */
export function harnessHooks(o: { cwd: string; pruefen: boolean; melde?: (text: string) => void; sitzung?: string }): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  const verlauf: string[] = [];
  const schritte: Schritt[] = [];
  let geaendert = false;
  let runden = 0;
  return {
    PreToolUse: [{
      hooks: [async (input) => {
        if (input.hook_event_name !== 'PreToolUse') return {};
        const sig = aufrufSignatur(input.tool_name, input.tool_input);
        const n = wiederholungen(verlauf, sig);
        verlauf.push(sig);
        if (verlauf.length > 20) verlauf.shift();
        if (n >= SCHLEIFE_AB) {
          return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: schleifenMeldung(input.tool_name) } };
        }
        const fest = festgefahren(schritte);
        if (fest) {
          schritte.length = 0;   // einmal melden, dann neu beobachten
          return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: festMeldung(fest) } };
        }
        // Edit mit leicht falschen Leerzeichen/Einrückung: eindeutige Stelle → automatisch richtigstellen
        if (input.tool_name === 'Edit') {
          const t = input.tool_input as { file_path?: string; old_string?: string };
          if (t.file_path && t.old_string) {
            try {
              const echt = editReparatur(readFileSync(resolve(o.cwd, t.file_path), 'utf8'), t.old_string);
              // „ask“ statt „allow“: die korrigierte Eingabe läuft weiter durch die normale Rechteprüfung (canUseTool/Nutzer)
              if (echt) return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', updatedInput: { ...t, old_string: echt } } };
            } catch { /* Datei fehlt – normal weiter */ }
          }
        }
        return {};
      }],
    }],
    PostToolUse: [{
      hooks: [async (input) => {
        if (input.hook_event_name !== 'PostToolUse') return {};
        schritte.push({ sig: aufrufSignatur(input.tool_name, input.tool_input), ergebnis: ergebnisKurz(input.tool_response) });
        if (schritte.length > 12) schritte.shift();
        if (!/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(input.tool_name)) return {};
        geaendert = true; runden = 0;
        // Diagnose nur der geänderten Datei (Syntax) – Fehler sofort zurück, nicht erst bei „fertig“
        const datei = String((input.tool_input as { file_path?: string }).file_path ?? '');
        const p = datei && dateiPruefung(resolve(o.cwd, datei));
        if (!p) return {};
        const r = await new Promise<{ ok: boolean; aus: string }>((ok) => execFile(p.befehl, p.args, { cwd: o.cwd, timeout: 15_000, windowsHide: true }, (e, out, err) => ok({ ok: !e, aus: `${out ?? ''}\n${err ?? ''}` })));
        return r.ok ? {} : { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: diagnoseMeldung(datei, r.aus) } };
      }],
    }],
    PostToolUseFailure: [{
      matcher: 'Edit|MultiEdit',
      hooks: [async (input) => {
        if (input.hook_event_name !== 'PostToolUseFailure' || !/not found|nicht gefunden|did not match|no match/i.test(input.error)) return {};
        const t = input.tool_input as { file_path?: string; old_string?: string; edits?: { old_string?: string }[] };
        const alt = t.old_string ?? t.edits?.[0]?.old_string;
        if (!t.file_path || !alt) return {};
        try {
          const h = editHinweis(readFileSync(resolve(o.cwd, t.file_path), 'utf8'), alt);
          return h ? { hookSpecificOutput: { hookEventName: 'PostToolUseFailure', additionalContext: h } } : {};
        } catch { return {}; }
      }],
    }],
    Stop: [{
      timeout: Math.ceil((PRUEF_MS * 3) / 1000) + 30,
      hooks: [async () => {
        if (!o.pruefen || !geaendert || runden >= MAX_PRUEFRUNDEN) return {};
        const befehle = pruefBefehle(projektInfo(o.cwd));
        if (!befehle.length) return {};
        runden++;
        for (const b of befehle) {
          o.melde?.(`Prüfe vor dem Abschluss: ${b.befehl}`);
          const r = await lauf(b.befehl, o.cwd);
          if (!r.ok) {
            geaendert = false; // erst nach der nächsten Änderung wieder prüfen
            return { decision: 'block', reason: pruefMeldung(b, r.aus, runden, MAX_PRUEFRUNDEN) };
          }
        }
        geaendert = false;
        // alles grün → Sicherungspunkt (eigener Git-Ref, Verlauf des Nutzers bleibt unberührt)
        const ref = punktSetzen(o.cwd, o.sitzung ?? 'sitzung', 'AIRIS: Prüfung bestanden');
        if (ref) o.melde?.(`Sicherungspunkt ${ref}`);
        return {};
      }],
    }],
  };
}
