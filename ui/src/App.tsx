// Code-Tab: Claude Code mit lokalen Modellen (Chat, Tools, Diffs, Rechte, Sitzungen, Slave Mode).
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { PermissionMode, ServerMsg } from '../../agent-host/src/protocol';
import { socket } from './lib/socket';
import { addError, addUser, emptyChat, fromHistory, reduceSdk, type ChatState, type Item } from './lib/chat';
import { ToolCard } from './components/ToolCard';
import { PermissionPrompt, anzeigeName, type PermissionReq } from './components/PermissionPrompt';
import { PlanFreigabe, Rueckfrage, type RueckfrageAntwort } from './components/Rueckfrage';
import { Composer } from './components/Composer';
import { AntwortText } from './code/Md';
import { PeitschenFlaeche, useSlave } from './code/SlaveMode';
import { LiveModell } from './components/LiveModell';
import { LiveBild } from './components/LiveBild';
import { DauerlaufLeiste } from './code/Dauerlauf';
import { FirmaLeiste } from './code/Firma';
import { useApp, neuerSchluessel, ordnerName } from './shell/app';
import { Maskottchen } from './ui/Maskottchen';
import { StartHinweis } from './shell/StartHinweis';

const newKey = () => neuerSchluessel();

type Chats = Record<string, ChatState>;
type Action = { type: 'set'; key: string; chat: ChatState } | { type: 'update'; key: string; fn: (c: ChatState) => ChatState };
function chatsReducer(s: Chats, a: Action): Chats {
  if (a.type === 'set') return { ...s, [a.key]: a.chat };
  return { ...s, [a.key]: a.fn(s[a.key] ?? emptyChat()) };
}

function ItemView({ it, chatKey }: { it: Item; chatKey: string }) {
  switch (it.kind) {
    case 'user': return <div className="my-4 flex anim-hoch"><div className="ml-auto max-w-[85%] bg-user rounded-2xl px-4 py-2.5 whitespace-pre-wrap">{it.text}</div></div>;
    case 'text': return it.fertig && !it.text.trim() ? null : <div className={it.stream && !it.fertig ? "anim-cursor" : ""}><AntwortText id={`${chatKey}:${it.id}`} text={it.text} /></div>;
    case 'thinking': return <details className="my-1 text-muted text-sm"><summary className="cursor-pointer select-none italic">✻ Gedanken</summary><div className="whitespace-pre-wrap pl-4 mt-1 border-l border-line">{it.text}</div></details>;
    case 'tool': return <ToolCard t={it} />;
    case 'result': return (
      <div className={`my-2 text-xs font-mono anim-hoch ${it.ok ? 'text-muted' : 'text-err'}`}>
        {it.ok ? '✓' : '✗'} {it.seconds.toFixed(1)} s · {it.turns} Schritte · {it.outTokens} Tokens{it.tps ? ` · ≈${it.tps} tok/s` : ''}{it.message ? ` · ${it.message}` : ''}
      </div>
    );
    case 'error': return <div className="my-2 text-sm text-warn anim-hoch">⚠ {it.text}</div>;
  }
}

export interface PaletteEintrag { titel: string; info?: string; aktion: () => void }
export function Palette({ eintraege, zu, platzhalter = 'Befehl suchen …' }: { eintraege: PaletteEintrag[]; zu: () => void; platzhalter?: string }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const treffer = eintraege.filter((e) => (e.titel + ' ' + (e.info ?? '')).toLowerCase().includes(q.toLowerCase())).slice(0, 14);
  const los = (e?: PaletteEintrag) => { if (e) { zu(); e.aktion(); } };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-center pt-[12vh]" onClick={zu}>
      <div className="w-[580px] max-w-[92vw] bg-panel border border-line rounded-2xl fell overflow-hidden h-fit" onClick={(e) => e.stopPropagation()}>
        <input autoFocus className="w-full bg-transparent px-4 py-3.5 outline-none border-b border-line" placeholder={platzhalter} value={q}
          onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') zu();
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(treffer.length - 1, x + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
            if (e.key === 'Enter') los(treffer[i]);
          }} />
        <div className="max-h-96 overflow-y-auto p-1">
          {treffer.map((e, k) => (
            <button key={e.titel + k} onMouseEnter={() => setI(k)} onClick={() => los(e)}
              className={`w-full text-left px-3 py-2 rounded-lg flex gap-3 text-sm ${k === i ? 'bg-hover' : ''}`}>
              <span className="truncate">{e.titel}</span>{e.info && <span className="ml-auto text-muted text-xs truncate shrink-0 max-w-[45%]">{e.info}</span>}
            </button>
          ))}
          {!treffer.length && <div className="px-3 py-2 klein">Nichts gefunden.</div>}
        </div>
      </div>
    </div>
  );
}

export default function CodeTab() {
  const app = useApp();
  const [mode, setMode] = useState<PermissionMode>('default');
  const [perms, setPerms] = useState<PermissionReq[]>([]);
  const [chats, dispatch] = useReducer(chatsReducer, {});
  const [files, setFiles] = useState<string[]>([]);
  const [befehle, setBefehle] = useState<{ cmd: string; desc: string }[]>([]);
  const [palette, setPalette] = useState(false);
  const [autoModell, setAutoModell] = useState<Record<string, string>>({});
  const project = app.projekt;
  // eigene Slash-Befehle (.claude/commands) des Projekts und des Nutzers
  useEffect(() => { if (project) socket.send({ type: 'eigeneBefehle', cwd: project }); else setBefehle([]); }, [project]);
  const active = app.codeAktiv;
  const setActive = app.setCodeAktiv;
  const model = app.modell('code');
  const models = app.models;
  const chat = chats[active] ?? emptyChat();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const projectRef = useRef(project); projectRef.current = project;
  const activeRef = useRef(active); activeRef.current = active;
  const modusRef = useRef(app.modus); modusRef.current = app.modus;
  const slave = useSlave();

  // Server-Nachrichten (Modelle, Projekte, Sitzungslisten verwaltet die Hülle)
  useEffect(() => socket.on((m: ServerMsg) => {
    switch (m.type) {
      case 'history': dispatch({ type: 'set', key: m.sessionId, chat: fromHistory(m.sessionId, m.messages as any[]) }); break;
      case 'sdk': dispatch({ type: 'update', key: m.key, fn: (c) => reduceSdk(c, m.msg) }); break;
      case 'turnEnd': dispatch({ type: 'update', key: m.key, fn: (c) => (m.error ? addError({ ...c, busy: false }, m.error) : { ...c, busy: false }) }); break;
      case 'permissionRequest': setPerms((p) => [...p, { id: m.id, key: m.key, toolName: m.toolName, input: m.input, original: m.original }]); break;
      case 'permissionCancelled': setPerms((p) => p.filter((x) => x.id !== m.id)); break;
      case 'modusGeaendert': if (m.key === activeRef.current) setMode(m.mode); break;
      case 'eigeneBefehle': if (m.cwd === projectRef.current) setBefehle(m.befehle); break;
      case 'files': if (m.cwd === projectRef.current) setFiles(m.files); break;
      case 'autoModell': setAutoModell((x) => ({ ...x, [m.key]: m.modell })); break;
      case 'punktZurueck': dispatch({ type: 'update', key: m.key, fn: (c) => ({ ...c, items: [...c.items, { kind: 'thinking', id: `p${Date.now()}`, text: m.ok ? `↩ Zurück zum letzten grünen Stand (${m.ref?.split('/').slice(-2).join('/')}) – die Dateien sind wiederhergestellt.` : '↩ Kein Sicherungspunkt gefunden (er entsteht, wenn die Prüfung vor „fertig“ grün ist; nur in Git-Projekten).' }] }) }); break;
      case 'error': if (modusRef.current === 'code') dispatch({ type: 'update', key: activeRef.current, fn: (c) => addError(c, m.message) }); break;
    }
  }), []);

  // Gespeicherte Sitzung aus der Seitenleiste gewählt → Verlauf laden
  useEffect(() => {
    if (project && !active.startsWith('chat-') && !chats[active]) socket.send({ type: 'loadSession', cwd: project, sessionId: active });
  }, [active, project]); // eslint-disable-line react-hooks/exhaustive-deps

  // Höchstgeschwindigkeit für den Slave Mode = gemessene tok/s
  const meldeTps = app.meldeTps;
  useEffect(() => { if (chat.lastTps) meldeTps(chat.lastTps); }, [chat.lastTps, meldeTps]);

  // Strg+K → Befehlspalette (nur im Code-Modus)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (app.modus === 'code' && !app.bereich && e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [app.modus, app.bereich]);

  // Automatisch mitscrollen, solange man unten ist (auch während gedrosselter Ausgabe)
  useEffect(() => {
    const t = setInterval(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, 120);
    return () => clearInterval(t);
  }, []);

  const send = useCallback((text: string) => {
    if (!project || !text) return;
    if (text === '/clear') { setActive(newKey()); return; }
    if (text === '/zurueck') { socket.send({ type: 'punktZurueck', key: active, cwd: project }); return; }
    if (text.startsWith('/model')) {
      const name = text.split(/\s+/)[1];
      const hit = models.find((m) => m.name === name || m.name.startsWith(name ?? '\0'));
      if (hit) app.setModell('code', hit.name); else dispatch({ type: 'update', key: active, fn: (c) => addError(c, `Modell nicht gefunden. Verfügbar: ${models.map((m) => m.name).join(', ')}`) });
      return;
    }
    stick.current = true;
    dispatch({ type: 'update', key: active, fn: (c) => addUser(c, text) });
    socket.send({ type: 'send', key: active, cwd: project, text, model, mode, resume: chat.sessionId, effort: app.aufwand('code') });
  }, [project, models, active, model, mode, chat.sessionId, app, setActive]);

  const answer = (req: PermissionReq, d: 'allow' | 'allowSession' | 'deny', msg?: string, extra?: RueckfrageAntwort) => {
    socket.send({ type: 'permissionResponse', id: req.id, decision: d, message: msg, ...extra });
    setPerms((p) => p.filter((x) => x.id !== req.id));
  };

  const perm = perms.find((p) => p.key === active);
  const info = models.find((m) => m.name === model);
  const kontextProzent = info?.ctx ? chat.contextTokens / info.ctx : 0;
  const pct = Math.round(kontextProzent * 100);

  const paletteEintraege: PaletteEintrag[] = useMemo(() => [
    { titel: 'Neuer Chat', aktion: () => setActive(newKey()) },
    { titel: slave.an ? 'Slave Mode aus' : 'Slave Mode an', info: '15 tok/s, mit der Peitsche schneller', aktion: slave.umschalten },
    { titel: 'Verlauf komprimieren (/compact)', aktion: () => send('/compact') },
    { titel: 'CLAUDE.md erstellen (/init)', aktion: () => send('/init') },
    { titel: 'Zurück zum letzten grünen Stand (/zurueck)', info: 'Dateien aus dem letzten Sicherungspunkt (Tests waren grün) wiederherstellen', aktion: () => send('/zurueck') },
    ...(['default', 'acceptEdits', 'plan'] as PermissionMode[]).map((m) => ({ titel: `Modus: ${m === 'default' ? 'Fragen' : m === 'acceptEdits' ? 'Edits automatisch' : 'Plan-Modus'}`, aktion: () => { setMode(m); socket.send({ type: 'setMode', key: active, mode: m }); } })),
    ...models.map((m) => ({ titel: `Modell: ${m.name}`, info: `${m.sizeGB} GB${m.ctx ? ` · ${Math.round(m.ctx / 1024)}K` : ''}`, aktion: () => app.setModell('code', m.name) })),
    ...app.projekte.map((p) => ({ titel: `Projekt: ${ordnerName(p)}`, info: p, aktion: () => app.setProjekt(p) })),
    { titel: 'Projektordner hinzufügen …', aktion: () => socket.send({ type: 'pickFolder' }) },
  ], [models, app, slave.an, slave.umschalten, active, send, setActive]);

  const infoZeile = <>
    {model === 'auto' && autoModell[active] && <span title="Automatisch gewähltes Modell">✨ {autoModell[active].replace(/^lc-|:latest$/g, '')} · </span>}
    {chat.contextTokens > 0 && <span className={kontextProzent > 0.8 ? "text-warn" : ""} title={`${chat.contextTokens.toLocaleString()} von ${(info?.ctx ?? 0).toLocaleString()} Tokens im Kontext${kontextProzent > 0.8 ? " – wird bald zusammengefasst" : ""}`}>Kontext {pct < 1 ? '<1' : Math.min(pct, 100)}%</span>}
    {chat.lastTps ? <span> · ≈{chat.lastTps} tok/s</span> : null}
  </>;

  return (
    <div className="h-full flex flex-col bg-bg text-fg">
      <div className="flex-1 min-h-0 relative">
        <LiveModell projekt={project ?? null} arbeitet={chat.busy} />
        <LiveBild aktiv={chat.busy} schwebend />
        <PeitschenFlaeche>
          <div ref={scroller} className="h-full overflow-y-auto" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
            <div className="max-w-3xl mx-auto px-5 py-6">
              {!chat.items.length && !chat.busy && (
                <div className="mt-[16vh] flex flex-col items-center text-center">
                  <Maskottchen groesse={56} />
                  <div className="text-2xl mt-5 mb-1.5 font-medium tracking-tight">{project ? 'Was soll ich bauen?' : 'Wähle einen Projektordner'}</div>
                  <div className="text-sm text-muted">{project
                    ? <>Claude Code arbeitet in <span className="text-fg/80">{ordnerName(project)}</span> {model ? <> – lokal mit {model}.</> : null}</>
                    : 'Unten unter dem Eingabefeld auf „Ordner auswählen“ klicken.'}</div>
                  <StartHinweis />
                  {slave.an && <div className="text-sm mt-3 text-err">Slave Mode: Drück P und schwing die Maus schnell – jeder Knall macht die Ausgabe schneller.</div>}
                </div>
              )}
              {chat.items.map((it) => <ItemView key={it.id} it={it} chatKey={active} />)}
              {chat.draftThinking && !chat.draft && <div className="my-1 text-muted text-sm italic whitespace-pre-wrap line-clamp-3">✻ {chat.draftThinking.slice(-300)}</div>}
              {chat.busy && !perm && <div className="my-3 flex items-center gap-2 text-accent text-sm"><Maskottchen groesse={20} arbeitet />{chat.schreibtWerkzeug ? `schreibt ${anzeigeName(chat.schreibtWerkzeug.name)} … (${chat.schreibtWerkzeug.zeichen.toLocaleString("de-DE")} Zeichen)` : "arbeitet …"}</div>}
            </div>
          </div>
        </PeitschenFlaeche>
      </div>
      <div className="max-w-3xl w-full mx-auto px-5 pb-4 space-y-2">
        {kontextProzent > 0.8 && !chat.busy && (
          <div className="text-xs text-warn flex items-center gap-2">Kontext zu {pct} % voll.
            <button className="underline" onClick={() => send('/compact')}>Jetzt komprimieren (/compact)</button></div>
        )}
        <DauerlaufLeiste projekt={project ?? null} modell={model} busy={chat.busy} />
        <FirmaLeiste projekt={project ?? null} />
        {perm && (perm.toolName === 'AskUserQuestion' ? <Rueckfrage key={perm.id} req={perm} onAnswer={(d, msg, x) => answer(perm, d, msg, x)} />
          : perm.toolName === 'ExitPlanMode' ? <PlanFreigabe key={perm.id} req={perm} onAnswer={(d, msg, x) => answer(perm, d, msg, x)} />
          : <PermissionPrompt key={perm.id} req={perm} onAnswer={(d, msg) => answer(perm, d, msg)} />)}
        <Composer modus="code" busy={chat.busy} mode={mode} disabled={!project || !model}
          placeholder={project ? 'Beschreibe eine Aufgabe oder stelle eine Frage  ( / Befehle · @ Datei · Strg+K )' : 'Erst unten einen Projektordner wählen …'}
          onMode={(m) => { setMode(m); socket.send({ type: 'setMode', key: active, mode: m }); }}
          onSend={(t) => send(t)} onStop={() => socket.send({ type: 'interrupt', key: active })} info={infoZeile}
          files={files} onFileQuery={(q) => project && socket.send({ type: 'files', cwd: project, query: q })} extraBefehle={befehle} />
      </div>
      {palette && <Palette eintraege={paletteEintraege} zu={() => setPalette(false)} />}
    </div>
  );
}
