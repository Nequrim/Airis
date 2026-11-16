// Chat-Modus: Gespräch mit dem lokalen Modell – mit Werkzeugen (Bild, Web, Dateien, Gedächtnis), Verläufe in ~/.airis/chats.
import { useEffect, useRef, useState } from 'react';
import type { ChatNachricht, ChatWerkzeug } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { Composer } from '../components/Composer';
import { AntwortText } from '../code/Md';
import { PeitschenFlaeche, useSlave } from '../code/SlaveMode';
import { useApp, dateiUrl } from '../shell/app';
import { Maskottchen } from '../ui/Maskottchen';
import { StartHinweis } from '../shell/StartHinweis';
import { IHaken, IKopieren, INochmal, ILautsprecher } from '../ui/icons';
import { useUi } from '../lib/ui';

/** Erfundene Markdown-Bilder mit fremden URLs nie laden (Datenschutz). */
const ohneFremdbilder = (t: string) => t.replace(/!\[[^\]]*\]\((?:https?:)?\/\/[^)]*\)/g, '');

interface Laufend { text: string; denken: string; werkzeuge: ChatWerkzeug[]; bilder: string[] }

const WERKZEUG_NAME: Record<string, string> = {
  bild_erzeugen: '🎨 Bild', web_suche: '🔎 Websuche', webseite_lesen: '🌐 Webseite', datei_lesen: '📄 Datei',
  ordner_auflisten: '📁 Ordner', merken: '🧠 Gemerkt', vergessen: '🧠 Vergessen',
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

function Bilder({ liste }: { liste?: string[] }) {
  if (!liste?.length) return null;
  return <div className="my-2 flex gap-2 flex-wrap">{liste.map((b) => <img key={b} src={dateiUrl(b)} alt="" className="max-h-80 rounded-2xl border border-line" />)}</div>;
}

function Gedanken({ text, offen }: { text: string; offen?: boolean }) {
  return (
    <details className="my-1 text-muted text-sm group" open={offen}>
      <summary className="cursor-pointer select-none italic list-none flex items-center gap-1.5"><span className="group-open:rotate-90 transition-transform">›</span>✻ Gedanken</summary>
      <div className="whitespace-pre-wrap pl-4 mt-1 border-l border-line max-h-72 overflow-y-auto">{text}</div>
    </details>
  );
}

/** Antwort mit der Windows-Sprachausgabe vorlesen (offline). */
function Vorlesen({ text }: { text: string }) {
  const [an, setAn] = useState(false);
  const sprich = () => {
    const synth = window.speechSynthesis;
    if (an) { synth.cancel(); setAn(false); return; }
    const sauber = text.replace(/```[\s\S]*?```/g, ' (Code) ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[*_#>`|]/g, '');
    const u = new SpeechSynthesisUtterance(sauber);
    u.lang = 'de-DE';
    const stimme = synth.getVoices().find((v) => v.lang.startsWith('de'));
    if (stimme) u.voice = stimme;
    u.onend = u.onerror = () => setAn(false);
    synth.cancel(); synth.speak(u); setAn(true);
  };
  return (
    <button className={`chip !px-1.5 ${an ? '!text-accent' : ''}`} title={an ? 'Vorlesen stoppen' : 'Vorlesen'} onClick={sprich}>
      <ILautsprecher groesse={14} />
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
    if (m.type === 'chatDelta') setLaufend((l) => {
      const alt = l[m.id] ?? { text: '', denken: '', werkzeuge: [], bilder: [] };
      let werkzeuge = alt.werkzeuge;
      if (m.werkzeug) {
        const offen = werkzeuge.findIndex((w) => w.laeuft && w.name === m.werkzeug!.name);
        werkzeuge = offen >= 0 && !m.werkzeug.laeuft ? werkzeuge.map((w, i) => (i === offen ? m.werkzeug! : w)) : [...werkzeuge, m.werkzeug];
      }
      return { ...l, [m.id]: { text: alt.text + (m.text ?? ''), denken: alt.denken + (m.denken ?? ''), werkzeuge, bilder: m.bild ? [...alt.bilder, m.bild] : alt.bilder } };
    });
    if (m.type === 'chatEnde') {
      setLaufend((l) => { const n = { ...l }; delete n[m.id]; return n; });
      if (m.nachricht && (m.nachricht.text || m.nachricht.denken || m.nachricht.fehler)) setVerlaeufe((v) => ({ ...v, [m.id]: [...(v[m.id] ?? []), m.nachricht!] }));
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
    setLaufend((l) => ({ ...l, [id]: { text: '', denken: '', werkzeuge: [], bilder: [] } }));
    socket.send({ type: 'chatSenden', id, text, modell: app.modell('chat'), aufwand: app.aufwand('chat'), bilder, neuErzeugen });
  };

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
                  {modell && <div className="text-sm text-muted">Lokal mit {modell.replace(/^lc-|:latest$/g, '')}{info?.werkzeuge ? ' · malt Bilder, sucht im Web, liest Dateien und merkt sich Dinge' : ''}{info?.sieht ? ' · versteht Bilder' : ''}.</div>}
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
                  {n.text && <AntwortText id={`chat:${id}:${i}`} text={ohneFremdbilder(n.text)} />}
                  {n.fehler && <div className="my-2 text-sm text-warn">⚠ {n.fehler}</div>}
                  <div className="flex items-center gap-1 text-[11.5px] text-muted opacity-60 group-hover:opacity-100 transition-opacity">
                    {n.text && <Kopieren text={n.text} />}
                    {n.text && <Vorlesen text={n.text} />}
                    {i === nachrichten.length - 1 && !busy && <button className="chip !px-1.5" title="Neu erzeugen" onClick={() => senden('', [], true)}><INochmal groesse={14} /></button>}
                    <span className="font-mono ml-1">{n.modell?.replace(/:latest$/, '')}{n.sekunden ? ` · ${n.sekunden} s` : ''}{n.tps ? ` · ≈${n.tps} tok/s` : ''}</span>
                  </div>
                </div>
              ))}
              {live && (
                <div className="my-2">
                  {live.denken && <Gedanken text={live.denken} offen={!live.text && !live.werkzeuge.length} />}
                  <Werkzeuge liste={live.werkzeuge} />
                  <Bilder liste={live.bilder} />
                  {live.text
                    ? <div className="anim-cursor"><AntwortText id={`chat:${id}:${nachrichten.length}`} text={ohneFremdbilder(live.text)} /></div>
                    : <div className="my-3 flex items-center gap-2 text-accent text-sm"><Maskottchen groesse={20} arbeitet />{live.werkzeuge.some((w) => w.laeuft) ? 'arbeitet …' : live.denken ? 'denkt nach …' : 'schreibt …'}</div>}
                </div>
              )}
            </div>
          </div>
        </PeitschenFlaeche>
      </div>
      <div className="max-w-3xl w-full mx-auto px-5 pb-4">
        <Composer modus="chat" busy={busy} disabled={!modell} placeholder="Schreib eine Nachricht …"
          onSend={(t, anh) => senden(t, anh.filter((a) => a.bild).map((a) => a.pfad))}
          onStop={() => socket.send({ type: 'chatStopp', id })}
          info={letzte?.tps ? <>≈{letzte.tps} tok/s</> : null} />
      </div>
    </div>
  );
}
