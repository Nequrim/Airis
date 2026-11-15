// Code-Tab: Claude Code mit lokalen Modellen (Chat, Tools, Diffs, Rechte, Sitzungen, Slave Mode).
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ModelInfo, PermissionMode, ServerMsg, SessionInfo, StatusInfo } from '../../agent-host/src/protocol';
import { socket } from './lib/socket';
import { addError, addUser, emptyChat, fromHistory, reduceSdk, type ChatState, type Item } from './lib/chat';
import { ToolCard } from './components/ToolCard';
import { PermissionPrompt, type PermissionReq } from './components/PermissionPrompt';
import { Composer } from './components/Composer';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { AntwortText, Md } from './code/Md';
import { PeitschenFlaeche, SlaveAnzeige, SlaveProvider, useSlave } from './code/SlaveMode';

const ls = { get: (k: string) => { try { return localStorage.getItem(k) ?? undefined; } catch { return undefined; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } } };
const newKey = () => `chat-${Math.random().toString(36).slice(2, 10)}`;

type Chats = Record<string, ChatState>;
type Action = { type: 'set'; key: string; chat: ChatState } | { type: 'update'; key: string; fn: (c: ChatState) => ChatState };
function chatsReducer(s: Chats, a: Action): Chats {
  if (a.type === 'set') return { ...s, [a.key]: a.chat };
  return { ...s, [a.key]: a.fn(s[a.key] ?? emptyChat()) };
}

function ItemView({ it, chatKey }: { it: Item; chatKey: string }) {
  switch (it.kind) {
    case 'user': return <div className="my-3 flex"><div className="ml-auto max-w-[85%] bg-user rounded-2xl rounded-br-md px-3.5 py-2 whitespace-pre-wrap">{it.text}</div></div>;
    case 'text': return it.fertig && !it.text.trim() ? null : <AntwortText id={`${chatKey}:${it.id}`} text={it.text} />;
    case 'thinking': return <details className="my-1 text-muted text-sm"><summary className="cursor-pointer select-none italic">✻ Gedanken</summary><div className="whitespace-pre-wrap pl-4 mt-1 border-l border-line">{it.text}</div></details>;
    case 'tool': return <ToolCard t={it} />;
    case 'result': return (
      <div className={`my-2 text-xs font-mono ${it.ok ? 'text-muted' : 'text-err'}`}>
        {it.ok ? '✓' : '✗'} {it.seconds.toFixed(1)} s · {it.turns} Schritte · {it.outTokens} Tokens{it.tps ? ` · ≈${it.tps} tok/s` : ''}{it.message ? ` · ${it.message}` : ''}
      </div>
    );
    case 'error': return <div className="my-2 text-sm text-warn">⚠ {it.text}</div>;
  }
}

interface PaletteEintrag { titel: string; info?: string; aktion: () => void }
function Palette({ eintraege, zu }: { eintraege: PaletteEintrag[]; zu: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const treffer = eintraege.filter((e) => (e.titel + ' ' + (e.info ?? '')).toLowerCase().includes(q.toLowerCase())).slice(0, 12);
  const los = (e?: PaletteEintrag) => { if (e) { zu(); e.aktion(); } };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-center pt-[12vh]" onClick={zu}>
      <div className="w-[560px] max-w-[92vw] bg-panel border border-line rounded-2xl fell overflow-hidden h-fit" onClick={(e) => e.stopPropagation()}>
        <input autoFocus className="w-full bg-transparent px-4 py-3 outline-none border-b border-line" placeholder="Befehl suchen …" value={q}
          onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') zu();
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(treffer.length - 1, x + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
            if (e.key === 'Enter') los(treffer[i]);
          }} />
        <div className="max-h-80 overflow-y-auto py-1">
          {treffer.map((e, k) => (
            <button key={e.titel} onMouseEnter={() => setI(k)} onClick={() => los(e)}
              className={`w-full text-left px-4 py-1.5 flex gap-3 text-sm ${k === i ? 'bg-accent/15' : ''}`}>
              <span>{e.titel}</span>{e.info && <span className="ml-auto text-muted text-xs truncate">{e.info}</span>}
            </button>
          ))}
          {!treffer.length && <div className="px-4 py-2 klein">Nichts gefunden.</div>}
        </div>
      </div>
    </div>
  );
}

function CodeInnen({ maxTps, setMaxTps }: { maxTps: number; setMaxTps: (n: number) => void }) {
  const [connected, setConnected] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [model, setModel] = useState(ls.get('lc.model') ?? '');
  const [projects, setProjects] = useState<string[]>([]);
  const [project, setProject] = useState<string | undefined>(ls.get('lc.project'));
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [status, setStatus] = useState<StatusInfo>();
  const [mode, setMode] = useState<PermissionMode>('default');
  const [perms, setPerms] = useState<PermissionReq[]>([]);
  const [chats, dispatch] = useReducer(chatsReducer, {});
  const [active, setActive] = useState(newKey);
  const [files, setFiles] = useState<string[]>([]);
  const [palette, setPalette] = useState(false);
  const chat = chats[active] ?? emptyChat();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const projectRef = useRef(project); projectRef.current = project;
  const activeRef = useRef(active); activeRef.current = active;
  const slave = useSlave();

  // Server-Nachrichten
  useEffect(() => {
    socket.onConnection = (ok) => {
      setConnected(ok);
      if (ok) { socket.send({ type: 'listModels' }); socket.send({ type: 'listProjects' }); socket.send({ type: 'status' }); }
    };
    const off = socket.on((m: ServerMsg) => {
      switch (m.type) {
        case 'models': setModels(m.models); setModel((cur) => (m.models.some((x) => x.name === cur) ? cur : m.models.find((x) => x.recommended === 'default')?.name ?? m.models[0]?.name ?? '')); break;
        case 'projects': setProjects(m.projects); if (m.selected) { setProject(m.selected); setActive(newKey()); } break;
        case 'sessions': if (m.cwd === projectRef.current) setSessions(m.sessions); break;
        case 'history': dispatch({ type: 'set', key: m.sessionId, chat: fromHistory(m.sessionId, m.messages as any[]) }); break;
        case 'sdk': dispatch({ type: 'update', key: m.key, fn: (c) => reduceSdk(c, m.msg) }); break;
        case 'turnEnd':
          dispatch({ type: 'update', key: m.key, fn: (c) => (m.error ? addError({ ...c, busy: false }, m.error) : { ...c, busy: false }) });
          if (projectRef.current) socket.send({ type: 'listSessions', cwd: projectRef.current });
          break;
        case 'permissionRequest': setPerms((p) => [...p, { id: m.id, key: m.key, toolName: m.toolName, input: m.input, original: m.original }]); break;
        case 'permissionCancelled': setPerms((p) => p.filter((x) => x.id !== m.id)); break;
        case 'status': setStatus(m.status); break;
        case 'files': if (m.cwd === projectRef.current) setFiles(m.files); break;
        case 'error': dispatch({ type: 'update', key: activeRef.current, fn: (c) => addError(c, m.message) }); break;
      }
    });
    socket.connect();
    const t = setInterval(() => { if (!document.hidden) socket.send({ type: 'status' }); }, 3000);
    return () => { off(); clearInterval(t); };
  }, []);

  useEffect(() => { if (project) { ls.set('lc.project', project); socket.send({ type: 'listSessions', cwd: project }); } else setSessions([]); }, [project]);
  useEffect(() => { if (model) ls.set('lc.model', model); }, [model]);
  // Höchstgeschwindigkeit für den Slave Mode = gemessene tok/s
  useEffect(() => { if (chat.lastTps && chat.lastTps > maxTps) setMaxTps(chat.lastTps); }, [chat.lastTps, maxTps, setMaxTps]);

  // Strg+K → Befehlspalette
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // Automatisch mitscrollen, solange man unten ist (auch während gedrosselter Ausgabe)
  useEffect(() => {
    // Element bei jedem Tick neu lesen (nie eine veraltete Referenz festhalten)
    const t = setInterval(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, 120);
    return () => clearInterval(t);
  }, []);

  const send = useCallback((text: string) => {
    if (!project) return;
    if (text === '/clear') { setActive(newKey()); return; }
    if (text.startsWith('/model')) {
      const name = text.split(/\s+/)[1];
      const hit = models.find((m) => m.name === name || m.name.startsWith(name ?? '\0'));
      if (hit) setModel(hit.name); else dispatch({ type: 'update', key: active, fn: (c) => addError(c, `Modell nicht gefunden. Verfügbar: ${models.map((m) => m.name).join(', ')}`) });
      return;
    }
    stick.current = true;
    dispatch({ type: 'update', key: active, fn: (c) => addUser(c, text) });
    socket.send({ type: 'send', key: active, cwd: project, text, model, mode, resume: chat.sessionId });
  }, [project, models, active, model, mode, chat.sessionId]);

  const answer = (req: PermissionReq, d: 'allow' | 'allowSession' | 'deny', msg?: string) => {
    socket.send({ type: 'permissionResponse', id: req.id, decision: d, message: msg });
    setPerms((p) => p.filter((x) => x.id !== req.id));
  };

  const perm = perms.find((p) => p.key === active);
  const info = models.find((m) => m.name === model);
  const kontextProzent = info?.ctx ? chat.contextTokens / info.ctx : 0;

  const paletteEintraege: PaletteEintrag[] = useMemo(() => [
    { titel: '➕ Neuer Chat', aktion: () => setActive(newKey()) },
    { titel: slave.an ? '⛓️ Slave Mode aus' : '⛓️ Slave Mode an', info: '15 tok/s, mit der Peitsche schneller', aktion: slave.umschalten },
    { titel: '🗜️ Verlauf komprimieren (/compact)', aktion: () => send('/compact') },
    { titel: '📝 CLAUDE.md erstellen (/init)', aktion: () => send('/init') },
    ...(['default', 'acceptEdits', 'plan'] as PermissionMode[]).map((m) => ({ titel: `🔐 Modus: ${m === 'default' ? 'Fragen' : m === 'acceptEdits' ? 'Edits automatisch' : 'Plan-Modus'}`, aktion: () => { setMode(m); socket.send({ type: 'setMode', key: active, mode: m }); } })),
    ...models.map((m) => ({ titel: `🧠 Modell: ${m.name}`, info: `${m.sizeGB} GB${m.ctx ? ` · ${Math.round(m.ctx / 1024)}K` : ''}`, aktion: () => setModel(m.name) })),
    ...projects.map((p) => ({ titel: `📁 Projekt: ${p.split(/[\\/]/).pop()}`, info: p, aktion: () => { setProject(p); setActive(newKey()); } })),
    { titel: '📂 Projektordner hinzufügen …', aktion: () => socket.send({ type: 'pickFolder' }) },
  ], [models, projects, slave.an, slave.umschalten, active, send]);

  return (
    <div className="h-full flex flex-col bg-bg text-fg">
      <div className="flex flex-1 min-h-0">
        <Sidebar
          projects={projects} project={project} sessions={sessions} sessionId={chat.sessionId}
          onProject={(p) => { setProject(p); setActive(newKey()); }}
          onAddProject={(p) => { socket.send({ type: 'addProject', path: p }); setProject(p); }}
          onPickFolder={() => socket.send({ type: 'pickFolder' })}
          onRemoveProject={(p) => { socket.send({ type: 'removeProject', path: p }); if (p === project) setProject(undefined); }}
          onSession={(id) => { setActive(id); if (!chats[id]) socket.send({ type: 'loadSession', cwd: project!, sessionId: id }); }}
          onNew={() => setActive(newKey())}
          onRenameSession={(id, title) => project && socket.send({ type: 'renameSession', cwd: project, sessionId: id, title })}
          onDeleteSession={(id) => { if (project) socket.send({ type: 'deleteSession', cwd: project, sessionId: id }); if (id === chat.sessionId) setActive(newKey()); }}
        />
        <main className="flex-1 flex flex-col min-w-0">
          <header className="h-11 shrink-0 border-b border-line flex items-center px-4 text-sm gap-3">
            <span className="text-muted font-mono truncate">{project ?? 'Kein Projekt'}</span>
            <div className="ml-auto flex items-center gap-3">
              <SlaveAnzeige />
              {chat.sessionId && <span className="text-muted text-xs font-mono">{chat.sessionId.slice(0, 8)}</span>}
            </div>
          </header>
          <div className="flex-1 min-h-0">
            <PeitschenFlaeche>
              <div ref={scroller} className="h-full overflow-y-auto" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
                <div className="max-w-3xl mx-auto px-4 py-4">
                  {!chat.items.length && !chat.busy && (
                    <div className="mt-24 text-center text-muted">
                      <div className="text-3xl mb-3 font-mono text-accent">&gt;_</div>
                      <div className="text-lg text-fg mb-1">Was soll ich bauen?</div>
                      <div className="text-sm">Läuft komplett lokal mit {model || '…'} über Ollama.</div>
                      {slave.an && <div className="text-sm mt-3 text-err">⛓️ Slave Mode: Drück P und schwing die Maus schnell – jeder Knall macht die Ausgabe schneller.</div>}
                    </div>
                  )}
                  {chat.items.map((it) => <ItemView key={it.id} it={it} chatKey={active} />)}
                  {chat.draftThinking && !chat.draft && <div className="my-1 text-muted text-sm italic whitespace-pre-wrap line-clamp-3">✻ {chat.draftThinking.slice(-300)}</div>}
                  {chat.busy && !perm && <div className="my-2 text-accent text-sm font-mono animate-pulse">✻ arbeitet …</div>}
                </div>
              </div>
            </PeitschenFlaeche>
          </div>
          <div className="max-w-3xl w-full mx-auto px-4 pb-3 space-y-2">
            {kontextProzent > 0.8 && !chat.busy && (
              <div className="text-xs text-warn flex items-center gap-2">⚠ Kontext zu {Math.round(kontextProzent * 100)} % voll.
                <button className="underline" onClick={() => send('/compact')}>Jetzt komprimieren (/compact)</button></div>
            )}
            {perm && <PermissionPrompt key={perm.id} req={perm} onAnswer={(d, msg) => answer(perm, d, msg)} />}
            <Composer busy={chat.busy} mode={mode} disabled={!project || !model}
              onMode={(m) => { setMode(m); socket.send({ type: 'setMode', key: active, mode: m }); }}
              onSend={send} onStop={() => socket.send({ type: 'interrupt', key: active })}
              files={files} onFileQuery={(q) => project && socket.send({ type: 'files', cwd: project, query: q })} />
          </div>
        </main>
      </div>
      <StatusBar connected={connected} status={status} models={models} model={model} contextTokens={chat.contextTokens} tps={chat.lastTps}
        onModel={setModel} onWarmup={() => socket.send({ type: 'warmup', model })} />
      {palette && <Palette eintraege={paletteEintraege} zu={() => setPalette(false)} />}
    </div>
  );
}

export default function CodeTab() {
  const [maxTps, setMaxTps] = useState(() => Number(ls.get('airis.maxTps') ?? 60));
  useEffect(() => { ls.set('airis.maxTps', String(maxTps)); }, [maxTps]);
  return <SlaveProvider maxTps={maxTps}><CodeInnen maxTps={maxTps} setMaxTps={setMaxTps} /></SlaveProvider>;
}
