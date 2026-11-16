// Klarer Ladezustand beim App-Start (statt „lokal mit …“), inkl. Hinweis, wenn Ollama nicht läuft.
import { useApp } from './app';

/** Gibt einen Hinweis zurück, solange AIRIS noch nicht bereit ist – sonst null. */
export function useStartZustand(): { text: string; fehler: boolean } | null {
  const app = useApp();
  if (!app.verbunden) return { text: 'AIRIS startet … (Verbindung zum Hintergrunddienst)', fehler: false };
  if (app.status?.ollama === false) return { text: 'Ollama läuft nicht – bitte die Ollama-App starten. AIRIS verbindet sich dann automatisch.', fehler: true };
  if (!app.models.length) return { text: 'Lade Modelle aus Ollama …', fehler: false };
  return null;
}

export function StartHinweis() {
  const z = useStartZustand();
  if (!z) return null;
  return (
    <div className={`mt-3 inline-flex items-center gap-2 text-sm px-3 py-1.5 rounded-full border ${z.fehler ? 'border-warn/50 text-warn bg-warn/10' : 'border-line text-muted'}`}>
      {!z.fehler && <span className="w-3 h-3 rounded-full border-2 border-accent border-t-transparent animate-spin" />}
      {z.text}
    </div>
  );
}
