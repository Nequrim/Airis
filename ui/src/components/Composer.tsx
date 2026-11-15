import { useEffect, useRef, useState } from 'react';
import type { PermissionMode } from '../../../agent-host/src/protocol';

const MODES: { id: PermissionMode; label: string; hint: string }[] = [
  { id: 'default', label: 'Fragen', hint: 'fragt vor Änderungen und Befehlen' },
  { id: 'acceptEdits', label: 'Edits automatisch', hint: 'Dateiänderungen ohne Nachfrage' },
  { id: 'plan', label: 'Plan-Modus', hint: 'nur lesen und planen, nichts ändern' },
];

export const SLASH = [
  { cmd: '/clear', desc: 'Neuen Chat beginnen' },
  { cmd: '/model', desc: 'Modell wechseln: /model <name>' },
  { cmd: '/compact', desc: 'Verlauf zusammenfassen (Kontext sparen)' },
  { cmd: '/init', desc: 'CLAUDE.md für dieses Projekt erstellen' },
];

export function Composer(props: {
  busy: boolean; mode: PermissionMode; disabled?: boolean;
  onMode: (m: PermissionMode) => void; onSend: (t: string) => void; onStop: () => void;
  /** @datei-Vervollständigung: Anfrage stellen + aktuelle Treffer */
  onFileQuery?: (q: string) => void; files?: string[];
}) {
  const [text, setText] = useState('');
  const [dateiAuswahl, setDateiAuswahl] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const suggestions = text.startsWith('/') && !text.includes(' ') ? SLASH.filter((s) => s.cmd.startsWith(text)) : [];
  const mode = MODES.find((m) => m.id === props.mode)!;
  // @-Wort direkt vor dem Ende des Textes (z. B. „schau dir @src/ap“)
  const at = /(?:^|\s)@([^\s@]*)$/.exec(text);
  const dateien = at && props.files ? props.files.slice(0, 8) : [];
  useEffect(() => { if (at) props.onFileQuery?.(at[1]); setDateiAuswahl(0); }, [at?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const nimmDatei = (f: string) => { setText(text.replace(/@([^\s@]*)$/, `@${f} `)); ref.current?.focus(); };

  const submit = () => {
    const t = text.trim();
    if (!t || props.busy || props.disabled) return;
    props.onSend(t); setText('');
  };

  return (
    <div className="relative">
      {dateien.length > 0 && (
        <div className="absolute bottom-full mb-1 left-0 right-0 bg-panel border border-line rounded-md overflow-hidden text-sm font-mono z-10">
          {dateien.map((f, i) => (
            <button key={f} className={`block w-full px-3 py-1 text-left truncate ${i === dateiAuswahl ? 'bg-accent/15 text-accent' : 'hover:bg-hover'}`} onMouseDown={(e) => { e.preventDefault(); nimmDatei(f); }}>📄 {f}</button>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="absolute bottom-full mb-1 left-0 right-0 bg-panel border border-line rounded-md overflow-hidden text-sm font-mono">
          {suggestions.map((s) => (
            <button key={s.cmd} className="flex gap-3 w-full px-3 py-1 hover:bg-hover text-left" onClick={() => { setText(s.cmd + ' '); ref.current?.focus(); }}>
              <span className="text-accent">{s.cmd}</span><span className="text-muted">{s.desc}</span>
            </button>
          ))}
        </div>
      )}
      <div className={`border rounded-lg bg-panel ${props.busy ? 'border-line' : 'border-line focus-within:border-accent/70'}`}>
        <textarea
          ref={ref} value={text} rows={Math.min(10, Math.max(2, text.split('\n').length))}
          disabled={props.disabled}
          placeholder={props.disabled ? 'Erst links ein Projekt wählen …' : 'Frag etwas oder beschreibe eine Aufgabe …  (/ Befehle · @ Datei · Strg+K Palette)'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (dateien.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setDateiAuswahl((i) => (i + (e.key === 'ArrowDown' ? 1 : dateien.length - 1)) % dateien.length); return; }
            if (dateien.length && (e.key === 'Tab' && !e.shiftKey || e.key === 'Enter')) { e.preventDefault(); nimmDatei(dateien[dateiAuswahl]); return; }
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
            if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); props.onMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length].id); }
            if (e.key === 'Escape' && props.busy) props.onStop();
          }}
          className="w-full bg-transparent px-3 pt-2.5 pb-1 resize-none outline-none text-[14px] placeholder:text-muted"
        />
        <div className="flex items-center gap-2 px-2 pb-2 text-xs">
          <button title="Shift+Tab wechselt den Modus" onClick={() => props.onMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length].id)}
            className={`px-2 py-0.5 rounded border ${mode.id === 'default' ? 'border-line text-muted' : mode.id === 'plan' ? 'border-plan text-plan' : 'border-accent text-accent'}`}>
            {mode.label}
          </button>
          <span className="text-muted hidden sm:inline">{mode.hint} · Shift+Tab</span>
          <div className="ml-auto">
            {props.busy
              ? <button className="btn" onClick={props.onStop}>■ Stopp <kbd>Esc</kbd></button>
              : <button className="btn-primary" disabled={!text.trim() || props.disabled} onClick={submit}>Senden ↵</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
