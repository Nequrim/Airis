// Chat-Modus: Gespräch mit dem lokalen Modell – mit Werkzeugen (Bild, Web, Dateien, Gedächtnis), Verläufe in ~/.airis/chats.
import { useEffect, useRef, useState } from 'react';
import type { ChatKarte, ChatNachricht, ChatWerkzeug } from '../../../agent-host/src/protocol';
import { Karten } from './Karten';
import { vorlesen, stoppen as vorlesenStoppen, abonniere, autoVorlesen, setzeAutoVorlesen, vorwaermen, type VorleseStand } from '../lib/vorlesen';
import { socket } from '../lib/socket';
import { Composer } from '../components/Composer';
import { AntwortText } from '../code/Md';
import { PeitschenFlaeche, useSlave } from '../code/SlaveMode';
import { useApp, dateiUrl } from '../shell/app';
import { Maskottchen } from '../ui/Maskottchen';
import { LiveBild } from '../components/LiveBild';
import { useSprachbefehl } from '../lib/sprachsteuerung';
import { LiveModell } from '../components/LiveModell';
import { StartHinweis } from '../shell/StartHinweis';
import { IHaken, IKopieren, INochmal, ILautsprecher } from '../ui/icons';
import { useUi } from '../lib/ui';

/** Erfundene Markdown-Bilder mit fremden URLs nie laden (Datenschutz). */
const ohneFremdbilder = (t: string) => t.replace(/!\[[^\]]*\]\((?:https?:)?\/\/[^)]*\)/g, '');

interface Laufend { text: string; denken: string; werkzeuge: ChatWerkzeug[]; bilder: string[]; karten: ChatKarte[] }
const karteRein = (liste: ChatKarte[] = [], k: ChatKarte) => { const i = liste.findIndex((x) => x.id === k.id); return i >= 0 ? liste.map((x, j) => (j === i ? k : x)) : [...liste, k]; };

const WERKZEUG_NAME: Record<string, string> = {
  pc_steuern: '🖥️ PC', modell_3d: '🧊 3D', dauerlauf_starten: '🌙 Dauerlauf', dokument_erstellen: '📄 Dokument', skill_laden: '📘 Skill',
  bild_erzeugen: '🎨 Bild', web_suche: '🔎 Websuche', webseite_lesen: '🌐 Webseite', datei_lesen: '📄 Datei',
  ordner_auflisten: '📁 Ordner', merken: '🧠 Gemerkt', vergessen: '🧠 Vergessen',
  video_erzeugen: '🎬 Video', video_bearbeiten: '✂️ Schnitt', video_info: '🎬 Video-Info', transkribieren: '📝 Untertitel',
  anime_erstellen: '🌸 Anime', anime_stand: '🌸 Anime', anime_stoppen: '🌸 Anime', figur_trainieren: '🧪 Training', unteragent: '🧩 Unteragent',
};

function Werkzeuge({ liste }: { liste?: ChatWerkzeug[] }) {
  if (!liste?.length) return null;
  return (
    <div className="my-1.5 flex flex-wrap gap-1.5">
      {liste.map((w, i) => (
        <span key={i} title={w.info} className={'inline-flex items-center gap-1.5 text-[12px] px-2 py-0.5 rounded-full border border-line ' + (w.ok === false ? 'text-warn' : 'text-muted')}>
          {w.laeuft && <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />}
          {WERKZEUG_NAME[w.name] ?? w.name}
          {!w.laeuft && w.info && w.name !== 'merken' && <span className="max-w-[240px] truncate opacity-70">{w.info.replace(/^[^:]+: /, '')}</span>}
        </span>
      ))}
    </div>
  );
}

/** Bilder im Chat – mit „✏️ Bearbeiten“: hängt das Bild wieder an, dann einfach schreiben, was sich ändern soll (wie bei Gemini). */
function Bilder({ liste }: { liste?: string[] }) {
  const app = useApp();
  if (!liste?.length) return null;
  return <div className="my-2 flex gap-2 flex-wrap">{liste.map((b) => (
    <div key={b} className="relative group">
      <img src={dateiUrl(b)} alt="" className="max-h-80 rounded-2xl border border-line" />
      <button className="chip absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity !bg-panel/90" title="Dieses Bild bearbeiten – schreib danach, was sich ändern soll"
        onClick={() => app.schickeAn('chat', { bild: b, text: 'Ändere dieses Bild: ' })}>✏️ Bearbeiten</button>
    </div>
  ))}</div>;
}

function Gedanken({ text, offen }: { text: string; offen?: boolean }) {
  return (
    <details className="my-1 text-muted text-sm group" open={offen}>
      <summary className="cursor-pointer select-none italic list-none flex items-center gap-1.5"><span className="group-open:rotate-90 transition-transform">›</span>✻ Gedanken</summary>
      <div className="whitespace-pre-wrap pl-4 mt-1 border-l border-line max-h-72 overflow-y-auto">{text}</div>
    </details>
  );
}

function useVorleseStand() {
  const [st, setSt] = useState<VorleseStand>({ id: null, status: '' });
  useEffect(() => abonniere(setSt), []);
  return st;
}

/** Antwort mit der lokalen Stimm-KI vorlesen (Qwen3-TTS, offline; Notfall: Sprachausgabe des Systems). */
function Vorlesen({ id, text }: { id: string; text: string }) {
  const st = useVorleseStand();
  const an = st.id === id;
  return (
    <button className={`chip !px-1.5 ${an ? '!text-accent' : ''}`} title={an ? `Vorlesen stoppen${st.status ? ` (${st.status})` : ''}` : 'Vorlesen'} onMouseEnter={vorwaermen} onClick={() => (an ? vorlesenStoppen() : vorlesen(id, text))}>
      <ILautsprecher groesse={14} />{an && st.status && st.status !== 'fertig' ? <span className="text-[11px]">{st.status}</span> : null}
    </button>
  );
}

function Kopieren({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="chip !px-1.5" title="Kopieren" onClick={() => { void navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200); }}>
      {ok ? <IHaken groesse={14} /> : <IKopieren groesse={14} />}
    </button>
  );
}

function AutoVorlesen() {
  const [an, setAn] = useState(autoVorlesen);
  return <button className={`chip !py-0.5 ${an ? '!text-accent' : ''}`} title="Antworten automatisch vorlesen" onClick={() => { setzeAutoVorlesen(!an); setAn(!an); if (an) vorlesenStoppen(); else vorwaermen(); }}><ILautsprecher groesse={13} />{an ? 'Vorlesen an' : 'Vorlesen aus'}</button>;
}

export function ChatTab() {
  const app = useApp();
  const ui = useUi();
  const slave = useSlave();
  const id = app.chatAktiv;
  const [verlaeufe, setVerlaeufe] = useState<Record<string, ChatNachricht[]>>({});
  const [laufend, setLaufend] = useState<Record<string, Laufend>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const nachrichten = verlaeufe[id] ?? [];
  const live = laufend[id];
  const busy = !!live;

  useEffect(() => socket.on((m) => {
    if (m.type === 'chatVerlauf') setVerlaeufe((v) => ({ ...v, [m.id]: m.nachrichten }));
    if (m.type === 'chatDelta' && autoVorlesen()) vorwaermen();
    if (m.type === 'chatDelta') setLaufend((l) => {
      const alt = l[m.id] ?? { text: '', denken: '', werkzeuge: [], bilder: [], karten: [] };
      let werkzeuge = alt.werkzeuge;
      if (m.werkzeug) {
        const offen = werkzeuge.findIndex((w) => w.laeuft && w.name === m.werkzeug!.name);
        werkzeuge = offen >= 0 && !m.werkzeug.laeuft ? werkzeuge.map((w, i) => (i === offen ? m.werkzeug! : w)) : [...werkzeuge, m.werkzeug];
      }
      return { ...l, [m.id]: { text: (m.textNeu ? '' : alt.text) + (m.text ?? ''), denken: alt.denken + (m.denken ?? ''), werkzeuge, bilder: m.bild ? [...alt.bilder, m.bild] : alt.bilder, karten: m.karte ? karteRein(alt.karten, m.karte) : alt.karten } };
    });
    // Karte in einer fertigen Nachricht aktualisieren (z. B. Video im Hintergrund fertig)
    if (m.type === 'chatKarte') setVerlaeufe((v) => {
      const liste = v[m.id]; if (!liste) return v;
      const i = liste.map((n) => n.karten?.some((k) => k.id === m.karte.id)).lastIndexOf(true);
      if (i < 0) return v;
      return { ...v, [m.id]: liste.map((n, j) => (j === i ? { ...n, karten: karteRein(n.karten, m.karte) } : n)) };
    });
    if (m.type === 'chatEnde') {
      setLaufend((l) => { const n = { ...l }; delete n[m.id]; return n; });
      if (m.nachricht && (m.nachricht.text || m.nachricht.denken || m.nachricht.fehler || m.nachricht.karten)) {
        setVerlaeufe((v) => ({ ...v, [m.id]: [...(v[m.id] ?? []), m.nachricht!] }));
        if (autoVorlesen() && m.nachricht.text && !m.fehler) vorlesen(`${m.id}:auto:${Date.now()}`, m.nachricht.text);
      }
      else if (m.fehler) ui.toast(m.fehler, true);
    }
  }), [ui]);

  // Gespeicherten Chat laden, wenn er gewählt wird
  useEffect(() => {
    if (!verlaeufe[id] && app.chats.some((c) => c.id === id)) socket.send({ type: 'chatLaden', id });
  }, [id, app.chats]); // eslint-disable-line react-hooks/exhaustive-deps

  const meldeTps = app.meldeTps;
  const letzte = nachrichten[nachrichten.length - 1];
  useEffect(() => { if (letzte?.tps) meldeTps(letzte.tps); }, [letzte?.tps, meldeTps]);

  useEffect(() => {
    const t = setInterval(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, 120);
    return () => clearInterval(t);
  }, []);

  const senden = (text: string, bilder: string[] = [], neuErzeugen = false) => {
    stick.current = true;
    if (!neuErzeugen) setVerlaeufe((v) => ({ ...v, [id]: [...(v[id] ?? []), { rolle: 'user', text, bilder: bilder.length ? bilder : undefined }] }));
    else setVerlaeufe((v) => { const l = [...(v[id] ?? [])]; while (l.length && l[l.length - 1].rolle === 'assistant') l.pop(); return { ...v, [id]: l }; });
    setLaufend((l) => ({ ...l, [id]: { text: '', denken: '', werkzeuge: [], bilder: [], karten: [] } }));
    socket.send({ type: 'chatSenden', id, text, modell: app.modell('chat'), aufwand: app.aufwand('chat'), bilder, neuErzeugen });
  };
  // „Hey AIRIS …“: gesprochene Befehle laufen wie getippte Nachrichten, die Antwort wird vorgelesen
  useSprachbefehl(id, (text) => senden(text));

  const modell = app.modell('chat');
  const info = app.models.find((m) => m.name === modell);

  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 min-h-0">
        <PeitschenFlaeche>
          <div ref={scroller} className="h-full overflow-y-auto" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
            <div className="max-w-3xl mx-auto px-5 py-6">
              {!nachrichten.length && !busy && (
                <div className="mt-[18vh] flex flex-col items-center text-center">
                  <Maskottchen groesse={56} />
                  <div className="text-2xl mt-5 mb-1.5 font-medium tracking-tight">Worüber wollen wir reden?</div>
                  {modell && <div className="text-sm text-muted">Lokal{modell === 'auto' ? '' : ` mit ${modell.replace(/^lc-|:latest$/g, '')}`}{' · malt Bilder, macht Videos und Animes, schneidet, sucht im Web, liest vor und merkt sich Dinge'}{info?.sieht ? ' · versteht Bilder' : ''}.</div>}
                  <StartHinweis />
                  {slave.an && <div className="text-sm mt-3 text-err">Slave Mode: Drück P und schwing die Maus schnell.</div>}
                </div>
              )}
              {nachrichten.map((n, i) => n.rolle === 'user' ? (
                <div key={i} className="my-4 flex flex-col items-end gap-1.5 anim-hoch">
                  {n.bilder?.length ? <div className="flex gap-1.5 flex-wrap justify-end">{n.bilder.map((b) => <img key={b} src={dateiUrl(b)} alt="" className="h-28 rounded-xl border border-line" />)}</div> : null}
                  {n.text && <div className="max-w-[85%] bg-user rounded-2xl px-4 py-2.5 whitespace-pre-wrap">{n.text}</div>}
                </div>
              ) : (
                <div key={i} className="my-2 group">
                  {n.denken && <Gedanken text={n.denken} />}
                  <Werkzeuge liste={n.werkzeuge} />
                  <Bilder liste={n.bilder} />
                  <Karten liste={n.karten} chatId={id} />
                  {n.text && <AntwortText id={`chat:${id}:${i}`} text={ohneFremdbilder(n.text)} />}
                  {n.fehler && <div className="my-2 text-sm text-warn">⚠ {n.fehler}</div>}
                  <div className="flex items-center gap-1 text-[11.5px] text-muted opacity-60 group-hover:opacity-100 transition-opacity">
                    {n.text && <Kopieren text={n.text} />}
                    {n.text && <Vorlesen id={`${id}:${i}`} text={n.text} />}
                    {i === nachrichten.length - 1 && !busy && <button className="chip !px-1.5" title="Neu erzeugen" onClick={() => senden('', [], true)}><INochmal groesse={14} /></button>}
                    <span className="font-mono ml-1">{n.modell?.replace(/:latest$/, '')}{n.sekunden ? ` · ${n.sekunden} s` : ''}{n.tps ? ` · ≈${n.tps} tok/s` : ''}</span>
                  </div>
                </div>
              ))}
              {live && (
                <div className="my-2">
                  {live.denken && <Gedanken text={live.denken} offen={!live.text && !live.werkzeuge.length} />}
                  <Werkzeuge liste={live.werkzeuge} />
                  <LiveBild aktiv={live.werkzeuge.some((w) => w.laeuft && w.name === 'bild_erzeugen')} />
                  <Bilder liste={live.bilder} />
                  <Karten liste={live.karten} chatId={id} />
                  {live.text
                    ? <div className="anim-cursor"><AntwortText id={`chat:${id}:${nachrichten.length}`} text={ohneFremdbilder(live.text)} /></div>
                    : <div className="my-3 flex items-center gap-2 text-accent text-sm"><Maskottchen groesse={20} arbeitet />{live.werkzeuge.some((w) => w.laeuft) ? 'arbeitet …' : live.denken ? 'denkt nach …' : 'schreibt …'}</div>}
                </div>
              )}
            </div>
          </div>
          <LiveModell projekt={null} alle arbeitet={busy} />
        </PeitschenFlaeche>
      </div>
      <div className="max-w-3xl w-full mx-auto px-5 pb-4">
        <Composer modus="chat" busy={busy} disabled={!modell} placeholder="Schreib eine Nachricht …"
          onSend={(t, anh) => senden(t, anh.filter((a) => a.bild).map((a) => a.pfad))}
          onStop={() => socket.send({ type: 'chatStopp', id })}
          info={<><AutoVorlesen />{letzte?.tps ? <span>≈{letzte.tps} tok/s</span> : null}</>} />
      </div>
    </div>
  );
}
