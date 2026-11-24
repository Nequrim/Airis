import { useState } from 'react';
import type { Item } from '../lib/chat';
import { DiffView, diffFor } from './DiffView';
import { IST_3D, Modell3D } from '../ui/Modell3D';

type Tool = Extract<Item, { kind: 'tool' }>;

const base = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Kurzbeschreibung wie in Claude Code: "Read(src/app.ts)", "Bash(npm test)" */
export function toolSummary(name: string, input: Record<string, any>): string {
  switch (name) {
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit': return base(String(input.file_path ?? ''));
    case 'Bash': return String(input.command ?? '').split('\n')[0];
    case 'Glob': return String(input.pattern ?? '');
    case 'Grep': return `"${input.pattern ?? ''}"${input.path ? ` in ${base(String(input.path))}` : ''}`;
    case 'TodoWrite': return `${(input.todos ?? []).length} Aufgaben`;
    case 'mcp__airis__vorschau_starten': return String(input.befehl ?? '');
    case 'mcp__airis__vorschau_stoppen': return String(input.id ?? '');
    case 'mcp__airis__exe_bauen': return String(input.ordner ?? '.');
    case 'mcp__airis__bild_erzeugen': return base(String(input.datei ?? ''));
    case 'mcp__airis__modell_3d_erzeugen': return input.bild ? base(String(input.bild)) : String(input.prompt ?? '').slice(0, 60);
    case 'mcp__airis__prozesse': return '';
    default: return JSON.stringify(input).slice(0, 80);
  }
}

function resultPreview(t: Tool): string | null {
  if (!t.result) return null;
  const lines = t.result.split('\n');
  if (t.name === 'Read') return `${lines.length} Zeilen gelesen`;
  if (t.name === 'Glob') return `${lines.filter(Boolean).length} Dateien`;
  if (t.name === 'Edit' || t.name === 'Write' || t.name === 'MultiEdit') return t.isError ? lines[0] : 'gespeichert';
  return lines.slice(0, 1).join('').slice(0, 120) + (lines.length > 1 ? ` … (+${lines.length - 1} Zeilen)` : '');
}

/** Pfad eines erzeugten Bildes (Write einer Bilddatei oder Ergebnis von bild_erzeugen). */
function bildPfad(t: Tool): string | null {
  if (!t.done || t.isError) return null;
  if (t.name.endsWith('bild_erzeugen')) return /gespeichert:\s*(.+\.png)/i.exec(t.result ?? '')?.[1]?.trim() ?? null;
  const p = String(t.input.file_path ?? '');
  return t.name === 'Write' && /\.(png|jpe?g|gif|webp|svg)$/i.test(p) ? p : null;
}

const ANZEIGE: Record<string, string> = {
  mcp__airis__vorschau_starten: '🚀 Vorschau', mcp__airis__vorschau_stoppen: '⏹ Vorschau stoppen', mcp__airis__prozesse: '📋 Prozesse',
  mcp__airis__exe_bauen: '🔨 Exe bauen', mcp__airis__bild_erzeugen: '🖼️ Bild erzeugen', mcp__airis__modell_3d_erzeugen: '🧊 3D erzeugen (TRELLIS.2)', mcp__airis__druck_vorbereiten: '🖨️ Druck vorbereiten', mcp__airis__slicen: '🧵 Slicen (OrcaSlicer)', mcp__airis__cad_erzeugen: '📐 CAD (OpenSCAD)',
};

export function ToolCard({ t }: { t: Tool }) {
  const isEdit = ['Edit', 'Write', 'MultiEdit'].includes(t.name);
  const bild = bildPfad(t);
  const modell = (t.name === 'mcp__airis__blender_export' || t.name === 'mcp__airis__modell_3d_erzeugen' || t.name === 'mcp__airis__spiel_bereit') && t.done && !t.isError ? /\(Pfad: ([^)]+)\)/.exec(t.result ?? '')?.[1] : undefined;
  // Änderungen erst nach Abschluss aufklappen – solange die Rechte-Abfrage offen ist, zeigt sie den Diff (sonst doppelt)
  const [gewaehlt, setOpen] = useState<boolean | null>(null);
  const open = gewaehlt ?? (isEdit && t.done);
  const dot = !t.done ? 'bg-warn animate-pulse' : t.isError ? 'bg-err' : 'bg-ok';
  const diff = isEdit ? diffFor(t.name, t.input) : null;

  if (t.name === 'TodoWrite') {
    return (
      <div className="my-1 pl-1 font-mono text-[13px]">
        <div className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${dot}`} /><span className="font-semibold">Aufgaben</span></div>
        <ul className="ml-4 mt-1 space-y-0.5">
          {(t.input.todos ?? []).map((td: any, i: number) => (
            <li key={i} className={td.status === 'completed' ? 'line-through text-muted' : td.status === 'in_progress' ? 'text-accent' : ''}>
              {td.status === 'completed' ? '☑' : '☐'} {td.content}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="my-1 font-mono text-[13px]">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 w-full text-left hover:bg-hover rounded px-1 py-0.5">
        {t.done && !t.isError ? <span className="anim-haken w-2 text-ok text-[11px] leading-none shrink-0">✓</span> : <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />}
        <span className="font-semibold">{ANZEIGE[t.name] ?? t.name}</span>
        <span className="text-muted truncate">({toolSummary(t.name, t.input)})</span>
        <span className={`ml-auto text-muted text-xs transition-transform duration-200 ${open ? "rotate-90" : ""}`}>▸</span>
      </button>
      {!open && resultPreview(t) && <div className="ml-5 text-muted text-xs truncate">⎿ {resultPreview(t)}</div>}
      {bild && <img src={`/api/datei?pfad=${encodeURIComponent(bild)}`} alt={bild} className="ml-5 mt-1.5 max-w-xs max-h-64 rounded-lg border border-line bg-[repeating-conic-gradient(#8882_0_25%,transparent_0_50%)] bg-[length:16px_16px]" />}
      {modell && IST_3D.test(modell) && <div className="ml-5 mt-1.5 max-w-xl"><Modell3D url={`/api/datei?pfad=${encodeURIComponent(modell)}`} endung={modell.split('.').pop()!} hoehe={300} /></div>}
      {open && (
        <div className="ml-5 mt-1 border border-line rounded-md overflow-hidden bg-panel anim-hoch">
          {t.name === 'Bash' && <div className="px-3 py-1.5 border-b border-line text-accent whitespace-pre-wrap">$ {String(t.input.command)}</div>}
          {diff && <DiffView path={String(t.input.file_path)} before={diff.before} after={diff.after} />}
          {!isEdit && t.result != null && (
            <pre className={`px-3 py-2 max-h-80 overflow-auto whitespace-pre-wrap text-xs ${t.isError ? 'text-err' : 'text-fg/80'}`}>{t.result || '(keine Ausgabe)'}</pre>
          )}
          {isEdit && t.isError && <pre className="px-3 py-2 text-xs text-err whitespace-pre-wrap">{t.result}</pre>}
          {!t.done && !diff && <div className="px-3 py-2 text-xs text-muted">läuft …</div>}
        </div>
      )}
    </div>
  );
}
