// Zeitleiste unter dem Player: Vorschaubilder, Abspielkopf, Untertitel-Blöcke, Bereich markieren (ziehen).
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Segment } from '../../../agent-host/src/befehlLogik';
import { socket } from '../lib/socket';
import { dateiUrl } from '../shell/app';

const zt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export function Zeitleiste({ datei, video, segmente, onBereich }: {
  datei: string; video: RefObject<HTMLVideoElement | null>; segmente: Segment[] | null;
  onBereich: (b: [number, number] | null) => void;
}) {
  const [daten, setDaten] = useState<{ dauer: number; bilder: { t: number; pfad: string }[] } | null>(null);
  const [kopf, setKopf] = useState(0);
  const [bereich, setBereich] = useState<[number, number] | null>(null);
  const leiste = useRef<HTMLDivElement>(null);
  const zieht = useRef<number | null>(null);

  useEffect(() => {
    setDaten(null); setBereich(null); onBereich(null);
    const off = socket.on((m) => { if (m.type === 'zeitleiste' && m.datei === datei) setDaten({ dauer: m.dauer, bilder: m.bilder }); });
    socket.send({ type: 'zeitleiste', datei });
    return off;
  }, [datei]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = video.current; if (!v) return;
    const f = () => setKopf(v.currentTime);
    v.addEventListener('timeupdate', f); v.addEventListener('seeked', f);
    return () => { v.removeEventListener('timeupdate', f); v.removeEventListener('seeked', f); };
  }, [video, datei]);

  const dauer = daten?.dauer || video.current?.duration || 0;
  const zeitBei = (x: number) => { const r = leiste.current!.getBoundingClientRect(); return Math.max(0, Math.min(dauer, ((x - r.left) / r.width) * dauer)); };
  const prozent = (t: number) => `${dauer ? (t / dauer) * 100 : 0}%`;

  return (
    <div className="select-none">
      <div ref={leiste} className="relative h-14 rounded-lg overflow-hidden border border-line bg-black cursor-pointer"
        onMouseDown={(e) => { zieht.current = zeitBei(e.clientX); setBereich(null); }}
        onMouseMove={(e) => { if (zieht.current !== null && e.buttons) { const t = zeitBei(e.clientX); const b: [number, number] = [Math.min(zieht.current, t), Math.max(zieht.current, t)]; if (b[1] - b[0] > 0.2) setBereich(b); } }}
        onMouseUp={(e) => {
          const t = zeitBei(e.clientX);
          if (bereich && bereich[1] - bereich[0] > 0.2) onBereich(bereich);
          else if (video.current) { video.current.currentTime = t; setBereich(null); onBereich(null); }
          zieht.current = null;
        }}>
        <div className="absolute inset-0 flex">
          {daten?.bilder.map((b) => <img key={b.pfad} src={dateiUrl(b.pfad)} alt="" draggable={false} className="h-full flex-1 min-w-0 object-cover opacity-80" />)}
          {!daten && <div className="m-auto text-xs text-muted">Zeitleiste wird erstellt …</div>}
        </div>
        {bereich && <div className="absolute inset-y-0 bg-accent/30 border-x-2 border-accent" style={{ left: prozent(bereich[0]), width: `calc(${prozent(bereich[1])} - ${prozent(bereich[0])})` }} />}
        <div className="absolute inset-y-0 w-0.5 bg-gold shadow-[0_0_6px_var(--color-gold)]" style={{ left: prozent(kopf) }} />
      </div>
      {segmente && segmente.length > 0 && (
        <div className="relative h-3 mt-1">
          {segmente.map((s, i) => <div key={i} title={s.text} className="absolute h-full rounded-sm bg-plan/60 hover:bg-plan" style={{ left: prozent(s.start), width: `calc(${prozent(s.ende)} - ${prozent(s.start)})` }}
            onClick={() => { if (video.current) video.current.currentTime = s.start; }} />)}
        </div>
      )}
      <div className="flex justify-between text-[11px] text-muted font-mono mt-0.5"><span>{zt(kopf)}</span><span>{bereich ? `Markiert: ${zt(bereich[0])} – ${zt(bereich[1])}` : 'Ziehen = Bereich markieren · Klick = springen'}</span><span>{zt(dauer)}</span></div>
    </div>
  );
}
