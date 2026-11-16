// Haupt-Hülle im Stil der Claude-App: Titelzeile mit Modus-Umschalter (Chat · Code · Bilder), einklappbare
// Seitenleiste, Bereiche (AIRIS-KID, Vorschau, Einstellungen, Artefakte). Alles bleibt gemountet (Antworten laufen weiter).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import CodeTab, { Palette, type PaletteEintrag } from './App';
import { ChatTab } from './chat/ChatTab';
import { BilderTab } from './bilder/BilderTab';
import { SchnittTab } from './schnitt/SchnittTab';
import { AnimeStudio } from './anime/AnimeStudio';
import { SkillTree } from './skills/SkillTree';
import { KidTab } from './kid/KidTab';
import { VorschauTab } from './vorschau/VorschauTab';
import { EinstellungenTab } from './settings/EinstellungenTab';
import { UpdateBanner } from './settings/Updates';
import { AppProvider, useApp, neuerSchluessel, ordnerName, vor, type Modus } from './shell/app';
import { Seitenleiste } from './shell/Seitenleiste';
import { Artefakte } from './shell/Artefakte';
import { SlaveAnzeige, SlaveProvider } from './code/SlaveMode';
import { IBild, IChat, ICode, IPfote, IRakete, ISeitenleiste, ISchere } from './ui/icons';
import { socket } from './lib/socket';
import { ErwachsenKnopf } from './settings/Erwachsen';

const MODI: { id: Modus; name: string; icon: ReactNode }[] = [
  { id: 'chat', name: 'Chat', icon: <IChat groesse={15} /> },
  { id: 'code', name: 'Code', icon: <ICode groesse={15} /> },
  { id: 'bilder', name: 'Bilder', icon: <IBild groesse={15} /> },
  { id: 'schnitt', name: 'Schnitt', icon: <ISchere groesse={15} /> },
  { id: 'anime', name: 'Anime', icon: <span className="text-[13px] leading-none">🌸</span> },
];

/** Moduswahl mit gleitender Markierung: die Hervorhebung wandert zum gewählten Modus. */
function ModusWahl({ aktiv, onWahl }: { aktiv: Modus | null; onWahl: (m: Modus) => void }) {
  const knoepfe = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pos, setPos] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = aktiv ? knoepfe.current[aktiv] : null;
    setPos(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
  }, [aktiv]);
  return (
    <div className="relative flex items-center gap-0.5 bg-bg/70 rounded-xl p-0.5 border border-line/60">
      {pos && <span aria-hidden className="absolute top-0.5 bottom-0.5 rounded-lg bg-panel border border-line shadow-sm transition-[left,width] duration-300 ease-[cubic-bezier(.3,.8,.3,1)] motion-reduce:transition-none"
        style={{ left: pos.x, width: pos.w }} />}
      {MODI.map((m, i) => (
        <button key={m.id} ref={(el) => { knoepfe.current[m.id] = el; }} title={`${m.name} (Strg+${m.id === 'schnitt' ? 6 : m.id === 'anime' ? 8 : i + 1})`} onClick={() => onWahl(m.id)}
          className={`segment relative z-[1] ${aktiv === m.id ? '!text-fg' : ''}`}>{m.icon}{m.name}</button>
      ))}
    </div>
  );
}

function Huelle() {
  const app = useApp();
  const [suche, setSuche] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return;
      const t = e.key.toLowerCase();
      if (/^[1-3]$/.test(t)) { e.preventDefault(); app.setModus(MODI[+t - 1].id); }
      if (t === '4') { e.preventDefault(); app.setBereich(app.bereich === 'kid' ? null : 'kid'); }
      if (t === '5') { e.preventDefault(); app.setBereich(app.bereich === 'vorschau' ? null : 'vorschau'); }
      if (t === '6') { e.preventDefault(); app.setModus('schnitt'); }
      if (t === '8') { e.preventDefault(); app.setModus('anime'); }
      if (t === '7') { e.preventDefault(); app.setBereich(app.bereich === 'skills' ? null : 'skills'); }
      if (t === 'n') { e.preventDefault(); if (app.modus === 'chat') app.setChatAktiv(neuerSchluessel('c')); if (app.modus === 'code') app.setCodeAktiv(neuerSchluessel()); app.setModus(app.modus); }
      if (t === 'f' && !(e.target as HTMLElement)?.closest?.('input, textarea')) { e.preventDefault(); setSuche(true); }
      if (t === 'b') { e.preventDefault(); app.setSeitenleiste(!app.seitenleiste); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [app]);

  // Suche über Chats, Code-Sitzungen aller Projekte und Bild-Prompts
  const eintraege: PaletteEintrag[] = suche ? [
    ...app.chats.map((c) => ({ titel: c.titel, info: `Chat · ${vor(c.aktualisiert)}`, aktion: () => { app.setChatAktiv(c.id); app.setModus('chat'); } })),
    ...Object.entries(app.sitzungen).flatMap(([cwd, liste]) => liste.map((s) => ({
      titel: s.title, info: `Code · ${ordnerName(cwd)} · ${vor(s.updatedAt)}`,
      aktion: () => { if (cwd !== app.projekt) app.setProjekt(cwd); setTimeout(() => app.setCodeAktiv(s.sessionId), 0); app.setModus('code'); },
    }))),
    ...app.bilder.map((b) => ({ titel: b.prompt, info: `Bild · ${vor(b.erstellt)}`, aktion: () => app.schickeAn('bilder', { text: b.prompt }) })),
  ] : [];
  useEffect(() => { if (suche) for (const p of app.projekte) socket.send({ type: 'listSessions', cwd: p }); }, [suche]); // eslint-disable-line react-hooks/exhaustive-deps

  const sichtbar = (m: Modus) => !app.bereich && app.modus === m;
  const bereich = app.bereich;

  return (
    <div className="h-screen flex flex-col bg-bg text-fg">
      <UpdateBanner />
      <header className="h-11 shrink-0 flex items-center gap-2 px-2 border-b border-line bg-side">
        <button className="rundknopf hover:bg-hover text-muted hover:text-fg" title="Seitenleiste (Strg+B)" onClick={() => app.setSeitenleiste(!app.seitenleiste)}><ISeitenleiste /></button>
        <ModusWahl aktiv={bereich ? null : app.modus} onWahl={app.setModus} />
        <div className="ml-2 text-[13px] text-muted truncate min-w-0">{app.titel}</div>
        <div className="ml-auto flex items-center gap-1.5">
          {!bereich && app.modus !== 'bilder' && <SlaveAnzeige />}
          <ErwachsenKnopf />
          {/* KID & Vorschau stehen in der Seitenleiste – hier nur, wenn sie eingeklappt ist */}
          {!app.seitenleiste && <>
            <button title="AIRIS-KID (Strg+4)" onClick={() => app.setBereich(bereich === 'kid' ? null : 'kid')} className={`rundknopf hover:bg-hover ${bereich === 'kid' ? 'text-fg bg-hover' : 'text-muted'}`}><IPfote groesse={16} /></button>
            <button title="Vorschau & Prozesse (Strg+5)" onClick={() => app.setBereich(bereich === 'vorschau' ? null : 'vorschau')} className={`rundknopf hover:bg-hover ${bereich === 'vorschau' ? 'text-fg bg-hover' : 'text-muted'}`}><IRakete groesse={16} /></button>
          </>}
        </div>
      </header>
      <div className="flex-1 flex min-h-0">
        {app.seitenleiste && <Seitenleiste onSuche={() => setSuche(true)} />}
        <main className="flex-1 min-w-0 relative">
          <div className={`absolute inset-0 ${sichtbar('chat') ? '' : 'hidden'}`}><ChatTab /></div>
          <div className={`absolute inset-0 ${sichtbar('code') ? '' : 'hidden'}`}><CodeTab /></div>
          <div className={`absolute inset-0 ${sichtbar('bilder') ? '' : 'hidden'}`}><BilderTab /></div>
          <div className={`absolute inset-0 ${bereich === 'kid' ? '' : 'hidden'}`}><KidTab sichtbar={bereich === 'kid'} /></div>
          <div className={`absolute inset-0 ${bereich === 'vorschau' ? '' : 'hidden'}`}><VorschauTab sichtbar={bereich === 'vorschau'} /></div>
          <div className={`absolute inset-0 ${bereich === 'einstellungen' ? '' : 'hidden'}`}><EinstellungenTab /></div>
          <div className={`absolute inset-0 ${sichtbar('schnitt') ? '' : 'hidden'}`}><SchnittTab sichtbar={sichtbar('schnitt')} /></div>
          <div className={`absolute inset-0 ${sichtbar('anime') ? '' : 'hidden'}`}><AnimeStudio /></div>
          {bereich === 'skills' && <div className="absolute inset-0"><SkillTree /></div>}
          {bereich === 'artefakte' && <div className="absolute inset-0"><Artefakte /></div>}
        </main>
      </div>
      {suche && <Palette eintraege={eintraege} zu={() => setSuche(false)} platzhalter="Chats, Code-Sitzungen und Bilder durchsuchen …" />}
    </div>
  );
}

function MitSlave() {
  const app = useApp();
  return <SlaveProvider maxTps={app.maxTps}><Huelle /></SlaveProvider>;
}

export default function AppShell() {
  return <AppProvider><MitSlave /></AppProvider>;
}
