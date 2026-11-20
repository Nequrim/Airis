// GPU-Verbund (GPU-First): Live-Dashboard aller Karten, Plan je Sprachmodell, CPU-Offloading-Schalter und Benchmark.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { BenchStand, ServerMsg, StatusInfo, VerbundEinstellung, VerbundStand } from '../../../agent-host/src/protocol';

function useVerbund() {
  const [v, setV] = useState<VerbundStand | null>(null);
  const [st, setSt] = useState<StatusInfo | null>(null);
  const [bench, setBench] = useState<BenchStand | null>(null);
  useEffect(() => {
    const off = socket.on((m: ServerMsg) => {
      if (m.type === 'gpuVerbund') setV(m.verbund);
      else if (m.type === 'status') setSt(m.status);
      else if (m.type === 'gpuBenchmark') setBench(m.stand);
    });
    const hole = () => { if (document.visibilityState === 'visible') socket.send({ type: 'gpuVerbund' }); };
    hole(); socket.send({ type: 'status' }); socket.send({ type: 'gpuBenchmark', aktion: 'stand' });
    const t = setInterval(hole, 8000);   // Plan alle 8 s; Karten kommen mit dem Status-Takt (4 s)
    return () => { off(); clearInterval(t); };
  }, []);
  return { v, st, bench };
}

const gb = (mib: number) => `${(mib / 1024).toFixed(1)} GB`;

function Balken({ titel, wert, text, warn }: { titel: string; wert: number; text: string; warn?: boolean }) {
  const p = Math.max(0, Math.min(100, wert));
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-14 shrink-0">{titel}</span>
      <div className="flex-1 h-1.5 rounded-full bg-line overflow-hidden"><div className={`h-full rounded-full ${warn || p >= 95 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${p}%` }} /></div>
      <span className="w-24 shrink-0 text-right">{text}</span>
    </div>
  );
}

const AKTION: Record<string, string> = {
  laden: 'passt komplett in die GPUs', kleinerKontext: 'passt mit kleinerem Kontext', parallelEins: 'passt mit 1 Anfrage zur Zeit',
  entladen: 'passt nach Entladen anderer Modelle', quantisierung: 'passt mit kleinerer Quantisierung', offload: 'CPU-Notfall (erlaubt)', ablehnen: 'passt nicht – wird nicht auf die CPU verlagert',
};

export function GpuVerbundBereich() {
  const { v, st, bench } = useVerbund();
  const [modell, setModell] = useState('');
  if (!v) return <div className="klein">GPU-Verbund wird geladen …</div>;
  const e = v.einstellung;
  const setze = (x: Partial<VerbundEinstellung>) => socket.send({ type: 'gpuVerbundEinstellung', einstellung: { ...e, ...x } });
  const gpus = st?.gpus ?? [];
  const offload = (st?.loaded ?? []).filter((m) => m.offload === 'offload');
  const belegt = gpus.reduce((s, g) => s + g.usedMiB, 0) || v.belegtMiB;
  const gesamt = gpus.reduce((s, g) => s + g.totalMiB, 0) || v.gesamtMiB;
  return (
    <div className="space-y-3 text-sm">
      <p className="klein">
        GPU zuerst: Alle gewählten Karten bilden einen Verbund ({gb(gesamt)}). llama.cpp verteilt die Schichten eines Modells über die Karten;
        AIRIS plant vorher, ob alles in den Grafikspeicher passt – und verkleinert lieber den Kontext, als Modellteile auf die CPU zu legen.
      </p>
      {offload.length > 0 ? (
        <div className="rounded-xl border border-warn bg-warn/15 p-2.5">
          <div className="font-medium text-warn">CPU-Offloading aktiv</div>
          {offload.map((m) => <div key={m.name} className="klein">{m.name}: {m.cpuMiB} MiB im Arbeitsspeicher – die CPU rechnet mit (langsamer).</div>)}
        </div>
      ) : (
        <div className="rounded-xl border border-line p-2.5 klein">
          <span className="text-fg font-medium">Kein CPU-Offloading.</span>{' '}
          {(st?.loaded ?? []).some((m) => m.offload === 'technisch') && 'Nur die Token-Embeddings liegen im Arbeitsspeicher – das macht llama.cpp immer und bremst nicht.'}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-xl border border-line p-2.5"><div className="klein">VRAM gesamt</div><div className="font-medium">{gb(belegt)} / {gb(gesamt)}</div></div>
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Letzte Antwort</div><div className="font-medium">{v.letzteTokS ? `${v.letzteTokS} tok/s` : '–'}</div></div>
        <div className="rounded-xl border border-line p-2.5"><div className="klein">CPU-Last</div><div className="font-medium">{v.cpuLast} %</div></div>
        <div className="rounded-xl border border-line p-2.5"><div className="klein">Arbeitsspeicher frei</div><div className="font-medium">{v.ram.freiGB} / {v.ram.gesamtGB} GB</div></div>
      </div>

      <div className="space-y-1.5">
        {gpus.map((g) => (
          <div key={g.index} className="rounded-xl border border-line p-2.5">
            <div className="flex items-center gap-2"><span className="flex-1 font-medium">GPU {g.index}: {g.name}</span>
              <span className="klein">{[g.bdf, g.link].filter(Boolean).join(' · ')}</span></div>
            <div className="klein mt-1.5 space-y-1">
              <Balken titel="Last" wert={g.util} text={`${g.util} %`} />
              <Balken titel="VRAM" wert={g.totalMiB ? (g.usedMiB / g.totalMiB) * 100 : 0} text={`${gb(g.usedMiB)} / ${gb(g.totalMiB)}`} />
              {g.tempC != null && <Balken titel="Temp." wert={(g.tempC / 94) * 100} text={`${g.tempC} °C`} warn={g.tempC >= 85} />}
              {g.watt != null && <Balken titel="Leistung" wert={g.grenzeW ? (g.watt / g.grenzeW) * 100 : 0} text={`${g.watt}${g.grenzeW ? ` / ${g.grenzeW}` : ''} W`} />}
            </div>
          </div>
        ))}
        {!gpus.length && <div className="klein">Keine Grafikkarte erkannt.</div>}
      </div>

      {(st?.loaded ?? []).length > 0 && <div>
        <div className="text-xs uppercase tracking-wide text-muted mb-1.5">Geladene Modelle</div>
        {(st?.loaded ?? []).map((m) => (
          <div key={m.name} className="klein flex gap-2"><span className="flex-1 text-fg">{m.name}</span>
            <span>{m.sizeVramGB} GB GPU{m.cpuMiB ? ` · ${m.cpuMiB} MiB RAM (${m.offload === 'offload' ? 'Offloading' : 'technisch'})` : ''} · Kontext {m.ctx}</span></div>
        ))}
      </div>}

      <div>
        <div className="text-xs uppercase tracking-wide text-muted mb-1.5">Plan je Sprachmodell</div>
        <div className="space-y-1">
          {v.plaene.map((p) => (
            <details key={p.modell} className="rounded-xl border border-line p-2 klein">
              <summary className="cursor-pointer"><span className="text-fg">{p.modell}</span>{p.geladen ? ' (geladen)' : ''}: {AKTION[p.entscheidung.aktion]}
                {' '}· braucht {gb(p.entscheidung.plan.bedarfMiB)}, frei {gb(p.entscheidung.plan.freiMiB)}
                {p.entscheidung.kontext !== p.kontext ? ` · Kontext ${p.kontext} → ${p.entscheidung.kontext}` : ''}</summary>
              <div className="mt-1">Je Karte: {p.entscheidung.plan.anteile.map((a) => `GPU ${a.index} ${gb(a.mib)}`).join(' · ')}</div>
              {p.entscheidung.schritte.map((s, i) => <div key={i}>· {s}</div>)}
            </details>
          ))}
        </div>
        {v.belegung.bleiben.length > 0 && <p className="klein mt-1.5">
          Gleichzeitig geladen bleiben können: {v.belegung.bleiben.join(', ')}
          {v.belegung.nichtGleichzeitig.length ? ` · nicht zusätzlich: ${v.belegung.nichtGleichzeitig.join(', ')} (würde andere verdrängen)` : ''}
        </p>}
      </div>

      {v.warnungen.length > 0 && <div className="rounded-xl border border-warn/60 bg-warn/10 p-2.5 klein space-y-0.5">{v.warnungen.map((w, i) => <div key={i}>{w}</div>)}</div>}

      <div className="rounded-xl border border-line p-3 space-y-2">
        <div className="font-medium">Speicher-Regeln</div>
        <label className="flex items-center gap-2 klein"><input type="checkbox" className="accent-[rgb(var(--accent))]" checked={e.offloadErlaubt} onChange={(x) => setze({ offloadErlaubt: x.target.checked })} />
          CPU-Offloading im Notfall erlauben (Standard: aus)</label>
        {e.offloadErlaubt && <label className="flex items-center gap-2 klein">höchstens
          <input type="number" min={0} max={64} className="feld !py-1 !w-20" value={e.offloadLimitGB} onChange={(x) => setze({ offloadLimitGB: Number(x.target.value) })} /> GB in den Arbeitsspeicher</label>}
        <div className="flex flex-wrap gap-3 klein">
          <label className="flex items-center gap-1.5">Parallele Anfragen
            <select className="feld !py-1 !w-auto" value={e.parallelAuto ? 'auto' : e.parallel} onChange={(x) => setze(x.target.value === 'auto' ? { parallelAuto: true } : { parallel: Number(x.target.value), parallelAuto: false })}>
              <option value="auto">Automatisch ({e.parallel})</option>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="flex items-center gap-1.5">Modelle gleichzeitig
            <select className="feld !py-1 !w-auto" value={e.maxGeladen} onChange={(x) => setze({ maxGeladen: Number(x.target.value) })}>{[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="flex items-center gap-1.5">KV-Cache
            <select className="feld !py-1 !w-auto" value={e.kvTyp} onChange={(x) => setze({ kvTyp: x.target.value as VerbundEinstellung['kvTyp'] })}>{['q8_0', 'f16', 'q4_0'].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-[rgb(var(--accent))]" checked={e.verteilen} onChange={(x) => setze({ verteilen: x.target.checked })} />
            jedes Modell über alle Karten</label>
        </div>
        <p className="klein">„Automatisch“: AIRIS erkennt Karten und Grafikspeicher und wählt so viele gleichzeitige Anfragen, wie mit den Modellen des Code-Agenten/KI-Teams (je mind. 32k Kontext) komplett auf die GPUs passen – dann haben mehrere Karten gleichzeitig Arbeit. Jede parallele Anfrage braucht einen eigenen Kontext-Speicher. Änderungen am Ollama-Dienst danach unter „Modelle & Downloads“ → „Ollama für deine Grafikkarten“ übernehmen.</p>
      </div>

      <div className="rounded-xl border border-line p-3 space-y-2">
        <div className="font-medium">Benchmark &amp; Selbstoptimierung</div>
        <p className="klein">Misst echte Werte: 1 bis {gpus.length || 'n'} Karten, KV-Cache q8_0/f16, 1 oder 2 parallele Anfragen und großer Kontext.
          Die geladenen Modelle werden dafür entladen. Bricht bei 85 °C ab.</p>
        <div className="flex gap-2 items-center">
          <input className="feld !py-1 flex-1" placeholder="Modell (leer = schnelles Chatmodell)" value={modell} onChange={(x) => setModell(x.target.value)} disabled={bench?.laeuft} />
          {bench?.laeuft ? <button className="btn" onClick={() => socket.send({ type: 'gpuBenchmark', aktion: 'stopp' })}>Stopp</button>
            : <button className="btn-primary" onClick={() => socket.send({ type: 'gpuBenchmark', aktion: 'start', modell: modell.trim() || undefined })}>Benchmark starten</button>}
        </div>
        {bench && <div className="klein">{bench.laeuft ? `Schritt ${bench.schritt}/${bench.von}: ` : ''}{bench.text}</div>}
        {bench && bench.ergebnisse.length > 0 && <div className="overflow-x-auto">
          <table className="klein w-full">
            <thead><tr className="text-left"><th>Konfig.</th><th>Karten</th><th>Kontext</th><th>KV</th><th>par.</th><th>Laden</th><th>Prompt</th><th>Antwort</th><th>CPU</th><th>°C</th></tr></thead>
            <tbody>{bench.ergebnisse.map((r) => (
              <tr key={r.konfig.id} className={r.konfig.id === bench.beste ? 'text-accent font-medium' : ''}>
                <td>{r.konfig.id}</td><td>{r.konfig.karten.length}</td><td>{r.konfig.kontext}</td><td>{r.konfig.kvTyp}</td><td>{r.konfig.parallel}</td>
                <td>{r.ladenS != null ? `${r.ladenS} s` : '–'}</td><td>{r.promptTokS ?? '–'}</td>
                <td>{r.ok ? `${r.antwortTokS} tok/s` : r.fehler}</td><td>{r.offload === 'offload' ? `${r.cpuMiB} MiB!` : r.offload ?? '–'}</td><td>{r.tempMaxC ?? '–'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>}
        {!bench?.laeuft && bench?.beste && <button className="btn" onClick={() => socket.send({ type: 'gpuBenchmark', aktion: 'uebernehmen' })}>Beste übernehmen ({bench.beste})</button>}
      </div>
    </div>
  );
}
