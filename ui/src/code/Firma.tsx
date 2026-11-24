// AIRIS-Firma: Team-Ansicht im Code-Fenster – Rollen, Arbeitspakete als Spalten (offen → läuft → Prüfung → fertig / braucht dich),
// Live-Protokoll, Stopp und Antworten auf Rückfragen. Gestartet wird per Chat/Code („bau mir das ganze …“) oder hier.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import { EditorLive } from './EditorLive';
import type { Firma, ServerMsg } from '../../../agent-host/src/protocol';
import type { Paket, PaketStatus } from '../../../agent-host/src/firmaLogik';

const uhr = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const dauer = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const gleich = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
const PHASE: Record<Firma['phase'], string> = {
  planung: '🧭 Projektleiter plant', arbeit: '🛠 Team arbeitet', endabnahme: '🔍 Endabnahme', bericht: '📝 Bericht', wartet: '❓ wartet auf dich', fertig: '🏁 Fertig', gestoppt: '⏹ Gestoppt', fehler: '⚠️ Fehler',
};
const SPALTEN: { status: PaketStatus; titel: string }[] = [
  { status: 'offen', titel: 'Offen' }, { status: 'laeuft', titel: 'In Arbeit' }, { status: 'pruefung', titel: 'Prüfung' }, { status: 'fertig', titel: 'Fertig' }, { status: 'braucht_dich', titel: 'Braucht dich' },
];

function PaketKarte({ k, firma }: { k: Paket; firma: Firma }) {
  const [antwort, setAntwort] = useState('');
  return (
    <div className={`rounded-lg border p-2 text-xs space-y-1 ${k.status === 'braucht_dich' ? 'border-warn bg-warn/10' : k.status === 'laeuft' ? 'border-accent' : 'border-line'}`}>
      <div className="font-medium text-fg">{k.id} · {k.titel}</div>
      <div className="text-muted">{k.rolle} · {k.art}{k.versuche ? ` · Versuch ${k.versuche}` : ''}{k.gross ? ' · großes Modell' : ''}</div>
      {k.befunde.length > 0 && k.status !== 'fertig' && <div className="text-warn">{k.befunde.slice(0, 2).join(' · ')}</div>}
      {k.status === 'braucht_dich' && (
        <div className="space-y-1">
          <div>{k.frage}</div>
          <div className="flex gap-1">
            <input className="feld !py-1 flex-1" value={antwort} placeholder="Deine Antwort …" onChange={(e) => setAntwort(e.target.value)} />
            <button className="btn-primary !py-1" disabled={!antwort.trim()} onClick={() => { socket.send({ type: 'firmaAntwort', id: firma.id, paket: k.id, antwort }); setAntwort(''); }}>Senden</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function FirmaLeiste({ projekt }: { projekt: string | null }) {
  const [liste, setListe] = useState<Firma[]>([]);
  const [offen, setOffen] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    socket.send({ type: 'firmaListe' });
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    const weg = socket.on((m: ServerMsg) => { if (m.type === 'firmen') setListe(m.liste); });
    return () => { clearInterval(t); weg(); };
  }, []);
  // Das Team dieses Projekts – oder (z. B. per Chat in einem neuen Ordner gestartet) das gerade arbeitende/wartende Team
  const f = (projekt ? liste.find((x) => gleich(x.projekt, projekt)) : undefined) ?? liste.find((x) => x.laeuft || x.phase === 'wartet');
  if (!f) return null;
  const p = f.plan;
  const fertig = p?.pakete.filter((k) => k.status === 'fertig').length ?? 0;
  const gesamt = p?.pakete.length ?? 0;
  return (
    <div className="space-y-2">
      <div className={`karte !py-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-1 ${f.laeuft ? '!border-accent/50' : f.phase === 'wartet' ? '!border-warn' : ''}`}>
        <span className="flex items-center gap-1.5 font-semibold text-accent">{f.laeuft && <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />}🏢 KI-Team</span>
        <span>{PHASE[f.phase]}</span>
        {gesamt > 0 && <span className="text-muted">{fertig}/{gesamt} Pakete</span>}
        <span className="text-muted">{f.laeuft ? `seit ${dauer(Date.now() - f.start)} · bis ${uhr(f.bis)} Uhr` : f.beendet ? `beendet ${uhr(f.beendet)} Uhr` : ''}</span>
        <span className="text-muted truncate max-w-[35%]" title={f.ziel}>„{f.ziel}“</span>
        <span className="flex-1" />
        <button className="underline" onClick={() => setOffen((o) => !o)}>{offen ? 'Team zu' : 'Team ansehen'}</button>
        {f.laeuft ? <button className="btn !py-0.5 !px-2" onClick={() => socket.send({ type: 'firmaStopp', id: f.id })}>Stoppen</button>
          : <button className="hover:text-accent" onClick={() => socket.send({ type: 'firmaEntfernen', id: f.id })}>Ausblenden</button>}
      </div>
      {gesamt > 0 && <div className="h-1.5 rounded-full bg-line overflow-hidden"><div className="h-full bg-accent rounded-full transition-all" style={{ width: `${(fertig / gesamt) * 100}%` }} /></div>}
      {/\b(unity|godot|roblox|unreal)\b/i.test(f.ziel) && (
        <EditorLive titel={`${(/\b(unity|godot|roblox|unreal)\b/i.exec(f.ziel)?.[1] ?? 'Editor').replace(/^./, (c) => c.toUpperCase())} live`} start={f.laeuft} />
      )}
      {offen && (
        <div className="karte space-y-3 text-sm">
          {p && <div className="flex flex-wrap gap-1.5">{p.rollen.map((r) => <span key={r.name} className="rounded-full border border-line px-2 py-0.5 text-xs" title={r.aufgabe}>{r.name}</span>)}</div>}
          {p && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              {SPALTEN.map((s) => (
                <div key={s.status} className="space-y-1.5">
                  <div className="text-xs uppercase tracking-wide text-muted">{s.titel} ({p.pakete.filter((k) => k.status === s.status).length})</div>
                  {p.pakete.filter((k) => k.status === s.status).map((k) => <PaketKarte key={k.id} k={k} firma={f} />)}
                </div>
              ))}
            </div>
          )}
          {f.bericht && <div className="text-xs">📝 Abschlussbericht: <span className="text-fg">{f.bericht}</span></div>}
          {f.fehler && <div className="text-xs text-warn">{f.fehler}</div>}
          <div className="max-h-48 overflow-y-auto text-xs space-y-0.5">
            {[...f.protokoll].reverse().slice(0, 80).map((e, i) => <div key={i}><span className="text-muted">{uhr(e.zeit)}</span> {e.text}</div>)}
          </div>
        </div>
      )}
    </div>
  );
}
