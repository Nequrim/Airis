// AIRIS-Maskottchen: kleiner Pixel-Eiswolf (eigenes Motiv). Blinzelt ab und zu, wippt, während gearbeitet wird.
import { useEffect, useState } from 'react';

const RASTER = [
  'a...........a',
  'aa.........aa',
  'awa.......awa',
  'awaaaaaaaaawa',
  'aaaaaaaaaaaaa',
  'aaeeaaaaaeeaa',
  'aaeeaaaaaeeaa',
  '.aaaawwwaaaa.',
  '..aawwnwwaa..',
  '...awwwwwa...',
  '....aaaaa....',
];
const FARBE: Record<string, string> = {
  a: 'var(--color-accent)',
  w: 'color-mix(in oklab, #ffffff 88%, var(--color-accent))',
  e: 'var(--color-bg)',
  n: 'var(--color-bg)',
};

export function Maskottchen({ groesse = 28, arbeitet = false, className = '' }: { groesse?: number; arbeitet?: boolean; className?: string }) {
  const [zu, setZu] = useState(false);
  useEffect(() => {
    let t: number;
    const naechstes = () => {
      t = window.setTimeout(() => { setZu(true); window.setTimeout(() => setZu(false), 140); naechstes(); }, 2500 + Math.random() * 4000);
    };
    naechstes();
    return () => clearTimeout(t);
  }, []);
  const b = RASTER[0].length, h = RASTER.length;
  return (
    <svg width={groesse} height={(groesse * h) / b} viewBox={`0 0 ${b} ${h}`} shapeRendering="crispEdges" aria-label="AIRIS"
      className={`${arbeitet ? 'maskottchen-arbeitet' : 'maskottchen-ruhig'} ${className}`}>
      {RASTER.flatMap((zeile, y) => [...zeile].map((z, x) => {
        if (z === '.') return null;
        const auge = z === 'e';
        if (auge && zu) return y === 6 ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={FARBE.e} /> : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={FARBE.a} />;
        return <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={FARBE[z]} />;
      }))}
    </svg>
  );
}
