// Bilder-Modus: Bild aus Text (Serien mit Seeds), Galerie, große Ansicht, an Chat/Code schicken.
import { useEffect, useRef, useState } from 'react';
import { BILD_KATALOG, BILD_NAMEN } from '../../../agent-host/src/katalog';
import type { GalerieBild } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { useApp, dateiUrl, vor } from '../shell/app';
import { useUi } from '../lib/ui';
import { Maskottchen } from '../ui/Maskottchen';
import { EntstehendesBild } from './EntstehendesBild';
import { TeamLeiste } from './TeamLeiste';
import { DreiD } from './DreiD';
import { IBild, IVideo, IWuerfel, IChat, ICode, IDownload, IMuell, INochmal, IOrdner, IPfeilHoch, IPfeilLinks, IPfeilRechts, IStift, IX } from '../ui/icons';

const FORMATE = [
  { id: '1:1', b: 1024, h: 1024 }, { id: '4:3', b: 1152, h: 896 }, { id: '3:4', b: 896, h: 1152 },
  { id: '16:9', b: 1344, h: 768 }, { id: '9:16', b: 768, h: 1344 },
];
const VIDEO_FORMATE = [{ id: '16:9', b: 832, h: 480 }, { id: '9:16', b: 480, h: 832 }, { id: '1:1', b: 640, h: 640 }];
const istVideo = (b: GalerieBild) => b.art === 'video' || /\.(webm|avi|mp4)$/i.test(b.datei);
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
  const [art, setArt] = useState<'bild' | 'video' | '3d'>('bild');
  const [dreiDBild, setDreiDBild] = useState<string | null>(null);
  const [vFormat, setVFormat] = useState('16:9');
  const [sekunden, setSekunden] = useState(4);
  // KI-Team (mehrere Modelle + Jury) ist ein eigener Schalter, standardmäßig aus – sonst arbeitet pro Aufwand-Stufe genau EIN Bildmodell
  const [kiTeam, setKiTeam] = useState(false);
  const aufwand = app.aufwand('bilder');
  const team = kiTeam ? (aufwand === 'max' ? 'beste' as const : 'team' as const) : undefined;
  const [anime, setAnime] = useState(false);
  const [startbild, setStartbild] = useState<string | null>(null);
  const [bearbeiten, setBearbeiten] = useState<string | null>(null);
  const [lightning, setLightning] = useState(() => { try { return localStorage.getItem('airis.qwenLightning') === '1'; } catch { return false; } });
  const lightningUm = () => setLightning((l) => { try { localStorage.setItem('airis.qwenLightning', l ? '0' : '1'); } catch { /* egal */ } return !l; });
  // Eigenes Bild zum Bearbeiten wählen (wird nach ~/.airis/anhaenge kopiert)
  useEffect(() => socket.on((m) => { if (m.type === 'dateiGewaehlt' && m.zweck === 'bildBearbeiten') { setArt('bild'); setBearbeiten(m.kopie); } }), []);
  const [laufFormat, setLaufFormat] = useState({ b: 1024, h: 1024, video: false });
  // Neu fertige Bilder: kurz in der Entstehungs-Karte enthüllen, dann „ploppt“ es in die Galerie
  const [fertigBild, setFertigBild] = useState<string | null>(null);
  const [neuDatei, setNeuDatei] = useState<string | null>(null);
  const bekannt = useRef<Set<string> | null>(null);

  // Fehler bleiben sichtbar (ein Toast allein war zu schnell weg – das Video „verschwand“ einfach)
  const [fehler, setFehler] = useState('');
  useEffect(() => socket.on((m) => {
    if (m.type === 'bildFertig' && m.fehler) { ui.toast(m.fehler, true); setFehler(m.fehler); }
  }), [ui]);
  // Galerie-Bild an das Eingabefeld eines anderen Modus („Bild aus der Galerie …“) – kommt als Text-Prompt hier an
  useEffect(() => { if (app.einfuegen?.ziel === 'bilder' && app.einfuegen.text) setPrompt(app.einfuegen.text); }, [app.einfuegen?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const los = (p = prompt, f = format, n = anzahl, s?: number) => {
    if (!p.trim()) return;
    setFehler('');
    if (art === 'video') {
      const vf = VIDEO_FORMATE.find((x) => x.id === vFormat) ?? VIDEO_FORMATE[0];
      setLaufFormat({ b: vf.b, h: vf.h, video: true });
      socket.send({ type: 'videoSerie', prompt: p.trim(), anzahl: Math.min(n, 4), breite: vf.b, hoehe: vf.h, frames: Math.round(sekunden * 24) + 1, sekunden, fps: 24, team, aufwand: kiTeam ? undefined : aufwand, anime, seed: s ?? (seed.trim() ? Number(seed) : undefined), startbild: startbild ?? undefined });
      return;
    }
    const fm = FORMATE.find((x) => x.id === f) ?? FORMATE[0];
    const quelle = bearbeiten ? app.bilder.find((b) => b.datei === bearbeiten) : undefined;
    setLaufFormat({ b: quelle?.breite ?? fm.b, h: quelle?.hoehe ?? fm.h, video: false });
    // Bearbeiten wie bei Gemini: Anweisung + Bild → Qwen-Image 2.1 Edit (sonst FLUX.2 mit Referenz); Ergebnis als neues Bild
    socket.send({ type: 'bildSerie', prompt: p.trim(), anzahl: n, breite: quelle?.breite ?? fm.b, hoehe: quelle?.hoehe ?? fm.h, schritte, seed: s ?? (seed.trim() ? Number(seed) : undefined), team: bearbeiten ? undefined : team, aufwand: kiTeam && !bearbeiten ? undefined : aufwand, anime, bearbeiten: bearbeiten ?? undefined, lightning: aufwand === 'hoch' && lightning });
  };
  const wiederverwenden = (b: GalerieBild) => {
    setPrompt(b.prompt);
    setFormat(FORMATE.find((f) => f.b === b.breite && f.h === b.hoehe)?.id ?? '1:1');
    setSchritte(b.schritte);
    setGross(null);
  };
  const bearbeite = (b: GalerieBild) => { setArt('bild'); setBearbeiten(b.datei); setPrompt(''); setGross(null); };
  const animieren = (b: GalerieBild) => {
    setArt('video'); setStartbild(b.datei); setPrompt(b.prompt);
    setVFormat(b.breite > b.hoehe ? '16:9' : b.breite < b.hoehe ? '9:16' : '1:1');
    setGross(null);
  };
  const zu3D = (b: GalerieBild) => { setArt('3d'); setDreiDBild(b.datei); setGross(null); };
  const loeschen = async (b: GalerieBild) => {
    const ok = await ui.dialog<boolean>(istVideo(b) ? 'Video löschen?' : 'Bild löschen?', 'Die Datei wird endgültig von der Festplatte gelöscht.', [{ text: 'Abbrechen', wert: false }, { text: 'Löschen', wert: true, art: 'gefahr' }]);
    if (ok) { socket.send({ type: 'bildLoeschen', datei: b.datei }); setGross(null); }
  };

  const bilder = app.bilder;
  useEffect(() => {
    const jetzt = new Set(bilder.map((b) => b.datei));
    const vorher = bekannt.current;
    bekannt.current = jetzt;
    if (!vorher) return;
    const neu = bilder.find((b) => !vorher.has(b.datei));
    if (!neu) return;
    setNeuDatei(neu.datei);
    if (istVideo(neu)) return;
    setFertigBild(neu.datei);
    const t = setTimeout(() => setFertigBild(null), 1400);
    return () => clearTimeout(t);
  }, [bilder]);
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
        <div className="flex justify-center mb-5">
          <div className="flex items-center gap-0.5 bg-panel/70 rounded-xl p-0.5 border border-line/60">
            <button className={`segment ${art === 'bild' ? 'segment-an' : ''}`} onClick={() => setArt('bild')}><IBild groesse={15} />Bild</button>
            <button className={`segment ${art === 'video' ? 'segment-an' : ''}`} onClick={() => setArt('video')}><IVideo groesse={15} />Video</button>
            <button className={`segment ${art === '3d' ? 'segment-an' : ''}`} onClick={() => setArt('3d')}><IWuerfel groesse={15} />3D</button>
          </div>
        </div>
        {art === '3d' ? <DreiD startbild={dreiDBild} startbildWeg={() => setDreiDBild(null)} /> : art === 'video' && !st.video?.installiert ? (
          <div className="max-w-xl mx-auto mt-[8vh] text-center">
            <Maskottchen groesse={56} className="mx-auto" />
            <div className="text-2xl mt-5 mb-2 font-medium">Videos – komplett lokal</div>
            <p className="text-sm text-muted mb-5">Einmalig wird die Video-KI geladen: Wan 2.2 TI2V 5B mit umT5-Text-Encoder (ca. {st.video?.groesseGB ?? 11} GB). Ein kurzes Video dauert auf deiner Grafikkarte einige Minuten.</p>
            {inst.laeuft && st.paket === 'video' ? (
              <div className="karte text-left space-y-2">
                <div className="text-sm">Lade {inst.datei} – {mb(inst.geladen)}{inst.gesamt ? ` / ${mb(inst.gesamt)}` : ''}</div>
                <div className="h-1.5 bg-bg rounded overflow-hidden"><div className="h-full bg-accent anim-streifen transition-[width] duration-500" style={{ width: inst.gesamt ? `${(inst.geladen / inst.gesamt) * 100}%` : '3%' }} /></div>
                <button className="btn-gefahr !py-0.5" onClick={() => socket.send({ type: 'bildAbbrechen' })}>Abbrechen</button>
              </div>
            ) : <button className="btn-primary !px-5 !py-2" disabled={inst.laeuft} onClick={() => socket.send({ type: 'paketInstallieren', paket: 'video' })}><IDownload />Video-KI installieren</button>}
            {inst.fehler && <div className="text-err text-sm mt-3">⚠ {inst.fehler}</div>}
          </div>
        ) : art === 'bild' && !(app.erwachsen ? st.erwachsenInstalliert : st.installiert) ? (
          <div className="max-w-xl mx-auto mt-[12vh] text-center">
            <Maskottchen groesse={56} className="mx-auto" />
            <div className="text-2xl mt-5 mb-2 font-medium">Bilder malen – komplett lokal</div>
            <p className="text-sm text-muted mb-5">Dafür wird einmalig die Bild-KI geladen: stable-diffusion.cpp mit Z-Image-Turbo (ca. {st.groesseGB} GB).
              Während ein Bild entsteht, werden die Sprachmodelle kurz aus dem Grafikspeicher entladen.</p>
            {inst.laeuft ? (
              <div className="karte text-left space-y-2">
                <div className="text-sm">Lade {inst.datei} – {mb(inst.geladen)}{inst.gesamt ? ` / ${mb(inst.gesamt)}` : ''}</div>
                <div className="h-1.5 bg-bg rounded overflow-hidden"><div className="h-full bg-accent anim-streifen transition-[width] duration-500" style={{ width: inst.gesamt ? `${(inst.geladen / inst.gesamt) * 100}%` : '3%' }} /></div>
                <button className="btn-gefahr !py-0.5" onClick={() => socket.send({ type: 'bildAbbrechen' })}>Abbrechen</button>
              </div>
            ) : app.erwachsen
              ? <button className="btn-gefahr !px-5 !py-2" disabled={inst.laeuft} onClick={() => socket.send({ type: 'paketInstallieren', paket: 'bild18' })}><IDownload />18+-Bild-KI installieren (~6,7 GB)</button>
              : <button className="btn-primary !px-5 !py-2" disabled={inst.laeuft} onClick={() => socket.send({ type: 'bildInstallieren' })}><IDownload />Bild-KI installieren</button>}
            {inst.fehler && <div className="text-err text-sm mt-3">⚠ {inst.fehler}</div>}
          </div>
        ) : <>
          {app.erwachsen && art === 'bild' && !st.erwachsenInstalliert && (
            <div className="max-w-3xl mx-auto mb-3 karte !py-2.5 !border-err/50 flex items-center gap-3 text-sm">
              <span className="flex-1">18+-Modus ist an, aber der ungefilterte Bild-Encoder fehlt noch (~2,5 GB).{inst.laeuft && st.paket === 'bild18' ? ` Lade … ${mb(inst.geladen)}${inst.gesamt ? ` / ${mb(inst.gesamt)}` : ''}` : ''}</span>
              {!(inst.laeuft && st.paket === 'bild18') && <button className="btn" disabled={inst.laeuft} onClick={() => socket.send({ type: 'paketInstallieren', paket: 'bild18' })}><IDownload />Laden</button>}
            </div>
          )}
          {art === 'bild' && bearbeiten && (
            <div className="max-w-3xl mx-auto mb-2 flex flex-wrap items-center gap-3 text-sm karte !py-2">
              <img src={dateiUrl(bearbeiten)} alt="" className="h-14 w-14 object-cover rounded-md border border-line" />
              <div className="flex-1 min-w-48">
                <div>Bild bearbeiten – schreib, was geändert oder entfernt werden soll</div>
                <div className="klein">z. B. „mach den Himmel lila“, „entferne den Mann links“, „schreib AIRIS auf das Schild“ – das Original bleibt erhalten.</div>
              </div>
              <button className="chip !px-1.5" title="Bearbeiten beenden" onClick={() => setBearbeiten(null)}><IX groesse={13} /></button>
            </div>
          )}
          {art === 'video' && startbild && (
            <div className="max-w-3xl mx-auto mb-2 flex items-center gap-2 text-sm text-muted">
              <img src={dateiUrl(startbild)} alt="" className="h-10 w-10 object-cover rounded-md border border-line" />Startbild: Das Video beginnt mit diesem Bild.
              <button className="chip !px-1.5" onClick={() => setStartbild(null)}><IX groesse={13} /></button>
            </div>
          )}
          {/* Eingabe im Claude-Stil */}
          <div className={`eingabefeld max-w-3xl mx-auto ${app.erwachsen ? '!border-err/50' : ''}`}>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); los(); } }}
              placeholder={art === 'video' ? 'Beschreibe Szene und Bewegung (Englisch klappt am besten), z. B. „waves rolling onto a beach at sunset, slow camera pan“' : 'Beschreibe das Bild (Englisch klappt am besten), z. B. „a cozy cabin in a snowy forest at night, warm light, photorealistic“'}
              className="w-full bg-transparent px-4 pt-3.5 pb-1 resize-none outline-none text-[14.5px] placeholder:text-muted/80" />
            <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
              {art === 'video' ? <>
                <div className="flex items-center gap-0.5 bg-bg/60 rounded-lg p-0.5 mr-1">
                  {VIDEO_FORMATE.map((f) => (
                    <button key={f.id} title={`${f.b}×${f.h}`} onClick={() => setVFormat(f.id)} className={`segment !h-7 !px-2 ${vFormat === f.id ? 'segment-an' : ''}`}>
                      <Rahmen b={f.b} h={f.h} an={vFormat === f.id} /><span className="text-[11.5px]">{f.id}</span>
                    </button>
                  ))}
                </div>
                <label className="chip" title="Videolänge – frei von 2 Sekunden bis 10 Minuten. Längere Videos setzt AIRIS automatisch aus Abschnitten zusammen.">Länge
                  <input type="number" min={2} max={600} step={1} value={sekunden} onChange={(e) => setSekunden(Math.max(2, Math.min(600, +e.target.value || 2)))} className="w-14 bg-transparent text-fg outline-none text-right" />
                  <select value={sekunden >= 60 && sekunden % 60 === 0 ? 'min' : 's'} onChange={(e) => setSekunden((x) => e.target.value === 'min' ? Math.min(600, Math.max(60, Math.round(x / 60) * 60)) : Math.min(59, x))} className="bg-transparent text-fg outline-none">
                    <option value="s" className="bg-panel">s</option><option value="min" className="bg-panel">= {Math.round(sekunden / 60) || 1} min</option>
                  </select>
                </label>
              </> : <>
              <div className="flex items-center gap-0.5 bg-bg/60 rounded-lg p-0.5 mr-1">
                {FORMATE.map((f) => (
                  <button key={f.id} title={`${f.b}×${f.h}`} onClick={() => setFormat(f.id)} className={`segment !h-7 !px-2 ${format === f.id ? 'segment-an' : ''}`}>
                    <Rahmen b={f.b} h={f.h} an={format === f.id} /><span className="text-[11.5px]">{f.id}</span>
                  </button>
                ))}
              </div>
              </>}
              <div className="flex items-center gap-0.5 bg-bg/60 rounded-lg p-0.5" title="Aufwand: pro Stufe genau ein Bildmodell – Max = Spitzenmodell + Hochskalieren">
                {(['niedrig', 'mittel', 'hoch', 'max'] as const).map((a) => {
                  const st = BILD_KATALOG[a];
                  const name = art === 'video' ? BILD_NAMEN[st.video] : `${BILD_NAMEN[anime ? st.animeBild : st.bild]}${st.hochskalieren ? ' + SeedVR2' : ''}`;
                  return <button key={a} title={name} onClick={() => app.setAufwand('bilder', a)} className={`segment !h-7 !px-2 ${aufwand === a && !kiTeam ? 'segment-an' : ''}`}><span className="text-[11.5px]">{a[0].toUpperCase() + a.slice(1)}</span></button>;
                })}
              </div>
              <span className="klein">{kiTeam ? 'KI-Team' : art === 'video' ? BILD_NAMEN[BILD_KATALOG[aufwand].video] : BILD_NAMEN[anime ? BILD_KATALOG[aufwand].animeBild : BILD_KATALOG[aufwand].bild]}</span>
              <button className={`chip ${kiTeam ? '!text-accent' : ''}`} title="KI-Team: mehrere Bildmodelle erzeugen Varianten, eine Jury-KI wählt die beste (langsamer)" onClick={() => setKiTeam((x) => !x)}>✦ KI-Team {kiTeam ? 'an' : 'aus'}</button>
              <button className={`chip ${anime ? '!text-accent' : ''}`} title="Anime-Stil: Anime-Spezialist zuerst, Regie schreibt Anime-Tags" onClick={() => setAnime((a) => !a)}>{anime ? '🌸 Anime an' : '🌸 Anime'}</button>
              {art === 'bild' && aufwand === 'hoch' && !kiTeam && !anime && (
                <button className={`chip ${lightning ? '!text-accent' : ''}`} title="Qwen-Image 2.1 Lightning: 4 statt 20 Schritte – viel schneller, etwas weniger Details" onClick={lightningUm}>⚡ Lightning {lightning ? 'an' : 'aus'}</button>
              )}
              {art === 'bild' && (
                <button className="chip" title="Eigenes Bild hochladen und per Text ändern lassen (wie bei Gemini)" onClick={() => socket.send({ type: 'dateiWaehlen', zweck: 'bildBearbeiten', nurBilder: true })}>📎 Bild bearbeiten</button>
              )}
              <label className="chip" title="Anzahl (Serie mit verschiedenen Seeds)">Anzahl
                <select value={anzahl} onChange={(e) => setAnzahl(+e.target.value)} className="bg-transparent text-fg outline-none">{(art === 'video' ? [1, 2, 3, 4] : [1, 2, 3, 4, 6, 8]).map((n) => <option key={n} className="bg-panel">{n}</option>)}</select>
              </label>
              {art === 'bild' && <label className="chip" title="Mehr Schritte = mehr Details, dauert länger">Schritte
                <select value={schritte} onChange={(e) => setSchritte(+e.target.value)} className="bg-transparent text-fg outline-none">{[4, 6, 8, 12, 16, 20].map((n) => <option key={n} className="bg-panel">{n}</option>)}</select>
              </label>}
              <label className="chip" title="Fester Seed = reproduzierbar; leer = zufällig">Seed
                <input value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))} placeholder="zufällig" className="w-20 bg-transparent text-fg outline-none placeholder:text-muted/60" />
              </label>
              <button className="rundknopf bg-accent text-on-accent ml-auto hover:brightness-110" title="Erzeugen (Enter)" disabled={!prompt.trim()} onClick={() => los()}><IPfeilHoch groesse={17} /></button>
            </div>
          </div>

          {(erz.laeuft || warte > 0 || fertigBild) && (
            <EntstehendesBild laeuft={erz.laeuft || warte > 0} text={erz.text} schritt={erz.schritt} schritte={erz.schritte} warte={warte}
              breite={laufFormat.b} hoehe={laufFormat.h} video={laufFormat.video} fertigBild={erz.laeuft ? null : fertigBild} />
          )}

          {fehler && !erz.laeuft && (
            <div className="mt-4 rounded-xl border border-err/40 bg-err/10 text-sm p-3 flex gap-2">
              <span>⚠</span><span className="flex-1 whitespace-pre-wrap">{fehler}</span>
              <button className="text-muted hover:text-fg" title="Ausblenden" onClick={() => setFehler('')}>✕</button>
            </div>
          )}

          <TeamLeiste />

          {/* Galerie */}
          <div className="flex items-center mt-8 mb-3">
            <div className="text-sm font-medium">Galerie</div>
            <span className="klein ml-2">{bilder.filter((b) => !istVideo(b)).length} Bilder · {bilder.filter(istVideo).length} Videos</span>
            {!app.erwachsen && app.versteckt > 0 && <span className="klein ml-auto">{app.versteckt} im 18+-Modus erstellte ausgeblendet</span>}
          </div>
          {!bilder.length && <div className="klein py-10 text-center">Noch keine Bilder. Beschreib oben dein erstes Bild.</div>}
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
            {bilder.map((b, i) => (
              <div key={b.datei} className={`group relative rounded-xl overflow-hidden border border-line bg-panel aspect-square cursor-zoom-in transition-transform hover:-translate-y-0.5 ${b.datei === neuDatei ? 'anim-plopp' : ''}`} onClick={() => setGross(i)}>
                {istVideo(b)
                  ? <video src={dateiUrl(b.datei)} muted loop playsInline preload="metadata" className="w-full h-full object-cover" onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} />
                  : <img src={dateiUrl(b.datei)} alt={b.prompt} loading="lazy" className="w-full h-full object-cover transition-transform group-hover:scale-[1.03]" />}
                {istVideo(b) && <span className="absolute top-2 left-2 pille !bg-black/60 !text-white !border-white/20">Video</span>}
                {b.erwachsen && <span className="absolute top-2 right-2 pille !bg-err/80 !text-white !border-err">18+</span>}
                <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="text-[11.5px] text-white/90 line-clamp-2">{b.prompt}</div>
                  <div className="flex gap-1 mt-1.5" onClick={(e) => e.stopPropagation()}>
                    {!istVideo(b) && <button className="chip !text-white/90 !px-1.5 hover:!bg-white/15" title="An Chat schicken" onClick={() => app.schickeAn('chat', { bild: b.datei })}><IChat groesse={14} /></button>}
                    {!istVideo(b) && <button className="chip !text-white/90 !px-1.5 hover:!bg-white/15" title="Animieren (Bild → Video)" onClick={() => animieren(b)}><IVideo groesse={14} /></button>}
                    {!istVideo(b) && <button className="chip !text-white/90 !px-1.5 hover:!bg-white/15" title="3D-Modell daraus machen (TRELLIS.2)" onClick={() => zu3D(b)}><IWuerfel groesse={14} /></button>}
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
            {istVideo(aktiv)
              ? <video key={aktiv.datei} src={dateiUrl(aktiv.datei)} controls autoPlay loop className="max-w-full max-h-full rounded-xl shadow-2xl" onClick={(e) => e.stopPropagation()} />
              : <img src={dateiUrl(aktiv.datei)} alt={aktiv.prompt} className="max-w-full max-h-full rounded-xl shadow-2xl" onClick={(e) => e.stopPropagation()} />}
          </div>
          <button className="absolute right-[340px] top-1/2 -translate-y-1/2 rundknopf !w-10 !h-10 bg-white/10 text-white hover:bg-white/20" disabled={gross === bilder.length - 1}
            onClick={(e) => { e.stopPropagation(); setGross((g) => Math.min(bilder.length - 1, (g ?? 0) + 1)); }}><IPfeilRechts /></button>
          <aside className="w-80 shrink-0 bg-panel border-l border-line p-5 flex flex-col gap-3 text-sm" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center"><span className="font-medium">Bild</span><button className="ml-auto chip !px-1.5" onClick={() => setGross(null)}><IX /></button></div>
            <p className="text-fg/90 whitespace-pre-wrap">{aktiv.prompt}</p>
            <div className="klein space-y-0.5">
              <div>{istVideo(aktiv) ? `Video · ${aktiv.sekunden ? `${aktiv.sekunden} s` : `${aktiv.frames ?? '?'} Bilder`} · ` : ''}{aktiv.breite} × {aktiv.hoehe} · {aktiv.schritte} Schritte{aktiv.erwachsen ? ' · 18+' : ''}</div>
              <div>Seed {aktiv.seed}</div>
              <div>{vor(aktiv.erstellt)}</div>
            </div>
            <div className="grid gap-1.5 mt-2">
              {!istVideo(aktiv) && <button className="btn justify-start" onClick={() => app.schickeAn('chat', { bild: aktiv.datei })}><IChat />An Chat schicken</button>}
              {!istVideo(aktiv) && <button className="btn justify-start" onClick={() => bearbeite(aktiv)}><IStift />Bearbeiten (Bild → Bild)</button>}
              {!istVideo(aktiv) && <button className="btn justify-start" onClick={() => animieren(aktiv)}><IVideo />Animieren (Bild → Video)</button>}
              <button className="btn justify-start" onClick={() => app.schickeAn('code', { bild: aktiv.datei })}><ICode />An Code schicken (Pfad)</button>
              <button className="btn justify-start" onClick={() => wiederverwenden(aktiv)}><IStift />Prompt wiederverwenden</button>
              {!istVideo(aktiv) && <button className="btn justify-start" onClick={() => { los(aktiv.prompt, FORMATE.find((f) => f.b === aktiv.breite && f.h === aktiv.hoehe)?.id ?? '1:1', 4); setGross(null); }}><INochmal />4 Varianten davon</button>}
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
