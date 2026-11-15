// Sub-Agenten: Lehrer, Prüfer, Leser, Gesprächstrainer, freie Agenten, Traum.
import { useState } from 'react';
import { kidApi, type Zustand } from './api';
import { useUi } from '../lib/ui';

export function KidAgenten({ z, aktualisieren }: { z: Zustand | null; aktualisieren: () => Promise<void> }) {
  const { toast } = useUi();
  const [rolle, setRolle] = useState('lehrer');
  const [auftrag, setAuftrag] = useState('');
  const [anzahl, setAnzahl] = useState(10);
  const agenten = z?.agenten ?? [];

  return (
    <div className="h-full overflow-y-auto">
      <header className="h-12 border-b border-line flex items-center px-4 sticky top-0 bg-bg/95 backdrop-blur z-10">
        <h1 className="font-semibold">Sub-Agenten</h1>
        <button className="btn-gefahr ml-auto" onClick={async () => { const r = await kidApi<{ gestoppt: number }>('/api/agent/stopp', {}); toast(`⏹️ ${r.gestoppt} gestoppt`); void aktualisieren(); }}>⏹️ Alle stoppen</button>
      </header>
      <div className="p-4 space-y-4 max-w-5xl">
        <div className="karte space-y-3">
          <h2 className="font-semibold">Neuen Agenten starten</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {Object.entries(z?.rollen ?? {}).map(([k, r]) => (
              <button key={k} onClick={() => setRolle(k)}
                className={`text-left p-2.5 rounded-lg border ${rolle === k ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover'}`}>
                <div className="font-medium">{r.emoji} {r.name}</div><div className="klein">{r.info}</div>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input className="feld" value={auftrag} onChange={(e) => setAuftrag(e.target.value)} placeholder="Thema oder Auftrag, z. B. „Planeten im Sonnensystem“" />
            <input className="feld !w-20" type="number" min={1} max={200} value={anzahl} onChange={(e) => setAnzahl(+e.target.value || 10)} title="Anzahl" />
            <button className="btn-primary shrink-0" onClick={async () => {
              try { const r = await kidApi<{ id: number }>('/api/agent', { rolle, auftrag, anzahl }); toast(`🚀 Agent #${r.id} gestartet`); setAuftrag(''); void aktualisieren(); }
              catch (e) { toast((e as Error).message, true); }
            }}>🚀 Starten</button>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!z?.einstellungen.auto_agenten} onChange={(e) => kidApi('/api/einstellungen', { auto_agenten: e.target.checked }).then(aktualisieren)} />
            {z?.gehirn.name ?? 'AIRIS-KID'} darf selbst Agenten starten, wenn sie etwas Neues lernt
          </label>
        </div>
        {!agenten.length && <p className="klein">Noch keine Agenten. Starte einen oben – oder schreib im Chat z. B. „lerne alles über Dinosaurier“.</p>}
        <div className="grid lg:grid-cols-2 gap-3">
          {agenten.map((a) => {
            const aktiv = a.status === 'läuft' || a.status === 'wartet';
            return (
              <div key={a.id} className={`karte ${aktiv ? 'border-accent/40' : ''}`}>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{a.emoji} {a.rollen_name} #{a.id}</span>
                  <span className={`pille ml-auto ${aktiv ? 'text-accent border-accent/50' : a.status === 'fehler' ? 'text-err border-err/50' : ''}`}>{a.status}</span>
                </div>
                <div className="text-sm mt-1">{a.auftrag || '–'} <span className="klein">· gestartet von {a.von}</span></div>
                <div className="mt-2 h-1.5 bg-bg rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-accent to-gold" style={{ width: `${Math.round(a.fortschritt * 100)}%` }} /></div>
                <div className="flex items-center gap-2 mt-2 klein">
                  🧠 {a.gelernt} gelernt · 📌 {a.fakten} Fakten
                  {aktiv && <button className="btn !py-0 ml-auto" onClick={() => kidApi('/api/agent/stopp', { id: a.id }).then(aktualisieren)}>⏹️ Stopp</button>}
                </div>
                {!!a.log.length && <div className="mt-2 max-h-28 overflow-auto text-xs text-muted font-mono bg-bg rounded p-2">{a.log.map((x, i) => <div key={i}>{x.text}</div>)}</div>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
