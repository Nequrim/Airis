// Einstellungen → Gedächtnis: was sich AIRIS über dich gemerkt hat (nach Art getrennt) und was die Figur aus Fehlern
// gelernt hat – alles ansehen und löschen (Master-Prompt: „Der Benutzer muss gespeicherte Informationen einsehen und
// verwalten können“). Persönlichkeit und Einstellungen ändert das Gedächtnis nie.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import { ART_NAMEN, artVon, type Fakt, type FaktArt } from '../../../agent-host/src/gedaechtnisLogik';
import type { Lektion } from '../../../agent-host/src/protocol';

const ARTEN: FaktArt[] = ['person', 'vorliebe', 'projekt', 'notiz'];
const datum = (t: number) => new Date(t).toLocaleDateString('de-DE');

function Eintrag({ text, info, weg }: { text: string; info?: string; weg: () => void }) {
  return (
    <li className="group flex items-center gap-2 text-sm px-2.5 py-1.5 rounded-lg bg-bg/60">
      <span className="flex-1">{text}{info && <span className="klein ml-2">{info}</span>}</span>
      <button className="text-muted hover:text-err opacity-0 group-hover:opacity-100 focus:opacity-100 text-xs" onClick={weg}>vergessen</button>
    </li>
  );
}

export function GedaechtnisBereich() {
  const [fakten, setFakten] = useState<Fakt[] | null>(null);
  const [lektionen, setLektionen] = useState<Lektion[]>([]);
  const [erfahrungen, setErfahrungen] = useState(0);
  const [gespraech, setGespraech] = useState(false);
  useEffect(() => {
    const aus = socket.on((m) => {
      if (m.type === 'gedaechtnis') setFakten(m.fakten);
      else if (m.type === 'lektionen') setLektionen(m.liste);
      else if (m.type === 'aufgaben') setErfahrungen(m.erfahrungen ?? 0);
    });
    socket.send({ type: 'gedaechtnis' }); socket.send({ type: 'lektionen' }); socket.send({ type: 'aufgaben' });
    return aus;
  }, []);
  if (!fakten) return <div className="klein">Lade …</div>;
  return (
    <div className="space-y-4">
      <p className="klein">
        AIRIS merkt sich Dinge über dich – im Chat, und bei der Desktop-Figur, wenn du „Merk dir, …“ sagst (deinen Namen auch so).
        Chat und Figur nutzen das in jedem Gespräch. Alles bleibt auf deinem PC; ihre Persönlichkeit und Einstellungen ändert es nie.
      </p>
      {fakten.length ? ARTEN.map((art) => {
        const liste = fakten.filter((f) => artVon(f) === art);
        return liste.length ? (
          <div key={art}>
            <div className="text-xs font-medium text-muted mb-1">{ART_NAMEN[art]}</div>
            <ul className="space-y-1">
              {liste.map((f) => <Eintrag key={f.seit + f.text} text={f.text} info={f.quelle === 'figur' ? 'von der Figur' : undefined} weg={() => socket.send({ type: 'gedaechtnisVergessen', text: f.text })} />)}
            </ul>
          </div>
        ) : null;
      }) : <div className="klein">Noch nichts gemerkt.</div>}
      {fakten.length > 0 && <button className="btn" onClick={() => socket.send({ type: 'gedaechtnisVergessen' })}>Alles vergessen</button>}

      <div>
        <div className="text-sm font-medium mb-1">Aus Fehlern gelernt (Desktop-Figur)</div>
        <p className="klein mb-2">
          Wenn ein Programm sich mehrmals nicht direkt starten lässt, nimmt sie beim nächsten Mal gleich den Aufgaben-Weg.
          Stoppst oder korrigierst du sie, bevor eine angekündigte Handlung läuft, merkt sie sich das Missverständnis für ähnliche Sätze.
        </p>
        {lektionen.length ? (
          <ul className="space-y-1">
            {[...lektionen].sort((a, b) => b.zuletzt - a.zuletzt).map((l) => (
              <Eintrag key={l.id} text={l.text} info={`${l.anzahl}× · zuletzt ${datum(l.zuletzt)}`} weg={() => socket.send({ type: 'lektionVergessen', id: l.id })} />
            ))}
          </ul>
        ) : <div className="klein">Noch nichts gelernt.</div>}
        <div className="flex flex-wrap gap-2 mt-2">
          {lektionen.length > 0 && <button className="btn" onClick={() => socket.send({ type: 'lektionVergessen' })}>Gelerntes vergessen</button>}
          {erfahrungen > 0 && <button className="btn" title="Wege, die bei „Hey AIRIS“-Aufgaben klappten oder scheiterten" onClick={() => socket.send({ type: 'erfahrungLoeschen' })}>Aufgaben-Erfahrungen löschen ({erfahrungen})</button>}
        </div>
      </div>

      <div>
        <div className="text-sm font-medium mb-1">Kurzzeitgedächtnis</div>
        <p className="klein mb-2">Die Figur behält nur die letzten Sätze eures Gesprächs – im Arbeitsspeicher, nicht auf der Festplatte.</p>
        <button className="btn" disabled={gespraech} onClick={() => { socket.send({ type: 'figurGespraechVergessen' }); setGespraech(true); }}>{gespraech ? 'Gespräch vergessen ✓' : 'Gespräch vergessen'}</button>
      </div>
    </div>
  );
}
