// Bild-KI (stable-diffusion.cpp + Z-Image-Turbo): installieren, Status, Testbild.
import { useEffect, useState } from 'react';
import type { BildStatus } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';

const mb = (b: number) => `${(b / 1e6).toFixed(0)} MB`;

export function BildKiBereich() {
  const [s, setS] = useState<BildStatus | null>(null);
  const [prompt, setPrompt] = useState('a cute pixel-art ice-blue wolf girl waving, soft fur, golden eyes, snowy background');
  const [bild, setBild] = useState<string | null>(null);
  const [fehler, setFehler] = useState('');

  useEffect(() => {
    const off = socket.on((m) => {
      if (m.type === 'bildStatus') setS(m.status);
      if (m.type === 'bildFertig') { if (m.datei) { setBild(`/api/datei?pfad=${encodeURIComponent(m.datei)}&t=${Date.now()}`); setFehler(''); } else setFehler(m.fehler ?? 'Fehler'); }
    });
    socket.send({ type: 'bildStatus' });
    return off;
  }, []);

  if (!s) return <div className="klein">…</div>;
  const inst = s.installation;
  return (
    <div className="space-y-3 text-sm">
      <p className="klein">Lokale Bild-KI für das Bilder-Fenster, den Chat und den Code-Agenten: stable-diffusion.cpp mit Z-Image Turbo (Grundpaket). FLUX.2 klein und SeedVR2 für die Stufen Hoch/Max lädst du unter Modelle &amp; Downloads.
        Grundpaket ca. {s.groesseGB} GB in <code>{s.ordner}</code>. Während ein Bild entsteht, werden die Sprachmodelle kurz aus dem VRAM entladen.</p>
      {s.installiert ? <div className="text-ok">✓ Installiert und bereit</div> : (
        <div className="space-y-2">
          <div>Fehlt: {s.fehlend.join(', ')}</div>
          {inst.laeuft ? (
            <div className="space-y-1">
              <div>⬇️ {inst.datei} – {mb(inst.geladen)}{inst.gesamt ? ` / ${mb(inst.gesamt)}` : ''}</div>
              <div className="h-1.5 bg-bg rounded"><div className="h-full bg-accent rounded anim-streifen transition-[width] duration-500" style={{ width: inst.gesamt ? `${(inst.geladen / inst.gesamt) * 100}%` : '3%' }} /></div>
              <button className="btn-gefahr !py-0.5" onClick={() => socket.send({ type: 'bildAbbrechen' })}>Abbrechen</button>
            </div>
          ) : <button className="btn-primary" onClick={() => socket.send({ type: 'bildInstallieren' })}>⬇️ Bild-KI installieren (~{s.groesseGB} GB)</button>}
          {inst.fehler && <div className="text-err">⚠️ {inst.fehler}</div>}
        </div>
      )}
      {s.installiert && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input className="feld" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <button className="btn-primary shrink-0" disabled={s.erzeugt.laeuft} onClick={() => { setBild(null); socket.send({ type: 'bildErzeugen', prompt, datei: `${s.ordner}\\test-${Date.now()}.png`, breite: 768, hoehe: 768 }); }}>
              🖼️ Testbild
            </button>
          </div>
          {s.erzeugt.laeuft && <div className="klein">{s.erzeugt.text || 'Erzeuge …'}</div>}
          {fehler && <div className="text-err text-xs">⚠️ {fehler}</div>}
          {bild && <img src={bild} alt="Testbild" className="max-w-sm rounded-xl border border-line" />}
        </div>
      )}
    </div>
  );
}
