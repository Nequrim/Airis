// „Spielfertig“: das angezeigte 3D-Modell in Blender (ohne Fenster, CPU) für eine Engine aufbereiten – reduzieren,
// UV + Backen, LODs, Kollision, optional Skelett (spieleExport.ts). Zeigt Fortschritt und Ergebnis.
import { useEffect, useState } from 'react';
import { SPIEL_ZIELE, type SpielZiel } from '../../../agent-host/src/spieleExportLogik';
import type { ServerMsg } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { Fortschritt } from '../ui/Fortschritt';
import { IOrdner } from '../ui/icons';

const ZIEL_TEXT: Record<SpielZiel, string> = { roblox: 'Roblox', godot: 'Godot', unity: 'Unity', unreal: 'Unreal', web: 'Web (three.js)' };
type Stand = Extract<ServerMsg, { type: 'spielExportStand' }>;

export function SpielExport({ datei }: { datei: string }) {
  const [ziel, setZiel] = useState<SpielZiel>('godot');
  const [rig, setRig] = useState<'auto' | 'ja' | 'nein'>('auto');
  const [st, setSt] = useState<Stand | null>(null);
  useEffect(() => socket.on((m) => { if (m.type === 'spielExportStand' && m.quelle === datei) setSt(m); }), [datei]);
  useEffect(() => { setSt(null); }, [datei]);

  return (
    <div className="karte !p-3 space-y-2 einblenden">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Spielfertig machen</span>
        <span className="klein flex-1">reduziert, backt Texturen, LODs, Kollision{rig !== 'nein' ? ', Skelett bei Figuren' : ''}</span>
        <select value={ziel} onChange={(e) => setZiel(e.target.value as SpielZiel)} className="chip bg-transparent outline-none" aria-label="Ziel-Engine">
          {SPIEL_ZIELE.map((z) => <option key={z} value={z} className="bg-panel">{ZIEL_TEXT[z]}</option>)}
        </select>
        <select value={rig} onChange={(e) => setRig(e.target.value as typeof rig)} className="chip bg-transparent outline-none" aria-label="Skelett">
          <option value="auto" className="bg-panel">Skelett: automatisch</option>
          <option value="ja" className="bg-panel">Skelett: ja</option>
          <option value="nein" className="bg-panel">Skelett: nein</option>
        </select>
        <button className="btn-primary" disabled={st?.laeuft} onClick={() => socket.send({ type: 'spielExport', datei, ziel, rigging: rig })}>
          {st?.laeuft ? 'Läuft …' : 'Starten'}
        </button>
      </div>
      {st?.laeuft && <><div className="klein truncate">{st.text}</div><Fortschritt anteil={st.anteil} titel="Spielfertig" /></>}
      {st && !st.laeuft && !st.fehler && st.datei && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-ok">Fertig für {ZIEL_TEXT[st.ziel as SpielZiel] ?? st.ziel}:</span>
          <span className="text-muted truncate flex-1">{st.text}</span>
          <button className="chip" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: st.datei! })}><IOrdner groesse={13} />Ordner</button>
        </div>
      )}
      {st?.fehler && <div className="text-err text-xs whitespace-pre-wrap">{st.fehler}</div>}
    </div>
  );
}
