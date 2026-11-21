// App-Einstellungen mit Inhaltsverzeichnis links (Klick springt hin, der sichtbare Abschnitt ist markiert).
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
import { useEffect, useRef, useState, type ReactNode } from 'react';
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

interface Abschnitt { id: string; titel: string; icon: string; inhalt: ReactNode; gefahr?: boolean }

const ABSCHNITTE: Abschnitt[] = [
  { id: 'design', titel: 'Design', icon: '🎨', inhalt: <>
    <p className="klein mb-3">Wähle eine Vorlage und passe jeden Bereich mit den RGB-Reglern an. Änderungen gelten sofort und bleiben bei Updates erhalten.</p>
    <DesignEditor />
  </> },
  { id: 'updates', titel: 'Updates', icon: '🔄', inhalt: <UpdatesBereich /> },
  { id: 'selbsttest', titel: 'Selbsttest', icon: '🩺', inhalt: <SelbsttestBereich /> },
  { id: 'pruefstand', titel: 'Prüfstand', icon: '🧪', inhalt: <PruefstandBereich /> },
  { id: 'auftraege', titel: 'Geplante Aufträge', icon: '⏰', inhalt: <AuftraegeBereich /> },
  { id: 'gedaechtnis', titel: 'Gedächtnis', icon: '🧠', inhalt: <GedaechtnisBereich /> },
  { id: 'erweiterungen', titel: 'Agenten & Erweiterungen', icon: '🤖', inhalt: <ErweiterungenBereich /> },
  { id: 'figur', titel: 'Desktop-Figur', icon: '🐺', inhalt: <DesktopFigurBereich /> },
  { id: 'kontext', titel: 'Kontext & Tempo', icon: '⚡', inhalt: <KontextBereich /> },
  { id: 'bildki', titel: 'Bild-KI', icon: '🖼️', inhalt: <BildKiBereich /> },
  { id: 'downloads', titel: 'Modelle & Downloads', icon: '⬇️', inhalt: <DownloadsBereich /> },
  { id: 'speicher', titel: 'Speicherplatz', icon: '💾', inhalt: <SpeicherplatzBereich /> },
  { id: 'katalog', titel: 'Modelle je Fenster', icon: '🧭', inhalt: <KatalogBereich /> },
  { id: 'hardware', titel: 'Hardware & GPUs', icon: '🖥️', inhalt: <HardwareBereich /> },
  { id: 'gpuverbund', titel: 'GPU-Verbund', icon: '🧮', inhalt: <GpuVerbundBereich /> },
  { id: 'pc', titel: 'PC-Steuerung', icon: '🕹️', inhalt: <PcSteuerungBereich /> },
  { id: 'fern', titel: 'Fernzugriff', icon: '🖥️', inhalt: <FernzugriffBereich /> },
  { id: 'netz3d', titel: '3D-Rechner im Netz', icon: '🌐', inhalt: <Netz3dBereich /> },
  { id: 'airispc', titel: 'AIRIS-PC', icon: '🧪', inhalt: <AirisPcBereich /> },
  { id: 'loras', titel: 'LoRAs', icon: '🧩', inhalt: <LorasBereich /> },
  { id: 'feintuning', titel: 'Sprachmodell feintunen', icon: '🎓', inhalt: <FeintuningBereich /> },
  { id: 'erwachsen', titel: '18+-Modus', icon: '🔞', inhalt: <ErwachsenBereich />, gefahr: true },
  { id: 'info', titel: 'Über AIRIS', icon: 'ℹ️', inhalt: <div className="text-sm space-y-1">
    <p>Coding-Agent: Claude Code (Agent SDK) mit lokalen Modellen über Ollama – komplett offline.</p>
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

  // Sichtbaren Abschnitt markieren
  useEffect(() => {
    const wurzel = box.current;
    if (!wurzel) return;
    const beob = new IntersectionObserver((eintraege) => {
      const sichtbar = eintraege.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (sichtbar) setAktiv(sichtbar.target.id.replace('einst-', ''));
    }, { root: wurzel, rootMargin: '0px 0px -60% 0px' });
    for (const a of ABSCHNITTE) { const el = document.getElementById(`einst-${a.id}`); if (el) beob.observe(el); }
    return () => beob.disconnect();
  }, []);

  const springe = (id: string) => {
    setAktiv(id);
    document.getElementById(`einst-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="h-full flex min-h-0">
      <nav className="w-52 shrink-0 border-r border-line p-3 space-y-0.5 hidden md:block">
        <div className="px-2.5 pb-2 font-semibold">Einstellungen</div>
        {ABSCHNITTE.map((a) => (
          <button key={a.id} onClick={() => springe(a.id)}
            className={`navpunkt ${aktiv === a.id ? 'navpunkt-an' : ''} ${a.gefahr ? '!text-err/90' : ''}`}>
            <span className="w-5 text-center">{a.icon}</span>{a.titel}
          </button>
        ))}
      </nav>
      <div ref={box} className="flex-1 min-w-0 overflow-y-auto">
        <div className="p-5 space-y-5 max-w-4xl mx-auto">
          {ABSCHNITTE.map((a) => (
            <section key={a.id} id={`einst-${a.id}`} className={`karte scroll-mt-4 ${a.gefahr ? '!border-err/40' : ''}`}>
              <h2 className="font-semibold mb-2">{a.icon} {a.titel}</h2>
              {a.inhalt}
            </section>
          ))}
          <div className="h-[40vh]" />
        </div>
      </div>
    </div>
  );
}
