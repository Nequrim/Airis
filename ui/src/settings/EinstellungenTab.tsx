// App-Einstellungen: Design (RGB), Updates, Bild-KI, Info.
import { DesignEditor } from './DesignEditor';
import { UpdatesBereich } from './Updates';
import { BildKiBereich } from './BildKi';
import { ErwachsenBereich } from './Erwachsen';
import { GedaechtnisBereich } from './Gedaechtnis';

export function EinstellungenTab() {
  return (
    <div className="h-full overflow-y-auto">
      <header className="h-12 border-b border-line flex items-center px-5 sticky top-0 bg-bg/95 backdrop-blur z-10">
        <h1 className="font-semibold">Einstellungen</h1>
      </header>
      <div className="p-5 space-y-5 max-w-4xl mx-auto">
        <section className="karte">
          <h2 className="font-semibold mb-1">🎨 Design</h2>
          <p className="klein mb-3">Wähle eine Vorlage und passe jeden Bereich mit den RGB-Reglern an. Änderungen gelten sofort und bleiben bei Updates erhalten.</p>
          <DesignEditor />
        </section>
        <section className="karte">
          <h2 className="font-semibold mb-2">🔄 Updates</h2>
          <UpdatesBereich />
        </section>
        <section className="karte">
          <h2 className="font-semibold mb-2">🧠 Gedächtnis</h2>
          <GedaechtnisBereich />
        </section>
        <section className="karte !border-err/40">
          <h2 className="font-semibold mb-2">18+-Modus</h2>
          <ErwachsenBereich />
        </section>
        <section className="karte">
          <h2 className="font-semibold mb-2">🖼️ Bild-KI</h2>
          <BildKiBereich />
        </section>
        <section className="karte text-sm space-y-1">
          <h2 className="font-semibold mb-2">ℹ️ Über AIRIS</h2>
          <p>Coding-Agent: Claude Code (Agent SDK) mit lokalen Modellen über Ollama – komplett offline.</p>
          <p>AIRIS-KID: lernende KI mit eigenem Gehirn, Avatar, Kamera und Regeln.</p>
          <p className="klein">Tastenkürzel: Strg+1–4 Tabs · Strg+K Befehlspalette (Code) · Shift+Tab Modus · Esc stoppen</p>
        </section>
      </div>
    </div>
  );
}
