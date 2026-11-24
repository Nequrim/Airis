// Einstellungen → 3D-Rechner im Netz: diesen PC anbieten (PIN, Geräte) und andere PCs nutzen (koppeln, Liste, Modus).
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { Netz3dStand, ServerMsg } from '../../../agent-host/src/protocol';
import type { Modus3D, Netz3dEinstellung } from '../../../agent-host/src/netz3dLogik';

const datum = (ms?: number) => (ms ? new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');
const MODI: { id: Modus3D; text: string }[] = [
  { id: 'auto', text: 'Automatisch – Fein und langsame Fälle auf dem 3D-Rechner, sonst hier' },
  { id: 'fern', text: 'Immer auf dem 3D-Rechner, wenn er an ist' },
  { id: 'lokal', text: 'Immer auf diesem PC' },
];

export function Netz3dBereich() {
  const [s, setS] = useState<Netz3dStand | null>(null);
  const [jetzt, setJetzt] = useState(Date.now());
  const [adresse, setAdresse] = useState('');
  const [pin, setPin] = useState('');
  const [koppeln, setKoppeln] = useState<{ laeuft: boolean; text?: string; fehler?: boolean }>({ laeuft: false });
  useEffect(() => {
    const aus = socket.on((m: ServerMsg) => {
      if (m.type === 'netz3d') setS(m.stand);
      if (m.type === 'netz3dKoppelAntwort') {
        setKoppeln(m.fehler ? { laeuft: false, text: m.fehler, fehler: true } : { laeuft: false, text: `Gekoppelt mit ${m.name}.` });
        if (!m.fehler) { setPin(''); setAdresse(''); }
      }
    });
    socket.send({ type: 'netz3dStand' });
    socket.send({ type: 'netz3dPruefen' });
    const t = setInterval(() => setJetzt(Date.now()), 1000);
    return () => { aus(); clearInterval(t); };
  }, []);
  if (!s) return <div className="klein">Lädt …</div>;
  const e = s.einstellung, a = s.anbieten;
  const setzen = (teil: Partial<Netz3dEinstellung>) => socket.send({ type: 'netz3dSetzen', einstellung: teil });
  const pinRest = a.pin ? Math.max(0, Math.round((a.pin.bis - jetzt) / 1000)) : 0;

  return (
    <div className="space-y-5 text-sm">
      <p className="klein">
        Ein AIRIS-PC mit starker Grafikkarte (z. B. Windows mit RTX und TRELLIS.2) rechnet 3D-Modelle für einen anderen AIRIS-PC im Heimnetz oder über Tailscale.
        Übertragen wird nur das Bild hin und das fertige Modell (GLB) zurück, keine Befehle und keine Dateien sonst.
      </p>

      {/* ---------- Diesen PC anbieten ---------- */}
      <div className="space-y-2">
        <div className="font-medium">🖥️ Diesen PC anbieten</div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={e.anbieten} onChange={(x) => setzen({ anbieten: x.target.checked })} />
          Als 3D-Rechner im Netz anbieten
        </label>
        <div className="flex items-center gap-2 klein">
          <span>Name:</span>
          <input className="feld !py-0.5 w-48" placeholder="z. B. Windows-PC" defaultValue={e.name} onBlur={(x) => setzen({ name: x.target.value })} />
          <span>Port:</span>
          <input className="feld !py-0.5 w-24" type="number" defaultValue={e.port} onBlur={(x) => setzen({ port: Number(x.target.value) })} />
        </div>
        {a.fehler && <div className="text-err">{a.fehler}</div>}
        {e.anbieten && a.laeuft && (
          <>
            <div className="klein">
              Erreichbar unter: {a.adressen.map((x) => <code key={x} className="font-mono select-all mr-2">{x}:{e.port}</code>)}
              <br />Windows: Beim ersten Mal fragt die Firewall nach – nur „Private Netzwerke“ erlauben.
            </div>
            {a.pin ? (
              <div className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                <span>PIN zum Koppeln:</span>
                <span className="font-mono text-2xl tracking-[0.3em] text-accent">{a.pin.pin}</span>
                <span className="klein">noch {Math.floor(pinRest / 60)}:{String(pinRest % 60).padStart(2, '0')}</span>
              </div>
            ) : (
              <button className="btn" onClick={() => socket.send({ type: 'netz3dPin' })}>Gerät koppeln … (PIN anzeigen)</button>
            )}
            {a.geraete.length === 0 && <div className="klein">Noch kein Gerät gekoppelt.</div>}
            {a.geraete.map((g) => (
              <div key={g.id} className="flex items-center gap-2 klein">
                <span className="text-fg">{g.name}</span>
                <span>gekoppelt {datum(g.erstellt)} · zuletzt {datum(g.zuletzt)} · {g.auftraege ?? 0} Aufträge</span>
                <span className="flex-1" />
                <button className="text-muted hover:text-err" onClick={() => socket.send({ type: 'netz3dGeraetEntfernen', id: g.id })}>Entkoppeln</button>
              </div>
            ))}
            {a.auftraege.filter((x) => x.status === 'wartet' || x.status === 'laeuft').map((x) => (
              <div key={x.id} className="klein">⏳ Auftrag von {x.geraet}: {x.status === 'wartet' ? 'wartet' : `${Math.round(x.anteil * 100)} % – ${x.text}`}</div>
            ))}
          </>
        )}
      </div>

      {/* ---------- Andere PCs nutzen ---------- */}
      <div className="space-y-2">
        <div className="font-medium">🔗 3D-Rechner nutzen</div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="feld !py-1 w-56" placeholder="IP, z. B. 192.168.1.20" value={adresse} onChange={(x) => setAdresse(x.target.value)} />
          <input className="feld !py-1 w-28 font-mono" placeholder="PIN" inputMode="numeric" maxLength={7} value={pin} onChange={(x) => setPin(x.target.value)} />
          <button className="btn" disabled={koppeln.laeuft || !adresse.trim() || pin.replace(/\s/g, '').length !== 6}
            onClick={() => { setKoppeln({ laeuft: true, text: 'Verbinde …' }); socket.send({ type: 'netz3dKoppeln', adresse, pin }); }}>Koppeln</button>
        </div>
        {koppeln.text && <div className={`klein ${koppeln.fehler ? 'text-err' : ''}`}>{koppeln.text}</div>}
        {s.gegenstellen.length === 0 && <div className="klein">Am anderen PC „Als 3D-Rechner anbieten“ einschalten, dort „Gerät koppeln“ drücken und hier IP + PIN eingeben.</div>}
        {s.gegenstellen.map((g) => (
          <div key={g.id} className="flex items-center gap-2 klein">
            <span>{g.info?.erreichbar ? (g.info.bereit ? '🟢' : '🟡') : '⚪'}</span>
            <span className="text-fg">{g.name}</span>
            <span className="font-mono">{g.adresse}:{g.port}</span>
            <span className="min-w-0 truncate">
              {g.info?.erreichbar
                ? `${g.info.bereit ? 'bereit' : 'TRELLIS.2 dort nicht eingerichtet'}${g.info.gpu ? ` · ${g.info.gpu}` : ''}${g.info.warteschlange ? ` · ${g.info.warteschlange} in Arbeit` : ''}`
                : g.info?.fehler ?? 'unbekannt'}
            </span>
            <span className="flex-1" />
            <button className="text-muted hover:text-err" onClick={() => socket.send({ type: 'netz3dGegenstelleEntfernen', id: g.id })}>Entkoppeln</button>
          </div>
        ))}
        {s.gegenstellen.length > 0 && (
          <>
            <button className="text-muted hover:text-fg klein" onClick={() => socket.send({ type: 'netz3dPruefen' })}>Erreichbarkeit prüfen</button>
            <div className="space-y-1">
              {MODI.map((m) => (
                <label key={m.id} className="flex items-center gap-2 klein">
                  <input type="radio" name="netz3dModus" checked={e.modus === m.id} onChange={() => setzen({ modus: m.id })} /> {m.text}
                </label>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
