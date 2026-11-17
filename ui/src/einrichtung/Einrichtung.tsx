// Einrichtungs-Assistent nach der Installation: 1) Hardware-Scan (+ Wahl bei mehreren GPUs) 2) Treiber, Programme, Modelle
// mit Häkchen auswählen und einrichten. Erscheint beim ersten Start; „Später“ schließt ihn (Einstellungen → Modelle & Downloads).
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import { DownloadListe, useEinrichtung } from './DownloadListe';
import { HardwareBereich } from './Hardware';
import { IDownload } from '../ui/icons';

export function Einrichtung() {
  const stand = useEinrichtung();
  const [schritt, setSchritt] = useState<1 | 2>(1);
  const [zu, setZu] = useState(false);
  const [auswahl, setAuswahl] = useState<Set<string> | null>(null);
  // Vorauswahl: alles Empfohlene, das fehlt (einmal, sobald der Stand da ist)
  useEffect(() => {
    if (stand && !auswahl) setAuswahl(new Set(stand.punkte.filter((p) => p.empfohlen && p.status === 'fehlt').map((p) => p.id)));
  }, [stand, auswahl]);
  if (!stand || stand.erledigt || zu) return null;
  const gewaehlt = stand.punkte.filter((p) => auswahl?.has(p.id) && p.status !== 'ok');
  const summe = gewaehlt.reduce((s, p) => s + (p.gb ?? 0), 0);
  const fertig = () => { socket.send({ type: 'einrichtungSchritt', schritt: 'fertig' }); setZu(true); };
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-panel border border-line rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="p-5 pb-3 border-b border-line">
          <div className="text-lg font-semibold">AIRIS einrichten</div>
          <div className="klein mt-0.5">Schritt {schritt} von 2 · {schritt === 1 ? 'Deine Hardware' : 'Treiber, Programme und Modelle'}</div>
          <div className="flex gap-1 mt-3">{[1, 2].map((n) => <div key={n} className={`h-1 flex-1 rounded ${n <= schritt ? 'bg-accent' : 'bg-line'}`} />)}</div>
        </div>
        <div className="p-5 overflow-y-auto flex-1">
          {schritt === 1 ? <>
            <p className="text-sm mb-3">AIRIS hat deinen PC gescannt. Bei mehreren Grafikkarten kannst du wählen, welche genutzt werden und ob sie zusammen wie eine große GPU arbeiten oder sich die Aufgaben teilen.</p>
            <HardwareBereich />
          </> : <>
            <p className="text-sm mb-3">Alles Angehakte wird nacheinander eingerichtet – du kannst AIRIS währenddessen schon benutzen. Systemänderungen (Treiber, Dienste) fragen unter Linux nach deinem Passwort im Systemdialog.</p>
            <DownloadListe stand={stand} auswahl={auswahl ?? new Set()} setAuswahl={setAuswahl} />
          </>}
        </div>
        <div className="p-4 border-t border-line flex items-center gap-2">
          <button className="btn" onClick={fertig}>Später</button>
          <div className="ml-auto flex gap-2">
            {schritt === 2 && <button className="btn" onClick={() => setSchritt(1)}>Zurück</button>}
            {schritt === 1 ? <button className="btn-primary" onClick={() => setSchritt(2)}>Weiter</button>
              : <>
                {gewaehlt.length > 0 && <button className="btn-primary" onClick={() => socket.send({ type: 'einrichtungSchritt', schritt: 'alles', optionen: { ids: gewaehlt.map((p) => p.id) } })}>
                  <IDownload />{gewaehlt.length} einrichten{summe ? ` (${summe.toFixed(0)} GB)` : ''}</button>}
                <button className="btn" onClick={fertig}>{stand.laeuft ? 'Im Hintergrund weiter' : 'Fertig'}</button>
              </>}
          </div>
        </div>
      </div>
    </div>
  );
}
