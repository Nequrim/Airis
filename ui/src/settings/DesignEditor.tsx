// Design-Editor: Presets + RGB-Regler je App-Bereich, Live-Vorschau, gespeichert in ~/.airis/theme.json.
import { useEffect, useRef, useState } from 'react';
import { BEREICHE, PRESETS, effektiv, hexZuRgb, ladeTheme, rgbZuHex, speichereTheme, wendeAn, type Farben } from '../theme/theme';
import { useUi } from '../lib/ui';

function Regler({ kanal, wert, onChange }: { kanal: 'R' | 'G' | 'B'; wert: number; onChange: (v: number) => void }) {
  const farbe = { R: '#ff5a5a', G: '#4fd27a', B: '#5a8dff' }[kanal];
  return (
    <label className="flex items-center gap-2 text-xs font-mono">
      <span className="w-3" style={{ color: farbe }}>{kanal}</span>
      <input type="range" min={0} max={255} value={wert} onChange={(e) => onChange(+e.target.value)} className="flex-1" style={{ accentColor: farbe }} />
      <input type="number" min={0} max={255} value={wert} onChange={(e) => onChange(Math.max(0, Math.min(255, +e.target.value || 0)))} className="feld !w-14 !py-0.5 !px-1 text-xs" />
    </label>
  );
}

export function DesignEditor() {
  const { toast } = useUi();
  const [preset, setPreset] = useState('eis');
  const [eigene, setEigene] = useState<Farben>({});
  const [aktiv, setAktiv] = useState('accent');
  const geladen = useRef(false);
  const f = effektiv(preset, eigene);

  useEffect(() => { void ladeTheme().then((t) => { setPreset(t.preset); setEigene(t.farben); geladen.current = true; }); }, []);
  // Live anwenden + verzögert speichern
  useEffect(() => {
    wendeAn(f);
    if (!geladen.current) return;
    try { localStorage.setItem('airis.theme', JSON.stringify({ preset, farben: eigene })); } catch { /* egal */ }
    const t = setTimeout(() => void speichereTheme(preset, eigene), 400);
    return () => clearTimeout(t);
  }, [preset, eigene]); // eslint-disable-line react-hooks/exhaustive-deps

  const hex = f[aktiv];
  const [r, g, b] = hexZuRgb(hex);
  const setze = (nr: number, ng: number, nb: number) => setEigene((x) => ({ ...x, [aktiv]: rgbZuHex(nr, ng, nb) }));
  const bereich = BEREICHE.find((x) => x.key === aktiv)!;

  return (
    <div className="space-y-4">
      <div>
        <div className="text-sm font-medium mb-2">Vorlage</div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(PRESETS).map(([k, p]) => (
            <button key={k} onClick={() => { setPreset(k); setEigene({}); toast(`🎨 ${p.name}`); }}
              className={`rounded-xl border p-2 w-32 text-left ${preset === k && !Object.keys(eigene).length ? 'border-accent fell' : 'border-line hover:bg-hover'}`}>
              <div className="flex gap-1 mb-1.5">{['bg', 'panel', 'accent', 'gold', 'user'].map((c) => <span key={c} className="w-4 h-4 rounded" style={{ background: p.farben[c] }} />)}</div>
              <div className="text-sm">{p.name}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="grid md:grid-cols-[220px_1fr] gap-4">
        <div className="space-y-0.5">
          {BEREICHE.map((x) => (
            <button key={x.key} onClick={() => setAktiv(x.key)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-left ${aktiv === x.key ? 'bg-accent/15' : 'hover:bg-hover'}`}>
              <span className="w-4 h-4 rounded border border-line shrink-0" style={{ background: f[x.key] }} />
              <span className="flex-1">{x.name}</span>
              {eigene[x.key] && <span className="text-[10px] text-gold">●</span>}
            </button>
          ))}
        </div>
        <div className="karte space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-xl border border-line pixelrand" style={{ background: hex }} />
            <div>
              <div className="font-semibold">{bereich.name}</div>
              <div className="klein">{bereich.info}</div>
            </div>
            <input type="color" value={hex} onChange={(e) => setEigene((x) => ({ ...x, [aktiv]: e.target.value }))} className="ml-auto w-10 h-10 bg-transparent cursor-pointer" title="Farbwähler" />
          </div>
          <Regler kanal="R" wert={r} onChange={(v) => setze(v, g, b)} />
          <Regler kanal="G" wert={g} onChange={(v) => setze(r, v, b)} />
          <Regler kanal="B" wert={b} onChange={(v) => setze(r, g, v)} />
          <div className="flex items-center gap-2">
            <input className="feld !w-28 font-mono" value={hex} onChange={(e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) setEigene((x) => ({ ...x, [aktiv]: e.target.value.toLowerCase() })); }} />
            <button className="btn" disabled={!eigene[aktiv]} onClick={() => setEigene(({ [aktiv]: _weg, ...rest }) => rest)}>Bereich zurücksetzen</button>
            <button className="btn-gefahr ml-auto" disabled={!Object.keys(eigene).length} onClick={() => setEigene({})}>Alles zurücksetzen</button>
          </div>
          {/* Live-Vorschau */}
          <div className="rounded-xl border border-line overflow-hidden text-xs">
            <div className="flex">
              <div className="w-16 bg-side p-2 space-y-1"><div className="h-5 rounded bg-accent/25" /><div className="h-5 rounded bg-hover" /></div>
              <div className="flex-1 bg-bg p-2 space-y-1.5">
                <div className="ml-auto w-2/3 bg-user rounded-xl px-2 py-1">Deine Nachricht</div>
                <div className="w-2/3 bg-ki border border-line rounded-xl px-2 py-1">Antwort von AIRIS-KID <span className="text-gold">★</span></div>
                <div className="bg-panel border border-line rounded px-2 py-1 font-mono"><div className="bg-del text-del-fg">- alt</div><div className="bg-add text-add-fg">+ neu</div></div>
                <button className="btn-primary !text-xs">Knopf</button>
              </div>
              <div className="w-16 bg-kid" />
            </div>
            <div className="bg-status px-2 py-1 text-muted font-mono">Statusleiste</div>
          </div>
        </div>
      </div>
    </div>
  );
}
