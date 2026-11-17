// VTuber-Avatar: blaues Pixel-Wolfsmädchen (0.11.1) mit 12 Gefühlen, Atmen, Blinzeln, Sprechen und Hüpfer.
// Blinzeln und Mund-Takt nutzen eigene Bilder in exakt der Grundpose (13_blinzeln, 14_sprechen) – so zuckt nichts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { KID, type Emotion } from './api';
import { sprich, type StimmenOptionen } from './stimme';

export const EMOTIONEN: Record<Emotion, { datei: string; name: string }> = {
  neutral: { datei: '01_neutral', name: 'neutral' },
  zwinkern: { datei: '02_zwinkern', name: 'zwinkert' },
  freude: { datei: '03_freude', name: 'freut sich' },
  ueberrascht: { datei: '04_ueberrascht', name: 'überrascht' },
  zuhoeren: { datei: '05_zuhoeren', name: 'hört zu' },
  winken: { datei: '06_winken', name: 'winkt' },
  aufgeregt: { datei: '07_aufgeregt', name: 'aufgeregt' },
  schuechtern: { datei: '08_schuechtern', name: 'schüchtern' },
  muede: { datei: '09_muede', name: 'müde' },
  stolz: { datei: '10_stolz', name: 'stolz' },
  nachdenken: { datei: '11_nachdenken', name: 'denkt nach' },
  wuetend: { datei: '12_wuetend', name: 'wütend' },
};
export const istEmotion = (e: unknown): e is Emotion => typeof e === 'string' && e in EMOTIONEN;
/** Zusatzbilder in der Grundpose: geschlossene Augen bzw. offener Mund. */
export type AvatarBildName = Emotion | 'blinzeln' | 'sprechen';
const ZUSATZ: Record<'blinzeln' | 'sprechen', string> = { blinzeln: '13_blinzeln', sprechen: '14_sprechen' };
export const bildUrl = (e: AvatarBildName) => `${KID}/avatar/frames/${e === 'blinzeln' || e === 'sprechen' ? ZUSATZ[e] : EMOTIONEN[e].datei}.png`;

/** Mund-Takt und Blinzeln nur in der Grundpose (die anderen Gefühle haben eigene Posen). */
const GRUNDPOSE: Emotion[] = ['neutral'];

/** Steuerung des Avatars – unabhängig von der Darstellung, damit Chat und OBS-Ansicht sie teilen. */
export function useAvatar(stimme: StimmenOptionen, schlaeft = false) {
  const [basis, setBasis] = useState<Emotion>('neutral');
  const [blinzelt, setBlinzelt] = useState(false);
  const [mundOffen, setMundOffen] = useState(false);
  const [spricht, setSpricht] = useState(false);
  const [hopf, setHopf] = useState(0);
  const [untertitel, setUntertitel] = useState('');
  const rueck = useRef<number>(undefined);
  const abbruch = useRef<() => void>(undefined);
  const stimmeRef = useRef(stimme); stimmeRef.current = stimme;

  const zeige = useCallback((e?: Emotion | null, haltenMs = 4000) => {
    const ziel: Emotion = istEmotion(e) ? e : 'neutral';
    setBasis((alt) => { if (alt !== ziel) setHopf((h) => h + 1); return ziel; });
    clearTimeout(rueck.current);
    if (ziel !== 'neutral') rueck.current = window.setTimeout(() => setBasis((b) => (b === 'muede' && schlaeft ? b : 'neutral')), haltenMs);
  }, [schlaeft]);

  const sprichText = useCallback((text: string) => {
    abbruch.current?.();
    setUntertitel(text);
    abbruch.current = sprich(text, stimmeRef.current,
      () => setSpricht(true),
      () => { setSpricht(false); setMundOffen(false); window.setTimeout(() => setUntertitel((u) => (u === text ? '' : u)), 2500); });
  }, []);

  const stoppe = useCallback(() => { abbruch.current?.(); }, []);

  // Schlaf-Agent läuft → müde bleiben
  useEffect(() => { if (schlaeft) setBasis('muede'); else setBasis((b) => (b === 'muede' ? 'neutral' : b)); }, [schlaeft]);

  // Blinzeln alle 3–6 s
  useEffect(() => {
    let t: number;
    const plane = () => {
      t = window.setTimeout(() => {
        setBlinzelt(true);
        window.setTimeout(() => setBlinzelt(false), 120);
        plane();
      }, 3000 + Math.random() * 3000);
    };
    plane();
    return () => clearTimeout(t);
  }, []);

  // Mund im 140-ms-Takt beim Sprechen
  useEffect(() => {
    if (!spricht) return;
    const t = window.setInterval(() => setMundOffen((m) => !m), 140);
    return () => clearInterval(t);
  }, [spricht]);

  useEffect(() => () => { clearTimeout(rueck.current); abbruch.current?.(); }, []);

  let bild: AvatarBildName = basis;
  if (spricht && mundOffen && GRUNDPOSE.includes(basis)) bild = 'sprechen';
  else if (!spricht && blinzelt && GRUNDPOSE.includes(basis)) bild = 'blinzeln';

  return { basis, bild, hopf, spricht, untertitel, zeige, sprich: sprichText, stoppe };
}

export type AvatarSteuerung = ReturnType<typeof useAvatar>;

/** Darstellung: Bild immer ganzzahlig skaliert und pixelig. Alle Frames werden vorgeladen. */
export function AvatarBild({ a, faktor = 1, untertitel = true, rot = false }: { a: AvatarSteuerung; faktor?: number; untertitel?: boolean; rot?: boolean }) {
  useEffect(() => { for (const e of [...Object.keys(EMOTIONEN) as Emotion[], 'blinzeln', 'sprechen'] as AvatarBildName[]) { const i = new Image(); i.src = bildUrl(e); } }, []);
  const b = Math.round(264 * faktor), h = Math.round(345 * faktor);
  return (
    <div className="relative flex flex-col items-center">
      {rot && <span className="absolute top-1 right-1 z-10 text-[11px] px-1.5 py-0.5 rounded bg-err text-white font-semibold">🔴 Kamera</span>}
      <div key={a.hopf} className="animate-huepfen">
        <img src={bildUrl(a.bild)} alt={`AIRIS-KID ${EMOTIONEN[a.basis].name}`} width={b} height={h}
          className="pixelig animate-atmen select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.35)]" draggable={false} style={{ width: b, height: h }} />
      </div>
      {untertitel && a.untertitel && (
        <div className="mt-2 max-w-[95%] text-center text-sm px-3 py-1.5 rounded-xl bg-black/45 text-white backdrop-blur-sm">{a.untertitel}</div>
      )}
    </div>
  );
}
