import { useState } from 'react';
import type { SessionInfo } from '../../../agent-host/src/protocol';

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
function ago(ms: number) {
  const s = (Date.now() - ms) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} T`;
}

export function Sidebar(props: {
  projects: string[]; project?: string; sessions: SessionInfo[]; sessionId?: string;
  onProject: (p: string) => void; onAddProject: (p: string) => void; onPickFolder: () => void; onRemoveProject: (p: string) => void;
  onSession: (id: string) => void; onNew: () => void;
  onRenameSession: (id: string, title: string) => void; onDeleteSession: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [umbenennen, setUmbenennen] = useState<string | null>(null);
  const [path, setPath] = useState('');
  const [q, setQ] = useState('');
  const shown = props.sessions.filter((s) => !q || s.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <aside className="w-64 shrink-0 border-r border-line bg-side flex flex-col min-h-0">
      <div className="px-3 pt-3 pb-2 flex items-center gap-2">
        <span className="font-semibold tracking-wide">⌨️ Code</span>
      </div>
      <button className="mx-3 mb-2 btn justify-center" disabled={!props.project} onClick={props.onNew}>+ Neuer Chat</button>

      <div className="px-3 text-[11px] uppercase tracking-wide text-muted mt-2 mb-1 flex">
        Projekte <button className="ml-auto hover:text-fg" onClick={() => setAdding(!adding)}>+ hinzufügen</button>
      </div>
      {adding && (
        <form className="px-3 mb-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (path.trim()) props.onAddProject(path.trim()); setPath(''); setAdding(false); }}>
          <input autoFocus value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\pfad\zum\projekt"
            className="min-w-0 flex-1 bg-bg border border-line rounded px-2 py-1 text-xs font-mono outline-none focus:border-accent" />
          <button type="button" className="btn !px-2 !py-0.5 text-xs" onClick={() => { props.onPickFolder(); setAdding(false); }}>…</button>
        </form>
      )}
      <div className="px-1.5">
        {props.projects.map((p) => (
          <div key={p} className={`group flex items-center rounded px-1.5 py-1 text-sm cursor-pointer ${p === props.project ? 'bg-hover' : 'hover:bg-hover/60'}`} title={p} onClick={() => props.onProject(p)}>
            <span className="mr-1.5 text-muted">▣</span><span className="truncate">{base(p)}</span>
            <button className="ml-auto opacity-0 group-hover:opacity-100 text-muted hover:text-err text-xs" onClick={(e) => { e.stopPropagation(); props.onRemoveProject(p); }}>✕</button>
          </div>
        ))}
        {!props.projects.length && <div className="px-1.5 text-xs text-muted">Noch kein Projekt – füge einen Ordner hinzu.</div>}
      </div>

      {props.project && <>
        <div className="px-3 text-[11px] uppercase tracking-wide text-muted mt-4 mb-1">Sitzungen</div>
        <div className="px-3 mb-1">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen …" className="w-full bg-bg border border-line rounded px-2 py-1 text-xs outline-none focus:border-accent" />
        </div>
        <div className="px-1.5 overflow-y-auto min-h-0 flex-1 pb-2">
          {shown.map((s) => (
            <div key={s.sessionId} onClick={() => props.onSession(s.sessionId)}
              className={`group w-full text-left rounded px-1.5 py-1 text-[13px] flex gap-2 cursor-pointer ${s.sessionId === props.sessionId ? 'bg-hover' : 'hover:bg-hover/60'}`}>
              {umbenennen === s.sessionId ? (
                <input autoFocus defaultValue={s.title} className="feld !py-0 !px-1 text-xs flex-1" onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => { if (e.key === 'Enter') { props.onRenameSession(s.sessionId, e.currentTarget.value); setUmbenennen(null); } if (e.key === 'Escape') setUmbenennen(null); }}
                  onBlur={() => setUmbenennen(null)} />
              ) : <span className="truncate flex-1">{s.title}</span>}
              <span className="text-muted text-[11px] shrink-0 group-hover:hidden">{ago(s.updatedAt)}</span>
              <span className="hidden group-hover:flex gap-1 shrink-0 text-muted text-[11px]">
                <button title="Umbenennen" className="hover:text-fg" onClick={(e) => { e.stopPropagation(); setUmbenennen(s.sessionId); }}>✎</button>
                <button title="Löschen" className="hover:text-err" onClick={(e) => { e.stopPropagation(); if (confirm(`Sitzung „${s.title}“ löschen?`)) props.onDeleteSession(s.sessionId); }}>✕</button>
              </span>
            </div>
          ))}
          {!shown.length && <div className="px-1.5 text-xs text-muted">Keine Sitzungen</div>}
        </div>
      </>}
    </aside>
  );
}
