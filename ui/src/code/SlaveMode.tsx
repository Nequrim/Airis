// „Slave Mode“: Die Ausgabe im Chat wird auf 15 Tokens/s gedrosselt. Mit der Peitsche (Taste P nimmt sie in die
// Hand, die Maus schwingt sie, echte Seil-Physik) geht das Tempo pro Knall eine Stufe hoch – nach 10 Hieben ungedrosselt.
// Gedrosselt wird die ANZEIGE (ab dem ersten Token); das Modell rechnet im Hintergrund normal weiter.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { PeitschenOverlay } from './peitsche/PeitschenOverlay';
import { setzeLautstaerke, startKlang } from './peitsche/klang';
import { ABKLINGEN_PRO_S, ausruf, sprich, zuwachs } from './peitsche/schmerz';

export const START_TPS = 15;
export const MAX_SCHLAEGE = 10;
const ZEICHEN_PRO_TOKEN = 4;

interface SlaveKontext {
  an: boolean; schlaege: number; tps: number; inHand: boolean; schmerz: number;
  ton: boolean; stimme: boolean; lautstaerke: number;
  umschalten: () => void; peitschen: (staerke: number) => string | undefined; peitscheUmschalten: () => void;
  setzeTon: (an: boolean) => void; setzeStimme: (an: boolean) => void; setzeLaut: (v: number) => void;
}
const Ctx = createContext<SlaveKontext>(null!);
export const useSlave = () => useContext(Ctx);

/** Tempo je Schlag: geometrisch von 15 tok/s bis zum gemessenen Maximum, ab 10 Schlägen ungedrosselt. */
export function tempo(schlaege: number, maxTps: number) {
  if (schlaege >= MAX_SCHLAEGE) return Infinity;
  const max = Math.max(START_TPS * 2, maxTps);
  return Math.round(START_TPS * Math.pow(max / START_TPS, schlaege / MAX_SCHLAEGE));
}

const lies = <T,>(k: string, std: T): T => { try { const v = localStorage.getItem(k); return v === null ? std : JSON.parse(v); } catch { return std; } };
const schreib = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* egal */ } };

export function SlaveProvider({ children, maxTps }: { children: ReactNode; maxTps: number }) {
  const [an, setAn] = useState(false);
  const [schlaege, setSchlaege] = useState(0);
  const [inHand, setInHand] = useState(false);
  const [schmerz, setSchmerz] = useState(0);
  const [ton, setTon] = useState(() => lies('slave.ton', true));
  const [stimme, setStimme] = useState(() => lies('slave.stimme', true));
  const [lautstaerke, setLaut] = useState(() => lies('slave.laut', 0.8));
  const zustand = useRef({ schlaege, schmerz, stimme, lautstaerke }); zustand.current = { schlaege, schmerz, stimme, lautstaerke };

  useEffect(() => { setzeLautstaerke(lautstaerke, !ton); schreib('slave.ton', ton); schreib('slave.laut', lautstaerke); }, [ton, lautstaerke]);
  useEffect(() => { schreib('slave.stimme', stimme); }, [stimme]);

  const umschalten = useCallback(() => { setAn((x) => !x); setSchlaege(0); setSchmerz(0); setInHand(false); }, []);

  // Taste P: Peitsche nehmen / weglegen (nicht beim Tippen); Esc legt sie weg
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!an) return;
      const ziel = e.target as HTMLElement;
      if (ziel?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); startKlang(); setInHand((h) => !h); }
      if (e.key === 'Escape') setInHand(false);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [an]);

  // Schmerz klingt ab
  useEffect(() => {
    if (!an) return;
    const t = setInterval(() => setSchmerz((s) => Math.max(0, s - ABKLINGEN_PRO_S * 0.25)), 250);
    return () => clearInterval(t);
  }, [an]);

  const peitschen = useCallback((staerke: number) => {
    const z = zustand.current;
    const schlaegeNeu = Math.min(MAX_SCHLAEGE, z.schlaege + 1);
    const schmerzNeu = Math.min(100, z.schmerz + zuwachs(staerke));
    setSchlaege(schlaegeNeu);
    setSchmerz(schmerzNeu);
    const text = ausruf(schmerzNeu, schlaegeNeu);
    if (z.stimme) sprich(text, schmerzNeu, z.lautstaerke);
    return text;
  }, []);

  return (
    <Ctx.Provider value={{
      an, schlaege, tps: an ? tempo(schlaege, maxTps) : Infinity, inHand, schmerz, ton, stimme, lautstaerke,
      umschalten, peitschen, setzeTon: setTon, setzeStimme: setStimme, setzeLaut: setLaut,
      peitscheUmschalten: () => { startKlang(); setInHand((h) => !h); },
    }}>{children}</Ctx.Provider>
  );
}

// ---------------------------------------------------------------- gedrosselte Anzeige
const gezeigt = new Map<string, number>();   // Text-ID → sichtbare Zeichen (überlebt Re-Render)
const laengen = new Map<string, number>();   // Text-ID → aktuelle Gesamtlänge (für die Puffer-Anzeige)

/** Gibt den sichtbaren Anfang des (ggf. noch wachsenden) Textes zurück und deckt ihn im Slave-Tempo auf. */
export function useGedrosselt(id: string, text: string): string {
  const { an, tps } = useSlave();
  // Erstes Anzeigen: im Slave Mode bei 0 beginnen, sonst ist alles schon sichtbar
  if (!gezeigt.has(id)) gezeigt.set(id, an ? 0 : text.length);
  laengen.set(id, text.length);
  const [n, setN] = useState(() => gezeigt.get(id)!);
  const tpsRef = useRef(tps); tpsRef.current = tps;

  useEffect(() => {
    if (!an || tps === Infinity) { gezeigt.set(id, text.length); setN(text.length); return; }
    let letzte = performance.now(), rest = 0, raf = 0;
    const schritt = (t: number) => {
      rest += ((t - letzte) / 1000) * tpsRef.current * ZEICHEN_PRO_TOKEN;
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

/** Zeichen, die schon empfangen, aber noch nicht angezeigt sind. */
export function usePuffer(): number {
  const [p, setP] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      let s = 0;
      for (const [id, l] of laengen) s += Math.max(0, l - (gezeigt.get(id) ?? l));
      setP(s);
    }, 250);
    return () => clearInterval(t);
  }, []);
  return p;
}

// ---------------------------------------------------------------- Fläche + Overlay
/** Immer dieselbe Struktur (kein Neuaufbau → Scrollposition bleibt). Wackelt bei Treffern per Web-Animation. */
export function PeitschenFlaeche({ children }: { children: ReactNode }) {
  const { an, inHand, peitschen } = useSlave();
  const box = useRef<HTMLDivElement>(null);

  const hieb = useCallback((staerke: number) => {
    const d = 3 + staerke * 9;
    box.current?.animate([
      { transform: 'translate(0,0)' }, { transform: `translate(${-d}px, ${d / 3}px) rotate(-0.3deg)` },
      { transform: `translate(${d * 0.8}px, ${-d / 3}px)` }, { transform: `translate(${-d / 2}px, 0)` }, { transform: 'translate(0,0)' },
    ], { duration: 260, easing: 'ease-out' });
    return peitschen(staerke);
  }, [peitschen]);

  return (
    <div className="relative h-full" style={{ cursor: an && inHand ? 'none' : undefined }}>
      <div ref={box} className="h-full">{children}</div>
      {an && inHand && <PeitschenOverlay onHieb={hieb} />}
      {an && !inHand && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 text-xs px-3 py-1.5 rounded-full bg-err/15 border border-err/40 text-err pointer-events-none">
          ⛓️ Drück <kbd>P</kbd>, um die Peitsche zu nehmen – dann die Maus schnell schwingen
        </div>
      )}
    </div>
  );
}

/** Kopfleiste: Schalter, Hiebe, Tempo, Schmerz, Puffer, Ton/Stimme. */
export function SlaveAnzeige() {
  const s = useSlave();
  const puffer = usePuffer();
  return (
    <div className="flex items-center gap-2">
      <button onClick={s.umschalten} title="Ausgabe auf 15 Tokens/s drosseln – mit der Peitsche (P) schneller machen"
        className={`px-2 py-1 rounded-lg text-xs border transition ${s.an ? 'border-err bg-err/15 text-err font-semibold' : 'border-transparent text-muted hover:text-fg hover:bg-hover'}`}>
        ⛓️{s.an ? ' Slave Mode an' : ''}
      </button>
      {s.an && (
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="flex gap-0.5" title={`${s.schlaege} von ${MAX_SCHLAEGE} Hieben`}>{Array.from({ length: MAX_SCHLAEGE }, (_, i) => (
            <span key={i} className={`w-1.5 h-3 rounded-sm ${i < s.schlaege ? 'bg-gradient-to-t from-err to-gold' : 'bg-line'}`} />
          ))}</span>
          <span className={s.tps === Infinity ? 'text-gold font-bold' : 'text-muted'}>{s.tps === Infinity ? '🔥 MAX' : `🐌 ${s.tps} tok/s`}</span>
          {puffer > 0 && <span className="text-muted" title="Schon empfangen, noch nicht angezeigt">· Puffer {puffer}</span>}
          <span className="flex items-center gap-1" title={`Schmerz ${Math.round(s.schmerz)} %`}>😣
            <span className="w-12 h-1.5 bg-line rounded overflow-hidden"><span className="block h-full bg-err transition-all" style={{ width: `${s.schmerz}%` }} /></span>
          </span>
          <button className={s.inHand ? 'text-gold' : 'text-muted hover:text-fg'} title="Peitsche nehmen/weglegen (P)" onClick={s.peitscheUmschalten}>{s.inHand ? '🪢 in der Hand' : '🪢 P'}</button>
          <button className="text-muted hover:text-fg" title={s.ton ? 'Ton aus' : 'Ton an'} onClick={() => s.setzeTon(!s.ton)}>{s.ton ? '🔊' : '🔇'}</button>
          <button className="text-muted hover:text-fg" title={s.stimme ? 'Ausrufe nicht sprechen' : 'Ausrufe sprechen'} onClick={() => s.setzeStimme(!s.stimme)}>{s.stimme ? '🗣️' : '🤐'}</button>
          <input type="range" min={0} max={1} step={0.05} value={s.lautstaerke} onChange={(e) => s.setzeLaut(+e.target.value)} className="w-14" title="Lautstärke" />
        </div>
      )}
    </div>
  );
}
