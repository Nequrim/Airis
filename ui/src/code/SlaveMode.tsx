// „Slave Mode“: Die Ausgabe im Chat wird auf 15 Tokens/s gedrosselt. Mit der Peitsche (Klick oder schneller
// Wisch im Chat) geht das Tempo stufenweise hoch – nach 10 Schlägen auf das Maximum (ungedrosselt).
// Gedrosselt wird die ANZEIGE: das Modell rechnet im Hintergrund normal weiter.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

export const START_TPS = 15;
export const MAX_SCHLAEGE = 10;
const ZEICHEN_PRO_TOKEN = 4;

interface SlaveKontext {
  an: boolean; schlaege: number; tps: number; // tps = Infinity → ungedrosselt
  umschalten: () => void; peitschen: () => void;
}
const Ctx = createContext<SlaveKontext>({ an: false, schlaege: 0, tps: Infinity, umschalten: () => {}, peitschen: () => {} });
export const useSlave = () => useContext(Ctx);

/** Tempo je Schlag: geometrisch von 15 tok/s bis zum gemessenen Maximum, ab 10 Schlägen ungedrosselt. */
export function tempo(schlaege: number, maxTps: number) {
  if (schlaege >= MAX_SCHLAEGE) return Infinity;
  const max = Math.max(START_TPS * 2, maxTps);
  return Math.round(START_TPS * Math.pow(max / START_TPS, schlaege / MAX_SCHLAEGE));
}

export function SlaveProvider({ children, maxTps }: { children: ReactNode; maxTps: number }) {
  const [an, setAn] = useState(false);
  const [schlaege, setSchlaege] = useState(0);
  const umschalten = useCallback(() => { setAn((x) => !x); setSchlaege(0); }, []);
  const peitschen = useCallback(() => setSchlaege((s) => Math.min(MAX_SCHLAEGE, s + 1)), []);
  return <Ctx.Provider value={{ an, schlaege, tps: an ? tempo(schlaege, maxTps) : Infinity, umschalten, peitschen }}>{children}</Ctx.Provider>;
}

// ---------------------------------------------------------------- gedrosselte Anzeige
const gezeigt = new Map<string, number>();   // Text-ID → bereits sichtbare Zeichen (überlebt Re-Render)

/** Gibt den aktuell sichtbaren Anfang des Textes zurück und deckt ihn im Takt des Slave-Tempos auf. */
export function useGedrosselt(id: string, text: string): string {
  const { an, tps } = useSlave();
  // Beim ersten Anzeigen festhalten: neue Antworten im Slave Mode starten bei 0, alles andere ist schon sichtbar
  if (!gezeigt.has(id)) gezeigt.set(id, an ? 0 : text.length);
  const [n, setN] = useState(() => gezeigt.get(id)!);
  const tpsRef = useRef(tps); tpsRef.current = tps;

  useEffect(() => {
    if (!an || tps === Infinity) { gezeigt.set(id, text.length); setN(text.length); return; }
    let letzte = performance.now(), rest = 0, raf = 0;
    const schritt = (t: number) => {
      const cps = tpsRef.current * ZEICHEN_PRO_TOKEN;
      rest += ((t - letzte) / 1000) * cps;
      letzte = t;
      const plus = Math.floor(rest);
      if (plus > 0) {
        rest -= plus;
        const neu = Math.min(text.length, (gezeigt.get(id) ?? 0) + plus);
        gezeigt.set(id, neu);
        setN(neu);
      }
      if ((gezeigt.get(id) ?? 0) < text.length) raf = requestAnimationFrame(schritt);
    };
    raf = requestAnimationFrame(schritt);
    return () => cancelAnimationFrame(raf);
  }, [id, text, an, tps]);

  return text.slice(0, Math.min(n, text.length));
}

/** Alles schon sichtbar? (Für den „tippt“-Cursor.) */
export const fertigGezeigt = (id: string, text: string) => (gezeigt.get(id) ?? text.length) >= text.length;

// ---------------------------------------------------------------- Peitsche
/** Selbst gezeichnete Peitsche (SVG): Holzgriff mit Wicklung, geflochtene Schnur, Knallschnur. */
const PEITSCHE_SVG = (geschwungen: boolean) => `
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#5b3a1e"/><stop offset="1" stop-color="#8a5a2b"/></linearGradient>
  </defs>
  <path d="M6 58 L22 42" stroke="url(#g)" stroke-width="7" stroke-linecap="round"/>
  <path d="M9 55 l3 -3 M12 52 l3 -3 M15 49 l3 -3" stroke="#2b1a0c" stroke-width="2"/>
  <circle cx="23" cy="41" r="3.5" fill="#c9a227"/>
  ${geschwungen
    ? '<path d="M24 40 C40 30, 30 8, 50 10 S 62 4, 60 2" fill="none" stroke="#3a2412" stroke-width="3" stroke-linecap="round"/><path d="M58 3 l5 -2" stroke="#e8d9b8" stroke-width="1.5"/>'
    : '<path d="M24 40 C34 36, 42 44, 50 36 S 58 22, 54 14" fill="none" stroke="#3a2412" stroke-width="3" stroke-linecap="round"/><path d="M54 14 l-1 -5" stroke="#e8d9b8" stroke-width="1.5"/>'}
</svg>`;
export const peitschenCursor = (geschwungen = false) =>
  `url("data:image/svg+xml,${encodeURIComponent(PEITSCHE_SVG(geschwungen))}") 6 58, crosshair`;

/** Knall-Geräusch mit WebAudio: kurzer, gefilterter Rausch-Impuls mit schnellem Abfall. */
function knall(staerke: number) {
  try {
    const ac = new (window.AudioContext || (window as any).webkitAudioContext)();
    const dauer = 0.18;
    const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * dauer), ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 6);
    const q = ac.createBufferSource(); q.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1400 + staerke * 120;
    const g = ac.createGain(); g.gain.value = 0.5 + staerke * 0.04;
    q.connect(f).connect(g).connect(ac.destination);
    q.start();
    q.onended = () => void ac.close();
  } catch { /* kein Audio */ }
}

interface Hieb { id: number; x: number; y: number; w: number }

/** Legt sich über den Chat: zeigt die Peitsche als Cursor und zählt Hiebe (Klick oder schneller Wisch). */
export function PeitschenFlaeche({ children }: { children: ReactNode }) {
  const { an, schlaege, peitschen } = useSlave();
  const [hiebe, setHiebe] = useState<Hieb[]>([]);
  const [wackeln, setWackeln] = useState(0);
  const [geschwungen, setGeschwungen] = useState(false);
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const letzter = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  function hieb(x: number, y: number, winkel: number) {
    const t = performance.now();
    if (t - letzter.current < 220) return;          // nicht schneller als ~4 Hiebe/s
    letzter.current = t;
    peitschen();
    knall(schlaege + 1);
    setWackeln((w) => w + 1);
    setGeschwungen(true);
    setTimeout(() => setGeschwungen(false), 160);
    const id = t;
    setHiebe((h) => [...h.slice(-4), { id, x, y, w: winkel }]);
    setTimeout(() => setHiebe((h) => h.filter((z) => z.id !== id)), 700);
  }

  if (!an) return <>{children}</>;
  const rel = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  return (
    <div ref={box} className="relative h-full" style={{ cursor: peitschenCursor(geschwungen) }}
      onPointerDown={(e) => { start.current = { ...rel(e), t: performance.now() }; }}
      onPointerUp={(e) => {
        const s = start.current; start.current = null;
        if (!s) return;
        const p = rel(e), dx = p.x - s.x, dy = p.y - s.y, dist = Math.hypot(dx, dy), dt = performance.now() - s.t;
        // Klick (kaum Bewegung) oder schneller Wisch (> 60 px in < 350 ms) = Hieb
        if (dist < 6 || (dist > 60 && dt < 350)) hieb(p.x, p.y, dist < 6 ? -35 : Math.atan2(dy, dx) * 180 / Math.PI);
      }}>
      <div key={wackeln} className="h-full" style={{ animation: wackeln ? 'peitsche-wackeln 260ms ease-out' : undefined }}>{children}</div>
      {hiebe.map((h) => (
        <div key={h.id} className="pointer-events-none absolute" style={{ left: h.x, top: h.y }}>
          {/* Peitschenschnur, die durchzieht */}
          <svg width="220" height="120" viewBox="0 0 220 120" className="absolute -left-[200px] -top-[100px]" style={{ transform: `rotate(${h.w + 35}deg)`, transformOrigin: '200px 100px' }}>
            <path d="M200 100 C150 95, 120 30, 60 40 S 10 20, 2 6" fill="none" stroke="#3a2412" strokeWidth="4" strokeLinecap="round"
              strokeDasharray="320" style={{ animation: 'peitsche-schnur 260ms ease-out forwards' }} />
          </svg>
          {/* Knall-Stern */}
          <svg width="90" height="90" viewBox="-45 -45 90 90" className="absolute -left-[45px] -top-[45px]" style={{ animation: 'peitsche-knall 500ms ease-out forwards' }}>
            <polygon points="0,-40 9,-12 38,-14 14,4 26,34 0,16 -26,34 -14,4 -38,-14 -9,-12" fill="var(--color-gold)" stroke="#fff" strokeWidth="2" />
          </svg>
          <div className="absolute -left-12 -top-16 w-24 text-center font-black text-xl text-white drop-shadow-[0_2px_0_#000]" style={{ animation: 'peitsche-text 700ms ease-out forwards' }}>
            {schlaege >= MAX_SCHLAEGE ? 'MAXIMUM!' : 'KNALL!'}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Kleine Anzeige: Schläge und aktuelles Tempo. */
export function SlaveAnzeige() {
  const { an, schlaege, tps, umschalten } = useSlave();
  return (
    <div className="flex items-center gap-2">
      <button onClick={umschalten} title="Ausgabe auf 15 Tokens/s drosseln – mit der Peitsche im Chat schneller machen"
        className={`px-2.5 py-1 rounded-lg text-xs border transition ${an ? 'border-err bg-err/15 text-err font-semibold' : 'border-line text-muted hover:text-fg'}`}>
        ⛓️ Slave Mode{an ? ' an' : ''}
      </button>
      {an && (
        <div className="flex items-center gap-1.5 text-xs font-mono" title="Im Chat klicken oder schnell wischen = Peitschenhieb">
          <span className="flex gap-0.5">{Array.from({ length: MAX_SCHLAEGE }, (_, i) => (
            <span key={i} className={`w-1.5 h-3 rounded-sm ${i < schlaege ? 'bg-gradient-to-t from-err to-gold' : 'bg-line'}`} />
          ))}</span>
          <span className={tps === Infinity ? 'text-gold font-bold' : 'text-muted'}>{tps === Infinity ? '🔥 MAX' : `🐌 ${tps} tok/s`}</span>
        </div>
      )}
    </div>
  );
}
