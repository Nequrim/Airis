// Artefakte: alles, was der Agent geschrieben/geändert hat, plus die Bilder der Galerie – mit Vorschau.
import { useEffect, useMemo, useState } from 'react';
import { socket } from '../lib/socket';
import { Md } from '../code/Md';
import { useApp, dateiUrl, ordnerName, vor } from './app';
import { IBild, IDatei, IOrdner, ISuche, IWuerfel } from '../ui/icons';
import { IST_3D, Modell3D } from '../ui/Modell3D';

interface Eintrag { pfad: string; titel: string; info: string; zeit: number; bild: boolean }
const istBild = (p: string) => /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(p);
const endung = (p: string) => /\.([a-z0-9]+)$/i.exec(p)?.[1]?.toLowerCase() ?? '';

export function Artefakte() {
  const app = useApp();
  const [filter, setFilter] = useState<'alle' | 'dateien' | 'bilder'>('alle');
  const [q, setQ] = useState('');
  const [wahl, setWahl] = useState<string | null>(null);
  const [inhalt, setInhalt] = useState<string>('');

  useEffect(() => { socket.send({ type: 'artefakte' }); }, []);

  const eintraege: Eintrag[] = useMemo(() => {
    const a: Eintrag[] = app.artefakte.map((x) => ({ pfad: x.pfad, titel: x.pfad.split(/[\\/]/).pop()!, info: `${ordnerName(x.projekt)} · ${x.werkzeug}`, zeit: x.zeit, bild: istBild(x.pfad) }));
    const b: Eintrag[] = app.bilder.map((x) => ({ pfad: x.datei, titel: x.prompt, info: `Galerie · Seed ${x.seed}`, zeit: x.erstellt, bild: true }));
    return [...a, ...b]
      .filter((e) => filter === 'alle' || (filter === 'bilder') === e.bild)
      .filter((e) => !q || (e.titel + e.pfad).toLowerCase().includes(q.toLowerCase()))
      .sort((x, y) => y.zeit - x.zeit);
  }, [app.artefakte, app.bilder, filter, q]);

  const aktiv = eintraege.find((e) => e.pfad === wahl) ?? null;
  useEffect(() => {
    setInhalt('');
    if (!aktiv || aktiv.bild) return;
    let weg = false;
    fetch(dateiUrl(aktiv.pfad)).then((r) => (r.ok ? r.text() : Promise.reject(new Error('nicht lesbar'))))
      .then((t) => { if (!weg) setInhalt(t.length > 200_000 ? `${t.slice(0, 200_000)}\n… (gekürzt)` : t); })
      .catch(() => { if (!weg) setInhalt('(Vorschau nicht möglich)'); });
    return () => { weg = true; };
  }, [aktiv?.pfad]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="h-full flex min-h-0">
      <div className="w-[380px] shrink-0 border-r border-line flex flex-col min-h-0">
        <div className="p-4 pb-2 space-y-2.5">
          <div className="text-lg font-medium">Artefakte</div>
          <div className="flex items-center gap-2 bg-panel border border-line rounded-lg px-2.5">
            <ISuche className="text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen …" className="flex-1 bg-transparent py-1.5 outline-none text-sm" />
          </div>
          <div className="flex gap-1 bg-panel/60 rounded-lg p-0.5 w-fit">
            {(['alle', 'dateien', 'bilder'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`segment capitalize ${filter === f ? 'segment-an' : ''}`}>{f}</button>)}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-3">
          {eintraege.map((e) => (
            <button key={e.pfad} onClick={() => setWahl(e.pfad)} className={`navpunkt !items-start !py-2 ${wahl === e.pfad ? 'navpunkt-an' : ''}`}>
              {e.bild ? <img src={dateiUrl(e.pfad)} alt="" className="w-9 h-9 rounded-md object-cover border border-line shrink-0" />
                : <span className="w-9 h-9 rounded-md border border-line grid place-items-center shrink-0 text-muted text-[10px] font-mono uppercase">{IST_3D.test(e.pfad) ? <IWuerfel groesse={16} /> : endung(e.pfad) || <IDatei />}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{e.titel}</span>
                <span className="block text-[11px] text-muted truncate">{e.info} · {vor(e.zeit)}</span>
              </span>
            </button>
          ))}
          {!eintraege.length && <div className="klein px-3 py-6 text-center">Noch nichts hier. Dateien, die der Code-Agent erstellt, und Bilder aus der Galerie erscheinen automatisch.</div>}
        </div>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        {aktiv ? <>
          <div className="h-11 shrink-0 border-b border-line flex items-center gap-2 px-4 text-sm">
            {aktiv.bild ? <IBild className="text-muted" /> : <IDatei className="text-muted" />}
            <span className="truncate font-mono text-[12.5px] text-muted">{aktiv.pfad}</span>
            <button className="btn ml-auto shrink-0" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: aktiv.pfad })}><IOrdner />Im Ordner zeigen</button>
          </div>
          <div className="flex-1 overflow-auto p-5">
            {IST_3D.test(aktiv.pfad) ? <Modell3D url={dateiUrl(aktiv.pfad)} endung={endung(aktiv.pfad)} hoehe={520} />
              : aktiv.bild ? <img src={dateiUrl(aktiv.pfad)} alt="" className="max-w-full rounded-xl border border-line mx-auto" />
              : <div className="md"><Md text={`\`\`\`${endung(aktiv.pfad)}\n${inhalt}\n\`\`\``} /></div>}
          </div>
        </> : <div className="flex-1 grid place-items-center klein">Links ein Artefakt wählen.</div>}
      </div>
    </div>
  );
}
