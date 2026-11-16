// Mikrofon-Knopf: Aufnahme im Browser (MediaRecorder) → lokale Spracherkennung → Text ins Eingabefeld.
import { useRef, useState } from 'react';
import { useUi } from '../lib/ui';
import { IMikro, IStopp } from '../ui/icons';

declare global { interface Window { AIRIS_TOKEN?: string } }

export function DiktatKnopf({ onText, deaktiviert }: { onText: (t: string) => void; deaktiviert?: boolean }) {
  const ui = useUi();
  const [zustand, setZustand] = useState<'aus' | 'nimmt' | 'erkennt'>('aus');
  const rec = useRef<MediaRecorder | null>(null);
  const start = useRef(0);

  const los = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const teile: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => { if (e.data.size) teile.push(e.data); };
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (Date.now() - start.current < 600) { setZustand('aus'); return; }
        setZustand('erkennt');
        try {
          const antwort = await fetch('/api/diktat?sprache=de', { method: 'POST', body: new Blob(teile, { type: r.mimeType }), headers: { 'x-airis-token': window.AIRIS_TOKEN ?? '' } });
          const j = await antwort.json() as { text?: string; fehler?: string };
          if (j.text) onText(j.text); else ui.toast(j.fehler ?? 'Nichts erkannt', true);
        } catch (e) { ui.toast(String((e as Error).message), true); }
        setZustand('aus');
      };
      rec.current = r; start.current = Date.now(); r.start(); setZustand('nimmt');
    } catch { ui.toast('Kein Zugriff aufs Mikrofon', true); }
  };
  const stopp = () => rec.current?.state === 'recording' && rec.current.stop();

  return (
    <button type="button" disabled={deaktiviert || zustand === 'erkennt'}
      title={zustand === 'nimmt' ? 'Aufnahme beenden' : zustand === 'erkennt' ? 'Wird erkannt …' : 'Diktieren (lokale Spracherkennung)'}
      onClick={() => (zustand === 'nimmt' ? stopp() : void los())}
      className={`rundknopf ${zustand === 'nimmt' ? 'bg-err text-white animate-pulse' : 'hover:bg-hover text-muted hover:text-fg'}`}>
      {zustand === 'nimmt' ? <IStopp groesse={13} /> : zustand === 'erkennt' ? <span className="w-3.5 h-3.5 rounded-full border-2 border-accent border-t-transparent animate-spin" /> : <IMikro groesse={17} />}
    </button>
  );
}
