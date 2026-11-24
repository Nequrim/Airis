// App-Einstellungen: in Gruppen geordnet, Inhaltsverzeichnis links mit Symbolen und Suche (Klick springt hin, der sichtbare
// Abschnitt ist markiert).
import { DownloadsBereich } from '../einrichtung/DownloadListe';
import { GpuVerbundBereich } from '../einrichtung/GpuVerbund';
import { HardwareBereich } from '../einrichtung/Hardware';
import { LorasBereich } from './Loras';
import { FeintuningBereich } from './Feintuning';
import { KatalogBereich } from './Katalog';
import { PcSteuerungBereich } from './PcSteuerung';
import { FernzugriffBereich } from './Fernzugriff';
import { Netz3dBereich } from './Netz3d';
import { AirisPcBereich } from './AirisPc';
import { KontextBereich } from './Kontext';
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { IAuge, IBild, IBlitz, IComputer, IDownload, IGamepad, IGehirn, IHaken, IKette, INochmal, IOrdner, IPfote, IRakete, ISchild, ISchloss, IStern, IStift, ISuche, IUpdate, IWellen, IWuerfel, IAnpassen } from '../ui/icons';
import { DesignEditor } from './DesignEditor';
import { UpdatesBereich } from './Updates';
import { BildKiBereich } from './BildKi';
import { ErwachsenBereich } from './Erwachsen';
import { GedaechtnisBereich } from './Gedaechtnis';
import { ErweiterungenBereich } from './Erweiterungen';
import { SpeicherplatzBereich } from './Speicherplatz';
import { DesktopFigurBereich } from './DesktopFigur';
import { SelbsttestBereich } from './Selbsttest';
import { AuftraegeBereich } from './Auftraege';
import { PruefstandBereich } from './Pruefstand';

type Icon = ComponentType<{ groesse?: number; className?: string }>;
interface Abschnitt { id: string; titel: string; icon: Icon; gruppe: Gruppe; inhalt: ReactNode; gefahr?: boolean }
const GRUPPEN = ['Allgemein', 'KI & Modelle', 'Hardware & GPUs', 'Bild, 3D & Medien', 'PC & Fernzugriff', 'Prüfen', 'Erweitert'] as const;
type Gruppe = typeof GRUPPEN[number];

const ABSCHNITTE: Abschnitt[] = [
  { id: 'design', titel: 'Design', icon: IStift, gruppe: 'Allgemein', inhalt: <>
    <p className="klein mb-3">Wähle eine Vorlage und passe jeden Bereich mit den RGB-Reglern an. Änderungen gelten sofort und bleiben bei Updates erhalten.</p>
    <DesignEditor />
  </> },
  { id: 'updates', titel: 'Updates', icon: IUpdate, gruppe: 'Allgemein', inhalt: <UpdatesBereich /> },
  { id: 'selbsttest', titel: 'Selbsttest', icon: IHaken, gruppe: 'Prüfen', inhalt: <SelbsttestBereich /> },
  { id: 'pruefstand', titel: 'Prüfstand', icon: IAuge, gruppe: 'Prüfen', inhalt: <PruefstandBereich /> },
  { id: 'auftraege', titel: 'Geplante Aufträge', icon: INochmal, gruppe: 'Allgemein', inhalt: <AuftraegeBereich /> },
  { id: 'gedaechtnis', titel: 'Gedächtnis', icon: IGehirn, gruppe: 'Allgemein', inhalt: <GedaechtnisBereich /> },
  { id: 'erweiterungen', titel: 'Agenten & Erweiterungen', icon: IRakete, gruppe: 'KI & Modelle', inhalt: <ErweiterungenBereich /> },
  { id: 'figur', titel: 'Desktop-Figur', icon: IPfote, gruppe: 'Allgemein', inhalt: <DesktopFigurBereich /> },
  { id: 'kontext', titel: 'Kontext & Tempo', icon: IBlitz, gruppe: 'KI & Modelle', inhalt: <KontextBereich /> },
  { id: 'bildki', titel: 'Bild-KI', icon: IBild, gruppe: 'Bild, 3D & Medien', inhalt: <BildKiBereich /> },
  { id: 'downloads', titel: 'Modelle & Downloads', icon: IDownload, gruppe: 'KI & Modelle', inhalt: <DownloadsBereich /> },
  { id: 'speicher', titel: 'Speicherplatz', icon: IOrdner, gruppe: 'Hardware & GPUs', inhalt: <SpeicherplatzBereich /> },
  { id: 'katalog', titel: 'Modelle je Fenster', icon: IKette, gruppe: 'KI & Modelle', inhalt: <KatalogBereich /> },
  { id: 'hardware', titel: 'Hardware & GPUs', icon: IComputer, gruppe: 'Hardware & GPUs', inhalt: <HardwareBereich /> },
  { id: 'gpuverbund', titel: 'GPU-Verbund', icon: IWellen, gruppe: 'Hardware & GPUs', inhalt: <GpuVerbundBereich /> },
  { id: 'pc', titel: 'PC-Steuerung', icon: IGamepad, gruppe: 'PC & Fernzugriff', inhalt: <PcSteuerungBereich /> },
  { id: 'fern', titel: 'Fernzugriff', icon: IComputer, gruppe: 'PC & Fernzugriff', inhalt: <FernzugriffBereich /> },
  { id: 'netz3d', titel: '3D-Rechner im Netz', icon: IWuerfel, gruppe: 'Bild, 3D & Medien', inhalt: <Netz3dBereich /> },
  { id: 'airispc', titel: 'AIRIS-PC', icon: ISchloss, gruppe: 'PC & Fernzugriff', inhalt: <AirisPcBereich /> },
  { id: 'loras', titel: 'LoRAs', icon: IStern, gruppe: 'Bild, 3D & Medien', inhalt: <LorasBereich /> },
  { id: 'feintuning', titel: 'Sprachmodell feintunen', icon: IAnpassen, gruppe: 'KI & Modelle', inhalt: <FeintuningBereich /> },
  { id: 'erwachsen', titel: '18+-Modus', icon: ISchild, gruppe: 'Erweitert', inhalt: <ErwachsenBereich />, gefahr: true },
  { id: 'info', titel: 'Über AIRIS', icon: ISchild, gruppe: 'Allgemein', inhalt: <div className="text-sm space-y-1">
    <p>Coding-Agent: Claude Code (Agent SDK) mit lokalen Modellen über llama.cpp (AIRIS-LLM) bzw. Ollama – komplett offline.</p>
    <p>AIRIS-KID: lernende KI mit eigenem Gehirn, Avatar, Kamera und Regeln.</p>
    <p>Skills: 47 Fachgebiete (Blender-3D, Videoschnitt, Dokumente, Spiele …) sind immer aktiv – die KI nutzt sie in Chat und Code automatisch. Eigene Agenten, Skills und MCP-Server wie bei Claude Code: Einstellungen → Agenten & Erweiterungen.</p>
    <p>Desktop-Figur: Idee nach Capri (github.com/lachydotmcg/capri-desktop, © Lachy, PolyForm Noncommercial) – eigene Umsetzung und eigene Figur.</p>
    <p>Anime, Videoschnitt, Training und Vorlesen laufen über den Chat – einfach sagen, was du möchtest.</p>
    <p className="klein">Tastenkürzel: Strg+1–3 Chat/Code/Bilder · Strg+4 KID · Strg+5 Vorschau · Strg+K Befehle · Strg+F Suchen · Shift+Tab Rechte-Modus · Esc stoppen</p>
  </div> },
];

export function EinstellungenTab() {
  const box = useRef<HTMLDivElement>(null);
  const [aktiv, setAktiv] = useState(ABSCHNITTE[0].id);
  const [suche, setSuche] = useState('');
  const gefiltert = useMemo(() => {
    const q = suche.trim().toLowerCase();
    return q ? ABSCHNITTE.filter((a) => `${a.titel} ${a.gruppe}`.toLowerCase().includes(q)) : ABSCHNITTE;
  }, [suche]);
  // in Gruppen-Reihenfolge, damit Liste und Inhalt übereinstimmen
  const reihe = useMemo(() => GRUPPEN.flatMap((g) => gefiltert.filter((a) => a.gruppe === g).map((a) => ({ ...a }))), [gefiltert]);

  // Sichtbaren Abschnitt markieren
  useEffect(() => {
    const wurzel = box.current;
    if (!wurzel) return;
    const beob = new IntersectionObserver((eintraege) => {
      const sichtbar = eintraege.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (sichtbar) setAktiv(sichtbar.target.id.replace('einst-', ''));
    }, { root: wurzel, rootMargin: '0px 0px -60% 0px' });
    for (const a of reihe) { const el = document.getElementById(`einst-${a.id}`); if (el) beob.observe(el); }
    return () => beob.disconnect();
  }, [reihe]);

  const springe = (id: string) => {
    setAktiv(id);
    document.getElementById(`einst-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="h-full flex min-h-0">
      <nav className="w-60 shrink-0 border-r border-line p-3 hidden md:flex flex-col min-h-0" aria-label="Einstellungen">
        <div className="px-2.5 pb-2 font-semibold">Einstellungen</div>
        <label className="flex items-center gap-2 mx-1 mb-2 px-2.5 h-8 rounded-lg bg-bg border border-line focus-within:border-accent/60 transition-colors">
          <ISuche groesse={14} className="text-muted" />
          <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Suchen …" className="bg-transparent outline-none text-[13px] flex-1 min-w-0" />
        </label>
        <div className="overflow-y-auto min-h-0 space-y-3 pr-1">
          {GRUPPEN.map((g) => {
            const teil = reihe.filter((a) => a.gruppe === g);
            if (!teil.length) return null;
            return (
              <div key={g}>
                <div className="px-2.5 pb-1 text-[11px] uppercase tracking-wide text-muted/80">{g}</div>
                {teil.map((a) => (
                  <button key={a.id} onClick={() => springe(a.id)} aria-current={aktiv === a.id ? 'true' : undefined}
                    className={`navpunkt ${aktiv === a.id ? 'navpunkt-an' : ''} ${a.gefahr ? '!text-err/90' : ''}`}>
                    <a.icon groesse={15} className={aktiv === a.id ? 'text-accent' : 'text-muted'} />{a.titel}
                  </button>
                ))}
              </div>
            );
          })}
          {!reihe.length && <div className="klein px-2.5">Nichts gefunden.</div>}
        </div>
      </nav>
      <div ref={box} className="flex-1 min-w-0 overflow-y-auto">
        <div className="p-5 space-y-5 max-w-4xl mx-auto">
          {GRUPPEN.map((g) => {
            const teil = reihe.filter((a) => a.gruppe === g);
            if (!teil.length) return null;
            return (
              <div key={g} className="space-y-4">
                <h1 className="text-[13px] uppercase tracking-wide text-muted pt-2">{g}</h1>
                {teil.map((a) => (
                  <section key={a.id} id={`einst-${a.id}`} className={`karte scroll-mt-4 einblenden ${a.gefahr ? '!border-err/40' : ''}`}>
                    <h2 className="font-semibold mb-3 flex items-center gap-2"><a.icon groesse={17} className={a.gefahr ? 'text-err' : 'text-accent'} />{a.titel}</h2>
                    {a.inhalt}
                  </section>
                ))}
              </div>
            );
          })}
          <div className="h-[40vh]" />
        </div>
      </div>
    </div>
  );
}
