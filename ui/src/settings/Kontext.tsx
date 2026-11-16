// Kontextgröße der Sprachmodelle: Schnell (passt in die Grafikkarte) oder Maximum (262k, langsamer).
import { useApp } from '../shell/app';
import { socket } from '../lib/socket';

const k = (n?: number | null) => (n ? `${Math.round(n / 1024)}k` : '–');

export function KontextBereich() {
  const app = useApp();
  const modus = app.einst.kontext ?? 'schnell';
  const lc = app.models.filter((m) => /^lc(18)?-/.test(m.name));
  const wahl = (m: 'schnell' | 'maximum') => { if (m !== modus) socket.send({ type: 'setzeKontext', modus: m }); };
  return (
    <div className="space-y-3 text-sm">
      <p className="klein">Der Kontext ist das „Arbeitsgedächtnis“ der KI. Ist er voll, fasst AIRIS den Verlauf automatisch zusammen.</p>
      <div className="grid sm:grid-cols-2 gap-2">
        {([['schnell', 'Schnell (empfohlen)', 'Größter Kontext, der komplett in die Grafikkarte passt – volle Geschwindigkeit. Große Modelle (35B) bekommen 128k.'],
           ['maximum', 'Maximum', 'Das Modellmaximum (256k). Kleine Modelle laufen dann teils auf dem Prozessor und werden deutlich langsamer.']] as const).map(([id, titel, text]) => (
          <button key={id} disabled={app.einst.kontextLaeuft} onClick={() => wahl(id)}
            className={`text-left rounded-xl border p-3 ${modus === id ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'}`}>
            <div className="font-medium">{titel}</div>
            <div className="klein mt-1">{text}</div>
          </button>
        ))}
      </div>
      {app.einst.kontextLaeuft && <p className="klein text-accent">Modelle werden neu eingestellt und geprüft … (bis zu 1 Minute)</p>}
      {lc.length > 0 && (
        <div className="klein">Aktuell: {lc.map((m) => `${m.name} ${k(m.ctx)}`).join(' · ')}</div>
      )}
    </div>
  );
}
