// 3D-Druck-Panel: Modell druckfertig machen (Größe, Material, Düse, Aushöhlen), Bericht mit Ampel, Profilwahl (OrcaSlicer)
// und Downloads (3MF, STL, G-Code). Eigenständig – zum Einbetten z. B. in DreiD.tsx: <DruckPanel datei={pfadDesModells} />.
// AIRIS sendet nie an einen Drucker; es entstehen nur Dateien.
import { useEffect, useState } from 'react';
import { MATERIALIEN, dauerText, verfahrenVon, type DruckProfile, type DruckStand, type Material } from '../../../agent-host/src/druck3dLogik';
import { socket } from '../lib/socket';
import { IDownload, IOrdner } from '../ui/icons';

const name = (p: string) => p.split(/[\\/]/).pop() ?? p;
const zahl = (x: number) => (Math.round(x * 10) / 10).toLocaleString('de-DE');
const AMPEL = { gruen: { text: 'Druckbereit', klasse: 'text-ok' }, gelb: { text: 'Druckbar mit Hinweisen', klasse: 'text-warn' }, rot: { text: 'Nicht druckbereit', klasse: 'text-err' } } as const;

export interface DruckPanelProps {
  /** Pfad des Modells (GLB/STL/OBJ/3MF), z. B. das gerade angezeigte TRELLIS-Ergebnis */
  datei: string | null;
  className?: string;
}

export function DruckPanel({ datei, className = '' }: DruckPanelProps) {
  const [st, setSt] = useState<DruckStand | null>(null);
  const [profile, setProfile] = useState<DruckProfile | null>(null);
  const [groesse, setGroesse] = useState('');
  const [achse, setAchse] = useState<'max' | 'x' | 'y' | 'z'>('max');
  const [material, setMaterial] = useState<Material>('PLA');
  const [duese, setDuese] = useState('0.4');
  const [hohl, setHohl] = useState(false);
  const [hersteller, setHersteller] = useState('');
  const [drucker, setDrucker] = useState('');
  const [prozess, setProzess] = useState('');
  const [filament, setFilament] = useState('');

  useEffect(() => {
    const weg = socket.on((m) => {
      if (m.type === 'druckStand') setSt(m.stand);
      else if (m.type === 'druckProfile') setProfile(m.profile);
    });
    socket.send({ type: 'druckStand' });
    return weg;
  }, []);
  // Profile erst laden, wenn der Slicer gebraucht wird (Liste kommt aus dem Netz bzw. der Installation)
  useEffect(() => { if (st?.bericht && !profile) socket.send({ type: 'druckProfile' }); }, [st?.bericht, profile]);
  useEffect(() => { if (hersteller) { setDrucker(''); setProzess(''); setFilament(''); socket.send({ type: 'druckProfile', hersteller }); } }, [hersteller]);

  if (!st) return null;
  const harz = verfahrenVon(material) === 'harz';
  const b = st.bericht, s = st.slice;
  const vorbereiten = () => datei && socket.send({ type: 'druckVorbereiten', datei, zielMm: Number(groesse.replace(',', '.')) || undefined, achse, material, duese: Number(duese) || 0.4, aushoehlen: harz && hohl });
  const slicenStarten = () => {
    const ziel = b?.dateien?.['3mf'] ?? b?.dateien?.stl;
    if (ziel && drucker) socket.send({ type: 'druckSlicen', datei: ziel, drucker, hersteller: hersteller || undefined, prozess: prozess || undefined, filament: filament || undefined, material, duese: Number(duese) || 0.4 });
  };
  const herunter = (pfad?: string, text?: string) => pfad && (
    <span className="inline-flex gap-1">
      <button className="chip" onClick={() => socket.send({ type: 'dateiOeffnen', pfad })}><IDownload groesse={13} />{text ?? name(pfad)}</button>
      <button className="chip" title="Im Ordner zeigen" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad })}><IOrdner groesse={13} /></button>
    </span>
  );
  const feld = 'bg-bg border border-line rounded-md px-2 py-1 text-sm';

  return (
    <div className={`karte space-y-3 ${className}`}>
      <div className="flex items-center justify-between">
        <div className="font-medium">3D-Druck</div>
        {!st.dienstBereit && !st.installiertLaeuft && <button className="btn" onClick={() => socket.send({ type: 'druckEinrichten', teil: 'dienst' })}>Druck-Werkzeuge einrichten (~150 MB)</button>}
      </div>
      {st.installiertLaeuft && <div className="klein">{st.installText}</div>}
      {st.installFehler && <div className="text-err text-xs">{st.installFehler}</div>}

      <div className="flex flex-wrap gap-2 items-end text-sm">
        <label className="flex flex-col gap-1"><span className="klein">Größe (mm)</span>
          <input className={`${feld} w-24`} value={groesse} onChange={(e) => setGroesse(e.target.value)} placeholder="wie Datei" inputMode="decimal" /></label>
        <label className="flex flex-col gap-1"><span className="klein">gemessen an</span>
          <select className={feld} value={achse} onChange={(e) => setAchse(e.target.value as typeof achse)}>
            <option value="max">längster Seite</option><option value="z">Höhe (Z)</option><option value="x">Breite (X)</option><option value="y">Tiefe (Y)</option>
          </select></label>
        <label className="flex flex-col gap-1"><span className="klein">Material</span>
          <select className={feld} value={material} onChange={(e) => setMaterial(e.target.value as Material)}>
            {MATERIALIEN.map((m) => <option key={m} value={m}>{m === 'HARZ' ? 'Harz (Resin)' : m}</option>)}
          </select></label>
        {!harz && <label className="flex flex-col gap-1"><span className="klein">Düse</span>
          <select className={feld} value={duese} onChange={(e) => setDuese(e.target.value)}>
            {['0.2', '0.25', '0.4', '0.6', '0.8'].map((d) => <option key={d} value={d}>{d.replace('.', ',')} mm</option>)}
          </select></label>}
        {harz && <label className="flex items-center gap-1 pb-1"><input type="checkbox" checked={hohl} onChange={(e) => setHohl(e.target.checked)} />aushöhlen</label>}
        <button className="btn-primary" disabled={!datei || st.laeuft || st.installiertLaeuft} onClick={vorbereiten}>Druckfertig machen</button>
      </div>

      {st.laeuft && <div className="klein">{st.text}</div>}
      {st.fehler && !st.laeuft && <div className="text-err text-xs">{st.fehler}</div>}

      {b && (
        <div className="space-y-2 text-sm">
          <div className={`font-medium ${AMPEL[b.ampel].klasse}`}>{AMPEL[b.ampel].text}</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 klein">
            <span>Maße</span><span>{b.masse_mm.map(zahl).join(' × ')} mm</span>
            <span>Volumen / Gewicht</span><span>{zahl(b.volumen_mm3 / 1000)} cm³ · ≈ {zahl(b.gewichtG)} g (voll)</span>
            <span>Wasserdicht</span><span>{b.wasserdicht && b.manifold ? 'ja' : 'nein'}</span>
            <span>Dünnste Wand</span><span>{b.min_wand_mm !== undefined ? `${zahl(b.min_wand_mm)} mm` : '–'} (Soll ≥ {zahl(b.minWandSoll)} mm)</span>
            <span>Überhang &gt; 45°</span><span>{zahl(b.ueberhang_anteil * 100)} %</span>
            <span>Dreiecke</span><span>{b.dreiecke.toLocaleString('de-DE')}</span>
          </div>
          {b.probleme.length > 0 && <ul className="list-disc pl-5 text-xs">{b.probleme.map((p) => <li key={p}>{p}</li>)}</ul>}
          {b.hinweise.length > 0 && <ul className="list-disc pl-5 text-xs text-muted">{b.hinweise.map((p) => <li key={p}>{p}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">{herunter(b.dateien?.['3mf'], '3MF')}{herunter(b.dateien?.stl, 'STL')}</div>
        </div>
      )}

      {b && !harz && st.slicerMoeglich && (
        <div className="space-y-2 border-t border-line pt-3">
          <div className="text-sm font-medium">Slicen (OrcaSlicer){!st.slicerBereit && <span className="klein"> – wird beim ersten Mal geladen (~200 MB)</span>}</div>
          {profile?.fehler && <div className="text-err text-xs">{profile.fehler}</div>}
          <div className="flex flex-wrap gap-2 text-sm">
            <select className={feld} value={hersteller} onChange={(e) => setHersteller(e.target.value)}>
              <option value="">Hersteller …</option>{profile?.hersteller.map((h) => <option key={h} value={h}>{h === 'BBL' ? 'Bambu Lab' : h}</option>)}
            </select>
            <select className={feld} value={drucker} disabled={!profile?.drucker.length} onChange={(e) => setDrucker(e.target.value)}>
              <option value="">Drucker …</option>{profile?.drucker.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select className={feld} value={prozess} disabled={!drucker} onChange={(e) => setProzess(e.target.value)}>
              <option value="">Qualität: automatisch</option>{profile?.prozesse.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select className={feld} value={filament} disabled={!drucker} onChange={(e) => setFilament(e.target.value)}>
              <option value="">Filament: {material} (automatisch)</option>{profile?.filamente.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <button className="btn-primary" disabled={!drucker || st.laeuft} onClick={slicenStarten}>Slicen</button>
          </div>
          {s && (
            <div className="space-y-1 text-sm">
              <div>Druckzeit ≈ <b>{dauerText(s.sekunden)}</b> · Filament ≈ <b>{s.gramm !== undefined ? `${zahl(s.gramm)} g` : '–'}</b>{s.meter !== undefined ? ` (${zahl(s.meter)} m)` : ''}</div>
              <div className="klein">{s.drucker} · {s.prozess} · {s.filament}</div>
              <div className="flex flex-wrap gap-2">{herunter(s.gcode, 'G-Code')}{herunter(s.gcode3mf, '.gcode.3mf')}</div>
              <div className="klein">AIRIS sendet nicht an den Drucker – Datei per USB-Stick/SD-Karte oder im Webinterface des Druckers übertragen.</div>
            </div>
          )}
        </div>
      )}
      {b && harz && <div className="klein border-t border-line pt-3">Harz: die 3MF/STL im Slicer des Harzdruckers öffnen (z. B. Chitubox, Lychee, PrusaSlicer SLA).</div>}
    </div>
  );
}

export default DruckPanel;
