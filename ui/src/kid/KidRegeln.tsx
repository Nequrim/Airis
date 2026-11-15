// Regeln „Wenn ich X mache, tust du Y“ (Phase D).
import { useState } from 'react';
import { kidApi, type Regel, type Zustand } from './api';
import { useUi } from '../lib/ui';

const BEISPIELE = [
  'wenn ich ✌️ zeige, öffne youtube.com',
  'wenn ich 👍 zeige, sag Super gemacht!',
  'wenn ich klatsche, lach',
  'wenn du meine Tasse siehst, sag Prost! ☕',
  'wenn ich ✊ zeige, sei wütend',
];
const AUSLOESER = { geste: '✋ Geste', aktion: '🤸 Handlung', objekt: '📦 Gegenstand' } as const;

function tatText(r: Regel) {
  const t = r.tat;
  if (t.art === 'emotion') return `zeigt Gefühl „${t.wert}“`;
  if (t.art === 'sagen') return `sagt „${t.wert}“`;
  const p = t.params ?? {};
  return t.aktion === 'webseite_oeffnen' ? `öffnet ${p.url}` : `startet ${p.name}`;
}

export function KidRegeln({ z, aktualisieren }: { z: Zustand | null; aktualisieren: () => Promise<void> }) {
  const { toast, dialog } = useUi();
  const [text, setText] = useState('');
  const regeln = z?.regeln ?? [];

  async function setze(r: Regel, d: Partial<Pick<Regel, 'an' | 'immer_erlauben'>>) {
    try { await kidApi('/api/regeln/setzen', { id: r.id, ...d }); void aktualisieren(); }
    catch (e) { toast((e as Error).message, true); }
  }

  return (
    <div className="h-full overflow-y-auto">
      <header className="h-12 border-b border-line flex items-center px-4 sticky top-0 bg-bg/95 backdrop-blur z-10">
        <h1 className="font-semibold">Regeln</h1>
        <span className="klein ml-3">Wenn du vor der Kamera etwas tust, reagiert {z?.gehirn.name ?? 'AIRIS-KID'}.</span>
      </header>
      <div className="p-4 space-y-4 max-w-4xl">
        <div className="karte space-y-2">
          <h2 className="font-semibold">Neue Regel</h2>
          <div className="flex gap-2">
            <input className="feld" value={text} onChange={(e) => setText(e.target.value)} placeholder="wenn ich ✌️ zeige, öffne youtube.com"
              onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget.nextElementSibling as HTMLButtonElement)?.click(); }} />
            <button className="btn-primary shrink-0" onClick={async () => {
              if (!text.trim()) return;
              try { await kidApi('/api/regeln/neu', { text }); setText(''); toast('Regel gespeichert ✅'); void aktualisieren(); }
              catch (e) { toast((e as Error).message, true); }
            }}>Speichern</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BEISPIELE.map((b) => <button key={b} className="pille hover:border-accent/60" onClick={() => setText(b)}>{b}</button>)}
          </div>
          <p className="klein">Gesten: 👍 👎 ✌️ ✊ ✋ ☝️ 🤟 👋 · Handlungen lernst du mit „/lerne aktion NAME“ · PC-Aktionen brauchen immer deine Bestätigung –
            außer du stellst bei Webseiten/Programmen „immer erlauben“ ein. Dateien gehen nie automatisch.</p>
        </div>

        {!regeln.length && <p className="klein">Noch keine Regeln.</p>}
        <div className="space-y-2">
          {regeln.map((r) => {
            const pc = r.tat.art === 'pc_aktion';
            return (
              <div key={r.id} className={`karte flex items-center gap-3 ${r.an ? '' : 'opacity-60'}`}>
                <label className="relative inline-flex cursor-pointer" title={r.an ? 'Aktiv' : 'Pausiert'}>
                  <input type="checkbox" className="peer sr-only" checked={r.an} onChange={(e) => void setze(r, { an: e.target.checked })} />
                  <span className="w-9 h-5 rounded-full bg-line peer-checked:bg-accent transition" />
                  <span className="absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white transition peer-checked:translate-x-4" />
                </label>
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{r.text}</div>
                  <div className="klein">{AUSLOESER[r.ausloeser.art]} „{r.ausloeser.name}“ → {tatText(r)}</div>
                </div>
                {pc && (
                  <label className="flex items-center gap-1.5 text-xs" title="Ohne Nachfrage ausführen (nur Webseiten/Programme)">
                    <input type="checkbox" checked={r.immer_erlauben} onChange={async (e) => {
                      if (e.target.checked) {
                        const ok = await dialog<boolean>('Immer erlauben?', <p>„{tatText(r)}“ wird dann ohne Nachfrage ausgeführt, sobald die Regel auslöst.</p>,
                          [{ text: 'Abbrechen', wert: false }, { text: 'Immer erlauben', wert: true, art: 'primary' }]);
                        if (!ok) return;
                      }
                      void setze(r, { immer_erlauben: e.target.checked });
                    }} /> immer erlauben
                  </label>
                )}
                <button className="text-muted hover:text-err" title="Löschen" onClick={async () => { await kidApi('/api/regeln/loeschen', { id: r.id }); void aktualisieren(); }}>🗑️</button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
