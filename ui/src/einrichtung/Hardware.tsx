// Hardware: erkannte Grafikkarten, RAM, CPU – und bei mehreren GPUs die Wahl, welche und wie sie zusammenarbeiten.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { GpuEinstellung, ServerMsg } from '../../../agent-host/src/protocol';

type HwMsg = Extract<ServerMsg, { type: 'hardware' }>;

export function useHardware() {
  const [hw, setHw] = useState<HwMsg | null>(null);
  useEffect(() => {
    const off = socket.on((m: ServerMsg) => { if (m.type === 'hardware') setHw(m); });
    socket.send({ type: 'hardware' });
    return off;
  }, []);
  return hw;
}

const gbVon = (mib: number) => (mib ? `${(mib / 1024).toFixed(0)} GB` : '? GB');

export function HardwareBereich() {
  const hw = useHardware();
  const [entwurf, setEntwurf] = useState<GpuEinstellung | null>(null);
  useEffect(() => { if (hw) setEntwurf(hw.einstellung); }, [hw]);
  if (!hw) return <div className="klein">Hardware wird erkannt …</div>;
  if (!hw.hardware) return <div className="klein">Noch kein Scan – <button className="underline" onClick={() => socket.send({ type: 'hardwareScannen' })}>jetzt scannen</button></div>;
  const h = hw.hardware;
  const e = entwurf ?? hw.einstellung;
  const geaendert = JSON.stringify(e) !== JSON.stringify(hw.einstellung);
  const mehrere = h.gpus.length > 1;
  const gewaehlt = h.gpus.filter((g) => e.karten.includes(g.index));
  const vram = gewaehlt.reduce((s, g) => s + g.vramMiB, 0);
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Arbeitsspeicher</div><div className="font-medium">{h.ramGB} GB</div></div>
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Prozessor</div><div className="font-medium">{h.kerne} Threads</div></div>
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Frei</div><div className="font-medium">{h.freiGB} GB</div></div>
      </div>
      <div>
        <div className="text-xs uppercase tracking-wide text-muted mb-1.5">Grafikkarten ({h.gpus.length})</div>
        <div className="space-y-1.5">
          {h.gpus.map((g) => (
            <label key={g.index} className="flex items-center gap-2 rounded-xl border border-line p-2.5 cursor-pointer">
              {mehrere && <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={e.karten.includes(g.index)}
                onChange={(x) => setEntwurf({ ...e, karten: x.target.checked ? [...e.karten, g.index].sort() : e.karten.filter((k) => k !== g.index) })} />}
              <span className="flex-1">GPU {g.index}: {g.name}</span>
              <span className="klein">{gbVon(g.vramMiB)}{g.treiber ? ` · Treiber ${g.treiber}` : ''}</span>
            </label>
          ))}
          {!h.gpus.length && <div className="klein">Keine Grafikkarte erkannt – AIRIS rechnet dann auf dem Prozessor (langsam).</div>}
        </div>
      </div>
      {mehrere && (
        <div>
          <div className="text-xs uppercase tracking-wide text-muted mb-1.5">Wie sollen die {gewaehlt.length} Karten arbeiten?</div>
          <div className="grid sm:grid-cols-2 gap-2">
            {([
              ['zusammen', 'Zusammen wie eine GPU', `Ein Ollama verteilt große Modelle über alle Karten (${(vram / 1024).toFixed(0)} GB gesamt). Beste Qualität – die 35B-Modelle passen komplett in den Grafikspeicher.`],
              ['verteilen', 'Aufgaben verteilen', 'Jede Karte bekommt ein eigenes Ollama: Unteragenten, Jury und Bild-/Video-KI laufen gleichzeitig. Am schnellsten bei vielen Teilaufgaben.'],
            ] as const).map(([id, titel, text]) => (
              <button key={id} onClick={() => setEntwurf({ ...e, modus: id })}
                className={`text-left rounded-xl border p-3 transition-colors ${e.modus === id ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover'}`}>
                <div className="font-medium">{titel}</div><div className="klein mt-0.5">{text}</div>
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 mt-2 klein">Bild-/Video-KI auf
            <select className="feld !py-1 !w-auto" value={e.bildKarte ?? ''} onChange={(x) => setEntwurf({ ...e, bildKarte: x.target.value === '' ? undefined : Number(x.target.value) })}>
              <option value="">{e.modus === 'verteilen' ? 'automatisch (letzte Karte)' : 'gleiche Karten wie Ollama'}</option>
              {gewaehlt.map((g) => <option key={g.index} value={g.index}>GPU {g.index}</option>)}
            </select>
          </label>
          {hw.plan && <div className="klein mt-2">
            Plan: Haupt-Ollama auf GPU {hw.plan.hauptKarten.join(', ') || '–'}
            {hw.plan.helfer.length ? ` · ${hw.plan.helfer.length} Helfer (${hw.plan.helfer.map((x) => `GPU ${x.karte}`).join(', ')}) für parallele Unteragenten` : ''}
            {hw.plan.bildKarte != null ? ` · Bild-KI auf GPU ${hw.plan.bildKarte}` : ''}
          </div>}
        </div>
      )}
      {hw.vorschlag && <div className="rounded-xl border border-line p-3 klein">
        <div className="text-fg font-medium mb-0.5">Empfohlene Sprachmodelle für diese Hardware</div>
        {hw.vorschlag.modelle.map((m) => m.name).join(' · ')}<br />{hw.vorschlag.hinweis}
      </div>}
      <div className="flex gap-2">
        <button className="btn" onClick={() => socket.send({ type: 'hardwareScannen' })}>Neu scannen</button>
        {geaendert && <button className="btn-primary" disabled={!e.karten.length} onClick={() => socket.send({ type: 'gpuEinstellung', einstellung: e })}>Übernehmen</button>}
      </div>
      {geaendert && <p className="klein">Unter Linux danach in „Modelle & Downloads“ den Schritt „Ollama für deine Grafikkarten“ ausführen, damit der Ollama-Dienst die neue Kartenwahl nutzt.</p>}
    </div>
  );
}
