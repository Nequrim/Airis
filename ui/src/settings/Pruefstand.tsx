// Prüfstand: AIRIS kopiert sich 1:1, startet die Kopie abgeschottet und lässt einen Test-Agenten sie testen.
// Start per Auftrag (hier oder im Chat: „Teste dich selbst …“), jederzeit anhaltbar, Bericht als Word + PDF.
import { useEffect, useState } from 'react';
import type { Pruefstand, PruefPhase } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';

const PHASEN: Record<PruefPhase, string> = {
  kopieren: '1/4 Kopie anlegen', starten: '2/4 Kopie starten', testen: '3/4 Test läuft', bericht: '4/4 Bericht schreiben',
  fertig: 'Fertig', gestoppt: 'Angehalten', fehler: 'Fehler',
};
const ART_FARBE: Record<string, string> = { fehler: 'text-err', verbesserung: 'text-warn', idee: 'text-accent', ok: 'text-ok' };
const ART_NAME: Record<string, string> = { fehler: 'Fehler', verbesserung: 'Verbesserung', idee: 'Idee', ok: 'OK' };
const dateiName = (p: string) => p.split(/[\\/]/).pop() ?? p;

export function PruefstandBereich() {
  const [liste, setListe] = useState<Pruefstand[]>([]);
  const [klon, setKlon] = useState(false);
  const [auftrag, setAuftrag] = useState('');
  const [stunden, setStunden] = useState(1);
  const [behalten, setBehalten] = useState(false);
  const [offen, setOffen] = useState<string | null>(null);

  useEffect(() => {
    const aus = socket.on((m) => { if (m.type === 'pruefstaende') { setListe(m.liste); setKlon(m.klon); } });
    socket.send({ type: 'pruefstandListe' });
    return aus;
  }, []);

  const laufend = liste.find((p) => p.laeuft);
  if (klon) return <p className="klein">Das hier ist selbst eine Prüfstand-Kopie – von hier aus startet kein weiterer Prüfstand.</p>;

  return (
    <div className="space-y-3 text-sm">
      <p className="klein">
        AIRIS legt eine 1:1-Kopie von sich an und startet sie abgeschottet: eigener Programm- und Datenordner, eigener Port, unter Linux
        zusätzlich in einem Container. Mitgenommen werden nur deine Einstellungen. Ein Test-Agent prüft die Kopie selbstständig. Am Ende liegt ein
        ausführlicher Bericht (Word + PDF) mit Fehlern, Verbesserungen und Ideen in <b>Dokumente/AIRIS</b>. Du kannst ihn jederzeit anhalten,
        auch im Chat („stopp den Prüfstand“).
      </p>
      {!laufend && (
        <div className="space-y-2">
          <textarea className="feld" rows={3} placeholder="Was soll getestet werden? z. B. „Teste vor allem Dokumente, Vorlesen und den Chat“ – leer = alles"
            value={auftrag} onChange={(e) => setAuftrag(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">Höchstens
              <select className="feld !w-auto" value={stunden} onChange={(e) => setStunden(Number(e.target.value))}>
                {[0.25, 0.5, 1, 2, 4, 8].map((h) => <option key={h} value={h}>{h < 1 ? `${h * 60} min` : `${h} h`}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={behalten} onChange={(e) => setBehalten(e.target.checked)} /> Kopie danach behalten (zur Fehlersuche)</label>
            <button className="btn-primary ml-auto" onClick={() => socket.send({ type: 'pruefstandStart', auftrag, stunden, behalten })}>Prüfstand starten</button>
          </div>
        </div>
      )}
      {liste.map((p) => {
        const z = (a: string) => p.befunde.filter((b) => b.art === a).length;
        return (
          <div key={p.id} className="bg-bg/60 border border-line rounded-lg px-3 py-2 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className={`font-medium ${p.laeuft ? 'text-accent' : p.phase === 'fehler' ? 'text-err' : ''}`}>{PHASEN[p.phase]}</span>
              <span className="text-muted truncate flex-1" title={p.auftrag}>„{p.auftrag}“</span>
              {p.laeuft
                ? <button className="btn" disabled={p.stopp} onClick={() => socket.send({ type: 'pruefstandStopp', id: p.id })}>{p.stopp ? 'Hält an …' : 'Anhalten'}</button>
                : <button className="btn" onClick={() => socket.send({ type: 'pruefstandEntfernen', id: p.id })}>Entfernen</button>}
            </div>
            <div className="klein">
              {new Date(p.start).toLocaleString('de-DE')} · Runde {p.runde}{p.port ? ` · Port ${p.port}` : ''}{p.container ? ' · Linux-Container' : ''} · {p.text}
            </div>
            <div className="flex flex-wrap gap-3 klein">
              <span className="text-err">{z('fehler')} Fehler</span><span className="text-warn">{z('verbesserung')} Verbesserungen</span>
              <span>{z('idee')} Ideen</span><span className="text-ok">{z('ok')} OK</span>
              {p.befunde.length > 0 && <button className="underline" onClick={() => setOffen(offen === p.id ? null : p.id)}>{offen === p.id ? 'Befunde ausblenden' : 'Befunde zeigen'}</button>}
            </div>
            {p.fehler && <div className="klein text-err whitespace-pre-wrap">{p.fehler}</div>}
            {p.berichte.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {p.berichte.map((b) => (
                  <span key={b} className="flex items-center gap-1">
                    <button className="btn" onClick={() => socket.send({ type: 'dateiOeffnen', pfad: b })}>📄 {dateiName(b)}</button>
                    <button className="klein underline" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: b })}>Ordner</button>
                  </span>
                ))}
              </div>
            )}
            {offen === p.id && (
              <div className="space-y-1 pt-1">
                {p.befunde.map((b, i) => (
                  <details key={i} className="border border-line rounded px-2 py-1">
                    <summary className="cursor-pointer"><span className={ART_FARBE[b.art]}>{ART_NAME[b.art]}{b.schwere ? ` (${b.schwere})` : ''}</span> · {b.bereich} · {b.titel}</summary>
                    <div className="klein whitespace-pre-wrap pt-1">{b.details}{b.schritte ? `\n\nSchritte:\n${b.schritte}` : ''}</div>
                  </details>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
