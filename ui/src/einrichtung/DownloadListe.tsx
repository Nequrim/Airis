// Alle Downloads und Installationen an einem Ort: Systemprogramme, Sprachmodelle, Bild/Video, Werkzeuge.
// Jede Zeile: Größe, Status, Fortschritt, Laden/Fortsetzen/Abbrechen. Wird im Einrichtungs-Assistenten und in den Einstellungen benutzt.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { ClientMsg, EinrichtungPunkt, EinrichtungStand, ServerMsg } from '../../../agent-host/src/protocol';
import { IDownload, IHaken } from '../ui/icons';

export function useEinrichtung() {
  const [stand, setStand] = useState<EinrichtungStand | null>(null);
  useEffect(() => {
    const off = socket.on((m: ServerMsg) => { if (m.type === 'einrichtung') setStand(m.stand); });
    const offConn = socket.onConn((ok) => { if (ok) socket.send({ type: 'einrichtung' }); });
    socket.send({ type: 'einrichtung' });
    return () => { off(); offConn(); };
  }, []);
  return stand;
}

const GRUPPEN: { id: EinrichtungPunkt['gruppe']; titel: string }[] = [
  { id: 'system', titel: 'Treiber & Programme' },
  { id: 'modell', titel: 'KI-Modelle' },
  { id: 'werkzeug', titel: 'Werkzeuge' },
];

const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;

/** Abbrechen je Art (Ollama-Pull, Modellpaket, Bild-KI, Werkzeug, Training). */
function abbrechen(id: string): ClientMsg | null {
  if (id.startsWith('llm:')) return { type: 'pullAbbrechen', tag: id.slice(4) };
  if (id.startsWith('paket:')) return { type: 'modellPaketAbbrechen', id: id.slice(6) as 'ltx' };
  if (id === 'bild' || id === 'video') return { type: 'bildAbbrechen' };
  if (id.startsWith('werkzeug:')) return { type: 'werkzeugAbbrechen', werkzeug: id.slice(9) as 'ffmpeg' };
  if (id === 'training') return { type: 'trainingAbbrechen' };
  return null;
}

export function DownloadZeile({ p, auswahl, onAuswahl }: { p: EinrichtungPunkt; auswahl?: boolean; onAuswahl?: (an: boolean) => void }) {
  const ab = abbrechen(p.id);
  const fortschritt = p.gesamt ? Math.min(100, ((p.geladen ?? 0) / p.gesamt) * 100) : 0;
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex items-center gap-2">
        {onAuswahl && p.status !== 'ok' && p.status !== 'manuell' && (
          <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={!!auswahl} onChange={(e) => onAuswahl(e.target.checked)} disabled={p.status === 'laeuft'} />
        )}
        <div className="flex-1 min-w-0">
          <div className="font-medium flex items-center gap-1.5">{p.name}{p.empfohlen && p.status !== 'ok' && <span className="pille !border-accent/50 text-accent">empfohlen</span>}</div>
          <div className="klein">{p.zweck}{p.gb ? ` · ${p.gb} GB` : ''}</div>
        </div>
        {p.status === 'ok' ? <span className="text-ok flex items-center gap-1 text-xs"><IHaken />{p.text ?? 'bereit'}</span>
          : p.status === 'manuell' ? (p.link ? <a className="btn" href={p.link} target="_blank" rel="noreferrer">Öffnen</a> : <span className="klein">{p.id.startsWith('paket:') ? 'nicht möglich' : 'manuell'}</span>)
          : p.status === 'laeuft' ? (ab ? <button className="btn" onClick={() => socket.send(ab)}>Abbrechen</button> : <span className="klein">läuft …</span>)
          : <button className="btn" onClick={() => socket.send({ type: 'einrichtungSchritt', schritt: p.id })}><IDownload />{(p.geladen ?? 0) > 0 ? 'Fortsetzen' : p.gruppe === 'system' ? 'Einrichten' : 'Laden'}</button>}
      </div>
      {p.status === 'laeuft' && (
        <div className="mt-2">
          <div className="h-1.5 bg-bg rounded overflow-hidden"><div className="h-full bg-accent transition-[width] duration-500 anim-streifen" style={{ width: `${Math.max(3, fortschritt)}%` }} /></div>
          <div className="klein mt-1 truncate">{p.gesamt ? `${gb(p.geladen ?? 0)} / ${gb(p.gesamt)}` : ''}{p.text ? `${p.gesamt ? ' · ' : ''}${p.text}` : ''}</div>
        </div>
      )}
      {(p.status === 'fehler' || (p.status === 'manuell' && p.text)) && <div className={`text-xs mt-1 ${p.status === 'fehler' ? 'text-err' : 'text-warn'}`}>{p.text}</div>}
    </div>
  );
}

/** Komplette Liste, gruppiert; optional mit Auswahl-Häkchen (Assistent). */
export function DownloadListe({ stand, auswahl, setAuswahl }: { stand: EinrichtungStand; auswahl?: Set<string>; setAuswahl?: (s: Set<string>) => void }) {
  return (
    <div className="space-y-4">
      {GRUPPEN.map((g) => {
        const punkte = stand.punkte.filter((p) => p.gruppe === g.id);
        if (!punkte.length) return null;
        return (
          <div key={g.id}>
            <div className="text-xs uppercase tracking-wide text-muted mb-1.5">{g.titel}</div>
            <div className="space-y-2">
              {punkte.map((p) => <DownloadZeile key={p.id} p={p} auswahl={auswahl?.has(p.id)}
                onAuswahl={setAuswahl ? (an) => { const n = new Set(auswahl); if (an) n.add(p.id); else n.delete(p.id); setAuswahl(n); } : undefined} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Einstellungen → Modelle & Downloads */
export function DownloadsBereich() {
  const stand = useEinrichtung();
  if (!stand) return <div className="klein">Wird geprüft …</div>;
  const fehlend = stand.punkte.filter((p) => p.empfohlen && p.status === 'fehlt');
  const summe = fehlend.reduce((s, p) => s + (p.gb ?? 0), 0);
  return (
    <div className="space-y-3 text-sm">
      <p className="klein">Alles, was AIRIS braucht, lädt und installiert die App selbst. Downloads lassen sich abbrechen und später fortsetzen; hängt eine Verbindung, versucht AIRIS es automatisch erneut.</p>
      <div className="flex gap-2 flex-wrap">
        {fehlend.length > 0 && <button className="btn-primary" onClick={() => socket.send({ type: 'einrichtungSchritt', schritt: 'alles', optionen: { ids: fehlend.map((p) => p.id) } })}><IDownload />Alles Empfohlene laden ({summe.toFixed(0)} GB)</button>}
        <button className="btn" onClick={() => socket.send({ type: 'einrichtungSchritt', schritt: 'pruefen' })}>Neu prüfen</button>
      </div>
      <DownloadListe stand={stand} />
    </div>
  );
}
