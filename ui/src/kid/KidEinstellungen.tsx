// Einstellungen: Persönlichkeit, Sprachmodell, Avatar/Stimme/Kamera, PC-Aktionen, OBS, Gefahrenzone.
import { useEffect, useState } from 'react';
import { kidApi, type Zustand } from './api';
import { stimmen , sprich } from './stimme';
import { useUi } from '../lib/ui';

export function KidEinstellungen({ z, aktualisieren }: { z: Zustand | null; aktualisieren: () => Promise<void> }) {
  const { toast, dialog } = useUi();
  const [f, setF] = useState<Record<string, any>>({});
  const [programme, setProgramme] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [kameras, setKameras] = useState<MediaDeviceInfo[]>([]);
  const [obsLink, setObsLink] = useState('');

  useEffect(() => {
    if (!z) return;
    setF({ ...z.einstellungen, name: z.gehirn.name });
    setProgramme(Object.entries(z.einstellungen.programme || {}).map(([k, v]) => `${k} = ${v}`).join('\n'));
    // nur beim ersten Laden befüllen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!z]);
  useEffect(() => {
    const l = () => setVoices(stimmen().filter((v) => v.lang.startsWith('de') || v.lang.startsWith('en')));
    l(); speechSynthesis.addEventListener?.('voiceschanged', l);
    navigator.mediaDevices?.enumerateDevices().then((d) => setKameras(d.filter((x) => x.kind === 'videoinput'))).catch(() => {});
    fetch('/api/info', { credentials: 'same-origin' }).then((r) => r.json()).then((i) => setObsLink(`http://127.0.0.1:${location.port}/?ansicht=obs&groesse=2&untertitel=1&token=${i.token}`)).catch(() => {});
    return () => speechSynthesis.removeEventListener?.('voiceschanged', l);
  }, []);

  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const check = (k: string, text: string) => (
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={!!f[k]} onChange={(e) => set(k, e.target.checked)} />{text}</label>
  );

  async function speichern() {
    const prog: Record<string, string> = {};
    programme.split('\n').forEach((zeile) => { const i = zeile.indexOf('='); if (i > 0) prog[zeile.slice(0, i).trim().toLowerCase()] = zeile.slice(i + 1).trim(); });
    const { erwachsen: _e, chat_modell: _c, agent_modell: _a, seh_modell: _s, modus: _m, ...rest } = f;
    try { await kidApi('/api/einstellungen', { ...rest, programme: prog }); toast('💾 Gespeichert'); void aktualisieren(); }
    catch (e) { toast((e as Error).message, true); }
  }

  return (
    <div className="h-full overflow-y-auto">
      <header className="h-12 border-b border-line flex items-center px-4 sticky top-0 bg-bg/95 backdrop-blur z-10">
        <h1 className="font-semibold">Einstellungen</h1>
        <button className="btn-primary ml-auto" onClick={() => void speichern()}>💾 Speichern</button>
      </header>
      <div className="p-4 grid lg:grid-cols-2 gap-4 max-w-5xl">
        <div className="karte space-y-2">
          <h2 className="font-semibold">Persönlichkeit</h2>
          <label className="block text-sm">Name<input className="feld mt-1" value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} /></label>
          <label className="block text-sm">Charakter (für das Sprachmodell)<textarea className="feld mt-1" rows={4} value={f.persona ?? ''} onChange={(e) => set('persona', e.target.value)} /></label>
          {check('kindlich', 'Spricht passend zu ihrer Entwicklungsstufe (kindlich, solange sie jung ist)')}
          {check('aus_gespraech_lernen', 'Lernt aus Gesprächen im Modus „Volle KI“')}
          {check('auto_agenten', 'Darf selbst Sub-Agenten starten')}
        </div>
        <div className="karte space-y-2">
          <h2 className="font-semibold">Sprachmodell</h2>
          <label className="block text-sm">Kreativität (Temperatur): <b>{f.temperatur}</b>
            <input type="range" className="w-full accent-[var(--color-accent)]" min={0} max={1.5} step={0.05} value={f.temperatur ?? 0.7} onChange={(e) => set('temperatur', +e.target.value)} /></label>
          <label className="block text-sm">Kontextlänge
            <select className="feld mt-1" value={String(f.num_ctx ?? 0)} onChange={(e) => set('num_ctx', +e.target.value)}>
              <option value="0">Maximum des Modells (Standard)</option>
              {[4096, 8192, 16384, 32768, 65536, 131072].map((n) => <option key={n} value={n}>{n.toLocaleString('de-DE')}</option>)}
            </select></label>
          <p className="klein">„Maximum“ nutzt die volle trainierte Länge (qwen3.5/3.6: 262.144 Tokens). Mehr Kontext braucht mehr Speicher – wird es zu langsam, hier einen kleineren Wert wählen.</p>
        </div>

        <div className="karte space-y-2">
          <h2 className="font-semibold">Avatar &amp; Stimme</h2>
          {check('avatar_an', 'Avatar anzeigen')}
          <label className="block text-sm">Größe
            <select className="feld mt-1" value={f.avatar_groesse ?? 'M'} onChange={(e) => set('avatar_groesse', e.target.value)}>
              <option value="S">Klein</option><option value="M">Mittel</option><option value="L">Groß</option>
            </select></label>
          {check('stimme_an', 'Antworten vorlesen')}
          <label className="block text-sm">Stimme
            <select className="feld mt-1" value={f.stimme_name ?? ''} onChange={(e) => set('stimme_name', e.target.value)}>
              <option value="">AIRIS-Anime-Stimme (lokal, Qwen3-TTS)</option>
              {voices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
            </select></label>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <label>Tonhöhe {f.stimme_tonhoehe ?? 1.3}<input type="range" className="w-full" min={0.5} max={2} step={0.05} value={f.stimme_tonhoehe ?? 1.3} onChange={(e) => set('stimme_tonhoehe', +e.target.value)} /></label>
            <label>Tempo {f.stimme_tempo ?? 1.05}<input type="range" className="w-full" min={0.6} max={1.6} step={0.05} value={f.stimme_tempo ?? 1.05} onChange={(e) => set('stimme_tempo', +e.target.value)} /></label>
          </div>
          <button className="btn" onClick={() => { sprich('Hallo! Ich bin AIRIS-KID. Schön, dass du da bist!', { an: true, name: f.stimme_name || undefined, tonhoehe: f.stimme_tonhoehe, tempo: f.stimme_tempo }, () => {}, () => {}); }}>🔊 Probehören</button>
        </div>

        <div className="karte space-y-2">
          <h2 className="font-semibold">Kamera &amp; Neugier</h2>
          <p className="klein">Die Kamera ist standardmäßig aus. Bilder verlassen nie deinen PC; gespeichert werden nur Merkmalsvektoren.</p>
          <label className="block text-sm">Kamera
            <select className="feld mt-1" value={f.kamera_id ?? ''} onChange={(e) => set('kamera_id', e.target.value)}>
              <option value="">Standard</option>
              {kameras.map((k, i) => <option key={k.deviceId || i} value={k.deviceId}>{k.label || `Kamera ${i + 1}`}</option>)}
            </select></label>
          {check('erkennung_overlay', 'Handpunkte und Objektrahmen in der Vorschau zeigen')}
          {check('reaktionen_an', 'Reagiert auf Winken, Lächeln, Daumen hoch …')}
          {check('vorschaubilder_speichern', 'Mini-Vorschaubilder (max. 96 px) gelernter Dinge speichern')}
          <label className="block text-sm">Neugier
            <select className="feld mt-1" value={f.neugier ?? 'normal'} onChange={(e) => set('neugier', e.target.value)}>
              <option value="aus">aus</option><option value="ruhig">ruhig</option><option value="normal">normal</option><option value="sehr">sehr neugierig</option>
            </select></label>
          <label className="block text-sm">Höchstens eine Frage alle … Sekunden<input type="number" className="feld mt-1" min={20} max={900} value={f.neugier_abstand_s ?? 60} onChange={(e) => set('neugier_abstand_s', +e.target.value)} /></label>
        </div>

        <div className="karte space-y-2">
          <h2 className="font-semibold">OBS / Stream</h2>
          <p className="klein">Als <b>Browserquelle</b> in OBS einfügen (Hintergrund transparent). <code>groesse=1–3</code>, <code>untertitel=0/1</code>. Läuft, solange AIRIS geöffnet ist.</p>
          <div className="flex gap-2"><input className="feld font-mono text-xs" readOnly value={obsLink} />
            <button className="btn shrink-0" onClick={() => { void navigator.clipboard.writeText(obsLink); toast('📋 Kopiert'); }}>Kopieren</button></div>
          <p className="klein">Der Link enthält deinen lokalen Schlüssel – nicht öffentlich teilen.</p>
        </div>

        <div className="karte space-y-2">
          <h2 className="font-semibold">PC-Aktionen</h2>
          {check('pc_aktionen', 'Darf Aktionen vorschlagen (jede muss ich bestätigen)')}
          <p className="klein">Arbeitsordner: <code>{z?.app.arbeitsordner}</code></p>
          {(z?.app as { alter_arbeitsordner?: string } | undefined)?.alter_arbeitsordner && <p className="klein">Ältere Dateien liegen noch in <code>{(z?.app as { alter_arbeitsordner?: string }).alter_arbeitsordner}</code> (Windows schützt den Ordner Dokumente – KID schreibt jetzt in den neuen Ordner).</p>}
          <label className="block text-sm">Erlaubte Programme (eins pro Zeile: <code>name = programm.exe</code>)
            <textarea className="feld mt-1 font-mono text-xs" rows={4} value={programme} onChange={(e) => setProgramme(e.target.value)} placeholder="spotify = C:\Users\...\Spotify.exe" /></label>
          <p className="klein">Immer erlaubt: notepad/editor, rechner/calc, explorer, paint.</p>
        </div>

        <div className="karte space-y-2 border-err/40">
          <h2 className="font-semibold">Gefahrenzone</h2>
          <p className="klein">Daten liegen in <code>{z?.app.daten}</code></p>
          <button className="btn-gefahr" onClick={async () => {
            let text = '';
            const ok = await dialog<boolean>('Wirklich alles löschen?', <>
              <p>AIRIS-KID vergisst <b>alles</b> und wird neu geboren. Das kann nicht rückgängig gemacht werden.</p>
              <label className="block">Tippe <b>LÖSCHEN</b> zur Bestätigung<input className="feld mt-1" onChange={(e) => { text = e.target.value; }} /></label>
            </>, [{ text: 'Abbrechen', wert: false }, { text: 'Neu geboren werden', wert: true, art: 'gefahr' }]);
            if (!ok) return;
            try { await kidApi('/api/reset', { bestaetigung: text.trim() }); toast('👶 Neu geboren'); void aktualisieren(); }
            catch (e) { toast((e as Error).message, true); }
          }}>🧨 AIRIS-KID komplett zurücksetzen</button>
        </div>
      </div>
    </div>
  );
}
