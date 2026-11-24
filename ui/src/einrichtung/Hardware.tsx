// Hardware: erkannte Grafikkarten, RAM, CPU – und bei mehreren GPUs die Wahl, welche und wie sie zusammenarbeiten.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { GpuEinstellung, GpuLast, ServerMsg, StatusInfo } from '../../../agent-host/src/protocol';
import { istOnboard } from '../../../agent-host/src/einrichtungLogik';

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

/** Live-Auslastung (kommt mit der Status-Abfrage, die die App alle 4 s stellt). */
function useStatus() {
  const [st, setSt] = useState<StatusInfo | null>(null);
  useEffect(() => {
    const off = socket.on((m: ServerMsg) => { if (m.type === 'status') setSt(m.status); });
    socket.send({ type: 'status' });
    return off;
  }, []);
  return st;
}

function Balken({ titel, wert }: { titel: string; wert: number }) {
  const p = Math.max(0, Math.min(100, wert));
  return (
    <div className="flex items-center gap-1.5" title={`${titel}: ${Math.round(p)} %`}>
      <span className="w-12 shrink-0">{titel}</span>
      <div className="flex-1 h-1.5 rounded-full bg-line overflow-hidden"><div className={`h-full rounded-full ${p >= 95 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${p}%` }} /></div>
    </div>
  );
}

function GpuLastZeile({ last }: { last?: GpuLast }) {
  if (!last) return null;
  return (
    <div className="klein mt-1.5 space-y-1">
      <Balken titel="Last" wert={last.util} />
      <Balken titel="VRAM" wert={last.totalMiB ? (last.usedMiB / last.totalMiB) * 100 : 0} />
      <div className="text-right">{last.util} % · {(last.usedMiB / 1024).toFixed(1)}/{(last.totalMiB / 1024).toFixed(0)} GB</div>
    </div>
  );
}

export function HardwareBereich() {
  const hw = useHardware();
  const status = useStatus();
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
  const onboard = h.gpus.filter(istOnboard).length;
  const aufCpu = (status?.loaded ?? []).filter((m) => (m.cpuProzent ?? 0) >= 1);
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Arbeitsspeicher</div><div className="font-medium">{h.ramGB} GB</div></div>
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Prozessor</div><div className="font-medium">{h.kerne} Threads</div></div>
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Frei</div><div className="font-medium">{h.freiGB} GB</div></div>
      </div>
      <div>
        <div className="text-xs uppercase tracking-wide text-muted mb-1.5">Grafikkarten ({h.gpus.length})</div>
        {h.pcieGrafik != null && <div className="klein mb-1.5">
          Gefunden: {h.pcieGrafik} Grafikkarte{h.pcieGrafik === 1 ? '' : 'n'} am PCIe-Bus
          {onboard ? ` (davon ${onboard} onboard)` : ''}
          {h.pcieGrafik > h.gpus.length ? ` – ${h.pcieGrafik - h.gpus.length} ohne Treiber, nicht nutzbar.` : ''}
          {' '}Fehlt eine Karte? Dann sitzt sie nicht richtig, bekommt keinen Strom oder der Riser ist defekt.
        </div>}
        <div className="space-y-1.5">
          {h.gpus.map((g) => (
            <label key={g.index} className="block rounded-xl border border-line p-2.5 cursor-pointer">
              <div className="flex items-center gap-2">
                {mehrere && <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={e.karten.includes(g.index)}
                  onChange={(x) => setEntwurf({ ...e, karten: x.target.checked ? [...e.karten, g.index].sort() : e.karten.filter((k) => k !== g.index) })} />}
                <span className="flex-1">GPU {g.index}: {g.name}{onboard > 0 && onboard < h.gpus.length && istOnboard(g) && <span className="klein text-warn"> · Onboard – nicht empfohlen</span>}</span>
                <span className="klein">{gbVon(g.vramMiB)}{g.treiber ? ` · Treiber ${g.treiber}` : ''}</span>
              </div>
              <GpuLastZeile last={status?.gpus?.find((x) => x.index === g.index)} />
            </label>
          ))}
          {aufCpu.map((m) => (
            <div key={m.name} className="rounded-xl border border-warn/60 bg-warn/10 p-2.5 klein">
              <span className="text-fg">{m.name}</span>: {m.cpuProzent} % auf CPU – langsamer. Das Modell passt nicht ganz in den Grafikspeicher
              {e.modus === 'zusammen' || !mehrere ? '' : ' dieser Karte'} – ein kleineres Modell, weniger Kontext oder mehr Karten „Zusammen“ helfen.
            </div>
          ))}
          {!h.gpus.length && <div className="klein">Keine Grafikkarte erkannt – AIRIS rechnet dann auf dem Prozessor (langsam).</div>}
        </div>
      </div>
      {mehrere && (
        <div>
          <div className="text-xs uppercase tracking-wide text-muted mb-1.5">Wie sollen die {gewaehlt.length} Karten arbeiten?</div>
          <div className="grid sm:grid-cols-2 gap-2">
            {([
              ['zusammen', 'Zusammen wie eine GPU', `Ein Sprachmodell-Dienst verteilt große Modelle über alle Karten (${(vram / 1024).toFixed(0)} GB gesamt). Beste Qualität – die 35B-Modelle passen komplett in den Grafikspeicher.`],
              ['verteilen', 'Aufgaben verteilen', 'Jede Karte bekommt einen eigenen Sprachmodell-Dienst: Unteragenten, Jury und Bild-/Video-KI laufen gleichzeitig. Am schnellsten bei vielen Teilaufgaben.'],
            ] as const).map(([id, titel, text]) => (
              <button key={id} onClick={() => setEntwurf({ ...e, modus: id })}
                className={`text-left rounded-xl border p-3 transition-colors ${e.modus === id ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover'}`}>
                <div className="font-medium">{titel}</div><div className="klein mt-0.5">{text}</div>
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 mt-2 klein">Bild-/Video-KI auf
            <select className="feld !py-1 !w-auto" value={e.bildKarte ?? ''} onChange={(x) => setEntwurf({ ...e, bildKarte: x.target.value === '' ? undefined : Number(x.target.value) })}>
              <option value="">{e.modus === 'verteilen' ? 'automatisch (letzte Karte)' : 'gleiche Karten wie die Sprachmodelle'}</option>
              {gewaehlt.map((g) => <option key={g.index} value={g.index}>GPU {g.index}</option>)}
            </select>
          </label>
          {e.modus === 'zusammen' && gewaehlt.length > 1 && <p className="klein mt-2">
            Ehrlich gesagt: Eine einzelne Antwort rechnet die Karten Schicht für Schicht nacheinander ab (llama.cpp/Vulkan) – jede Karte
            arbeitet also nur einen Teil der Zeit, die Anzeige liegt dann pro Karte oft bei 20–40 %. Das ist normal: Mehrere Anfragen
            gleichzeitig bräuchten je einen eigenen Cache, dann passt das Modell nicht mehr in den Grafikspeicher und wird viel langsamer.
            Für parallele Unteragenten ist „Aufgaben verteilen“ gedacht.
          </p>}
          {hw.plan && <div className="klein mt-2">
            Plan: Sprachmodelle auf GPU {hw.plan.hauptKarten.join(', ') || '–'}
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
      {geaendert && <p className="klein">Unter Linux danach in „Modelle & Downloads“ den Schritt „Ollama für deine Grafikkarten“ bzw. „llama.cpp statt Ollama“ ausführen, damit der Ollama-Dienst die neue Kartenwahl nutzt.</p>}
    </div>
  );
}
