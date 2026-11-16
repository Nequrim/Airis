// KI-Team live: welche KI gerade malt/filmt, die Kandidaten mit Jury-Noten und der Gewinner.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { ServerMsg, TeamStand } from '../../../agent-host/src/protocol';

const NAME: Record<string, string> = { zimage: 'Z-Image', anima: 'Anima', flux2: 'FLUX.2', ltx: 'LTX-2.3', wan5b: 'Wan 2.2', s2v: 'Wan S2V' };
const url = (p: string) => `/api/datei?pfad=${encodeURIComponent(p)}`;
const istVideo = (p: string) => /\.(webm|mp4)$/i.test(p);
const farbe = (n: number) => (n >= 8 ? 'bg-ok text-on-accent' : n >= 6 ? 'bg-accent text-on-accent' : n >= 4 ? 'bg-warn text-on-accent' : 'bg-err text-white');

export function TeamLeiste() {
  const [s, setS] = useState<TeamStand | null>(null);
  const [zeigen, setZeigen] = useState(false);
  useEffect(() => socket.on((m: ServerMsg) => {
    if (m.type !== 'teamStand') return;
    setS(m.stand);
    if (m.stand.laeuft) setZeigen(true);
  }), []);
  useEffect(() => { if (s && !s.laeuft && s.phase === 'fertig') { const t = setTimeout(() => setZeigen(false), 20_000); return () => clearTimeout(t); } }, [s]);
  if (!s || !zeigen || (!s.kandidaten.length && !s.text)) return null;

  return (
    <div className="max-w-3xl mx-auto mt-3 anim-hoch">
      <div className="flex items-center gap-2 text-xs text-muted mb-1.5">
        <span className="font-semibold text-fg">✦ KI-Team</span>
        {s.abschnitt && s.abschnitt.von > 1 && <span>Abschnitt {s.abschnitt.nr}/{s.abschnitt.von}</span>}
        <span className="truncate">{s.laeuft ? s.text : s.phase === 'fehler' ? `Fehler: ${s.text}` : 'Fertig – Gewinner leuchtet'}</span>
        {!s.laeuft && <button className="ml-auto hover:text-fg" onClick={() => setZeigen(false)}>✕</button>}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {s.kandidaten.map((k, i) => (
          <div key={i} title={k.note ? `${k.note.begruendung}${k.note.schwaechen.length ? `\nSchwächen: ${k.note.schwaechen.join('; ')}` : ''}` : 'arbeitet …'}
            className={`relative shrink-0 w-28 rounded-lg overflow-hidden border ${k.gewinner ? 'border-gold anim-aufleuchten' : 'border-line'} bg-panel`}>
            <div className="aspect-square relative">
              {k.datei ? (istVideo(k.datei)
                ? <video src={url(k.datei)} muted loop autoPlay playsInline className="w-full h-full object-cover anim-enthuellen" />
                : <img src={url(k.datei)} alt="" className="w-full h-full object-cover anim-enthuellen" />)
                : <div className="w-full h-full anim-fluss grid place-items-center"><span className="anim-funkeln text-white">✦</span></div>}
              {k.note && k.note.gesamt > 0 && <span className={`absolute top-1 right-1 text-[11px] font-bold px-1.5 rounded ${farbe(k.note.gesamt)} anim-plopp`}>{k.note.gesamt.toFixed(1)}</span>}
              {k.gewinner && <span className="absolute top-1 left-1 text-[13px] anim-plopp" title="Gewinner">🏆</span>}
            </div>
            <div className="px-1.5 py-1 text-[11px] truncate">{NAME[k.modell] ?? k.modell}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
