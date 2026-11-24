// Live-Ansicht des Engine-Editors (Unity, Godot, Roblox Studio, Unreal): das echte Programmfenster mit 3D-Szenenansicht,
// ≈ 4 Bilder/s vom Bildschirm des Rechners, auf dem AIRIS arbeitet – dazu die Arbeitsschritte („erstellt Terrain“ …).
// Aufnahme läuft nur, solange die Ansicht offen ist (Backend: editorLive.ts).
import { useEffect, useRef, useState } from 'react';
import { socket } from '../lib/socket';
import type { ServerMsg } from '../../../agent-host/src/protocol';

// ruhige, unterscheidbare Farbe je Rolle (gleiche Rolle → gleiche Farbe)
const FARBEN = ['#5eead4', '#93c5fd', '#fcd34d', '#f9a8d4', '#c4b5fd', '#86efac', '#fdba74'];
const farbe = (wer: string) => FARBEN[[...wer].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % FARBEN.length];
const uhr = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function EditorLive({ titel = 'Editor live', start = false }: { titel?: string; start?: boolean }) {
  const [an, setAn] = useState(start);
  const [bild, setBild] = useState<{ bild: string; zeit: number } | null>(null);
  const [schritte, setSchritte] = useState<{ zeit: number; text: string; wer?: string }[]>([]);
  const [fehler, setFehler] = useState('');
  const rahmen = useRef<HTMLDivElement>(null);

  useEffect(() => socket.on((m: ServerMsg) => {
    if (m.type === 'editorLiveBild') { setBild({ bild: m.bild, zeit: m.zeit }); setFehler(''); }
    else if (m.type === 'editorLiveSchritte') setSchritte(m.schritte);
    else if (m.type === 'editorLiveFehler') setFehler(m.text);
  }), []);
  useEffect(() => {
    if (!an) return;
    socket.send({ type: 'editorLive', an: true });
    return () => socket.send({ type: 'editorLive', an: false });
  }, [an]);

  const alt = bild ? Date.now() - bild.zeit > 4000 : true;
  return (
    <div className="karte !p-0 overflow-hidden einblenden">
      <div className="flex items-center gap-2 px-3 py-2 text-xs border-b border-line">
        <span className={`w-2 h-2 rounded-full ${an && !alt ? 'bg-accent puls' : 'bg-line'}`} />
        <span className="font-semibold">{titel}</span>
        <span className="text-muted">{an ? (bild ? `zuletzt ${uhr(bild.zeit)}` : 'verbindet …') : 'aus'}</span>
        {(() => { const jetzt = [...new Set(schritte.filter((x) => Date.now() - x.zeit < 120_000).map((x) => x.wer).filter(Boolean))] as string[];
          return jetzt.length > 0 && <span className="flex gap-1">{jetzt.map((w) => <span key={w} className="rounded-full px-1.5 border" style={{ borderColor: farbe(w), color: farbe(w) }}>{w}</span>)}</span>; })()}
        <span className="flex-1" />
        {an && <button className="hover:text-accent" onClick={() => rahmen.current?.requestFullscreen?.()}>Vollbild</button>}
        <button className="btn !py-0.5 !px-2" onClick={() => setAn((x) => !x)}>{an ? 'Ansicht schließen' : 'Live ansehen'}</button>
      </div>
      {an && (
        <div className="grid md:grid-cols-[1fr_15rem]">
          <div ref={rahmen} className="relative bg-black aspect-[5/4] md:aspect-auto md:min-h-[22rem] flex items-center justify-center">
            {bild
              ? <img key={bild.zeit} src={bild.bild} alt="Bildschirm des Editors" className="w-full h-full object-contain transition-opacity duration-200" />
              : <span className="text-muted text-xs">{fehler || 'Warte auf das erste Bild …'}</span>}
            {fehler && bild && <span className="absolute bottom-2 left-2 text-[11px] bg-black/70 text-warn rounded px-2 py-0.5">{fehler}</span>}
          </div>
          <div className="border-l border-line p-2 text-xs space-y-1 max-h-[26rem] overflow-y-auto">
            <div className="uppercase tracking-wide text-muted mb-1">Arbeitsschritte</div>
            {schritte.length === 0 && <div className="text-muted">Noch nichts – sobald AIRIS im Editor arbeitet, erscheinen hier die Schritte.</div>}
            {[...schritte].reverse().map((s, i) => (
              <div key={`${s.zeit}-${i}`} className={`flex gap-2 ${i === 0 ? 'text-fg tab-rein' : 'text-muted'}`}>
                <span className="tabular-nums shrink-0">{uhr(s.zeit)}</span>
                <span>{s.wer && <b style={{ color: farbe(s.wer) }} className="font-medium">{s.wer}: </b>}{s.text}</span>
              </div>
            ))}
            <div className="pt-2 text-[11px] text-muted">Zeigt den Bildschirm des Rechners, auf dem AIRIS arbeitet – nur lokal, nur solange diese Ansicht offen ist.</div>
          </div>
        </div>
      )}
    </div>
  );
}
