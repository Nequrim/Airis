// Klarer Ladezustand beim App-Start (statt „lokal mit …“), inkl. Hinweis, wenn Ollama nicht läuft oder noch kein Modell da ist.
import { useApp } from './app';
import { socket } from '../lib/socket';
import { SPRACHMODELLE } from '../../../agent-host/src/katalog';

/** Gibt einen Hinweis zurück, solange AIRIS noch nicht bereit ist – sonst null. */
export function useStartZustand(): { text: string; fehler: boolean; laden?: boolean } | null {
  const app = useApp();
  if (!app.verbunden) return { text: 'AIRIS startet … (Verbindung zum Hintergrunddienst)', fehler: false };
  const dienst = app.status?.dienst ?? 'Ollama';
  if (app.status?.ollama === false) return { text: dienst === 'llama.cpp' ? 'Der Sprachmodell-Dienst (llama.cpp) antwortet nicht – Einstellungen → Einrichtung öffnen.' : 'Ollama läuft nicht – starte die Ollama-App oder installiere sie unter Einstellungen → Modelle & Downloads.', fehler: true };
  if (!app.models.length) {
    const pull = app.pulls.find((p) => p.laeuft);
    if (pull) return { text: `Lade ${pull.tag} … ${pull.gesamt ? `${Math.round((pull.geladen / pull.gesamt) * 100)} %` : pull.text}`, fehler: false };
    if (app.modelleGeladen && app.status?.ollama) return { text: `Noch kein Sprachmodell installiert.`, fehler: true, laden: true };
    return { text: `Lade Modelle (${dienst}) …`, fehler: false };
  }
  return null;
}

export function StartHinweis() {
  const z = useStartZustand();
  if (!z) return null;
  const m = SPRACHMODELLE.chatSchnell;
  return (
    <div className={`mt-3 inline-flex items-center gap-2 text-sm px-3 py-1.5 rounded-full border ${z.fehler ? 'border-warn/50 text-warn bg-warn/10' : 'border-line text-muted'}`}>
      {!z.fehler && <span className="w-3 h-3 rounded-full border-2 border-accent border-t-transparent animate-spin" />}
      {z.text}
      {z.laden && <button className="underline" onClick={() => socket.send({ type: 'sprachmodellLaden', quelle: m.quelle })}>{m.name} jetzt laden ({m.gb} GB)</button>}
    </div>
  );
}
