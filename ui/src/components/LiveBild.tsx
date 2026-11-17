// Live-Vorschau eines entstehenden Bildes für Chat und Code: hört auf die Zwischenbilder der Bild-KI (bildVorschau)
// und zeigt sie mit dem „Bild entsteht“-Effekt aus dem Bilder-Fenster – Schritt für Schritt schärfer.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import { EntstehendesBild } from '../bilder/EntstehendesBild';
import type { ServerMsg } from '../../../agent-host/src/protocol';

export function LiveBild({ aktiv, schwebend = false }: { aktiv: boolean; schwebend?: boolean }) {
  const [stand, setStand] = useState<{ schritt: number; schritte: number; zeit: number } | null>(null);

  useEffect(() => socket.on((m: ServerMsg) => {
    if (m.type === 'bildVorschau') setStand({ schritt: m.schritt, schritte: m.schritte, zeit: m.zeit });
  }), []);
  useEffect(() => { if (!aktiv) setStand(null); }, [aktiv]);

  // Nur zeigen, solange gearbeitet wird und wirklich Zwischenbilder kommen (Code-Fenster: nur bei Bild-Werkzeugen)
  if (!aktiv || (schwebend && !stand)) return null;
  const bild = <EntstehendesBild laeuft text="" schritt={stand?.schritt ?? 0} schritte={stand?.schritte ?? 0} warte={0} breite={1} hoehe={1} />;
  if (!schwebend) return <div className="max-w-sm">{bild}</div>;
  return <div className="absolute left-4 bottom-4 z-20 karte !p-2 shadow-xl w-[300px] max-w-[calc(100%-2rem)]">{bild}</div>;
}
