// LoRAs (Erweiterungen) per Hugging-Face-Link: für Bilder (Z-Image) und Videos (Wan 2.2 5B).
import { useState } from 'react';
import { useApp } from '../shell/app';
import { socket } from '../lib/socket';
import { IDownload, IMuell, IPlus } from '../ui/icons';

const mb = (b?: number) => (b ? `${(b / 1e6).toFixed(0)} MB` : '');

export function LorasBereich() {
  const app = useApp();
  const [url, setUrl] = useState('');
  const [ziel, setZiel] = useState<'bild' | 'video'>('bild');
  const [staerke, setStaerke] = useState(0.8);
  const [erwachsen, setErwachsen] = useState(true);

  const hinzufuegen = () => {
    if (!url.trim()) return;
    socket.send({ type: 'loraHinzufuegen', url: url.trim(), ziel, staerke, erwachsen });
    setUrl('');
  };

  return (
    <div className="space-y-3 text-sm">
      <p className="klein">
        LoRAs sind kleine Zusatzdateien, die das Bild- bzw. Videomodell in eine Richtung trainieren (Stil, Anatomie, ungefilterte Inhalte).
        Auf Hugging Face suchen: <span className="text-fg/80">„z-image lora“</span> für Bilder, <span className="text-fg/80">„wan2.2 5b lora“</span> für Videos,
        dann den Link zur <code>.safetensors</code>-Datei hier einfügen. Die LoRA muss zum Modell passen (Z-Image-Turbo bzw. Wan 2.2 TI2V 5B).
      </p>
      <div className="flex flex-wrap gap-2 items-center">
        <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') hinzufuegen(); }}
          placeholder="https://huggingface.co/…/blob/main/datei.safetensors" className="feld flex-1 min-w-64 font-mono !text-xs" />
        <select value={ziel} onChange={(e) => setZiel(e.target.value as 'bild' | 'video')} className="feld !w-auto">
          <option value="bild">für Bilder</option><option value="video">für Videos</option>
        </select>
        <label className="chip" title="Stärke">Stärke {staerke.toFixed(2)}
          <input type="range" min={0.1} max={1.5} step={0.05} value={staerke} onChange={(e) => setStaerke(+e.target.value)} className="w-20" />
        </label>
        <label className="chip"><input type="checkbox" checked={erwachsen} onChange={(e) => setErwachsen(e.target.checked)} />nur im 18+-Modus</label>
        <button className="btn-primary" disabled={!url.trim()} onClick={hinzufuegen}><IPlus />Hinzufügen</button>
      </div>
      {app.loraFehler && <div className="text-err text-xs">⚠ {app.loraFehler}</div>}
      <div className="grid gap-1.5">
        {app.loras.map((l) => (
          <div key={`${l.ziel}:${l.name}`} className="flex items-center gap-3 bg-bg/60 border border-line rounded-lg px-3 py-2">
            <input type="checkbox" checked={l.aktiv} title="Aktiv" onChange={(e) => socket.send({ type: 'loraAendern', name: l.name, ziel: l.ziel, aktiv: e.target.checked })} />
            <div className="flex-1 min-w-0">
              <div className="truncate">{l.name} <span className="klein">· {l.ziel === 'bild' ? 'Bilder' : 'Videos'}{l.erwachsen ? ' · 18+' : ''}{l.groesse ? ` · ${mb(l.groesse)}` : ''}</span></div>
              {l.laedt && <>
                <div className="klein flex items-center gap-1"><IDownload groesse={12} />{mb(l.geladen)}{l.gesamt ? ` / ${mb(l.gesamt)}` : ''}</div>
                <div className="h-1 bg-line rounded overflow-hidden mt-1"><div className="h-full bg-accent anim-streifen transition-[width] duration-500" style={{ width: l.gesamt ? `${((l.geladen ?? 0) / l.gesamt) * 100}%` : '3%' }} /></div>
              </>}
              {l.fehler && !l.laedt && <div className="text-err text-xs truncate">⚠ {l.fehler}</div>}
              <div className="klein truncate" title={l.quelle}>{l.quelle.replace('https://huggingface.co/', '')}</div>
            </div>
            <label className="chip" title="Stärke">{l.staerke.toFixed(2)}
              <input type="range" min={0.1} max={1.5} step={0.05} defaultValue={l.staerke} className="w-20"
                onMouseUp={(e) => socket.send({ type: 'loraAendern', name: l.name, ziel: l.ziel, staerke: +e.currentTarget.value })}
                onKeyUp={(e) => socket.send({ type: 'loraAendern', name: l.name, ziel: l.ziel, staerke: +e.currentTarget.value })} />
            </label>
            <button className="chip !px-1.5 hover:!text-err" title="Löschen" disabled={l.laedt} onClick={() => socket.send({ type: 'loraLoeschen', name: l.name, ziel: l.ziel })}><IMuell groesse={14} /></button>
          </div>
        ))}
        {!app.loras.length && <div className="klein">Noch keine LoRAs.</div>}
      </div>
    </div>
  );
}
