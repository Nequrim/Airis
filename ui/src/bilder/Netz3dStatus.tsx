// Kleine Anzeige für den 3D-Tab: Ist ein 3D-Rechner im Netz da, und wo wird gerade gerechnet?
// Einbinden: <Netz3dStatus /> (zeigt nichts, solange kein 3D-Rechner gekoppelt ist und nichts läuft).
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { Netz3dStand, ServerMsg } from '../../../agent-host/src/protocol';

export function Netz3dStatus({ className = '' }: { className?: string }) {
  const [s, setS] = useState<Netz3dStand | null>(null);
  useEffect(() => {
    const aus = socket.on((m: ServerMsg) => { if (m.type === 'netz3d') setS(m.stand); });
    socket.send({ type: 'netz3dStand' });
    socket.send({ type: 'netz3dPruefen' });
    const t = setInterval(() => socket.send({ type: 'netz3dPruefen' }), 30_000);
    return () => { aus(); clearInterval(t); };
  }, []);
  if (!s) return null;
  const l = s.lauf;
  if (!s.gegenstellen.length && !l?.laeuft) return null;
  const da = s.gegenstellen.find((g) => g.info?.erreichbar && g.info.bereit);
  const titel = s.gegenstellen.map((g) => `${g.name} (${g.adresse}): ${g.info?.erreichbar ? (g.info.bereit ? 'bereit' : 'nicht eingerichtet') : g.info?.fehler ?? '?'}`).join('\n');
  return (
    <div className={`flex items-center gap-2 klein ${className}`} title={titel}>
      {l?.laeuft ? (
        <>
          <span>{l.ziel === 'fern' ? '🌐' : '💻'}</span>
          <span className="text-fg">{l.text}</span>
          <span>{Math.round(l.anteil * 100)} %</span>
        </>
      ) : (
        <>
          <span>{da ? '🟢' : '⚪'}</span>
          <span>{da ? `3D-Rechner: ${da.name}${da.info?.gpu ? ` (${da.info.gpu})` : ''}` : '3D-Rechner im Netz nicht erreichbar – rechne hier'}</span>
          {s.einstellung.modus !== 'auto' && <span className="chip !text-[11px]">{s.einstellung.modus === 'fern' ? 'immer dort' : 'immer hier'}</span>}
          {l && !l.laeuft && l.fehler && <span className="text-err truncate">{l.fehler}</span>}
          {l && !l.laeuft && !l.fehler && l.datei && <span className="truncate">Zuletzt: {l.ort}</span>}
        </>
      )}
    </div>
  );
}
