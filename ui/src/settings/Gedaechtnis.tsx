// Einstellungen → Gedächtnis: was sich AIRIS im Chat über dich gemerkt hat – ansehen und löschen.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';

interface Fakt { text: string; seit: number }

export function GedaechtnisBereich() {
  const [fakten, setFakten] = useState<Fakt[] | null>(null);
  useEffect(() => {
    const aus = socket.on((m) => { if (m.type === 'gedaechtnis') setFakten(m.fakten); });
    socket.send({ type: 'gedaechtnis' });
    return aus;
  }, []);
  if (!fakten) return <div className="klein">Lade …</div>;
  return (
    <div className="space-y-2">
      <p className="klein">AIRIS merkt sich im Chat Dinge über dich (Name, Vorlieben, Projekte) und nutzt sie in jedem neuen Gespräch. Alles bleibt auf deinem PC.</p>
      {fakten.length ? (
        <ul className="space-y-1">
          {fakten.map((f) => (
            <li key={f.seit + f.text} className="group flex items-center gap-2 text-sm px-2.5 py-1.5 rounded-lg bg-bg/60">
              <span className="flex-1">{f.text}</span>
              <button className="text-muted hover:text-err opacity-0 group-hover:opacity-100 text-xs" onClick={() => socket.send({ type: 'gedaechtnisVergessen', text: f.text })}>vergessen</button>
            </li>
          ))}
        </ul>
      ) : <div className="klein">Noch nichts gemerkt.</div>}
      {fakten.length > 0 && <button className="btn" onClick={() => socket.send({ type: 'gedaechtnisVergessen' })}>Alles vergessen</button>}
    </div>
  );
}
