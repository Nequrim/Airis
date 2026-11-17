// Live-3D-Ansicht: zeigt nach jedem Blender-Schritt den aktuellen Stand des Modells (drehen, zoomen, ansehen).
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { ServerMsg } from '../../../agent-host/src/protocol';
import { Modell3D } from '../ui/Modell3D';

const gleich = (a: string, b: string) => a.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase() === b.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();

/** projekt = null + alle: jede Live-Meldung zeigen (Chat erzeugt 3D in seinem eigenen Ordner). */
export function LiveModell({ projekt, arbeitet, alle = false }: { projekt: string | null; arbeitet: boolean; alle?: boolean }) {
  const [live, setLive] = useState<{ pfad: string; zeit: number; schritte: number } | null>(null);
  const [zu, setZu] = useState(false);
  const [gross, setGross] = useState(false);

  useEffect(() => { setLive(null); }, [projekt]);
  useEffect(() => socket.on((m: ServerMsg) => {
    if (m.type !== 'blenderLive' || (!alle && (!projekt || !gleich(m.projekt, projekt)))) return;
    setLive((l) => ({ pfad: m.pfad, zeit: m.zeit, schritte: (l?.schritte ?? 0) + 1 }));
    setZu(false);                                     // neuer Stand → Fenster wieder aufklappen
  }), [projekt, alle]);

  if (!live) return null;
  const url = `/api/datei?pfad=${encodeURIComponent(live.pfad)}&t=${live.zeit}`;
  const uhr = new Date(live.zeit).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  if (zu) return (
    <button onClick={() => setZu(false)} className="absolute right-4 bottom-4 z-20 karte !py-1.5 !px-3 text-xs flex items-center gap-2 shadow-lg">
      {arbeitet && <span className="w-2 h-2 rounded-full bg-err animate-pulse" />}🧊 Live-3D ({live.schritte})
    </button>
  );
  return (
    <div key={live.zeit} className={`anim-aufleuchten absolute right-4 bottom-4 z-20 karte !p-0 overflow-hidden shadow-xl max-w-[calc(100%-2rem)] ${gross ? 'w-[min(720px,70%)]' : 'w-[340px]'}`}>
      <div className="flex items-center gap-2 px-3 py-1.5 text-xs border-b border-line">
        {arbeitet ? <span className="flex items-center gap-1 text-err font-semibold"><span className="w-2 h-2 rounded-full bg-err animate-pulse" />LIVE</span> : <span className="text-muted">fertig</span>}
        <span className="text-muted">Schritt {live.schritte} · {uhr}</span>
        <span className="flex-1" />
        <button className="hover:text-accent" title="Größer/kleiner" onClick={() => setGross((g) => !g)}>{gross ? '⤡' : '⤢'}</button>
        <button className="hover:text-accent" title="Einklappen" onClick={() => setZu(true)}>✕</button>
      </div>
      <Modell3D url={url} endung="glb" hoehe={gross ? 460 : 260} />
    </div>
  );
}
