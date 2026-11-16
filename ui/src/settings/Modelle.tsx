// KI-Team-Modelle: Video (LTX-2.3, Wan S2V), Bild (Anima, FLUX.2 klein), Hochskalieren (SeedVR2) – laden, Fortschritt, abbrechen.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { PaketStand, ServerMsg } from '../../../agent-host/src/protocol';
import { IDownload, IHaken } from '../ui/icons';

const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;

export function ModelleBereich() {
  const [pakete, setPakete] = useState<PaketStand[]>([]);
  useEffect(() => {
    socket.send({ type: 'modellPakete' });
    return socket.on((m: ServerMsg) => { if (m.type === 'modellPakete') setPakete(m.pakete); });
  }, []);
  const fehlend = pakete.filter((p) => !p.bereit && !p.laeuft);
  const rest = fehlend.reduce((s, p) => s + p.gb, 0);
  return (
    <div className="space-y-3 text-sm">
      <p className="klein">
        Mehrere KIs arbeiten zusammen: Jede erzeugt eine Variante, eine Jury-KI (Qwen3.5 mit Bildverständnis) bewertet sie und wählt die beste.
        Alles läuft lokal; Downloads lassen sich abbrechen und später fortsetzen.
      </p>
      {fehlend.length > 1 && (
        <button className="btn-primary" onClick={() => fehlend.forEach((p) => socket.send({ type: 'modellPaketLaden', id: p.id }))}>
          <IDownload />Alle fehlenden laden ({rest.toFixed(1)} GB)
        </button>
      )}
      <div className="space-y-2">
        {pakete.map((p) => (
          <div key={p.id} className="rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="font-medium">{p.name}</div>
                <div className="klein">{p.zweck} · {p.gb} GB</div>
              </div>
              {p.bereit ? <span className="text-ok flex items-center gap-1 text-xs"><IHaken />bereit</span>
                : p.laeuft ? <button className="btn" onClick={() => socket.send({ type: 'modellPaketAbbrechen', id: p.id })}>Abbrechen</button>
                : <button className="btn" onClick={() => socket.send({ type: 'modellPaketLaden', id: p.id })}><IDownload />{p.geladen > 0 ? 'Fortsetzen' : 'Laden'}</button>}
            </div>
            {(p.laeuft || (!p.bereit && p.geladen > 0)) && (
              <div className="mt-2">
                <div className="h-1.5 bg-bg rounded overflow-hidden"><div className={`h-full bg-accent transition-[width] duration-500 ${p.laeuft ? 'anim-streifen' : ''}`} style={{ width: `${Math.max(2, (p.geladen / p.gesamt) * 100)}%` }} /></div>
                <div className="klein mt-1">{gb(p.geladen)} / {gb(p.gesamt)}{p.laeuft && p.datei ? ` · ${p.datei}` : ''}</div>
              </div>
            )}
            {p.fehler && <div className="text-err text-xs mt-1">{p.fehler}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
