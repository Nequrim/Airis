// Selbsttest: prüft Ollama, Modelle, Python im Agenten, Werkzeuge, Bild-KI, KID, Speicherplatz.
import { useEffect, useState } from 'react';
import type { Pruefung } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { IHaken, IX } from '../ui/icons';

export function SelbsttestBereich() {
  const [laeuft, setLaeuft] = useState(false);
  const [ergebnis, setErgebnis] = useState<Pruefung[] | null>(null);
  useEffect(() => socket.on((m) => { if (m.type === 'selbsttest') { setErgebnis(m.ergebnis); setLaeuft(false); } }), []);
  const probleme = ergebnis?.filter((p) => p.ok === false).length ?? 0;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-3">
        <p className="klein flex-1">Prüft in etwa 10–30 Sekunden alle Teile von AIRIS – sinnvoll nach jedem Update oder wenn etwas nicht klappt.</p>
        <button className="btn-primary shrink-0" disabled={laeuft} onClick={() => { setLaeuft(true); setErgebnis(null); socket.send({ type: 'selbsttest' }); }}>
          {laeuft ? 'Prüft …' : 'Selbsttest starten'}
        </button>
      </div>
      {ergebnis && (
        <div className="space-y-1">
          <div className={`font-medium ${probleme ? 'text-warn' : 'text-ok'}`}>{probleme ? `${probleme} Problem${probleme > 1 ? 'e' : ''} gefunden` : 'Alles in Ordnung'}</div>
          {ergebnis.map((p) => (
            <div key={p.name} className="flex items-start gap-2 bg-bg/60 border border-line rounded-lg px-3 py-1.5">
              <span className={`mt-0.5 ${p.ok === true ? 'text-ok' : p.ok === false ? 'text-err' : 'text-muted'}`}>{p.ok === true ? <IHaken groesse={15} /> : p.ok === false ? <IX groesse={15} /> : 'ⓘ'}</span>
              <span className="w-48 shrink-0">{p.name}</span>
              <span className="text-muted">{p.info}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
