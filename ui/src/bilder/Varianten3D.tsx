// 3D-Varianten: mehrere Kandidaten (parallel auf allen Grafikkarten), Jury-Note, du wählst – „Die nehmen“ oder
// „Weiter so“ mit Wunsch (die KI arbeitet mit deiner Wahl weiter und merkt sich deine Vorlieben).
import { useEffect, useState } from 'react';
import type { VariantenStand } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { dateiUrl } from '../shell/app';
import { IStopp } from '../ui/icons';

const PHASE: Record<VariantenStand['phase'], string> = {
  bilder: '🎨 Eingangsbilder', '3d': '🧊 3D auf allen Grafikkarten', vorschau: '📷 Vorschau', jury: '⚖️ Jury bewertet', auswahl: '👉 Deine Wahl', fertig: '✅ Fertig', fehler: '⚠️ Fehler',
};

export function Varianten3D({ zeige }: { zeige: (datei: string) => void }) {
  const [st, setSt] = useState<VariantenStand | null>(null);
  const [wunsch, setWunsch] = useState<Record<string, string>>({});
  useEffect(() => {
    const weg = socket.on((m) => { if (m.type === 'varianten3dStand') setSt(m.stand); });
    socket.send({ type: 'varianten3dStand' });
    return weg;
  }, []);
  if (!st) return null;
  const runde = st.runden.at(-1);
  return (
    <div className="max-w-5xl mx-auto karte space-y-3">
      <div className="flex items-center gap-3 text-sm">
        <span className="font-medium">{PHASE[st.phase]}</span>
        <span className="text-muted truncate flex-1">„{st.wunsch}“ · Runde {st.runden.length || 1} · {st.text}</span>
        {st.laeuft && <button className="btn-gefahr !py-0.5" onClick={() => socket.send({ type: 'varianten3dAbbrechen' })}><IStopp groesse={13} />Stopp</button>}
      </div>
      {st.laeuft && <div className="h-1.5 bg-bg rounded overflow-hidden"><div className="h-full w-1/3 bg-accent anim-streifen" /></div>}
      {st.karten && st.laeuft && st.phase === '3d' && <div className="klein">Karten: {Object.entries(st.karten).map(([v, k]) => `${v} → GPU ${k}`).join(' · ')}</div>}
      {st.fehler && <div className="text-err text-sm">⚠ {st.fehler}</div>}
      {runde && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {runde.varianten.map((v, i) => (
            <div key={v.id} className={`rounded-lg border p-2 space-y-1.5 text-xs ${runde.wahl === v.id ? 'border-accent' : 'border-line'}`}>
              <button className="block w-full" title="Drehbar ansehen" onClick={() => zeige(v.datei)}>
                {v.vorschau ? <img src={dateiUrl(v.vorschau)} alt="" className="w-full aspect-square object-contain rounded-md bg-bg" /> : <div className="aspect-square rounded-md bg-bg grid place-items-center">🧊</div>}
              </button>
              <div className="flex items-center gap-2">
                <span className="font-medium">{i === 0 && v.note !== undefined ? '⭐ ' : ''}{v.id}</span>
                {v.note !== undefined && <span className="ml-auto tabular-nums">Note {v.note.toFixed(1)}</span>}
              </div>
              <div className="text-muted truncate" title={v.unterschied}>{v.unterschied}</div>
              {v.befunde?.length ? <div className="text-warn line-clamp-2" title={v.befunde.join('; ')}>{v.befunde.slice(0, 2).join('; ')}</div> : null}
              {st.phase === 'auswahl' && !st.laeuft && (
                <div className="space-y-1">
                  <button className="btn-primary w-full !py-1" onClick={() => socket.send({ type: 'varianten3dWahl', wahl: v.id })}>Die nehmen</button>
                  <div className="flex gap-1">
                    <input className="feld !py-1 flex-1" placeholder="z. B. Griff länger" value={wunsch[v.id] ?? ''} onChange={(e) => setWunsch({ ...wunsch, [v.id]: e.target.value })} />
                    <button className="btn !py-1" disabled={!wunsch[v.id]?.trim()} title="Mit dieser Variante weiterarbeiten" onClick={() => socket.send({ type: 'varianten3dWahl', wahl: v.id, wunsch: wunsch[v.id] })}>Weiter so</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {st.ergebnis && <div className="text-sm">✅ Übernommen: <button className="underline" onClick={() => zeige(st.ergebnis!)}>{st.ergebnis.split(/[\\/]/).pop()}</button></div>}
    </div>
  );
}
