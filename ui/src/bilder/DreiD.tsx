// Bilder → 3D: aus einem Bild (oder Text → Bild) ein texturiertes 3D-Modell mit TRELLIS.2 4B (nur Windows + NVIDIA).
// Zeigt Einrichtung, Fortschritt (Phase + Balken), das Vorlagebild und danach das Modell drehbar (Modell3D, three.js).
import { useEffect, useState } from 'react';
import type { Trellis2Stand } from '../../../agent-host/src/protocol';
import { STUFEN, type Stufe3D } from '../../../agent-host/src/trellis2Logik';
import { socket } from '../lib/socket';
import { dateiUrl } from '../shell/app';
import { Maskottchen } from '../ui/Maskottchen';
import { Modell3D } from '../ui/Modell3D';
import { Varianten3D } from './Varianten3D';
import { Netz3dStatus } from './Netz3dStatus';
import { DruckPanel } from './DruckPanel';
import { SpielExport } from './SpielExport';
import { Fortschritt, Lader } from '../ui/Fortschritt';
import { IBild, IDownload, IOrdner, IStopp, IWuerfel, IX } from '../ui/icons';

const name = (p: string) => p.split(/[\\/]/).pop() ?? p;

export function DreiD({ startbild, startbildWeg }: { startbild: string | null; startbildWeg: () => void }) {
  const [st, setSt] = useState<Trellis2Stand | null>(null);
  const [prompt, setPrompt] = useState('');
  const [bild, setBild] = useState<string | null>(startbild);
  const [stufe, setStufe] = useState<Stufe3D>('normal');
  const [blender, setBlender] = useState(false);
  const [varianten, setVarianten] = useState(true);
  const [token, setToken] = useState('');
  const [tokenFehler, setTokenFehler] = useState('');
  const [ansicht, setAnsicht] = useState<string | null>(null);

  useEffect(() => { setBild(startbild); }, [startbild]);
  useEffect(() => {
    const weg = socket.on((m) => {
      if (m.type === 'trellis2Stand') setSt(m.stand);
      else if (m.type === 'dateiGewaehlt' && m.zweck === 'modell3d') setBild(m.kopie);
      else if (m.type === 'hfTokenAntwort') { setTokenFehler(m.fehler ?? ''); if (!m.fehler) setToken(''); }
    });
    socket.send({ type: 'trellis2Stand' });
    return weg;
  }, []);
  // neues Ergebnis → gleich anzeigen
  useEffect(() => { if (st?.ergebnis?.datei) setAnsicht(st.ergebnis.blender ?? st.ergebnis.datei); }, [st?.ergebnis?.datei]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!st) return <div className="py-20 grid place-items-center"><Lader text="Lade …" /></div>;

  const tokenFeld = (
    <div className="karte text-left space-y-2 mt-4">
      <div className="text-sm font-medium">Hugging-Face-Zugang {st.tokenDa ? <span className="text-ok">✓ eingetragen</span> : <span className="text-warn">fehlt</span>}</div>
      <p className="klein">TRELLIS.2 nutzt DINOv3 von Meta. Das Modell ist frei, aber zugangsbeschränkt: einmal auf{' '}
        <a className="text-accent underline" href="https://huggingface.co/facebook/dinov3-vitl16-pretrain-lvd1689m" target="_blank" rel="noreferrer">huggingface.co/facebook/dinov3-vitl16-pretrain-lvd1689m</a>{' '}
        anmelden und die Lizenz annehmen, dann unter{' '}
        <a className="text-accent underline" href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">Settings → Access Tokens</a>{' '}
        einen Token (Lesen) anlegen und hier eintragen. Er bleibt nur auf diesem PC (~/.airis/hf-token).</p>
      <div className="flex gap-2">
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="hf_…" className="flex-1 bg-bg border border-line rounded-md px-2 py-1 text-sm" />
        <button className="btn" disabled={!token.trim()} onClick={() => socket.send({ type: 'hfTokenSetzen', token })}>Speichern</button>
        {st.tokenDa && <button className="btn" onClick={() => socket.send({ type: 'hfTokenSetzen', token: '' })}>Entfernen</button>}
      </div>
      {tokenFehler && <div className="text-err text-xs">{tokenFehler}</div>}
    </div>
  );

  if (!st.verfuegbar) return (
    <div className="max-w-xl mx-auto mt-[8vh] text-center">
      <Maskottchen groesse={56} className="mx-auto" />
      <div className="text-2xl mt-5 mb-2 font-medium">3D aus Bildern</div>
      <p className="text-sm text-muted">{st.grund}</p>
      <p className="klein mt-3">Im Chat geht trotzdem: „Bau mir ein 3D-Modell von …“ – AIRIS modelliert es dann in Blender.</p>
    </div>
  );

  if (!st.bereit) return (
    <div className="max-w-xl mx-auto mt-[6vh] text-center">
      <Maskottchen groesse={56} className="mx-auto" />
      <div className="text-2xl mt-5 mb-2 font-medium">3D aus Bildern – komplett lokal</div>
      <p className="text-sm text-muted mb-5">TRELLIS.2 4B (Microsoft, MIT-Lizenz) macht aus einem Bild ein texturiertes 3D-Modell (GLB mit PBR-Texturen).{' '}
        {st.motor === 'cpp'
          ? 'Auf diesem Rechner läuft es über trellis.cpp (Vulkan/CUDA, ohne Python) in voller F16-Qualität – einmalig werden Programm und Gewichte geladen (ca. 17 GB). Mit mehreren Grafikkarten entstehen mehrere Varianten gleichzeitig.'
          : 'Einmalig werden eine eigene Python-Umgebung mit PyTorch/CUDA und die Modelle geladen (ca. 25 GB). Im Sparmodus passt es auf 12 GB Grafikspeicher.'}</p>
      {st.installiertLaeuft ? (
        <div className="karte text-left space-y-2">
          <div className="text-sm truncate">{st.installText || 'Wird eingerichtet …'}</div>
          <Fortschritt titel="Einrichtung" />
          <button className="btn-gefahr !py-0.5" onClick={() => socket.send({ type: 'modellPaketAbbrechen', id: 'trellis2' })}>Abbrechen</button>
        </div>
      ) : <button className="btn-primary !px-5 !py-2" onClick={() => socket.send({ type: 'trellis2Installieren' })}><IDownload />TRELLIS.2 einrichten</button>}
      {st.installFehler && <div className="text-err text-sm mt-3 text-left whitespace-pre-wrap">⚠ {st.installFehler}</div>}
      {tokenFeld}
    </div>
  );

  const starten = () => {
    if (!bild && !prompt.trim()) return;
    setAnsicht(null);
    if (varianten && st.motor === 'cpp') { socket.send({ type: 'varianten3dStart', wunsch: prompt.trim() || name(bild ?? ''), bild: bild ?? undefined, stufe }); return; }
    socket.send({ type: 'modell3dStarten', bild: bild ?? undefined, prompt: bild ? undefined : prompt.trim(), stufe, blender });
  };
  const ergebnis = st.ergebnis;

  return (
    <div className="space-y-4">
      {bild && (
        <div className="max-w-3xl mx-auto flex items-center gap-3 text-sm karte !py-2">
          <img src={dateiUrl(bild)} alt="" className="h-14 w-14 object-contain rounded-md border border-line bg-bg" />
          <div className="flex-1 min-w-0">
            <div>Vorlage: {name(bild)}</div>
            <div className="klein">Am besten: EIN Objekt, ganz im Bild, ruhiger Hintergrund (wird automatisch freigestellt).</div>
          </div>
          <button className="chip !px-1.5" title="Bild entfernen" onClick={() => { setBild(null); startbildWeg(); }}><IX groesse={13} /></button>
        </div>
      )}
      <div className="eingabefeld max-w-3xl mx-auto">
        {!bild && <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); starten(); } }}
          placeholder="Beschreibe EIN Objekt (Englisch klappt am besten), z. B. „a small wooden treasure chest with iron fittings“ – AIRIS malt erst ein Bild und macht daraus 3D. Oder wähle ein Bild." />}
        <div className="flex flex-wrap items-center gap-2 px-2 pb-1.5">
          <button className="chip" onClick={() => socket.send({ type: 'dateiWaehlen', zweck: 'modell3d', nurBilder: true })}><IBild groesse={14} />Bild wählen</button>
          <select value={stufe} onChange={(e) => setStufe(e.target.value as Stufe3D)} className="chip bg-transparent outline-none" title="Qualität – reicht der Grafikspeicher nicht, nimmt AIRIS automatisch eine Stufe kleiner">
            {(Object.keys(STUFEN) as Stufe3D[]).map((s) => <option key={s} value={s} className="bg-panel">{STUFEN[s].text}</option>)}
          </select>
          <label className="chip cursor-pointer" title="Danach in Blender: auf den Boden stellen, Ursprung unten, doppelte Punkte weg, als .blend speichern">
            <input type="checkbox" checked={blender} onChange={(e) => setBlender(e.target.checked)} />Blender-Aufräumen
          </label>
          {st.motor === 'cpp' && <label className="chip cursor-pointer" title="Mehrere Kandidaten gleichzeitig auf allen Grafikkarten, Jury bewertet, automatisch nachbessern – du wählst die beste und kannst mit Wünschen weitermachen">
            <input type="checkbox" checked={varianten} onChange={(e) => setVarianten(e.target.checked)} />Varianten zur Auswahl
          </label>}
          <span className="flex-1" />
          {st.laeuft
            ? <button className="btn-gefahr" onClick={() => socket.send({ type: 'modell3dAbbrechen' })}><IStopp groesse={14} />Abbrechen</button>
            : <button className="btn-primary" disabled={!bild && !prompt.trim()} onClick={starten}><IWuerfel groesse={15} />3D erzeugen</button>}
        </div>
      </div>
      {!st.tokenDa && <div className="max-w-3xl mx-auto">{tokenFeld}</div>}
      <Netz3dStatus className="max-w-3xl mx-auto" />
      <Varianten3D zeige={(d) => setAnsicht(d)} />

      {(st.laeuft || st.fehler || st.hinweis) && (
        <div className="max-w-3xl mx-auto karte space-y-2 einblenden">
          {st.laeuft && <>
            <div className="flex items-center gap-3 text-sm">
              {st.bild && <img src={dateiUrl(st.bild)} alt="" className="h-12 w-12 object-contain rounded-md border border-line bg-bg" />}
              <div className="flex-1 min-w-0">
                <div className="truncate">{st.titel}</div>
                <div className="klein truncate">{st.text}</div>
              </div>
              <span className="klein tabular-nums">{Math.round(st.anteil * 100)} %</span>
            </div>
            <Fortschritt anteil={st.anteil} titel="3D-Fortschritt" />
          </>}
          {st.hinweis && <div className="text-warn text-xs">{st.hinweis}</div>}
          {st.fehler && !st.laeuft && <div className="text-err text-sm whitespace-pre-wrap">⚠ {st.fehler}</div>}
        </div>
      )}

      {ansicht && (
        <div className="max-w-3xl mx-auto space-y-3 einblenden">
          <Modell3D key={ansicht} url={dateiUrl(ansicht)} endung="glb" hoehe={460} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="truncate flex-1" title={ansicht}>{name(ansicht)}{ergebnis && (ergebnis.blender ?? ergebnis.datei) === ansicht ? ` · ${STUFEN[ergebnis.stufe].text} · ${Math.round(ergebnis.sekunden)} s` : ''}</span>
            <button className="chip" onClick={() => socket.send({ type: 'dateiOeffnen', pfad: ansicht })}>Öffnen</button>
            <button className="chip" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: ansicht })}><IOrdner groesse={13} />Im Ordner zeigen</button>
          </div>
          {/\.(glb|gltf|fbx|obj|blend)$/i.test(ansicht) && <SpielExport datei={ansicht} />}
          <DruckPanel datei={ansicht} />
        </div>
      )}

      {st.modelle.length > 0 && (
        <div className="max-w-3xl mx-auto">
          <div className="klein mb-2">Zuletzt erzeugt (~/AIRIS/3D)</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {st.modelle.map((m) => (
              <button key={m.datei} title={name(m.datei)} onClick={() => setAnsicht(m.datei)}
                className={`aspect-square rounded-lg border overflow-hidden bg-bg grid place-items-center karte-hebt ${ansicht === m.datei ? 'border-accent' : 'border-line hover:border-accent/60'}`}>
                {m.bild ? <img src={dateiUrl(m.bild)} alt="" className="w-full h-full object-contain" /> : <IWuerfel groesse={22} />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
