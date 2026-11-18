// AIRIS-Eiswolf als ganze Figur für den Desktop – Pixel-Stil wie das Maskottchen, Farben aus dem aktiven Theme.
// Animationen: atmen, blinzeln, sprechen (Mund), winken (Pfote), Schwanz wedeln, tanzen, hüpfen, zappeln, schlafen, glitchen.
import { useEffect, useState, type ReactElement } from 'react';
import type { Stimmung } from './begleiterLogik';

// a = Fell (Akzentfarbe), w = helles Fell, e = Auge, n = Nase, . = leer
const KOPF = [
  '.a...........a.',
  '.aa.........aa.',
  '.awa.......awa.',
  '.awaaaaaaaaawa.',
  '.aaaaaaaaaaaaa.',
  '.aaeeaaaaaeeaa.',
  '.aaeeaaaaaeeaa.',
  '..aaaawwwaaaa..',
  '...aawwnwwaa...',
  '....awwwwwa....',
  '.....aaaaa.....',
];
const KOERPER = [
  '....awwwwwa....',
  '...aawwwwwaa...',
  '...aawwwwwaa...',
  '...aaaaaaaaa...',
  '...aa.....aa...',
  '...ww.....ww...',
];
export const RASTER_B = 15;
export const RASTER_H = KOPF.length + KOERPER.length;

const FARBE: Record<string, string> = {
  a: 'var(--color-accent)',
  w: 'color-mix(in oklab, #ffffff 86%, var(--color-accent))',
  e: 'var(--color-bg)',
  n: 'var(--color-bg)',
};

function Pixel({ x, y, f }: { x: number; y: number; f: string }) {
  return <rect x={x} y={y} width={1.03} height={1.03} fill={f} />;
}

export function WolfFigur({ stimmung, pixel = 10, mundOffen = false }: { stimmung: Stimmung; pixel?: number; mundOffen?: boolean }) {
  const [blinzelt, setBlinzelt] = useState(false);
  useEffect(() => {
    let t: number;
    const naechstes = () => { t = window.setTimeout(() => { setBlinzelt(true); window.setTimeout(() => setBlinzelt(false), 130); naechstes(); }, 2200 + Math.random() * 3800); };
    naechstes();
    return () => clearTimeout(t);
  }, []);
  const augenZu = blinzelt || stimmung === 'schlaeft';
  const froh = stimmung === 'freut' || stimmung === 'tanzt' || stimmung === 'winkt';
  const zeilen = [...KOPF, ...KOERPER];
  const teile: ReactElement[] = [];
  zeilen.forEach((zeile, y) => [...zeile].forEach((z, x) => {
    if (z === '.') return;
    if (z === 'e') {
      // Augen: offen (2 px hoch), zu (Strich unten), froh (^ – nur oben dunkel)
      const dunkel = froh ? y === 5 : augenZu ? y === 6 : true;
      teile.push(<Pixel key={`${x}-${y}`} x={x} y={y} f={dunkel ? FARBE.e : FARBE.a} />);
      return;
    }
    teile.push(<Pixel key={`${x}-${y}`} x={x} y={y} f={FARBE[z]} />);
  }));
  // Mund beim Sprechen: zwei dunkle Pixel unter der Nase
  if (mundOffen) { teile.push(<Pixel key="m1" x={6.5} y={9} f={FARBE.e} />, <Pixel key="m2" x={7.5} y={9} f={FARBE.e} />); }
  // Wartet auf Freigabe: Ausrufezeichen über dem Kopf
  const ausruf = stimmung === 'wartet';
  return (
    <svg width={RASTER_B * pixel} height={(RASTER_H + 2) * pixel} viewBox={`0 -2 ${RASTER_B} ${RASTER_H + 2}`} shapeRendering="crispEdges"
      className={`wolf wolf-${stimmung}`} aria-label="AIRIS">
      {ausruf && <g className="wolf-ausruf"><rect x={7} y={-2} width={1} height={1.4} fill="var(--color-warn)" /><rect x={7} y={-0.3} width={1} height={0.5} fill="var(--color-warn)" /></g>}
      <g className="wolf-koerper">{teile}</g>
      {/* Schwanz rechts, wedelt */}
      <g className="wolf-schwanz" style={{ transformOrigin: '12px 14px' }}>
        <Pixel x={12} y={13} f={FARBE.a} /><Pixel x={13} y={12} f={FARBE.a} /><Pixel x={14} y={11} f={FARBE.w} />
      </g>
      {/* Pfote zum Winken (links) */}
      <g className="wolf-pfote" style={{ transformOrigin: '3px 13px' }}>
        <Pixel x={2} y={12} f={FARBE.a} /><Pixel x={1} y={11} f={FARBE.w} />
      </g>
      {stimmung === 'schlaeft' && <text x={12.5} y={1} fontSize={3} fill="var(--color-muted)" className="wolf-zzz">z</text>}
      {stimmung === 'denkt' && <g className="wolf-punkte">{[0, 1, 2].map((i) => <rect key={i} x={10 + i * 1.6} y={-1.5} width={0.9} height={0.9} fill="var(--color-muted)" style={{ animationDelay: `${i * 0.2}s` }} />)}</g>}
    </svg>
  );
}

/** Animationen der Figur (einmal in die Seite einhängen). */
export const WOLF_CSS = `
.wolf { overflow: visible; }
.wolf .wolf-koerper, .wolf .wolf-schwanz, .wolf .wolf-pfote { transform-box: view-box; }
.wolf-ruhe .wolf-koerper, .wolf-spricht .wolf-koerper, .wolf-wartet .wolf-koerper { animation: wolf-atmen 3.2s ease-in-out infinite; transform-origin: 7.5px 17px; }
@keyframes wolf-atmen { 0%,100% { transform: scaleY(1) } 50% { transform: scaleY(1.025) } }
.wolf .wolf-schwanz { animation: wolf-wedeln 1.6s ease-in-out infinite; }
.wolf-freut .wolf-schwanz, .wolf-tanzt .wolf-schwanz { animation-duration: .35s; }
.wolf-schlaeft .wolf-schwanz { animation: none; }
@keyframes wolf-wedeln { 0%,100% { transform: rotate(-8deg) } 50% { transform: rotate(14deg) } }
.wolf-winkt .wolf-pfote { animation: wolf-winken .4s ease-in-out infinite alternate; }
@keyframes wolf-winken { from { transform: rotate(0deg) } to { transform: rotate(-55deg) } }
.wolf-freut { animation: wolf-huepfen .5s ease-in-out 3; }
@keyframes wolf-huepfen { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-14px) } }
.wolf-tanzt { animation: wolf-tanzen .6s ease-in-out infinite; transform-origin: 50% 100%; }
@keyframes wolf-tanzen { 0%,100% { transform: rotate(-7deg) translateY(0) } 50% { transform: rotate(7deg) translateY(-6px) } }
.wolf-gezogen { animation: wolf-zappeln .18s linear infinite; transform-origin: 50% 0%; }
@keyframes wolf-zappeln { 0%,100% { transform: rotate(-9deg) } 50% { transform: rotate(9deg) } }
.wolf-faellt { transform: scaleY(1.06); }
.wolf-arbeitet .wolf-koerper { animation: wolf-wippen .7s ease-in-out infinite; transform-origin: 7.5px 17px; }
@keyframes wolf-wippen { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-.4px) } }
.wolf-schlaeft .wolf-koerper { animation: wolf-atmen 5s ease-in-out infinite; transform-origin: 7.5px 17px; }
.wolf-zzz { animation: wolf-zzz 2.4s ease-in-out infinite; }
@keyframes wolf-zzz { 0% { opacity: 0; transform: translate(0,0) } 30% { opacity: 1 } 100% { opacity: 0; transform: translate(1.5px,-3px) } }
.wolf-punkte rect { animation: wolf-punkt 1s ease-in-out infinite; }
@keyframes wolf-punkt { 0%,100% { opacity: .2 } 50% { opacity: 1 } }
.wolf-ausruf { animation: wolf-huepfen .6s ease-in-out infinite; }
.wolf-glitch { animation: wolf-glitch .5s steps(2) 4; }
@keyframes wolf-glitch {
  0% { transform: translate(0,0); filter: none }
  25% { transform: translate(-3px,1px) skewX(8deg); filter: hue-rotate(90deg) saturate(2) drop-shadow(3px 0 0 #ff2a6d) drop-shadow(-3px 0 0 #05d9e8) }
  50% { transform: translate(2px,-1px); filter: drop-shadow(-2px 0 0 #ff2a6d) }
  75% { transform: translate(-1px,0) skewX(-6deg); filter: hue-rotate(-60deg) drop-shadow(2px 0 0 #05d9e8) }
  100% { transform: translate(0,0); filter: none }
}
@media (prefers-reduced-motion: reduce) { .wolf, .wolf * { animation: none !important; } }
`;
