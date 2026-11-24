// Eingabefeld im Stil der Claude-App: großes Feld, „+“-Menü, Modell- und Aufwand-Auswahl, runder Senden-Knopf.
// Wird von Chat und Code benutzt; Code bekommt zusätzlich Ordnerwahl, Rechte-Modus, /Befehle und @Dateien.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Aufwand, ModelInfo, PermissionMode } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { MODELLE_18, modell18Fuer } from '../../../agent-host/src/modelle18';
import { KATALOG, erlaubtIn, ohneLatest } from '../../../agent-host/src/katalog';
import { useApp, dateiUrl, ordnerName, type Modus } from '../shell/app';
import { Aufklapp, MenueTitel } from '../ui/Aufklapp';
import { DiktatKnopf } from './Diktat';
import { IBild, IBlitz, IComputer, IDatei, IGehirn, IHaken, IOrdner, IPfeilHoch, IPlus, IRunter, IStopp, IX } from '../ui/icons';

const MODES: { id: PermissionMode; label: string; hint: string }[] = [
  { id: 'default', label: 'Fragen', hint: 'Fragt vor Änderungen und Befehlen' },
  { id: 'acceptEdits', label: 'Edits automatisch', hint: 'Dateiänderungen ohne Nachfrage' },
  { id: 'plan', label: 'Plan-Modus', hint: 'Nur lesen und planen, nichts ändern' },
];

export const AUFWAND: { id: Aufwand; label: string; hint: string }[] = [
  { id: 'niedrig', label: 'Niedrig', hint: 'Antwortet sofort, ohne nachzudenken' },
  { id: 'mittel', label: 'Mittel', hint: 'Denkt kurz nach (bis ~4K Tokens)' },
  { id: 'hoch', label: 'Hoch', hint: 'Denkt gründlich (bis ~16K Tokens)' },
  { id: 'max', label: 'Max', hint: 'So gründlich wie möglich (bis ~32K)' },
];

export const SLASH = [
  { cmd: '/clear', desc: 'Neuen Chat beginnen' },
  { cmd: '/model', desc: 'Modell wechseln: /model <name>' },
  { cmd: '/compact', desc: 'Verlauf zusammenfassen (Kontext sparen)' },
  { cmd: '/init', desc: 'CLAUDE.md für dieses Projekt erstellen' },
];

const kurzName = (n: string) => n.replace(/:latest$/, '');

export function ModellWahl({ modus }: { modus: Modus }) {
  const app = useApp();
  const aktuell = app.modell(modus);
  if (app.erwachsen) {
    // 18+-Modus: Modell wird automatisch nach Aufwand gewählt (abliterated)
    const m = modell18Fuer(app.aufwand(modus));
    const groesse = Object.entries(MODELLE_18).find(([, x]) => x.tag === m.tag)?.[0] ?? '';
    const da = app.modelle18[groesse];
    return (
      <span className={`chip !cursor-default hover:!bg-transparent ${da ? '!text-err' : '!text-warn'}`} title={da ? 'Im 18+-Modus wird das Modell automatisch nach dem Aufwand gewählt (Niedrig 4B · Mittel 9B · Hoch/Max 35B, wenn der Grafikspeicher reicht – sonst 9B)' : 'Noch nicht geladen – Einstellungen → 18+-Modus'}>
        <span className="font-semibold">18+</span>{m.name.replace('Qwen3.5 abliterated ', 'abliterated ')}{da ? '' : ' (fehlt)'}
      </span>
    );
  }
  const info = app.models.find((m) => m.name === aktuell);
  const fenster = modus === 'code' ? 'code' : 'chat';
  const stufe = KATALOG[fenster][app.aufwand(modus)];
  const erlaubt = app.models.filter((m) => erlaubtIn(fenster, m.name));
  return (
    <Aufklapp ausrichtung="rechts" titel="Modell wählen" knopf={<><span className="text-fg/90">{aktuell === 'auto' ? `✨ ${stufe.modell.name}` : kurzName(aktuell) || (app.models.length ? 'Kein Modell' : !app.verbunden ? 'Startet …' : app.status?.ollama === false ? 'Ollama aus' : 'Modelle laden …')}</span><IRunter groesse={13} /></>}>
      {(zu) => <>
        {app.models.length > 0 && <button className="menuepunkt" onClick={() => { app.setModell(modus, 'auto'); zu(); }}>
          <span className="flex-1 min-w-0"><span className="block">✨ Automatisch</span><span className="block text-[11px] text-muted">Das beste Modell für den Aufwand: {(['niedrig', 'mittel', 'hoch', 'max'] as const).map((a) => `${a[0].toUpperCase()}${a.slice(1)} ${KATALOG[fenster][a].modell.name.replace(/^Qwen3[.\d-]*\s?/, '')}`).filter((x, i, l) => l.indexOf(x) === i).join(' · ')}</span></span>
          {aktuell === 'auto' && <IHaken className="text-accent shrink-0" />}
        </button>}
        <MenueTitel>{modus === 'code' ? `Code-Modelle (${app.status?.dienst ?? 'Ollama'})` : `Alle lokalen Modelle (${app.status?.dienst ?? 'Ollama'})`}</MenueTitel>
        <div className="max-h-80 overflow-y-auto">
          {erlaubt.map((m: ModelInfo) => (
            <button key={m.name} className="menuepunkt" onClick={() => { app.setModell(modus, m.name); zu(); }}>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{kurzName(m.name)}</span>
                  {m.recommended === 'default' && <span className="pille !border-accent/50 text-accent">empfohlen</span>}
                  {m.recommended === 'quality' && <span className="pille text-plan !border-plan/50">gründlich</span>}
                </span>
                <span className="block text-[11px] text-muted">
                  {m.sizeGB} GB{m.ctx ? ` · ${Math.round(m.ctx / 1024)}K Kontext` : ''}{m.denkt ? ' · denkt' : ''}{m.sieht ? ' · sieht Bilder' : ''}
                  {modus === 'code' && m.werkzeuge === false ? ' · kann keine Werkzeuge' : ''}
                </span>
              </span>
              {m.name === aktuell && <IHaken className="text-accent shrink-0" />}
            </button>
          ))}
          {!erlaubt.length && <div className="px-2.5 py-2 klein">{app.models.length ? 'Noch kein Code-Modell – wird bei der ersten Anfrage automatisch geladen.' : 'Keine Modelle – läuft Ollama?'}</div>}
        </div>
        {info && <div className="px-2.5 py-1.5 border-t border-line mt-1 klein">Alles läuft lokal auf deinem PC.</div>}
      </>}
    </Aufklapp>
  );
}

export function AufwandWahl({ modus }: { modus: Modus }) {
  const app = useApp();
  const info = app.models.find((m) => m.name === app.modell(modus));
  const denkt = info?.denkt !== false;
  const a = AUFWAND.find((x) => x.id === app.aufwand(modus))!;
  const fenster = modus === 'code' ? 'code' : 'chat';
  const auto = app.modell(modus) === 'auto' && !app.erwachsen;
  const da = (q: string, v: string) => app.models.some((x) => [q, v].includes(ohneLatest(x.name)));
  const laedt = auto ? app.pulls.find((p) => p.laeuft && p.tag === KATALOG[fenster][a.id].modell.quelle) : undefined;
  return (<>
    {laedt && <span className="chip !cursor-default text-accent" title={`${KATALOG[fenster][a.id].modell.name} wird geladen – bis dahin antwortet ein vorhandenes Modell`}><span className="inline-block w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />{laedt.gesamt ? `${Math.round((laedt.geladen / laedt.gesamt) * 100)} %` : 'lädt'}</span>}
    <Aufklapp ausrichtung="rechts" deaktiviert={!denkt} titel={denkt ? 'Aufwand: wie lange das Modell nachdenkt' : 'Dieses Modell kann nicht nachdenken'}
      knopf={<>{a.id === 'niedrig' ? <IBlitz groesse={14} /> : <IGehirn groesse={14} />}<span className="text-muted">{denkt ? a.label : 'Aus'}</span></>}>
      {(zu) => <>
        <MenueTitel>Aufwand</MenueTitel>
        {AUFWAND.map((x) => (
          <button key={x.id} className="menuepunkt" onClick={() => { app.setAufwand(modus, x.id); zu(); }}>
            <span className="flex-1"><span className="block">{x.label}{auto && <span className="text-muted"> · {KATALOG[fenster][x.id].modell.name}{da(KATALOG[fenster][x.id].modell.quelle, KATALOG[fenster][x.id].modell.variante) ? '' : ' (wird geladen)'}</span>}</span><span className="block text-[11px] text-muted">{x.hint}{KATALOG[fenster][x.id].unteragenten ? ` · bis ${KATALOG[fenster][x.id].unteragenten} Unteragent${KATALOG[fenster][x.id].unteragenten > 1 ? 'en' : ''}` : ''}</span></span>
            {x.id === a.id && <IHaken className="text-accent" />}
          </button>
        ))}
      </>}
    </Aufklapp>
  </>
  );
}

export function OrdnerWahl() {
  const app = useApp();
  return (
    <Aufklapp richtung="oben" titel="Projektordner" knopf={<><IOrdner groesse={14} /><span className="max-w-48 truncate">{app.projekt ? ordnerName(app.projekt) : 'Ordner auswählen'}</span><IRunter groesse={13} /></>}>
      {(zu) => <>
        <MenueTitel>Projekte</MenueTitel>
        <div className="max-h-72 overflow-y-auto">
          {app.projekte.map((p) => (
            <div key={p} className="group flex items-center">
              <button className="menuepunkt flex-1 min-w-0" title={p} onClick={() => { app.setProjekt(p); zu(); }}>
                <IOrdner groesse={14} className="text-muted shrink-0" /><span className="truncate flex-1">{ordnerName(p)}</span>
                {p === app.projekt && <IHaken className="text-accent shrink-0" />}
              </button>
              <button title="Aus der Liste entfernen" className="opacity-0 group-hover:opacity-100 px-1.5 text-muted hover:text-err"
                onClick={() => { socket.send({ type: 'removeProject', path: p }); if (p === app.projekt) app.setProjekt(undefined); }}><IX groesse={13} /></button>
            </div>
          ))}
        </div>
        <button className="menuepunkt border-t border-line mt-1" onClick={() => { socket.send({ type: 'pickFolder' }); zu(); }}><IPlus groesse={14} />Ordner hinzufügen …</button>
      </>}
    </Aufklapp>
  );
}

export interface Anhang { pfad: string; original: string; bild: boolean }
const istBild = (p: string) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(p);

export function Composer(props: {
  modus: 'chat' | 'code';
  busy: boolean; disabled?: boolean; placeholder?: string;
  onSend: (t: string, anhaenge: Anhang[]) => void; onStop: () => void;
  // nur Code:
  mode?: PermissionMode; onMode?: (m: PermissionMode) => void;
  onFileQuery?: (q: string) => void; files?: string[];
  /** eigene Slash-Befehle (.claude/commands) */
  extraBefehle?: { cmd: string; desc: string }[];
  /** kleine Info rechts unter dem Feld (Kontext, tok/s) */
  info?: ReactNode;
  /** Schnitt-Modus: keine Ordnerwahl, kein Einfügen aus der Galerie */
  eingebettet?: boolean;
}) {
  const app = useApp();
  const [text, setText] = useState('');
  const [anhaenge, setAnhaenge] = useState<Anhang[]>([]);
  const [dateiAuswahl, setDateiAuswahl] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const code = props.modus === 'code';
  const suggestions = code && text.startsWith('/') && !text.includes(' ') ? [...SLASH, ...(props.extraBefehle ?? []).filter((e) => !SLASH.some((s) => s.cmd === e.cmd))].filter((s) => s.cmd.startsWith(text)) : [];
  const mode = MODES.find((m) => m.id === (props.mode ?? 'default'))!;
  const at = code ? /(?:^|\s)@([^\s@]*)$/.exec(text) : null;
  const dateien = at && props.files ? props.files.slice(0, 8) : [];
  useEffect(() => { if (at) props.onFileQuery?.(at[1]); setDateiAuswahl(0); }, [at?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const nimmDatei = (f: string) => { setText(text.replace(/@([^\s@]*)$/, `@${f} `)); ref.current?.focus(); };

  // Anhänge aus dem Datei-Dialog und aus der Galerie („An Chat“/„An Code“)
  useEffect(() => socket.on((m) => {
    if (m.type === 'dateiGewaehlt' && m.zweck === (props.eingebettet ? 'schnitt' : props.modus)) {
      if (code) setText((t) => `${t}${t && !t.endsWith(' ') ? ' ' : ''}${m.original} `);
      else setAnhaenge((a) => [...a, { pfad: m.kopie, original: m.original, bild: istBild(m.kopie) }]);
      ref.current?.focus();
    }
  }), [code, props.modus]);
  useEffect(() => {
    const e = app.einfuegen;
    if (!e || e.ziel !== props.modus || props.eingebettet) return;
    if (e.text) setText((t) => (t ? `${t}\n${e.text}` : e.text!));
    if (e.bild) {
      if (code) setText((t) => `${t}${t ? ' ' : ''}${e.bild} `);
      else setAnhaenge((a) => [...a, { pfad: e.bild!, original: e.bild!, bild: true }]);
    }
    setTimeout(() => ref.current?.focus(), 50);
  }, [app.einfuegen?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => {
    const t = text.trim();
    if ((!t && !anhaenge.length) || props.busy || props.disabled) return;
    props.onSend(t, anhaenge); setText(''); setAnhaenge([]);
  };
  const naechsterModus = () => props.onMode?.(MODES[(MODES.indexOf(mode) + 1) % MODES.length].id);

  return (
    <div className="relative">
      {dateien.length > 0 && (
        <div className="menue bottom-full mb-1.5 left-0 right-0 font-mono text-[13px]">
          {dateien.map((f, i) => (
            <button key={f} className={`menuepunkt ${i === dateiAuswahl ? 'bg-hover text-accent' : ''}`} onMouseDown={(e) => { e.preventDefault(); nimmDatei(f); }}><IDatei groesse={14} />{f}</button>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="menue bottom-full mb-1.5 left-0 right-0 text-[13px]">
          {suggestions.map((s) => (
            <button key={s.cmd} className="menuepunkt" onClick={() => { setText(s.cmd + ' '); ref.current?.focus(); }}>
              <span className="text-accent font-mono">{s.cmd}</span><span className="text-muted">{s.desc}</span>
            </button>
          ))}
        </div>
      )}
      <div className={`eingabefeld ${app.erwachsen ? '!border-err/50' : ''}`}>
        {anhaenge.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {anhaenge.map((a, i) => (
              <div key={a.pfad} className="relative group">
                {a.bild ? <img src={dateiUrl(a.pfad)} alt="" className="h-16 w-16 object-cover rounded-lg border border-line" />
                  : <div className="h-16 px-3 rounded-lg border border-line grid place-items-center text-xs text-muted max-w-40 truncate"><IDatei />{a.original.split(/[\\/]/).pop()}</div>}
                <button className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-bg border border-line grid place-items-center opacity-0 group-hover:opacity-100"
                  onClick={() => setAnhaenge((x) => x.filter((_, k) => k !== i))}><IX groesse={11} /></button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={ref} value={text} rows={Math.min(12, Math.max(1, text.split('\n').length))}
          disabled={props.disabled}
          placeholder={props.placeholder ?? 'Beschreibe eine Aufgabe oder stelle eine Frage'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (dateien.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setDateiAuswahl((i) => (i + (e.key === 'ArrowDown' ? 1 : dateien.length - 1)) % dateien.length); return; }
            if (dateien.length && ((e.key === 'Tab' && !e.shiftKey) || e.key === 'Enter')) { e.preventDefault(); nimmDatei(dateien[dateiAuswahl]); return; }
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
            if (code && e.key === 'Tab' && e.shiftKey) { e.preventDefault(); naechsterModus(); }
            if (e.key === 'Escape' && props.busy) props.onStop();
          }}
          className="w-full bg-transparent px-4 pt-3.5 pb-1.5 resize-none outline-none text-[14.5px] placeholder:text-muted/80 min-h-[52px]"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <Aufklapp className="rundknopf hover:bg-hover text-muted hover:text-fg" titel="Hinzufügen" knopf={<IPlus groesse={18} />}>
            {(zu) => <>
              <button className="menuepunkt" onClick={() => { socket.send({ type: 'dateiWaehlen', zweck: props.eingebettet ? 'schnitt' : props.modus, nurBilder: !code }); zu(); }}>
                {code ? <><IDatei groesse={15} />Datei anhängen (Pfad einfügen)</> : <><IBild groesse={15} />Bild vom PC anhängen</>}
              </button>
              <button className="menuepunkt" disabled={!app.bilder.length} onClick={() => { app.setModus('bilder'); zu(); }}><IBild groesse={15} />Bild aus der Galerie …</button>
              {code && <>
                <div className="border-t border-line my-1" />
                <button className="menuepunkt" onClick={() => { props.onSend('/compact', []); zu(); }}><span className="font-mono text-accent w-[15px]">/</span>Verlauf komprimieren</button>
                <button className="menuepunkt" onClick={() => { props.onSend('/init', []); zu(); }}><span className="font-mono text-accent w-[15px]">/</span>CLAUDE.md erstellen</button>
              </>}
            </>}
          </Aufklapp>
          {code && (
            <button type="button" title={`${mode.hint} · Shift+Tab`} onClick={naechsterModus}
              className={`chip !text-[12px] ${mode.id === 'plan' ? '!text-plan' : mode.id === 'acceptEdits' ? '!text-accent' : ''}`}>
              {mode.label}
            </button>
          )}
          <div className="ml-auto flex items-center gap-0.5">
            <DiktatKnopf deaktiviert={props.disabled} onText={(t) => { setText((x) => (x ? `${x} ${t}` : t)); ref.current?.focus(); }} />
            <AufwandWahl modus={props.modus} />
            <ModellWahl modus={props.modus} />
            {props.busy
              ? <button className="rundknopf bg-fg text-bg ml-1" title="Stopp (Esc)" onClick={props.onStop}><IStopp groesse={14} /></button>
              : <button className="rundknopf bg-accent text-on-accent ml-1 hover:brightness-110" title="Senden (Enter)" disabled={(!text.trim() && !anhaenge.length) || props.disabled} onClick={submit}><IPfeilHoch groesse={17} /></button>}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1 mt-1.5 px-1 text-muted">
        <span className="chip !cursor-default hover:!bg-transparent"><IComputer groesse={14} />Dieser Computer</span>
        {code && !props.eingebettet && <OrdnerWahl />}
        <span className="ml-auto text-[11.5px] font-mono">{props.info}</span>
      </div>
    </div>
  );
}
