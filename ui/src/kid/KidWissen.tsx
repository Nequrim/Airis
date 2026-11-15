// Wissen: beibringen, importieren, durchsuchen, vergessen, Gehirn sichern – plus „Gesehen“ (Bilder & Handlungen).
import { useCallback, useEffect, useState } from 'react';
import { KID, kidApi, type Zustand } from './api';
import { useUi } from '../lib/ui';

interface Eintrag { id: number; typ: string; frage: string; antwort: string; quelle: string; zeit?: number }
interface Gesehen { id: string; name: string; art: 'bild' | 'aktion'; beispiele: number; quelle: string; zeit: number; vorschau_b64?: string }

export function KidWissen({ z, aktualisieren }: { z: Zustand | null; aktualisieren: () => Promise<void> }) {
  const { toast, dialog } = useUi();
  const [q, setQ] = useState('');
  const [typ, setTyp] = useState('');
  const [liste, setListe] = useState<Eintrag[]>([]);
  const [gesamt, setGesamt] = useState(0);
  const [gewaehlt, setGewaehlt] = useState<Set<number>>(new Set());
  const [gesehen, setGesehen] = useState<Gesehen[]>([]);
  const [frage, setFrage] = useState(''); const [antwort, setAntwort] = useState(''); const [fakt, setFakt] = useState('');
  const [importText, setImportText] = useState('');
  const [drueber, setDrueber] = useState(false);
  const name = z?.gehirn.name ?? 'AIRIS-KID';

  const lade = useCallback(async () => {
    if (typ === 'gesehen') {
      try { const r = await kidApi<{ bilder: Gesehen[]; aktionen: Gesehen[] }>('/api/sehen/liste'); setGesehen([...r.bilder, ...r.aktionen]); }
      catch (e) { toast((e as Error).message, true); }
      return;
    }
    const r = await kidApi<{ gesamt: number; liste: Eintrag[] }>(`/api/wissen?q=${encodeURIComponent(q)}&typ=${typ}&limit=300`);
    setListe(r.liste); setGesamt(r.gesamt); setGewaehlt(new Set());
  }, [q, typ, toast]);
  useEffect(() => { const t = setTimeout(() => void lade(), 250); return () => clearTimeout(t); }, [lade]);

  async function lernen(text: string, dateiname?: string) {
    if (!text.trim()) return toast('Nichts zu lernen', true);
    try { const r = await kidApi<{ agent: number }>('/api/import', { text, name: dateiname }); toast(`📖 Leser-Agent #${r.agent} lernt${dateiname ? ` „${dateiname}“` : ''} …`); void aktualisieren(); }
    catch (e) { toast((e as Error).message, true); }
  }
  async function dateien(files: FileList | null) {
    for (const f of Array.from(files ?? [])) {
      if (f.size > 20e6) { toast(`${f.name} ist zu groß (max. 20 MB)`, true); continue; }
      await lernen(await f.text(), f.name);
    }
  }
  async function gehirnImport(f?: File) {
    if (!f) return;
    const ok = await dialog<boolean>('Gehirn importieren?', <p>Das aktuelle Gehirn wird <b>ersetzt</b>. Exportiere es vorher, wenn du es behalten willst.</p>,
      [{ text: 'Abbrechen', wert: false }, { text: 'Ersetzen', wert: true, art: 'gefahr' }]);
    if (!ok) return;
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    try { await kidApi('/api/import_gehirn', { daten: btoa(bin) }); toast('🧠 Gehirn importiert'); void aktualisieren(); void lade(); }
    catch (e) { toast((e as Error).message, true); }
  }
  async function loeschen() {
    const ids = [...gewaehlt];
    const ok = await dialog<boolean>('Vergessen?', <p>{ids.length} Erinnerung(en) werden gelöscht.</p>, [{ text: 'Abbrechen', wert: false }, { text: 'Vergessen', wert: true, art: 'gefahr' }]);
    if (!ok) return;
    await kidApi('/api/wissen/loeschen', { ids });
    toast(`🧽 ${ids.length} vergessen`); void lade(); void aktualisieren();
  }

  return (
    <div className="h-full overflow-y-auto">
      <header className="h-12 border-b border-line flex items-center px-4 gap-2 sticky top-0 bg-bg/95 backdrop-blur z-10">
        <h1 className="font-semibold">Wissen</h1>
        <a className="btn ml-auto" href={`${KID}/api/export`} download>⬇️ Gehirn exportieren</a>
        <label className="btn cursor-pointer">⬆️ Gehirn importieren<input type="file" accept=".zip" hidden onChange={(e) => { void gehirnImport(e.target.files?.[0]); e.target.value = ''; }} /></label>
      </header>
      <div className="p-4 space-y-4 max-w-5xl">
        <div className="grid md:grid-cols-2 gap-4">
          <div className="karte space-y-2">
            <h2 className="font-semibold">Direkt beibringen</h2>
            <label className="block text-sm">Wenn jemand sagt …<input className="feld mt-1" value={frage} onChange={(e) => setFrage(e.target.value)} placeholder="z. B. Was ist dein Lieblingstier?" /></label>
            <label className="block text-sm">… antwortet {name}<input className="feld mt-1" value={antwort} onChange={(e) => setAntwort(e.target.value)} placeholder="z. B. Ein Fuchs! 🦊" /></label>
            <button className="btn-primary" onClick={async () => {
              if (!frage.trim() || !antwort.trim()) return toast('Bitte beides ausfüllen', true);
              await kidApi('/api/wissen/neu', { frage, antwort }); setFrage(''); setAntwort(''); toast('🧠 Gelernt!'); void lade(); void aktualisieren();
            }}>Beibringen</button>
            <hr className="border-line my-3" />
            <label className="block text-sm">Fakt merken<input className="feld mt-1" value={fakt} onChange={(e) => setFakt(e.target.value)} placeholder="z. B. Mein Mensch mag Pizza und Katzen." /></label>
            <button className="btn" onClick={async () => { if (!fakt.trim()) return; await kidApi('/api/wissen/neu', { fakt }); setFakt(''); toast('📌 Gemerkt!'); void lade(); void aktualisieren(); }}>📌 Merken</button>
          </div>
          <div className={`karte space-y-2 ${drueber ? 'border-accent' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrueber(true); }} onDragLeave={() => setDrueber(false)}
            onDrop={(e) => { e.preventDefault(); setDrueber(false); void dateien(e.dataTransfer.files); }}>
            <h2 className="font-semibold">Wissen importieren</h2>
            <p className="klein">Text einfügen oder Dateien hierher ziehen (.txt, .md, .csv, .json). Zeilen wie <code>Frage = Antwort</code> oder <code>Frage;Antwort</code> werden sofort gelernt, der Rest von einem Leser-Agenten verarbeitet.</p>
            <textarea className="feld" rows={7} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="Hier Text einfügen …" />
            <div className="flex gap-2">
              <label className="btn cursor-pointer">📂 Datei wählen<input type="file" multiple accept=".txt,.md,.csv,.json,.text" hidden onChange={(e) => { void dateien(e.target.files); e.target.value = ''; }} /></label>
              <button className="btn-primary" onClick={() => { void lernen(importText); setImportText(''); }}>📖 Lernen</button>
            </div>
          </div>
        </div>

        <div className="karte">
          <div className="flex gap-2 items-center">
            {typ !== 'gesehen' && <input className="feld" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 Im Gedächtnis suchen …" />}
            <div className="flex bg-bg rounded-lg p-0.5 border border-line shrink-0">
              {[['', 'Alle'], ['qa', 'Antworten'], ['fakt', 'Fakten'], ['gesehen', '👁️ Gesehen']].map(([k, n]) => (
                <button key={k} onClick={() => setTyp(k)} className={`px-2.5 py-1 rounded-md text-xs ${typ === k ? 'bg-accent text-on-accent' : 'hover:bg-hover'}`}>{n}</button>
              ))}
            </div>
            {typ !== 'gesehen' && <button className="btn-gefahr shrink-0" disabled={!gewaehlt.size} onClick={() => void loeschen()}>🗑️ Vergessen</button>}
          </div>

          {typ === 'gesehen' ? (
            <div className="mt-3">
              <p className="klein mb-2">Gegenstände und Handlungen, die {name} über die Kamera gelernt hat. Neue Beispiele: Kamera an und im Chat „das ist …“ bzw. „/lerne aktion …“ schreiben.</p>
              {!gesehen.length && <p className="klein">Noch nichts gesehen.</p>}
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {gesehen.map((g) => (
                  <div key={g.art + g.id} className="bg-bg border border-line rounded-lg p-2 flex gap-2 items-center">
                    {g.vorschau_b64 ? <img src={`data:image/jpeg;base64,${g.vorschau_b64}`} className="w-12 h-12 rounded object-cover" alt="" /> : <div className="w-12 h-12 rounded bg-panel grid place-items-center text-xl">{g.art === 'bild' ? '🖼️' : '🤸'}</div>}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{g.name}</div>
                      <div className="klein">{g.art === 'bild' ? 'Gegenstand' : 'Handlung'} · {g.beispiele} Beispiele · {g.quelle}</div>
                      <div className="klein">{new Date(g.zeit * 1000).toLocaleDateString('de-DE')}</div>
                    </div>
                    <button className="text-muted hover:text-err" title="Vergessen" onClick={async () => {
                      await kidApi('/api/sehen/loeschen', { id: g.id, art: g.art }); toast(`🧽 ${g.name} vergessen`); void lade();
                    }}>🗑️</button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="klein mt-2">{gesamt} Einträge{gesamt > 300 ? ' (die neuesten 300 werden angezeigt)' : ''}</div>
              <div className="mt-2 max-h-[55vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-muted text-xs sticky top-0 bg-panel">
                    <tr>
                      <th className="p-1.5 w-6"><input type="checkbox" checked={!!liste.length && gewaehlt.size === liste.length} onChange={(e) => setGewaehlt(e.target.checked ? new Set(liste.map((x) => x.id)) : new Set())} /></th>
                      <th className="p-1.5">Wenn jemand sagt …</th><th className="p-1.5">Antwort / Fakt</th><th className="p-1.5">Quelle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liste.map((e) => (
                      <tr key={e.id} className="border-t border-line align-top">
                        <td className="p-1.5"><input type="checkbox" checked={gewaehlt.has(e.id)} onChange={(ev) => { const s = new Set(gewaehlt); if (ev.target.checked) s.add(e.id); else s.delete(e.id); setGewaehlt(s); }} /></td>
                        <td className="p-1.5">{e.typ === 'fakt' ? <i className="text-muted">📌 Fakt</i> : e.frage}</td>
                        <td className="p-1.5">{e.antwort}</td>
                        <td className="p-1.5"><span className="pille">{e.quelle}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
