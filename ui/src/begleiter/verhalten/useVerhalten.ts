// Verhaltens-Engine in der Figur: Ereignisse → Kontext → Stimmung/Tätigkeit/Gesten für RigFigur & Co.
import { useCallback, useEffect, useRef, useState } from 'react';
import { erzeugeBus, type Ereignis } from './ereignisse';
import { altern, beschaeftigt, entscheide, sollEinschlafen, startKontext, verarbeite, type Entscheidung, type Kontext } from './verhaltenLogik';

/** Ein Bus für das Figuren-Fenster (Stimme, Chat, Aufgaben, Fenster melden hierher). */
export const figurBus = erzeugeBus();
// Nachvollziehbar: im Entwickler-Werkzeug `__airisEreignisse()` zeigt die letzten 200 Ereignisse
(window as unknown as { __airisEreignisse?: () => Ereignis[] }).__airisEreignisse = figurBus.verlauf;

const TAKT_MS = 250;

export function useVerhalten() {
  const k = useRef<Kontext>(startKontext(Date.now()));
  const [aus, setAus] = useState<Entscheidung>({ stimmung: 'ruhe', taetigkeit: null });
  const [aktion, setAktion] = useState<{ name: string; nr: number } | null>(null);

  // Nachvollziehbar: `__airisVerhalten()` zeigt Entscheidung und Kontext der Engine
  useEffect(() => {
    (window as unknown as { __airisVerhalten?: () => unknown }).__airisVerhalten = () => ({ ...entscheide(k.current, Date.now()), kontext: k.current });
  }, []);

  const auswerten = useCallback(() => {
    const neu = entscheide(k.current, Date.now());
    setAus((alt) => (alt.stimmung === neu.stimmung && alt.taetigkeit === neu.taetigkeit ? alt : neu));
  }, []);

  /** Geste abspielen (an der Engine vorbei: ausdrücklicher Befehl bzw. Geste des eigenen Modells). */
  const zeige = useCallback((name: string, quelle: 'befehl' | 'modell' = 'befehl') => {
    setAktion({ name, nr: Date.now() + Math.random() });
    figurBus.sende('ANIMATION_STARTED', { name, quelle });
  }, []);

  useEffect(() => figurBus.abonniere((e) => {
    const r = verarbeite(k.current, e);
    k.current = r.k;
    r.gesten.forEach((name, i) => {
      setAktion({ name, nr: e.nr * 10 + i });
      queueMicrotask(() => figurBus.sende('ANIMATION_STARTED', { name, quelle: 'verhalten' }));
    });
    auswerten();
  }), [auswerten]);

  useEffect(() => {
    let letzte = Date.now();
    const t = window.setInterval(() => {
      const jetzt = Date.now();
      k.current = altern(k.current, jetzt, (jetzt - letzte) / 1000); letzte = jetzt;
      if (sollEinschlafen(k.current, jetzt)) figurBus.sende('AVATAR_SLEEP');
      auswerten();
    }, TAKT_MS);
    return () => clearInterval(t);
  }, [auswerten]);

  return {
    stimmung: aus.stimmung, taetigkeit: aus.taetigkeit, aktion, zeige,
    sende: figurBus.sende,
    beschaeftigt: () => beschaeftigt(k.current),
    kontext: () => k.current,
  };
}
