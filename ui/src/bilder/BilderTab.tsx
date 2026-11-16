// Bilder-Modus: Bild aus Text (Serien mit Seeds), Galerie, große Ansicht, an Chat/Code schicken.
import { useEffect, useState } from 'react';
import type { GalerieBild } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { useApp, dateiUrl, vor } from '../shell/app';
import { useUi } from '../lib/ui';
import { Maskottchen } from '../ui/Maskottchen';
import { IChat, ICode, IDownload, IMuell, INochmal, IOrdner, IPfeilHoch, IPfeilLinks, IPfeilRechts, IStift, IX } from '../ui/icons';

const FORMATE = [
  { id: '1:1', b: 1024, h: 1024 }, { id: '4:3', b: 1152, h: 896 }, { id: '3:4', b: 896, h: 1152 },
  { id: '16:9', b: 1344, h: 768 }, { id: '9:16', b: 768, h: 1344 },
];
const mb = (b: number) => `${(b / 1e6).toFixed(0)} MB`;

/** Seitenverhältnis-Symbol */
function Rahmen({ b, h, an }: { b: number; h: number; an: boolean }) {
  const s = 14 / Math.max(b, h);
  return <span className={`inline-block border-[1.5px] rounded-[3px] ${an ? 'border-accent' : 'border-current'}`} style={{ width: b * s, height: h * s }} />;
}

export function BilderTab() {
  const app = useApp();
  const ui = useUi();
  const st = app.bildStatus;
  const [prompt, setPrompt] = useState('');
  const [format, setFormat] = useState('1:1');
  const [anzahl, setAnzahl] = useState(1);
  const [schritte, setSchritte] = useState(8);
  const [seed, setSeed] = useState('');
  const [gross, setGross] = useState<number | null>(null);

  useEffect(() => socket.on((m) => {
    if (m.type === 'bildFertig' && m.fehler) ui.toast(m.fehler, true);
  }), [ui]);
  // Galerie-Bild an das Eingabefeld eines anderen Modus („Bild aus der Galerie …“) – kommt als Text-Prompt hier an
  useEffect(() => { if (app.einfuegen?.ziel === 'bilder' && app.einfuegen.text) setPrompt(app.einfuegen.text); }, [app.einfuegen?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const los = (p = prompt, f = format, n = anzahl, s?: number) => {
    const fm = FORMATE.find((x) => x.id === f) ?? FORMATE[0];
    if (!p.trim()) return;
    socket.send({ type: 'bildSerie', prompt: p.trim(), anzahl: n, breite: fm.b, hoehe: fm.h, schritte, seed: s ?? (seed.trim() ? Number(seed) : undefined) });
  };
  const wiederverwenden = (b: GalerieBild) => {
    setPrompt(b.prompt);
    setFormat(FORMATE.find((f) => f.b === b.breite && f.h === b.hoehe)?.id ?? '1:1');
    setSchritte(b.schritte);
    setGross(null);
  };
  const loeschen = async (b: GalerieBild) => {
    const ok = await ui.dialog<boolean>('Bild löschen?', 'Das Bild wird endgültig von der Festplatte gelöscht.', [{ text: 'Abbrechen', wert: false }, { text: 'Löschen', wert: true, art: 'gefahr' }]);
    if (ok) { socket.send({ type: 'bildLoeschen', datei: b.datei }); setGross(null); }
  };

  const bilder = app.bilder;
  const aktiv = gross !== null ? bilder[gross] : null;
  useEffect(() => {
    if (gross === null) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGross(null);
      if (e.key === 'ArrowRight') setGross((g) => (g === null ? g : Math.min(bilder.length - 1, g + 1)));
      if (e.key === 'ArrowLeft') setGross((g) => (g === null ? g : Math.max(0, g - 1)));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [gross, bilder.length]);

  if (!st) return <div className="h-full grid place-items-center klein">Lade …</div>;
  const inst = st.installation;
  const warte = st.warteschlange ?? 0;
  const erz = st.erzeugt;

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto px-5 py-6">
        {!st.installiert ? (
          <div className="max-w-xl mx-auto mt-[12vh] text-center">
            <Maskottchen groesse={56} className="mx-auto" />
            <div className="text-2xl mt-5 mb-2 font-medium">Bilder malen – komplett lokal</div>
            <p className="text-sm text-muted mb-5">Dafür wird einmalig die Bild-KI geladen: stable-diffusion.cpp mit Z-Image-Turbo (ca. {st.groesseGB} GB).
              Während ein Bild entsteht, werden die Sprachmodelle kurz aus dem Grafikspeicher entladen.</p>
            {inst.laeuft ? (
              <div className="karte text-left space-y-2">
                <div className="text-sm">Lade {inst.datei} – {mb(inst.geladen)}{inst.gesamt ? ` / ${mb(inst.gesamt)}` : ''}</div>
                <div className="h-1.5 bg-bg rounded overflow-hidden"><div className="h-full bg-accent" style={{ width: inst.gesamt ? `${(inst.geladen / inst.gesamt) * 100}%` : '3%' }} /></div>
                <button className="btn-gefahr !py-0.5" onClick={() => socket.send({ type: 'bildAbbrechen' })}>Abbrechen</button>
              </div>
            ) : <button className="btn-primary !px-5 !py-2" onClick={() => socket.send({ type: 'bildInstallieren' })}><IDownload />Bild-KI installieren</button>}
            {inst.fehler && <div className="text-err text-sm mt-3">⚠ {inst.fehler}</div>}
          </div>
        ) : <>
          {/* Eingabe im Claude-Stil */}
          <div className="eingabefeld max-w-3xl mx-auto">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); los(); } }}
              placeholder="Beschreibe das Bild (Englisch klappt am besten), z. B. „a cozy cabin in a snowy forest at night, warm light, photorealistic“"
              className="w-full bg-transparent px-4 pt-3.5 pb-1 resize-none outline-none text-[14.5px] placeholder:text-muted/80" />
            <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
              <div className="flex items-center gap-0.5 bg-bg/60 rounded-lg p-0.5 mr-1">
                {FORMATE.map((f) => (
                  <button key={f.id} title={`${f.b}×${f.h}`} onClick={() => setFormat(f.id)} className={`segment !h-7 !px-2 ${format === f.id ? 'segment-an' : ''}`}>
                    <Rahmen b={f.b} h={f.h} an={format === f.id} /><span className="text-[11.5px]">{f.id}</span>
                  </button>
                ))}
              </div>
              <label className="chip" title="Anzahl Bilder (Serie mit verschiedenen Seeds)">Anzahl
                <select value={anzahl} onChange={(e) => setAnzahl(+e.target.value)} className="bg-transparent text-fg outline-none">{[1, 2, 3, 4, 6, 8].map((n) => <option key={n} className="bg-panel">{n}</option>)}</select>
              </label>
              <label className="chip" title="Mehr Schritte = mehr Details, dauert länger">Schritte
                <select value={schritte} onChange={(e) => setSchritte(+e.target.value)} className="bg-transparent text-fg outline-none">{[4, 6, 8, 12, 16, 20].map((n) => <option key={n} className="bg-panel">{n}</option>)}</select>
              </label>
              <label className="chip" title="Fester Seed = reproduzierbar; leer = zufällig">Seed
                <input value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))} placeholder="zufällig" className="w-20 bg-transparent text-fg outline-none placeholder:text-muted/60" />
              </label>
              <button className="rundknopf bg-accent text-on-accent ml-auto hover:brightness-110" title="Erzeugen (Enter)" disabled={!prompt.trim()} onClick={() => los()}><IPfeilHoch groesse={17} /></button>
            </div>
          </div>

          {(erz.laeuft || warte > 0) && (
            <div className="max-w-3xl mx-auto mt-3 karte !py-2.5 flex items-center gap-3 text-sm">
              <Maskottchen groesse={22} arbeitet />
              <div className="flex-1">
                <div>{erz.text || 'Startet …'}{warte > 1 ? <span className="text-muted"> · noch {warte - 1} in der Warteschlange</span> : null}</div>
                <div className="h-1 bg-bg rounded overflow-hidden mt-1.5"><div className="h-full bg-accent transition-all" style={{ width: erz.schritte ? `${(erz.schritt / erz.schritte) * 100}%` : '4%' }} /></div>
              </div>
            </div>
          )}

          {/* Galerie */}
          <div className="flex items-center mt-8 mb-3">
            <div className="text-sm font-medium">Galerie</div>
            <span className="klein ml-2">{bilder.length} Bilder</span>
          </div>
          {!bilder.length && <div className="klein py-10 text-center">Noch keine Bilder. Beschreib oben dein erstes Bild.</div>}
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
            {bilder.map((b, i) => (
              <div key={b.datei} className="group relative rounded-xl overflow-hidden border border-line bg-panel aspect-square cursor-zoom-in" onClick={() => setGross(i)}>
                <img src={dateiUrl(b.datei)} alt={b.prompt} loading="lazy" className="w-full h-full object-cover transition-transform group-hover:scale-[1.03]" />
                <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="text-[11.5px] text-white/90 line-clamp-2">{b.prompt}</div>
                  <div className="flex gap-1 mt-1.5" onClick={(e) => e.stopPropagation()}>
                    <button className="chip !text-white/90 !px-1.5 hover:!bg-white/15" title="An Chat schicken" onClick={() => app.schickeAn('chat', { bild: b.datei })}><IChat groesse={14} /></button>
                    <button className="chip !text-white/90 !px-1.5 hover:!bg-white/15" title="An Code schicken" onClick={() => app.schickeAn('code', { bild: b.datei })}><ICode groesse={14} /></button>
                    <button className="chip !text-white/90 !px-1.5 hover:!bg-white/15" title="Prompt wiederverwenden" onClick={() => wiederverwenden(b)}><IStift groesse={14} /></button>
                    <button className="chip !text-white/90 !px-1.5 hover:!bg-white/15 ml-auto" title="Löschen" onClick={() => void loeschen(b)}><IMuell groesse={14} /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>}
      </div>

      {/* Große Ansicht */}
      {aktiv && (
        <div className="fixed inset-0 z-50 bg-black/85 flex" onClick={() => setGross(null)}>
          <button className="absolute left-3 top-1/2 -translate-y-1/2 rundknopf !w-10 !h-10 bg-white/10 text-white hover:bg-white/20" disabled={gross === 0}
            onClick={(e) => { e.stopPropagation(); setGross((g) => Math.max(0, (g ?? 0) - 1)); }}><IPfeilLinks /></button>
          <div className="flex-1 flex items-center justify-center p-10 min-w-0">
            <img src={dateiUrl(aktiv.datei)} alt={aktiv.prompt} className="max-w-full max-h-full rounded-xl shadow-2xl" onClick={(e) => e.stopPropagation()} />
          </div>
          <button className="absolute right-[340px] top-1/2 -translate-y-1/2 rundknopf !w-10 !h-10 bg-white/10 text-white hover:bg-white/20" disabled={gross === bilder.length - 1}
            onClick={(e) => { e.stopPropagation(); setGross((g) => Math.min(bilder.length - 1, (g ?? 0) + 1)); }}><IPfeilRechts /></button>
          <aside className="w-80 shrink-0 bg-panel border-l border-line p-5 flex flex-col gap-3 text-sm" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center"><span className="font-medium">Bild</span><button className="ml-auto chip !px-1.5" onClick={() => setGross(null)}><IX /></button></div>
            <p className="text-fg/90 whitespace-pre-wrap">{aktiv.prompt}</p>
            <div className="klein space-y-0.5">
              <div>{aktiv.breite} × {aktiv.hoehe} · {aktiv.schritte} Schritte</div>
              <div>Seed {aktiv.seed}</div>
              <div>{vor(aktiv.erstellt)}</div>
            </div>
            <div className="grid gap-1.5 mt-2">
              <button className="btn justify-start" onClick={() => app.schickeAn('chat', { bild: aktiv.datei })}><IChat />An Chat schicken</button>
              <button className="btn justify-start" onClick={() => app.schickeAn('code', { bild: aktiv.datei })}><ICode />An Code schicken (Pfad)</button>
              <button className="btn justify-start" onClick={() => wiederverwenden(aktiv)}><IStift />Prompt wiederverwenden</button>
              <button className="btn justify-start" onClick={() => { los(aktiv.prompt, FORMATE.find((f) => f.b === aktiv.breite && f.h === aktiv.hoehe)?.id ?? '1:1', 4); setGross(null); }}><INochmal />4 Varianten davon</button>
              <button className="btn justify-start" title="Gleicher Seed + geänderter Prompt = ähnliches Bild mit deiner Änderung" onClick={() => { wiederverwenden(aktiv); setSeed(String(aktiv.seed)); }}><IStift />Mit diesem Seed abwandeln</button>
              <button className="btn justify-start" onClick={() => socket.send({ type: 'imOrdnerZeigen', pfad: aktiv.datei })}><IOrdner />Im Ordner zeigen</button>
              <button className="btn-gefahr justify-start" onClick={() => void loeschen(aktiv)}><IMuell />Löschen</button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
