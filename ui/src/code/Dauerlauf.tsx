// Dauerlauf: Agent arbeitet stundenlang (z. B. über Nacht) selbstständig am Projekt – Start, Status, Protokoll.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { Aufwand, Dauerlauf, ServerMsg } from '../../../agent-host/src/protocol';

const uhr = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const dauer = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const gleich = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
const ENDE: Record<string, string> = { fertig: '✅ Ziel erreicht', zeit: '⏰ Zeit abgelaufen', gestoppt: '⏹ Gestoppt', fehler: '⚠️ Abgebrochen' };

export function DauerlaufLeiste({ projekt, modell, busy }: { projekt: string | null; modell?: string; busy: boolean }) {
  const [liste, setListe] = useState<Dauerlauf[]>([]);
  const [form, setForm] = useState(false);
  const [offen, setOffen] = useState(false);
  const [ziel, setZiel] = useState('');
  const [stunden, setStunden] = useState(8);
  const [effort, setEffort] = useState<Aufwand>('hoch');
  const [befehle, setBefehle] = useState(true);
  const [, tick] = useState(0);

  useEffect(() => {
    socket.send({ type: 'dauerListe' });
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    const weg = socket.on((m: ServerMsg) => { if (m.type === 'dauerlaeufe') setListe(m.liste); });
    return () => { clearInterval(t); weg(); };
  }, []);

  if (!projekt) return null;
  const hier = liste.filter((d) => gleich(d.projekt, projekt));
  const aktiv = hier.find((d) => d.laeuft);
  const letzter = hier[0];

  const starten = () => {
    if (!ziel.trim()) return;
    socket.send({ type: 'dauerStart', projekt, ziel, stunden, effort, befehle, modell });
    setForm(false); setOffen(true);
  };

  return (
    <div className="space-y-2">
      {aktiv ? (
        <div className="karte !py-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-1 !border-accent/50">
          <span className="flex items-center gap-1.5 font-semibold text-accent"><span className="w-2 h-2 rounded-full bg-accent animate-pulse" /><span className="anim-atmen inline-block">🌙</span> Dauerlauf</span>
          <span key={aktiv.runde} className="anim-plopp inline-block">Runde {aktiv.runde}</span>
          <span className="text-muted">seit {dauer(Date.now() - aktiv.start)} · bis {uhr(aktiv.bis)} Uhr</span>
          <span className="text-muted truncate max-w-[40%]" title={aktiv.ziel}>„{aktiv.ziel}“</span>
          <span className="flex-1" />
          <button className="underline" onClick={() => setOffen((o) => !o)}>{offen ? 'Protokoll zu' : 'Protokoll'}</button>
          <button className="btn !py-0.5 !px-2" onClick={() => socket.send({ type: 'dauerStopp', id: aktiv.id })}>Stoppen</button>
        </div>
      ) : !form && (
        <div className="flex items-center gap-3 text-xs text-muted">
          <button className="hover:text-accent" disabled={busy} onClick={() => setForm(true)} title="Agent arbeitet stundenlang selbstständig weiter – z. B. über Nacht">🌙 Dauerlauf starten</button>
          {letzter && !letzter.laeuft && <button className="hover:text-accent" onClick={() => setOffen((o) => !o)}>Letzter Dauerlauf: {ENDE[letzter.ende ?? ''] ?? '–'} · {letzter.runde} Runden {offen ? '▴' : '▾'}</button>}
        </div>
      )}

      {form && !aktiv && (
        <div className="karte space-y-2 text-sm">
          <div className="font-semibold">🌙 Dauerlauf – der Agent arbeitet selbstständig weiter</div>
          <textarea className="feld w-full min-h-[70px]" autoFocus value={ziel} onChange={(e) => setZiel(e.target.value)}
            placeholder="Ziel, z. B.: Baue das Jump-'n'-Run fertig: 5 Level, Menü, Sound, Highscore. Alle Tests müssen grün sein." />
          <div className="flex flex-wrap gap-3 items-center text-xs">
            <label className="flex items-center gap-1">Dauer
              <select className="feld !py-0.5" value={stunden} onChange={(e) => setStunden(+e.target.value)}>
                {[0.5, 1, 2, 4, 6, 8, 10, 12].map((h) => <option key={h} value={h}>{h < 1 ? '30 min' : `${h} h`}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1">Aufwand
              <select className="feld !py-0.5" value={effort} onChange={(e) => setEffort(e.target.value as Aufwand)}>
                <option value="mittel">Mittel (schneller)</option><option value="hoch">Hoch (gründlicher)</option>
              </select>
            </label>
            <label className="flex items-center gap-1" title="Tests, Builds, npm, git commit – aber nie git push, Löschen außerhalb, Installationen">
              <input type="checkbox" checked={befehle} onChange={(e) => setBefehle(e.target.checked)} />Befehle erlauben (Tests, Build, git commit)
            </label>
          </div>
          <p className="klein">
            Jede Runde startet frisch und liest <code>AIRIS-FORTSCHRITT.md</code> (Plan + Stand). Er endet bei „STATUS: FERTIG“, nach Ablauf der Zeit oder wenn du stoppst.
            Der PC bleibt solange wach. Gefährliche Befehle und Dateien außerhalb des Projekts sind gesperrt.
          </p>
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={() => setForm(false)}>Abbrechen</button>
            <button className="btn btn-primary" disabled={!ziel.trim()} onClick={starten}>Starten</button>
          </div>
        </div>
      )}

      {offen && (aktiv ?? letzter) && <Protokoll d={(aktiv ?? letzter)!} />}
    </div>
  );
}

function Protokoll({ d }: { d: Dauerlauf }) {
  return (
    <div className="karte !p-0 max-h-72 overflow-y-auto text-xs">
      <div className="px-3 py-2 border-b border-line flex gap-2">
        <span className="font-semibold">Protokoll</span>
        <span className="text-muted">{d.aktuell}</span>
        {!d.laeuft && <><span className="flex-1" /><button className="text-muted hover:text-err" onClick={() => socket.send({ type: 'dauerEntfernen', id: d.id })}>Entfernen</button></>}
      </div>
      {[...d.runden].reverse().map((r) => (
        <details key={r.nr} className="px-3 py-1.5 border-b border-line/50">
          <summary className="cursor-pointer">
            <span className={r.fehler ? 'text-err' : ''}>Runde {r.nr}</span>
            <span className="text-muted"> · {uhr(r.start)}–{uhr(r.ende)} · {dauer(r.ende - r.start)}{r.fehler ? ` · ${r.fehler}` : ''}</span>
          </summary>
          <pre className="whitespace-pre-wrap font-sans text-muted mt-1">{r.text || '(keine Zusammenfassung)'}</pre>
        </details>
      ))}
      {!d.runden.length && <div className="px-3 py-2 text-muted">Runde 1 läuft …</div>}
    </div>
  );
}
