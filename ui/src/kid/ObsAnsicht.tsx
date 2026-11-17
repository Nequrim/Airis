// OBS-Browserquelle: nur Avatar + Untertitel, transparenter Hintergrund.
// URL: http://127.0.0.1:PORT/?ansicht=obs&groesse=2&untertitel=1&token=…
import { useEffect, useRef, useState } from 'react';
import { kidApi, type Zustand } from './api';
import { AvatarBild, istEmotion, useAvatar } from './Avatar';

export function ObsAnsicht() {
  const p = new URLSearchParams(location.search);
  const groesse = Math.max(0.5, Math.min(3, Number(p.get('groesse') ?? 1)));
  const untertitel = p.get('untertitel') !== '0';
  const [z, setZ] = useState<Zustand | null>(null);
  const seit = useRef(-1);
  const schlaeft = !!z?.agenten.some((a) => a.rolle === 'schlaf' && (a.status === 'läuft' || a.status === 'wartet'));
  // Stimme in OBS aus (sonst doppelt), Mund bewegt sich trotzdem
  const avatar = useAvatar({ an: false }, schlaeft);
  // useAvatar liefert bei jedem Rendern ein neues Objekt → über eine Referenz lesen, sonst startet der Takt ständig neu
  const avatarRef = useRef(avatar);
  avatarRef.current = avatar;

  useEffect(() => {
    const avatar = { zeige: (...a: Parameters<typeof avatarRef.current.zeige>) => avatarRef.current.zeige(...a), sprich: (t: string) => avatarRef.current.sprich(t) };
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const tick = async () => {
      try {
        const neu = await kidApi<Zustand>(`/api/zustand?seit=${Math.max(0, seit.current)}`);
        setZ(neu);
        const avatarEv = (neu as any).avatar_ereignisse as { id: number; text: string; emotion?: string }[] | undefined;
        const liste = avatarEv ?? neu.ereignisse;
        const letzte = liste[liste.length - 1];
        if (letzte && seit.current >= 0 && letzte.id > seit.current) {
          avatar.zeige(istEmotion(letzte.emotion) ? letzte.emotion : 'neutral');
          if (letzte.text) avatar.sprich(letzte.text);
        }
        if (letzte) seit.current = Math.max(seit.current, letzte.id);
        else if (seit.current < 0) seit.current = 0;
      } catch { /* AIRIS geschlossen */ }
    };
    void tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="h-screen flex items-end justify-center pb-4" style={{ background: 'transparent' }}>
      <AvatarBild a={avatar} faktor={groesse} untertitel={untertitel} />
    </div>
  );
}
