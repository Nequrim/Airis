import { useEffect, useState } from 'react';
import { DiffView, diffFor } from './DiffView';
import { toolSummary } from './ToolCard';

/** mcp__airis__blender_ausfuehren → "Blender ausführen" */
export const anzeigeName = (n: string) => n.startsWith("mcp__") ? n.split("__").pop()!.replace(/_/g, " ").replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/ue/g, "ü").replace(/^./, (c) => c.toUpperCase()) : n;
export interface PermissionReq { id: string; key: string; toolName: string; input: Record<string, any>; original?: string | null }

/** Rechte-Abfrage wie in Claude Code: 1 = Ja, 2 = Ja für diese Sitzung, 3 = Nein (mit Grund). */
export function PermissionPrompt({ req, onAnswer }: { req: PermissionReq; onAnswer: (d: 'allow' | 'allowSession' | 'deny', msg?: string) => void }) {
  const [reason, setReason] = useState('');
  const [denying, setDenying] = useState(false);
  const diff = diffFor(req.toolName, req.input, req.original);
  const verb = req.toolName === 'Bash' ? 'Diesen Befehl ausführen?' : diff ? 'Diese Änderung übernehmen?' : `${anzeigeName(req.toolName)} erlauben?`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (denying || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === '1' || e.key === 'Enter') onAnswer('allow');
      else if (e.key === '2') onAnswer('allowSession');
      else if (e.key === '3') setDenying(true);
      else if (e.key === 'Escape') onAnswer('deny');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [denying, onAnswer]);

  return (
    <div className="border border-accent/60 rounded-lg bg-panel overflow-hidden">
      <div className="px-3 py-2 border-b border-line font-mono text-[13px]">
        <span className="font-semibold">{anzeigeName(req.toolName)}</span> <span className="text-muted">({toolSummary(req.toolName, req.input)})</span>
        {req.input.file_path && <div className="text-xs text-muted truncate">{String(req.input.file_path)}</div>}
      </div>
      {req.toolName === 'Bash' && (
        <pre className="px-3 py-2 font-mono text-[13px] text-accent whitespace-pre-wrap">$ {String(req.input.command)}{req.input.description ? `\n# ${req.input.description}` : ''}</pre>
      )}
      {diff && <div className="max-h-[45vh] overflow-auto"><DiffView path={String(req.input.file_path)} before={diff.before} after={diff.after} /></div>}
      <div className="px-3 py-2 border-t border-line">
        <div className="text-sm mb-2">{verb}</div>
        {!denying ? (
          <div className="flex flex-wrap gap-2 text-sm">
            <button className="btn-primary" onClick={() => onAnswer('allow')}><kbd>1</kbd> Ja</button>
            <button className="btn" onClick={() => onAnswer('allowSession')}><kbd>2</kbd> Ja, {/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(req.toolName) ? 'Dateiänderungen' : anzeigeName(req.toolName)} in dieser Sitzung nicht mehr fragen</button>
            <button className="btn" onClick={() => setDenying(true)}><kbd>3</kbd> Nein, stattdessen …</button>
          </div>
        ) : (
          <div className="flex gap-2">
            <textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Was soll der Agent stattdessen tun? (Enter = absenden)"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onAnswer('deny', reason); } if (e.key === 'Escape') setDenying(false); }}
              className="flex-1 bg-bg border border-line rounded px-2 py-1 text-sm resize-none h-16 outline-none focus:border-accent" />
            <button className="btn" onClick={() => onAnswer('deny', reason)}>Ablehnen</button>
          </div>
        )}
      </div>
    </div>
  );
}
