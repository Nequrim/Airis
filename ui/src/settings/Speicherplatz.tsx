// Einstellungen → Speicherplatz: freier Platz und Ollama-Modelle. Modelle, die AIRIS nicht braucht, lassen sich löschen
// (nur auf Klick; sie können von KID oder anderen Programmen wie Open WebUI genutzt werden).
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';

interface Modell { name: string; gb: number; airis: boolean }

export function SpeicherplatzBereich() {
  const [modelle, setModelle] = useState<Modell[] | null>(null);
  const [frei, setFrei] = useState<number | null>(null);
  const [meldung, setMeldung] = useState('');
  const [sicher, setSicher] = useState<string | null>(null);
  useEffect(() => {
    const aus = socket.on((m) => { if (m.type === 'modellInventar') { setModelle(m.modelle); setFrei(m.freiGB); setMeldung(m.meldung ?? ''); setSicher(null); } });
    socket.send({ type: 'modellInventar' });
    return aus;
  }, []);
  if (!modelle) return <div className="klein">Lade …</div>;
  const fremd = modelle.filter((m) => !m.airis);
  return (
    <div className="space-y-3 text-sm">
      <div className={frei != null && frei < 5 ? 'text-warn' : ''}>Freier Speicher: <b>{frei ?? '?'} GB</b>{frei != null && frei < 5 && ' – Downloads und Bilder können fehlschlagen.'}</div>
      {meldung && <div className="px-2.5 py-1.5 rounded-lg bg-accent/10 border border-accent/40">{meldung}</div>}
      <p className="klein">Modelle, die AIRIS nicht braucht. Sie könnten aber von AIRIS-KID oder anderen Programmen (z. B. Open WebUI) genutzt werden – nur löschen, wenn du sicher bist. Gleiche Gewichte werden geteilt; die Größe kann daher höher sein als der frei werdende Platz.</p>
      {fremd.length ? (
        <ul className="space-y-1">
          {fremd.map((m) => (
            <li key={m.name} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-bg/60">
              <span className="flex-1 font-mono text-[12px]">{m.name}</span><span className="klein">{m.gb} GB</span>
              {sicher === m.name
                ? <><button className="btn !text-err" onClick={() => socket.send({ type: 'modellLoeschen', name: m.name })}>Ja, endgültig löschen</button><button className="btn" onClick={() => setSicher(null)}>Nein</button></>
                : <button className="btn" onClick={() => setSicher(m.name)}>löschen …</button>}
            </li>
          ))}
        </ul>
      ) : <div className="klein">Alle Modelle werden von AIRIS genutzt.</div>}
      <details className="klein"><summary className="cursor-pointer">Von AIRIS genutzt ({modelle.length - fremd.length})</summary>
        <ul className="mt-1">{modelle.filter((m) => m.airis).map((m) => <li key={m.name} className="font-mono">{m.name} · {m.gb} GB</li>)}</ul>
      </details>
    </div>
  );
}
