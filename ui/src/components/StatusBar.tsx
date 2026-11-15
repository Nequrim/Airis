import type { ModelInfo, StatusInfo } from '../../../agent-host/src/protocol';

export function StatusBar(props: {
  connected: boolean; status?: StatusInfo; models: ModelInfo[]; model: string; contextTokens: number; tps: number | null;
  onModel: (m: string) => void; onWarmup: () => void;
}) {
  const info = props.models.find((m) => m.name === props.model);
  const ctx = info?.ctx ?? null;
  const pct = ctx ? Math.min(100, Math.round((props.contextTokens / ctx) * 100)) : null;
  const loaded = props.status?.loaded.find((l) => l.name === props.model || l.name === `${props.model}:latest`);
  const offload = loaded && loaded.sizeGB > 0 ? Math.round((1 - loaded.sizeVramGB / loaded.sizeGB) * 100) : 0;
  const gpu = props.status?.gpu;

  return (
    <div className="h-8 shrink-0 border-t border-line bg-status flex items-center gap-4 px-3 text-xs text-muted font-mono whitespace-nowrap overflow-hidden">
      <span className="flex items-center gap-1.5">
        <span className={`w-2 h-2 rounded-full ${!props.connected ? 'bg-err' : props.status?.ollama === false ? 'bg-warn' : 'bg-ok'}`} />
        {!props.connected ? 'Backend getrennt' : props.status?.ollama === false ? 'Ollama läuft nicht' : 'lokal'}
      </span>
      <select value={props.model} onChange={(e) => props.onModel(e.target.value)} className="bg-transparent text-fg outline-none cursor-pointer max-w-56">
        {props.models.map((m) => (
          <option key={m.name} value={m.name} className="bg-panel">
            {m.recommended === 'default' ? '★ ' : m.recommended === 'quality' ? '◆ ' : ''}{m.name} · {m.sizeGB} GB{m.ctx ? ` · ${Math.round(m.ctx / 1024)}K` : ''}
            {m.recommended === 'default' ? ' (empfohlen)' : m.recommended === 'quality' ? ' (gründlich, langsam)' : ''}
          </option>
        ))}
      </select>
      {!loaded && props.status?.ollama && <button className="hover:text-fg underline" onClick={props.onWarmup}>laden</button>}
      {loaded && <span title="Anteil des Modells im Arbeitsspeicher statt VRAM">{offload > 0 ? <span className="text-warn">{offload}% CPU</span> : '100% GPU'}</span>}
      {pct !== null && (
        <span className="flex items-center gap-1.5" title={`${props.contextTokens.toLocaleString()} / ${ctx!.toLocaleString()} Tokens`}>
          Kontext
          <span className="w-16 h-1.5 bg-line rounded overflow-hidden"><span className={`block h-full ${pct > 80 ? 'bg-err' : pct > 60 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${pct}%` }} /></span>
          {pct}%
        </span>
      )}
      {props.tps !== null && <span title="Ausgabe-Tokens pro Sekunde (letzter Zug, inkl. Tool-Pausen)">≈{props.tps} tok/s</span>}
      {gpu && <span className="ml-auto" title={gpu.name}>VRAM {(gpu.usedMiB / 1024).toFixed(1)}/{(gpu.totalMiB / 1024).toFixed(0)} GB · GPU {gpu.util}%</span>}
    </div>
  );
}
