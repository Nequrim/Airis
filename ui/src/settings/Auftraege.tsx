// Geplante Aufträge: AIRIS erledigt zu einer Uhrzeit selbstständig etwas im Projekt (z. B. nachts rendern, aufräumen).
import { useEffect, useState } from 'react';
import type { Auftrag } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { useApp, ordnerName, vor } from '../shell/app';
import { IMuell, IPlus } from '../ui/icons';

const leer = (projekt: string): Auftrag => ({ id: '', titel: '', prompt: '', projekt, uhrzeit: '03:00', wiederholung: 'einmal', aktiv: true });

export function AuftraegeBereich() {
  const app = useApp();
  const [liste, setListe] = useState<Auftrag[]>([]);
  const [neu, setNeu] = useState<Auftrag | null>(null);
  useEffect(() => {
    const off = socket.on((m) => { if (m.type === 'auftraege') setListe(m.liste); });
    socket.send({ type: 'auftraege' });
    return off;
  }, []);

  return (
    <div className="space-y-3 text-sm">
      <p className="klein">AIRIS führt den Auftrag zur gewählten Uhrzeit im Projektordner aus – auch wenn du nicht am PC bist (AIRIS muss laufen).
        Sicherheitshalber darf ein geplanter Auftrag nur Dateien schreiben und die AIRIS-Werkzeuge (Blender, Video, Bilder, Recherche) nutzen – keine Shell-Befehle.</p>
      {liste.map((a) => (
        <div key={a.id} className="bg-bg/60 border border-line rounded-lg px-3 py-2 space-y-1">
          <div className="flex items-center gap-2">
            <input type="checkbox" checked={a.aktiv} title="Aktiv" onChange={(e) => socket.send({ type: 'auftragSpeichern', auftrag: { ...a, aktiv: e.target.checked } })} />
            <span className="font-medium truncate">{a.titel}</span>
            <span className="pille">{a.wiederholung === 'taeglich' ? `täglich ${a.uhrzeit}` : `einmal ${a.uhrzeit}`}</span>
            <span className="klein truncate">{ordnerName(a.projekt)}</span>
            <button className="btn !py-0.5 ml-auto" disabled={a.laeuft} onClick={() => socket.send({ type: 'auftragJetzt', id: a.id })}>{a.laeuft ? 'Läuft …' : 'Jetzt ausführen'}</button>
            <button className="chip !px-1.5 hover:!text-err" title="Löschen" onClick={() => socket.send({ type: 'auftragLoeschen', id: a.id })}><IMuell groesse={14} /></button>
          </div>
          <div className="klein truncate">{a.prompt}</div>
          {a.zuletzt && <div className="klein">Zuletzt {vor(a.zuletzt)}{a.fehler ? <span className="text-err"> · Fehler: {a.fehler}</span> : ''}</div>}
          {a.ergebnis && <details className="klein"><summary className="cursor-pointer">Ergebnis</summary><div className="whitespace-pre-wrap mt-1 text-fg/80">{a.ergebnis}</div></details>}
        </div>
      ))}
      {neu ? (
        <div className="karte !p-3 space-y-2">
          <input className="feld" placeholder="Titel (optional)" value={neu.titel} onChange={(e) => setNeu({ ...neu, titel: e.target.value })} />
          <textarea className="feld" rows={3} placeholder="Was soll AIRIS tun? z. B. „Rendere alle .blend-Dateien in diesem Ordner als PNG-Vorschau“" value={neu.prompt} onChange={(e) => setNeu({ ...neu, prompt: e.target.value })} />
          <div className="flex flex-wrap gap-2 items-center">
            <select className="feld !w-auto" value={neu.projekt} onChange={(e) => setNeu({ ...neu, projekt: e.target.value })}>
              {app.projekte.map((p) => <option key={p} value={p}>{ordnerName(p)}</option>)}
            </select>
            <input type="time" className="feld !w-auto" value={neu.uhrzeit} onChange={(e) => setNeu({ ...neu, uhrzeit: e.target.value })} />
            <select className="feld !w-auto" value={neu.wiederholung} onChange={(e) => setNeu({ ...neu, wiederholung: e.target.value as Auftrag['wiederholung'] })}>
              <option value="einmal">einmal</option><option value="taeglich">täglich</option>
            </select>
            <button className="btn-primary ml-auto" disabled={!neu.prompt.trim() || !neu.projekt} onClick={() => { socket.send({ type: 'auftragSpeichern', auftrag: neu }); setNeu(null); }}>Speichern</button>
            <button className="btn" onClick={() => setNeu(null)}>Abbrechen</button>
          </div>
        </div>
      ) : (
        <button className="btn" disabled={!app.projekte.length} onClick={() => setNeu(leer(app.projekt ?? app.projekte[0] ?? ''))}><IPlus />Auftrag planen</button>
      )}
      {!app.projekte.length && <div className="klein">Erst im Code-Modus einen Projektordner hinzufügen.</div>}
    </div>
  );
}
