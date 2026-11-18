// AIRIS-Modell (Bild des Nutzers, Wolfs-Mädchen im Pixel-Stil) als animierte Desktop-Figur.
// Ebenen aus ui/public/figur (Hintergrund entfernt, Schwanz einzeln): Atmen, Blinzeln, Mund beim Sprechen, Schwanz wedeln,
// Hüpfen, Tanzen, Zappeln, Schlafen, Glitch. Die Blautöne werden auf Wunsch in die Akzentfarbe des Themes umgefärbt
// (Gold, Haut und die goldenen Augen bleiben).
import { useEffect, useState } from 'react';
import type { Stimmung } from './begleiterLogik';
import { farbtonVon, umfaerben } from './farbe';

interface Meta { breite: number; hoehe: number; augen: number[][]; mund: number[]; schwanzDrehpunkt: number[]; haut: string }
const PFAD = '/figur/';

/** Bild laden und (optional) Blautöne auf den Farbton `ziel` drehen → Data-URL. */
async function ladeEbene(datei: string, ziel: number | null): Promise<string> {
  const img = new Image();
  img.src = PFAD + datei;
  await img.decode();
  if (ziel == null) return img.src;
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  umfaerben(d.data, ziel);
  g.putImageData(d, 0, 0);
  return c.toDataURL();
}

export function AirisModell({ stimmung, hoehe, mundOffen = false, themeFarben = true }: { stimmung: Stimmung; hoehe: number; mundOffen?: boolean; themeFarben?: boolean }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [bilder, setBilder] = useState<{ basis: string; schwanz: string } | null>(null);
  const [blinzelt, setBlinzelt] = useState(false);

  useEffect(() => { void fetch(PFAD + 'airis.json').then((r) => r.json()).then(setMeta).catch(() => {}); }, []);
  useEffect(() => {
    // Akzentfarbe des Themes lesen (ändert sie sich, wird neu gefärbt)
    let alt = '';
    const laden = () => {
      const akzent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim();
      const schluessel = `${themeFarben}|${akzent}`;
      if (schluessel === alt) return;
      alt = schluessel;
      const ziel = themeFarben ? farbtonVon(akzent) : null;
      void Promise.all([ladeEbene('airis-basis.png', ziel), ladeEbene('airis-schwanz.png', ziel)])
        .then(([basis, schwanz]) => setBilder({ basis, schwanz })).catch(() => {});
    };
    laden();
    const t = window.setInterval(laden, 2000);
    return () => clearInterval(t);
  }, [themeFarben]);
  useEffect(() => {
    let t: number;
    const naechstes = () => { t = window.setTimeout(() => { setBlinzelt(true); window.setTimeout(() => setBlinzelt(false), 140); naechstes(); }, 2400 + Math.random() * 3600); };
    naechstes();
    return () => clearTimeout(t);
  }, []);

  if (!meta || !bilder) return <div style={{ height: hoehe }} />;
  const breite = (hoehe * meta.breite) / meta.hoehe;
  const box = (b: number[]) => ({ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` });
  const augenZu = blinzelt || stimmung === 'schlaeft';
  const froh = stimmung === 'freut' || stimmung === 'tanzt';
  const [dx, dy] = meta.schwanzDrehpunkt;
  return (
    <div className={`airis-modell wolf-${stimmung}`} style={{ position: 'relative', width: breite, height: hoehe }}>
      <div className="airis-schwanz" style={{ position: 'absolute', inset: 0, transformOrigin: `${dx * 100}% ${dy * 100}%` }}>
        <img src={bilder.schwanz} alt="" draggable={false} style={{ width: '100%', height: '100%' }} />
      </div>
      <div className="airis-koerper" style={{ position: 'absolute', inset: 0 }}>
        <img src={bilder.basis} alt="AIRIS" draggable={false} style={{ width: '100%', height: '100%' }} />
        {/* Lider: blinzeln, schlafen (Strich) oder froh (^) */}
        {(augenZu || froh) && meta.augen.map((a, i) => (
          <div key={i} style={{ position: 'absolute', ...box(a), background: meta.haut, borderRadius: froh ? '50% 50% 0 0' : '0 0 45% 45%' }}>
            <div style={{ position: 'absolute', left: '8%', right: '8%', top: froh ? '45%' : '62%', height: Math.max(1.5, hoehe / 220), background: '#3a2a2a', borderRadius: 2, transform: froh ? 'translateY(-50%) rotate(0deg)' : undefined }} />
          </div>
        ))}
        {/* Mund beim Sprechen */}
        {mundOffen && <div style={{ position: 'absolute', ...box(meta.mund), background: '#5a2b33', borderRadius: '45% 45% 60% 60%', transform: 'scale(.9, 1.15)' }} />}
      </div>
      {stimmung === 'schlaeft' && <span className="airis-zzz">z<small>z</small></span>}
      {stimmung === 'denkt' && <span className="airis-punkte"><i /><i /><i /></span>}
      {stimmung === 'wartet' && <span className="airis-ausruf">!</span>}
      {stimmung === 'winkt' && <span className="airis-winken">👋</span>}
    </div>
  );
}

export const MODELL_CSS = `
.airis-modell img { image-rendering: auto; user-select: none; pointer-events: none; }
.airis-modell .airis-koerper { transform-origin: 50% 100%; }
.airis-modell.wolf-ruhe .airis-koerper, .airis-modell.wolf-spricht .airis-koerper, .airis-modell.wolf-wartet .airis-koerper, .airis-modell.wolf-denkt .airis-koerper { animation: airis-atmen 3.4s ease-in-out infinite; }
@keyframes airis-atmen { 0%,100% { transform: scale(1,1) } 50% { transform: scale(1.006,1.014) } }
.airis-modell.wolf-schlaeft .airis-koerper { animation: airis-atmen 5.5s ease-in-out infinite; }
.airis-modell .airis-schwanz { animation: airis-wedeln 1.8s ease-in-out infinite; }
.airis-modell.wolf-freut .airis-schwanz, .airis-modell.wolf-tanzt .airis-schwanz, .airis-modell.wolf-winkt .airis-schwanz { animation-duration: .4s; }
.airis-modell.wolf-schlaeft .airis-schwanz { animation: none; }
@keyframes airis-wedeln { 0%,100% { transform: rotate(-4deg) } 50% { transform: rotate(7deg) } }
.airis-modell.wolf-arbeitet .airis-koerper { animation: airis-wippen .8s ease-in-out infinite; }
@keyframes airis-wippen { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-1.5%) } }
.airis-modell.wolf-freut { animation: airis-huepfen .5s ease-in-out 3; }
@keyframes airis-huepfen { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6%) } }
.airis-modell.wolf-tanzt { animation: airis-tanzen .62s ease-in-out infinite; transform-origin: 50% 100%; }
@keyframes airis-tanzen { 0%,100% { transform: rotate(-5deg) translateY(0) } 50% { transform: rotate(5deg) translateY(-3%) } }
.airis-modell.wolf-winkt { animation: airis-tanzen 1s ease-in-out 2; transform-origin: 50% 100%; }
.airis-modell.wolf-gezogen { animation: airis-zappeln .2s linear infinite; transform-origin: 50% 8%; }
@keyframes airis-zappeln { 0%,100% { transform: rotate(-7deg) } 50% { transform: rotate(7deg) } }
.airis-modell.wolf-faellt { transform: scaleY(1.04); }
.airis-modell.wolf-glitch { animation: airis-glitch .5s steps(2) 4; }
@keyframes airis-glitch {
  0% { transform: translate(0,0); filter: none }
  25% { transform: translate(-3px,1px) skewX(6deg); filter: hue-rotate(90deg) saturate(2) drop-shadow(3px 0 0 #ff2a6d) drop-shadow(-3px 0 0 #05d9e8) }
  50% { transform: translate(2px,-1px); filter: drop-shadow(-2px 0 0 #ff2a6d) }
  75% { transform: translate(-1px,0) skewX(-5deg); filter: hue-rotate(-60deg) drop-shadow(2px 0 0 #05d9e8) }
  100% { transform: translate(0,0); filter: none }
}
.airis-modell .airis-zzz { position: absolute; right: 8%; top: 2%; color: var(--color-muted); font-weight: 700; animation: airis-zzz 2.6s ease-in-out infinite; }
@keyframes airis-zzz { 0% { opacity: 0; transform: translate(0,0) } 30% { opacity: 1 } 100% { opacity: 0; transform: translate(10px,-18px) } }
.airis-modell .airis-punkte { position: absolute; right: 6%; top: 4%; display: flex; gap: 3px; }
.airis-modell .airis-punkte i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-muted); animation: airis-punkt 1s ease-in-out infinite; }
.airis-modell .airis-punkte i:nth-child(2) { animation-delay: .2s } .airis-modell .airis-punkte i:nth-child(3) { animation-delay: .4s }
@keyframes airis-punkt { 0%,100% { opacity: .2 } 50% { opacity: 1 } }
.airis-modell .airis-ausruf { position: absolute; left: 50%; top: -4%; transform: translateX(-50%); color: var(--color-warn); font-weight: 900; font-size: 22px; animation: airis-huepfen .6s ease-in-out infinite; }
.airis-modell .airis-winken { position: absolute; right: -2%; top: 48%; font-size: 22px; animation: airis-winkhand .35s ease-in-out infinite alternate; transform-origin: 70% 90%; }
@keyframes airis-winkhand { from { transform: rotate(-15deg) } to { transform: rotate(25deg) } }
@media (prefers-reduced-motion: reduce) { .airis-modell, .airis-modell * { animation: none !important; } }
`;
