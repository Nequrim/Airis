// Sicherungspunkte im Projekt (Logik in sicherungLogik.ts): Schnappschuss über einen eigenen Git-Index in refs/airis/punkte/…
// – der Verlauf, Index und Stash des Nutzers bleiben unberührt. Ohne Git-Projekt passiert nichts.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { letzterPunkt, PUNKT_REF, punktRef } from './sicherungLogik.js';

const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) =>
  execFileSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000, windowsHide: true }).trim();

export const istGitProjekt = (cwd: string) => { try { return git(cwd, ['rev-parse', '--is-inside-work-tree']) === 'true'; } catch { return false; } };

const zaehler = new Map<string, number>();
/** Punkt setzen (nach bestandener Prüfung). Liefert den Ref oder null. */
export function punktSetzen(cwd: string, sitzung: string, nachricht: string): string | null {
  if (!istGitProjekt(cwd)) return null;
  const index = join(tmpdir(), `airis-index-${process.pid}-${Date.now()}`);
  try {
    const env = { GIT_INDEX_FILE: index };
    try { git(cwd, ['read-tree', 'HEAD'], env); } catch { /* noch kein Commit */ }
    git(cwd, ['add', '-A'], env);
    const baum = git(cwd, ['write-tree'], env);
    let eltern: string[] = [];
    try { eltern = ['-p', git(cwd, ['rev-parse', 'HEAD'])]; } catch { /* kein HEAD */ }
    const commit = git(cwd, ['-c', 'user.name=AIRIS', '-c', 'user.email=airis@lokal', 'commit-tree', baum, ...eltern, '-m', nachricht]);
    const n = (zaehler.get(sitzung) ?? 0) + 1; zaehler.set(sitzung, n);
    const ref = punktRef(sitzung, n);
    git(cwd, ['update-ref', ref, commit]);
    return ref;
  } catch { return null; } finally { if (existsSync(index)) rmSync(index, { force: true }); }
}

/** Zurück zum letzten grünen Punkt (optional einer Sitzung): Dateien aus dem Punkt wiederherstellen. */
export function zumLetztenPunkt(cwd: string, sitzung?: string): { ref: string | null; ok: boolean } {
  if (!istGitProjekt(cwd)) return { ref: null, ok: false };
  try {
    const refs = git(cwd, ['for-each-ref', '--format=%(refname)', PUNKT_REF]).split('\n');
    const ref = letzterPunkt(refs, sitzung);
    if (!ref) return { ref: null, ok: false };
    git(cwd, ['restore', `--source=${ref}`, '--worktree', '--', '.']);
    return { ref, ok: true };
  } catch { return { ref: null, ok: false }; }
}
