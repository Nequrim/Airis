// „Bild entsteht“ – wie bei Gemini: fließender Farbverlauf mit Leuchtkante, darüber das echte Zwischenbild,
// das mit jedem Schritt schärfer wird; am Ende enthüllt sich das fertige Bild mit einem Lichtschimmer.
import { useEffect, useRef, useState } from 'react';
import { socket } from '../lib/socket';
import { entstehungsStil } from '../lib/entstehen';
import type { ServerMsg } from '../../../agent-host/src/protocol';

const dateiUrl = (p: string, t?: number) => `/api/datei?pfad=${encodeURIComponent(p)}${t ? `&t=${t}` : ''}`;

export function EntstehendesBild({ laeuft, text, schritt, schritte, warte, breite, hoehe, video, fertigBild }: {
  laeuft: boolean; text: string; schritt: number; schritte: number; warte: number; breite: number; hoehe: number; video?: boolean;
  /** Pfad des gerade fertig gewordenen Bildes – wird kurz enthüllt, bevor die Karte verschwindet */
  fertigBild?: string | null;
}) {
  // Zwei Bildebenen im Wechsel: das neue Zwischenbild wird erst sichtbar, wenn es geladen ist (kein Flackern)
  const [ebenen, setEbenen] = useState<[string | null, string | null]>([null, null]);
  const [oben, setOben] = useState(0);
  const obenRef = useRef(0); obenRef.current = oben;

  useEffect(() => socket.on((m: ServerMsg) => {
    if (m.type !== 'bildVorschau') return;
    const url = dateiUrl(m.pfad, m.zeit);
    setEbenen((e) => { const n: [string | null, string | null] = [...e]; n[1 - obenRef.current] = url; return n; });
  }), []);
  useEffect(() => { if (!laeuft && !fertigBild) { setEbenen([null, null]); setOben(0); } }, [laeuft, fertigBild]);

  const p = schritte ? schritt / schritte : 0;
  const stil = entstehungsStil(p);
  const breiteKarte = Math.min(360, Math.round(360 * Math.min(1, breite / hoehe)));

  return (
    <div className="mx-auto mt-4 rounded-2xl anim-kante" style={{ width: breiteKarte, maxWidth: '100%' }}>
      <div className="relative rounded-2xl overflow-hidden anim-fluss" style={{ aspectRatio: `${breite} / ${hoehe}` }}>
        {!fertigBild && ebenen.map((src, i) => src && (
          <img key={i} src={src} alt="" draggable={false}
            onLoad={() => { if (i !== obenRef.current) setOben(i); }}
            className="absolute inset-0 w-full h-full object-cover transition-[opacity,filter,transform] duration-500 ease-out"
            style={{ opacity: i === oben ? stil.opacity : 0, filter: `blur(${stil.blur}px) saturate(1.15)`, transform: `scale(${stil.scale})` }} />
        ))}
        {fertigBild && <>
          <img src={dateiUrl(fertigBild)} alt="" className="absolute inset-0 w-full h-full object-cover anim-enthuellen" />
          <div className="anim-schimmer" />
        </>}
        {!fertigBild && (
          <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/55 to-transparent text-white text-[12.5px] flex items-center gap-2">
            <span className="anim-funkeln text-[15px]">✦</span>
            <span className="flex-1">
              {video ? 'Video entsteht' : 'Bild entsteht'} …
              {schritte ? <span className="opacity-80"> · Schritt {schritt}/{schritte}</span> : <span className="opacity-80"> · {text || 'startet'}</span>}
            </span>
            {warte > 1 && <span className="opacity-80">+{warte - 1} warten</span>}
          </div>
        )}
      </div>
    </div>
  );
}
