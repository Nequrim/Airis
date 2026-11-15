// Vorschau: vom Agenten (oder dir) gestartete Projekte, Live-Logs und eingebettete Vorschau.
import { useEffect, useRef, useState } from 'react';
import type { ProzessInfo } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';

const FARBE: Record<ProzessInfo['status'], string> = { startet: 'bg-warn animate-pulse', 'läuft': 'bg-ok', beendet: 'bg-muted', fehler: 'bg-err' };

export function VorschauTab({ sichtbar }: { sichtbar: boolean }) {
  const [liste, setListe] = useState<ProzessInfo[]>([]);
  const [projekte, setProjekte] = useState<string[]>([]);
  const [aktiv, setAktiv] = useState<string | null>(null);
  const [befehl, setBefehl] = useState('npm run dev');
  const [ordner, setOrdner] = useState('');
  const [neuLaden, setNeuLaden] = useState(0);
  const [logsAuf, setLogsAuf] = useState(true);
  const logEnde = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const off = socket.on((m) => {
      if (m.type === 'prozesse') {
        setListe(m.prozesse);
        setAktiv((a) => a ?? m.prozesse.find((p) => p.status === 'läuft' && p.url)?.id ?? m.prozesse[0]?.id ?? null);
      }
      if (m.type === 'projects') { setProjekte(m.projects); setOrdner((o) => o || m.projects[0] || ''); }
    });
    socket.send({ type: 'prozesse' });
    socket.send({ type: 'listProjects' });
    return off;
  }, []);
  useEffect(() => { if (sichtbar) socket.send({ type: 'prozesse' }); }, [sichtbar]);

  const p = liste.find((x) => x.id === aktiv);
  useEffect(() => { logEnde.current?.scrollIntoView({ block: 'end' }); }, [p?.log.length]);

  return (
    <div className="h-full flex min-h-0">
      <aside className="w-72 shrink-0 bg-side border-r border-line flex flex-col min-h-0">
        <div className="p-3 border-b border-line space-y-2">
          <div className="text-sm font-semibold">🚀 Projekt starten</div>
          <select className="feld text-xs" value={ordner} onChange={(e) => setOrdner(e.target.value)}>
            {projekte.map((x) => <option key={x} value={x}>{x.split(/[\\/]/).pop()}</option>)}
          </select>
          <div className="flex gap-1">
            <input className="feld font-mono text-xs" value={befehl} onChange={(e) => setBefehl(e.target.value)} />
            <button className="btn-primary shrink-0" disabled={!ordner || !befehl.trim()} onClick={() => socket.send({ type: 'prozessStarten', befehl, ordner })}>▶</button>
          </div>
          <div className="klein">Oder im Code-Tab sagen: „starte das Projekt und zeig mir die Vorschau“.</div>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {!liste.length && <div className="klein p-2">Noch nichts gestartet.</div>}
          {liste.map((x) => (
            <button key={x.id} onClick={() => setAktiv(x.id)} className={`w-full text-left px-2 py-1.5 rounded-lg text-sm ${aktiv === x.id ? 'bg-accent/15' : 'hover:bg-hover'}`}>
              <div className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full shrink-0 ${FARBE[x.status]}`} /><span className="truncate flex-1">{x.titel}</span><span className="klein">{x.id}</span></div>
              <div className="klein truncate pl-4">{x.art === 'build' ? '🔨 Build' : x.url ?? x.status} · {x.ordner.split(/[\\/]/).pop()}</div>
            </button>
          ))}
        </div>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">
        {!p ? (
          <div className="flex-1 grid place-items-center text-muted text-sm">Wähle links einen Prozess oder starte ein Projekt.</div>
        ) : (
          <>
            <header className="h-11 shrink-0 border-b border-line flex items-center gap-2 px-3 text-sm">
              <span className={`w-2 h-2 rounded-full ${FARBE[p.status]}`} />
              <span className="font-mono truncate">{p.url ?? p.befehl}</span>
              <div className="ml-auto flex gap-1">
                {p.url && <button className="btn !py-0.5" onClick={() => setNeuLaden((n) => n + 1)}>⟳ Neu laden</button>}
                {p.url && <a className="btn !py-0.5" href={p.url} target="_blank" rel="noreferrer">↗ Im Browser</a>}
                <button className="btn !py-0.5" onClick={() => setLogsAuf(!logsAuf)}>{logsAuf ? 'Logs ▾' : 'Logs ▸'}</button>
                {(p.status === 'läuft' || p.status === 'startet') && <button className="btn-gefahr !py-0.5" onClick={() => socket.send({ type: 'prozessStoppen', id: p.id })}>■ Stopp</button>}
                {(p.status === 'beendet' || p.status === 'fehler') && <button className="btn !py-0.5" onClick={() => { socket.send({ type: 'prozessEntfernen', id: p.id }); setAktiv(null); }}>✕ Entfernen</button>}
              </div>
            </header>
            <div className="flex-1 min-h-0 flex flex-col">
              {p.url && p.status === 'läuft' ? (
                <iframe key={`${p.id}-${neuLaden}`} src={p.url} title="Vorschau" className="flex-1 w-full bg-white border-0"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals" />
              ) : (
                <div className="flex-1 grid place-items-center text-muted text-sm">{p.art === 'build' ? '🔨 Build-Prozess – siehe Logs.' : p.status === 'startet' ? 'Startet …' : 'Keine Vorschau verfügbar.'}</div>
              )}
              {logsAuf && (
                <div className="h-48 shrink-0 border-t border-line bg-status overflow-y-auto font-mono text-[11.5px] p-2 leading-relaxed">
                  {p.log.map((l, i) => <div key={i} className={/error|fehler|failed/i.test(l) ? 'text-err' : /warn/i.test(l) ? 'text-warn' : 'text-fg/80'}>{l}</div>)}
                  <div ref={logEnde} />
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
