// Ergebnis-Karten im Chat: Video (läuft/fertig), Anime-Projekt (Drehbuch, Produktion live), Unteragent, Bestätigung langer Aufträge.
import { useEffect, useState } from 'react';
import type { AnimeProjekt, ChatKarte, ServerMsg } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { useSprachBestaetigung } from '../lib/sprachsteuerung';
import { dateiUrl } from '../shell/app';
import { Modell3D } from '../ui/Modell3D';

function VideoKarte({ k }: { k: Extract<ChatKarte, { art: 'video' }> }) {
  return (
    <div className="rounded-2xl border border-line overflow-hidden bg-panel max-w-xl">
      {k.datei ? <video src={dateiUrl(k.datei)} controls className="w-full max-h-96 bg-black" />
        : k.fehler ? <div className="p-3 text-sm text-warn">⚠ {k.fehler}</div>
        : <div className="aspect-video bg-bg anim-streifen flex items-center justify-center text-sm text-accent"><span className="w-2 h-2 rounded-full bg-accent animate-pulse mr-2" />Video entsteht …</div>}
      <div className="px-3 py-2 flex items-center gap-2 text-xs text-muted">
        <span className="truncate flex-1">🎬 {k.titel}</span>
        {k.datei && <button className="chip" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: k.datei! })}>Im Ordner zeigen</button>}
      </div>
    </div>
  );
}

function AnimeKarte({ projektId }: { projektId: string }) {
  const [p, setP] = useState<AnimeProjekt | null>(null);
  useEffect(() => {
    const off = socket.on((m: ServerMsg) => {
      if (m.type === 'animeProjekt' && m.projekt.id === projektId) setP(m.projekt);
      if (m.type === 'animeListe') { const x = m.projekte.find((y) => y.id === projektId); if (x) setP(x); }
    });
    socket.send({ type: 'animeListe' });
    return off;
  }, [projektId]);
  if (!p) return <div className="rounded-2xl border border-line p-3 text-sm text-muted">🌸 Anime-Projekt wird geladen …</div>;
  const d = p.drehbuch;
  const fertigeEinst = p.einstellungen.filter((e) => e.clip).length;
  const laeuft = p.laeuft || ['drehbuch', 'figuren', 'stimmen', 'bilder', 'videos', 'musik', 'schnitt'].includes(p.phase);
  return (
    <div className="rounded-2xl border border-line bg-panel p-3 max-w-2xl space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-lg">🌸</span>
        <div className="flex-1 min-w-0">
          <div className="font-medium truncate">{d?.titel ?? p.thema}</div>
          <div className="klein truncate">{d?.logline ?? `${Math.round(p.sekunden / 60)} min · ${p.stil}`}</div>
        </div>
        {laeuft && <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />}
      </div>
      {d && <div className="klein">{d.figuren.map((f) => f.name).join(' · ')} · {d.szenen.length} Szenen · {p.einstellungen.length} Einstellungen</div>}
      {p.text && <div className="text-sm">{p.text}</div>}
      {p.einstellungen.length > 0 && fertigeEinst > 0 && (
        <div className="grid grid-cols-6 gap-1">
          {p.einstellungen.slice(0, 24).map((e, i) => <div key={i} className={`aspect-video rounded ${e.clip ? 'bg-accent/40' : e.bild ? 'bg-accent/15' : 'bg-bg'}`} title={`Einstellung ${i + 1}`}>
            {e.bild && <img src={dateiUrl(e.bild)} alt="" className="w-full h-full object-cover rounded" />}
          </div>)}
        </div>
      )}
      {p.film && <video src={dateiUrl(p.film)} controls className="w-full rounded-xl bg-black" />}
      {p.fehler && <div className="text-sm text-warn">⚠ {p.fehler}</div>}
      <div className="flex gap-2 flex-wrap">
        {d && !laeuft && !p.film && <button className="btn-primary" onClick={() => socket.send({ type: 'animeProduzieren', id: p.id })}>{fertigeEinst ? 'Weiter produzieren' : 'Produzieren (Nachtauftrag)'}</button>}
        {laeuft && <button className="btn" onClick={() => socket.send({ type: 'animeStoppen', id: p.id })}>Stoppen</button>}
        {d && !laeuft && <span className="klein self-center">Änderungen am Drehbuch einfach im Chat beschreiben.</span>}
      </div>
    </div>
  );
}

function UnteragentKarte({ k }: { k: Extract<ChatKarte, { art: 'unteragent' }> }) {
  return (
    <details className="rounded-xl border border-line bg-panel/60 px-3 py-2 text-sm max-w-2xl group" open={k.laeuft}>
      <summary className="cursor-pointer list-none flex items-center gap-2">
        <span className="group-open:rotate-90 transition-transform text-muted">›</span>🧩 <span className="font-medium">Unteragent: {k.rolle}</span>
        {k.laeuft ? <span className="text-accent text-xs flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />läuft …</span> : <span className="text-ok text-xs">fertig</span>}
      </summary>
      <div className="mt-1.5 pl-5 space-y-1">
        <div className="klein">Aufgabe: {k.aufgabe}</div>
        {k.schritte?.map((s, i) => <div key={i} className="klein">· {s}</div>)}
        {k.ergebnis && <div className="whitespace-pre-wrap text-[13px] border-l border-line pl-2 max-h-60 overflow-y-auto">{k.ergebnis}</div>}
      </div>
    </details>
  );
}

function BestaetigenKarte({ k, chatId }: { k: Extract<ChatKarte, { art: 'bestaetigen' }>; chatId: string }) {
  const ja = () => {
    socket.send(k.aktion);
    // Video-Karten ersetzt das Backend selbst (gleiche Id); sonst als erledigt markieren
    if (k.aktion.type !== 'videoSerie') socket.send({ type: 'chatKarteSetzen', chatId, karte: { ...k, erledigt: true } });
  };
  // „Ja, bestätigen“ per Sprache klickt die zuletzt geöffnete Karte
  useSprachBestaetigung(!k.erledigt, ja);
  return (
    <div className="rounded-2xl border border-accent/40 bg-accent/5 p-3 max-w-xl space-y-2">
      <div className="font-medium">{k.titel}</div>
      <div className="text-sm text-muted">{k.text}</div>
      {k.erledigt ? <div className={`text-sm whitespace-pre-wrap ${k.ergebnis?.startsWith('⚠') ? 'text-warn' : 'text-ok'}`}>{k.ergebnis ?? (k.knopf ? '✓ Gestartet' : '')}</div> : (
        <div className="flex gap-2">
          <button className="btn-primary" onClick={ja}>{k.knopf}</button>
          <button className="btn" onClick={() => socket.send({ type: 'chatKarteSetzen', chatId, karte: { ...k, erledigt: true, titel: `${k.titel} – abgelehnt`, knopf: '' } })}>Nein</button>
        </div>
      )}
    </div>
  );
}

/** TRELLIS.2: Fortschritt, danach das Modell drehbar (three.js). */
function Modell3DKarte({ k }: { k: Extract<ChatKarte, { art: 'modell3d' }> }) {
  return (
    <div className="rounded-2xl border border-line bg-panel max-w-xl overflow-hidden">
      <div className="px-3 py-2.5 flex items-center gap-3">
        {k.bild ? <img src={dateiUrl(k.bild)} alt="" className="h-10 w-10 object-contain rounded-md border border-line bg-bg" /> : <span className="text-2xl leading-none">🧊</span>}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium truncate">3D-Modell: {k.titel}</div>
          <div className={`klein truncate ${k.fehler ? '!text-err' : ''}`}>{k.fehler ?? k.text ?? (k.datei ? k.datei : 'läuft …')}</div>
        </div>
        {k.laeuft && <span className="klein tabular-nums">{Math.round((k.anteil ?? 0) * 100)} %</span>}
        {k.datei && <>
          <button className="chip" onClick={() => socket.send({ type: 'dateiOeffnen', pfad: k.datei! })}>Öffnen</button>
          <button className="chip" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: k.datei! })}>Im Ordner zeigen</button>
        </>}
      </div>
      {k.laeuft && <div className="h-1 bg-bg"><div className="h-full bg-accent anim-streifen transition-[width] duration-500" style={{ width: `${Math.max(3, (k.anteil ?? 0) * 100)}%` }} /></div>}
      {k.datei && <Modell3D url={dateiUrl(k.datei)} endung="glb" hoehe={320} />}
    </div>
  );
}

function DateiKarte({ k }: { k: Extract<ChatKarte, { art: 'datei' }> }) {
  const endung = k.datei.split('.').pop()?.toLowerCase() ?? '';
  const symbol = ({ docx: '📝', pdf: '📕', xlsx: '📊', csv: '📊', pptx: '📽️', html: '🌐', md: '📄', txt: '📄' } as Record<string, string>)[endung] ?? '📄';
  return (
    <div className="rounded-2xl border border-line bg-panel max-w-xl px-3 py-2.5 flex items-center gap-3">
      <span className="text-2xl leading-none">{symbol}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium truncate">{k.titel}</div>
        <div className="klein truncate" title={k.datei}>{k.datei}</div>
      </div>
      <button className="chip" onClick={() => socket.send({ type: 'dateiOeffnen', pfad: k.datei })}>Öffnen</button>
      <button className="chip" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: k.datei })}>Im Ordner zeigen</button>
    </div>
  );
}

export function Karten({ liste, chatId }: { liste?: ChatKarte[]; chatId: string }) {
  if (!liste?.length) return null;
  return (
    <div className="my-2 space-y-2">
      {liste.map((k) => k.art === 'video' ? <VideoKarte key={k.id} k={k} />
        : k.art === 'anime' ? <AnimeKarte key={k.id} projektId={k.projektId} />
        : k.art === 'unteragent' ? <UnteragentKarte key={k.id} k={k} />
        : k.art === 'bestaetigen' ? <BestaetigenKarte key={k.id} k={k} chatId={chatId} />
        : k.art === 'modell3d' ? <Modell3DKarte key={k.id} k={k} />
        : <DateiKarte key={k.id} k={k} />)}
    </div>
  );
}
