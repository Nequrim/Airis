// Videoschnitt wie CapCut, gesteuert per Prompt: Video hochladen, KI schneidet mit ffmpeg (Skills „Videoschnitt“),
// Versionen vergleichen, Untertitel bearbeiten, exportieren.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { SchnittProjekt, ServerMsg } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { addError, addUser, emptyChat, reduceSdk, type ChatState } from '../lib/chat';
import { ausSrt, alsSrt, type Segment } from '../../../agent-host/src/befehlLogik';
import { useApp, dateiUrl, vor } from '../shell/app';
import { Composer } from '../components/Composer';
import { Zeitleiste } from './Zeitleiste';
import { ToolCard } from '../components/ToolCard';
import { PermissionPrompt, type PermissionReq } from '../components/PermissionPrompt';
import { AntwortText } from '../code/Md';
import { Maskottchen } from '../ui/Maskottchen';
import { IMuell, IOrdner, IPlus, IUpload } from '../ui/icons';
import { useUi } from '../lib/ui';

type Chats = Record<string, ChatState>;
type Aktion = { key: string; fn: (c: ChatState) => ChatState };
const chatsReducer = (s: Chats, a: Aktion): Chats => ({ ...s, [a.key]: a.fn(s[a.key] ?? emptyChat()) });
const zeitText = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

const VORSCHLAEGE = [
  'Mach automatische Untertitel, gelb und unten, und brenne sie ein',
  'Schneide alle Pausen und Stille heraus',
  'Mach daraus ein 9:16-Video für TikTok mit unscharfem Hintergrund',
  'Füge am Anfang einen Titel „Mein Video“ für 3 Sekunden ein und einen langsamen Zoom',
];

export function SchnittTab({ sichtbar }: { sichtbar: boolean }) {
  const app = useApp();
  const ui = useUi();
  const [projekte, setProjekte] = useState<SchnittProjekt[]>([]);
  const [aktivId, setAktivId] = useState<string | null>(null);
  const [projekt, setProjekt] = useState<SchnittProjekt | null>(null);
  const [anzeige, setAnzeige] = useState<string | null>(null);
  const [chats, dispatch] = useReducer(chatsReducer, {});
  const [sitzungen, setSitzungen] = useState<Record<string, string>>({});
  const [perms, setPerms] = useState<PermissionReq[]>([]);
  const [segmente, setSegmente] = useState<Segment[] | null>(null);
  const [srtGeaendert, setSrtGeaendert] = useState(false);
  const [bereich, setBereich] = useState<[number, number] | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const key = aktivId ? `schnitt-${aktivId}` : '';
  const chat = chats[key] ?? emptyChat();
  const aktivRef = useRef(aktivId); aktivRef.current = aktivId;

  useEffect(() => socket.on((m: ServerMsg) => {
    switch (m.type) {
      case 'schnittListe': setProjekte(m.projekte); break;
      case 'schnittProjekt':
        setProjekte((l) => [m.projekt, ...l.filter((p) => p.id !== m.projekt.id)].sort((a, b) => b.erstellt - a.erstellt));
        if (!aktivRef.current || aktivRef.current === m.projekt.id) {
          setAktivId(m.projekt.id); setProjekt(m.projekt);
          setAnzeige(m.projekt.versionen.at(-1)?.datei ?? m.projekt.original);
          setSegmente(m.projekt.srt ? ausSrt(m.projekt.srt) : null); setSrtGeaendert(false);
        }
        break;
      case 'sdk': if (m.key.startsWith('schnitt-')) {
        dispatch({ key: m.key, fn: (c) => reduceSdk(c, m.msg) });
        if (m.msg?.session_id) setSitzungen((s) => ({ ...s, [m.key]: m.msg.session_id }));
      } break;
      case 'turnEnd': if (m.key.startsWith('schnitt-')) {
        dispatch({ key: m.key, fn: (c) => (m.error ? addError({ ...c, busy: false }, m.error) : { ...c, busy: false }) });
        socket.send({ type: 'schnittLaden', id: m.key.slice('schnitt-'.length) });
      } break;
      case 'permissionRequest': if (m.key.startsWith('schnitt-')) setPerms((p) => [...p, { id: m.id, key: m.key, toolName: m.toolName, input: m.input, original: m.original }]); break;
      case 'permissionCancelled': setPerms((p) => p.filter((x) => x.id !== m.id)); break;
    }
  }), []);
  useEffect(() => { if (sichtbar) socket.send({ type: 'schnittListe' }); }, [sichtbar]);

  const waehle = (id: string) => { setAktivId(id); socket.send({ type: 'schnittLaden', id }); };
  const senden = (text: string) => {
    if (!projekt || !text.trim()) return;
    dispatch({ key, fn: (c) => addUser(c, text) });
    socket.send({
      type: 'send', key, cwd: projekt.ordner, text, model: app.modell('code'), mode: 'acceptEdits',
      resume: sitzungen[key], effort: app.aufwand('code'), nurAeste: ['video'],
    });
  };
  const perm = perms.find((p) => p.key === key);
  const antworten = (r: PermissionReq, d: 'allow' | 'allowSession' | 'deny', msg?: string) => {
    socket.send({ type: 'permissionResponse', id: r.id, decision: d, message: msg });
    setPerms((p) => p.filter((x) => x.id !== r.id));
  };
  const versionen = useMemo(() => projekt ? [{ name: 'Original', datei: projekt.original }, ...projekt.versionen.map((v, i) => ({ name: `v${i + 1}`, datei: v.datei }))] : [], [projekt]);
  const ffmpegFehlt = app.werkzeuge && !app.werkzeuge.ffmpeg.installiert;
  const whisperFehlt = app.werkzeuge && !app.werkzeuge.whisper.installiert;

  return (
    <div className="h-full flex min-h-0">
      {/* Projekte */}
      <div className="w-56 shrink-0 border-r border-line flex flex-col min-h-0">
        <div className="p-3"><button className="btn-primary w-full justify-center" onClick={() => socket.send({ type: 'schnittNeu' })}><IUpload />Video hochladen</button></div>
        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-px">
          {projekte.map((p) => (
            <div key={p.id} onClick={() => waehle(p.id)} className={`group flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] cursor-pointer ${p.id === aktivId ? 'bg-hover' : 'hover:bg-hover/60'}`}>
              <span className="truncate flex-1">{p.titel}</span>
              <span className="klein group-hover:hidden">{p.versionen.length ? `v${p.versionen.length}` : ''}</span>
              <button className="hidden group-hover:block text-muted hover:text-err" title="Projekt löschen" onClick={async (e) => {
                e.stopPropagation();
                const ok = await ui.dialog<boolean>('Projekt löschen?', `„${p.titel}“ mit allen Versionen wird gelöscht (das Original auf deinem PC bleibt).`, [{ text: 'Abbrechen', wert: false }, { text: 'Löschen', wert: true, art: 'gefahr' }]);
                if (ok) { socket.send({ type: 'schnittLoeschen', id: p.id }); if (p.id === aktivId) { setAktivId(null); setProjekt(null); } }
              }}><IMuell groesse={13} /></button>
            </div>
          ))}
          {!projekte.length && <div className="klein px-2">Noch keine Projekte.</div>}
        </div>
      </div>

      {!projekt ? (
        <div className="flex-1 grid place-items-center text-center px-6">
          <div>
            <Maskottchen groesse={56} className="mx-auto" />
            <div className="text-2xl mt-5 mb-1.5 font-medium">Videos schneiden – per Prompt</div>
            <div className="text-sm text-muted mb-5 max-w-md">Lade ein Video hoch und sag, was passieren soll: Schnitte, Untertitel per Spracherkennung, Effekte, Musik, Formate für TikTok oder YouTube.</div>
            <button className="btn-primary !px-5 !py-2" onClick={() => socket.send({ type: 'schnittNeu' })}><IUpload />Video hochladen</button>
            {(ffmpegFehlt || whisperFehlt) && <div className="klein mt-4">Dafür braucht AIRIS {[ffmpegFehlt && 'ffmpeg', whisperFehlt && 'die Spracherkennung'].filter(Boolean).join(' und ')} – <button className="underline" onClick={() => app.setBereich('skills')}>unter Skills installieren</button>.</div>}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          <div className="flex-1 min-h-0 flex">
            {/* Player + Agent */}
            <div className="flex-1 min-w-0 flex flex-col min-h-0">
              <div className="p-3 pb-2 flex items-center gap-1.5 flex-wrap">
                <span className="font-medium mr-2 truncate max-w-64">{projekt.titel}</span>
                {versionen.map((v) => (
                  <button key={v.datei} onClick={() => setAnzeige(v.datei)} className={`segment !h-7 ${anzeige === v.datei ? 'segment-an' : ''}`}>{v.name}</button>
                ))}
                <button className="chip ml-auto" onClick={() => anzeige && socket.send({ type: 'imOrdnerZeigen', pfad: anzeige })}><IOrdner groesse={14} />Im Ordner zeigen</button>
              </div>
              <div className="px-3">
                {anzeige && <video ref={video} key={anzeige} src={dateiUrl(anzeige)} controls className="w-full max-h-[40vh] bg-black rounded-xl" />}
                {anzeige && <div className="mt-2"><Zeitleiste datei={anzeige} video={video} segmente={segmente} onBereich={setBereich} /></div>}
                {bereich && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                    {([
                      ['✂️ Bereich herausschneiden', 'Schneide den Bereich {B} aus dem neuesten Video heraus.'],
                      ['📌 Nur Bereich behalten', 'Behalte nur den Bereich {B} des neuesten Videos.'],
                      ['🐢 Zeitlupe', 'Mach den Bereich {B} im neuesten Video in Zeitlupe (halbe Geschwindigkeit), der Rest bleibt normal.'],
                      ['🔍 Zoom-Effekt', 'Füge im Bereich {B} einen langsamen Zoom-In-Effekt ein.'],
                      ['🔤 Text einblenden', 'Blende im Bereich {B} einen gut lesbaren Titeltext ein: '],
                    ] as const).map(([l, t]) => (
                      <button key={l} className="pille hover:border-accent hover:text-accent" disabled={chat.busy}
                        onClick={() => { const b = `${bereich[0].toFixed(1)}–${bereich[1].toFixed(1)} s`; const txt = t.replace('{B}', b); if (txt.endsWith(': ')) { const z = window.prompt('Welcher Text?'); if (z) senden(txt + '„' + z + '“'); } else senden(txt); }}>{l}</button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2">
                {!chat.items.length && !chat.busy && (
                  <div className="flex flex-wrap gap-1.5 py-2">
                    {VORSCHLAEGE.map((v) => <button key={v} className="pille hover:border-accent hover:text-accent text-left" onClick={() => senden(v)}>{v}</button>)}
                  </div>
                )}
                {chat.items.map((it) => it.kind === 'user' ? <div key={it.id} className="my-2 text-sm bg-user rounded-xl px-3 py-1.5 w-fit max-w-[85%] ml-auto">{it.text}</div>
                  : it.kind === 'text' ? <AntwortText key={it.id} id={`${key}:${it.id}`} text={it.text} />
                  : it.kind === 'tool' ? <ToolCard key={it.id} t={it} />
                  : it.kind === 'error' ? <div key={it.id} className="text-warn text-sm my-1">⚠ {it.text}</div> : null)}
                {chat.busy && !perm && <div className="my-2 flex items-center gap-2 text-accent text-sm"><Maskottchen groesse={18} arbeitet />schneidet …</div>}
              </div>
              <div className="px-4 pb-3 space-y-2">
                {perm && <PermissionPrompt key={perm.id} req={perm} onAnswer={(d, msg) => antworten(perm, d, msg)} />}
                <Composer modus="code" eingebettet busy={chat.busy} disabled={!app.modell('code')}
                  placeholder="Was soll mit dem Video passieren? z. B. „Untertitel gelb unten, Pausen raus, 9:16“"
                  onSend={(t) => senden(t)} onStop={() => socket.send({ type: 'interrupt', key })}
                  info={ffmpegFehlt ? <button className="underline text-warn" onClick={() => app.setBereich('skills')}>ffmpeg fehlt – installieren</button> : null} />
              </div>
            </div>

            {/* Untertitel */}
            <aside className="w-80 shrink-0 border-l border-line flex flex-col min-h-0">
              <div className="p-3 flex items-center gap-2 border-b border-line">
                <span className="font-medium text-sm">Untertitel</span>
                {segmente && <span className="klein">{segmente.length}</span>}
                {srtGeaendert && <button className="btn-primary !py-0.5 ml-auto" onClick={() => { socket.send({ type: 'srtSpeichern', id: projekt.id, srt: alsSrt(segmente ?? []) }); setSrtGeaendert(false); }}>Speichern</button>}
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {!segmente && (
                  <div className="klein p-2 space-y-2">
                    <p>Noch keine Untertitel.</p>
                    <button className="btn" disabled={chat.busy || !!whisperFehlt} onClick={() => senden('Erstelle mit der Spracherkennung Untertitel (untertitel.srt) für das neueste Video. Noch nicht einbrennen.')}><IPlus />Mit Spracherkennung erstellen</button>
                    {whisperFehlt && <p>Spracherkennung fehlt – <button className="underline" onClick={() => app.setBereich('skills')}>installieren</button>.</p>}
                  </div>
                )}
                {segmente?.map((s, i) => (
                  <div key={i} className="bg-panel/70 border border-line rounded-lg p-1.5">
                    <button className="klein font-mono hover:text-accent" onClick={() => { if (video.current) { video.current.currentTime = s.start; void video.current.play(); } }}>{zeitText(s.start)} → {zeitText(s.ende)}</button>
                    <textarea value={s.text} rows={Math.max(1, s.text.split('\n').length)} className="w-full bg-transparent outline-none text-[13px] resize-none"
                      onChange={(e) => { const t = e.target.value; setSegmente((l) => l!.map((x, k) => (k === i ? { ...x, text: t } : x))); setSrtGeaendert(true); }} />
                  </div>
                ))}
              </div>
              {segmente && <div className="p-2 border-t border-line">
                <button className="btn w-full justify-center" disabled={chat.busy} onClick={() => senden('Brenne die Untertitel aus untertitel.srt gut lesbar (weiß, schwarzer Rand, unten) in das neueste Video ein.')}>Untertitel einbrennen</button>
              </div>}
            </aside>
          </div>
          <div className="px-3 py-1.5 border-t border-line klein flex gap-3">
            <span>Projekt angelegt {vor(projekt.erstellt)}</span><span className="truncate">Ordner: {projekt.ordner}</span>
          </div>
        </div>
      )}
    </div>
  );
}
