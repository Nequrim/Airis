// Anime-Studio: Thema → Drehbuch (bearbeitbar) → Produktion über Nacht → fertiger Anime mit Stimmen, Musik und Untertiteln.
import { useEffect, useMemo, useState } from 'react';
import { socket } from '../lib/socket';
import { useUi } from '../lib/ui';
import type { AnimeProjekt, PaketStand, ServerMsg, TonPaketStand, TrainingStand } from '../../../agent-host/src/protocol';
import type { Drehbuch } from '../../../agent-host/src/anime/drehbuchLogik';
import { IDownload, IHaken } from '../ui/icons';
import { Maskottchen } from '../ui/Maskottchen';

const url = (p: string, t?: number) => `/api/datei?pfad=${encodeURIComponent(p)}${t ? `&t=${t}` : ''}`;
const STILE = ['Shōjo (romantisch, weich)', 'Shōnen (Action, dynamisch)', 'Ghibli-artig (warm, handgemalt)', 'Cyberpunk (Neon, Regen)', 'Fantasy (Magie, weite Welten)', 'Slice of Life (Alltag, ruhig)', 'Mystery/Horror (düster)', 'Mecha (Roboter, Sci-Fi)'];
const laenge = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`);
const PHASE: Record<string, string> = { neu: 'Neu', drehbuch: 'Drehbuch …', 'drehbuch-fertig': 'Drehbuch fertig', figuren: 'Figuren', stimmen: 'Stimmen', einstellungen: 'Einstellungen', musik: 'Musik', schnitt: 'Schnitt', fertig: 'Fertig', fehler: 'Fehler', gestoppt: 'Gestoppt' };

export function AnimeStudio() {
  const [projekte, setProjekte] = useState<AnimeProjekt[]>([]);
  const [aktivId, setAktivId] = useState<string | null>(null);
  const [ton, setTon] = useState<{ stimmen: TonPaketStand; musik: TonPaketStand } | null>(null);
  const [pakete, setPakete] = useState<PaketStand[]>([]);
  const [training, setTraining] = useState<TrainingStand | null>(null);

  useEffect(() => {
    for (const t of ['animeListe', 'tonStand', 'modellPakete', 'trainingStand'] as const) socket.send({ type: t });
    return socket.on((m: ServerMsg) => {
      if (m.type === 'animeListe') setProjekte(m.projekte);
      if (m.type === 'animeProjekt') setProjekte((l) => { const i = l.findIndex((p) => p.id === m.projekt.id); if (i < 0) return [m.projekt, ...l]; const n = [...l]; n[i] = m.projekt; return n; });
      if (m.type === 'tonStand') setTon(m.stand);
      if (m.type === 'modellPakete') setPakete(m.pakete);
      if (m.type === 'trainingStand') setTraining(m.stand);
    });
  }, []);
  const aktiv = projekte.find((p) => p.id === aktivId) ?? null;

  return (
    <div className="h-full flex min-h-0">
      <aside className="w-60 shrink-0 border-r border-line bg-side/60 flex flex-col">
        <button className="m-3 btn-primary justify-center" onClick={() => setAktivId(null)}>🌸 Neuer Anime</button>
        <div className="flex-1 overflow-y-auto px-2 space-y-1">
          {projekte.map((p) => (
            <button key={p.id} onClick={() => setAktivId(p.id)} className={`navpunkt !items-start ${aktivId === p.id ? 'navpunkt-an' : ''}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{p.drehbuch?.titel ?? p.thema}</span>
                <span className="block klein">{laenge(p.sekunden)} · {p.laeuft ? <span className="text-accent">{PHASE[p.phase] ?? p.phase}</span> : PHASE[p.phase] ?? p.phase}</span>
              </span>
            </button>
          ))}
        </div>
        <Werkzeuge ton={ton} pakete={pakete} training={training} />
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto">
        {aktiv ? <Projekt p={aktiv} training={training} /> : <Neu onAngelegt={() => { /* neues Projekt kommt per animeListe */ }} />}
      </main>
    </div>
  );
}

function Werkzeuge({ ton, pakete, training }: { ton: { stimmen: TonPaketStand; musik: TonPaketStand } | null; pakete: PaketStand[]; training: TrainingStand | null }) {
  const video = pakete.filter((p) => p.id === 'ltx' || p.id === 's2v');
  const zeile = (name: string, bereit: boolean, laeuft: boolean, text: string, fehler: string | undefined, laden: () => void) => (
    <div className="flex items-center gap-1.5 text-[12px]">
      <span className="flex-1 truncate" title={fehler ?? text}>{name}</span>
      {bereit ? <IHaken groesse={13} className="text-ok" /> : laeuft ? <span className="text-accent truncate max-w-24" title={text}>{text || 'lädt …'}</span>
        : <button className="chip !py-0 !px-1.5" onClick={laden}><IDownload groesse={12} />laden</button>}
      {fehler && !laeuft && <span className="text-err" title={fehler}>!</span>}
    </div>
  );
  return (
    <div className="border-t border-line p-3 space-y-1.5">
      <div className="klein font-medium">Werkzeuge</div>
      {ton && zeile('Stimmen (Qwen3-TTS)', ton.stimmen.bereit, ton.stimmen.laeuft, ton.stimmen.text, ton.stimmen.fehler, () => socket.send({ type: 'tonInstallieren', paket: 'stimmen' }))}
      {ton && zeile('Musik (ACE-Step)', ton.musik.bereit, ton.musik.laeuft, ton.musik.text, ton.musik.fehler, () => socket.send({ type: 'tonInstallieren', paket: 'musik' }))}
      {video.map((p) => zeile(p.id === 'ltx' ? 'Video (LTX-2.3)' : 'Lippen (Wan S2V)', p.bereit, p.laeuft, p.laeuft ? `${Math.round((p.geladen / p.gesamt) * 100)} %` : '', p.fehler, () => socket.send({ type: 'modellPaketLaden', id: p.id })))}
      {training && zeile('Training (eigene Figuren)', training.bereit, !!training.installiertLaeuft, training.text, training.fehler, () => socket.send({ type: 'trainingInstallieren' }))}
      <div className="klein">Weitere KIs: Einstellungen → KI-Team-Modelle</div>
    </div>
  );
}

function Neu({ onAngelegt }: { onAngelegt: () => void }) {
  const [thema, setThema] = useState('');
  const [sekunden, setSekunden] = useState(300);
  const [stil, setStil] = useState(STILE[0]);
  const los = (direkt: boolean) => { if (!thema.trim()) return; socket.send({ type: 'animeNeu', thema, sekunden, stil, direkt }); setThema(''); onAngelegt(); };
  return (
    <div className="max-w-2xl mx-auto px-6 py-10">
      <div className="text-center mb-6">
        <Maskottchen groesse={64} className="mx-auto" />
        <h1 className="text-2xl font-semibold mt-3">Anime-Studio</h1>
        <p className="klein mt-1">Gib ein Thema – AIRIS schreibt die Story, entwirft die Figuren, lässt sie auf Japanisch sprechen (mit deutschen Untertiteln), komponiert Musik und produziert den Anime.</p>
      </div>
      <div className="eingabefeld p-3 space-y-3">
        <textarea autoFocus value={thema} onChange={(e) => setThema(e.target.value)} placeholder="Thema, z. B. „Zwei rivalisierende Schülerinnen finden auf dem Schuldach ein magisches Tor in eine andere Welt“"
          className="w-full min-h-[90px] bg-transparent outline-none resize-none" />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="chip" title="Gesamtlänge: 30 Sekunden bis 30 Minuten">Länge
            <input type="number" min={0.5} max={30} step={0.5} value={sekunden / 60} onChange={(e) => setSekunden(Math.round(Math.max(0.5, Math.min(30, +e.target.value || 1)) * 60))} className="w-14 bg-transparent text-fg outline-none text-right" />min
          </label>
          <label className="chip">Stil
            <select value={stil} onChange={(e) => setStil(e.target.value)} className="bg-transparent text-fg outline-none">{STILE.map((s) => <option key={s} className="bg-panel">{s}</option>)}</select>
          </label>
          <span className="flex-1" />
          <button className="btn" disabled={!thema.trim()} onClick={() => los(true)} title="Ohne Zwischenstopp: Drehbuch und Produktion in einem Durchgang">Direkt produzieren</button>
          <button className="btn-primary" disabled={!thema.trim()} onClick={() => los(false)}>Drehbuch schreiben</button>
        </div>
      </div>
      <p className="klein mt-4 text-center">
        Ablauf: Drehbuch (≈ {Math.round(sekunden / 4.5)} Einstellungen) → Figuren → Stimmen → Bilder &amp; Bewegung → Musik → Schnitt.
        Ein {laenge(sekunden)}-Anime ist ein Auftrag für mehrere Stunden – ideal über Nacht. Der PC bleibt dabei wach, und es geht nach einem Neustart dort weiter.
      </p>
    </div>
  );
}

function Projekt({ p, training }: { p: AnimeProjekt; training: TrainingStand | null }) {
  const ui = useUi();
  const d = p.drehbuch;
  const fertig = p.einstellungen.filter((e) => e.clip).length;
  const loeschen = async () => {
    if (await ui.dialog<boolean>('Anime löschen?', 'Projektordner mit allen Bildern, Clips und Tönen wird gelöscht.', [{ text: 'Abbrechen', wert: false }, { text: 'Löschen', wert: true, art: 'gefahr' }])) socket.send({ type: 'animeLoeschen', id: p.id });
  };
  return (
    <div className="max-w-5xl mx-auto px-6 py-6 space-y-5">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-semibold">{d?.titel ?? p.thema} {d?.titelJa && <span className="text-muted font-normal text-base ml-2">{d.titelJa}</span>}</h1>
          <div className="klein mt-0.5">{d?.logline ?? p.thema} · {laenge(p.sekunden)} · {p.stil}</div>
        </div>
        {p.laeuft ? <button className="btn" onClick={() => socket.send({ type: 'animeStoppen', id: p.id })}>Stoppen</button>
          : <>
            {p.phase !== 'fertig' && d && <button className="btn-primary" onClick={() => socket.send({ type: 'animeProduzieren', id: p.id })}>{fertig ? 'Weiter produzieren' : 'Produktion starten'}</button>}
            {!d && <button className="btn-primary" onClick={() => socket.send({ type: 'animeDrehbuch', id: p.id })}>Drehbuch schreiben</button>}
            <button className="btn" onClick={loeschen}>Löschen</button>
          </>}
      </div>

      {(p.laeuft || p.fehler) && (
        <div className={`karte !py-2.5 flex items-center gap-3 text-sm ${p.fehler ? '!border-err/50' : ''}`}>
          {p.laeuft && <Maskottchen groesse={22} arbeitet />}
          <div className="flex-1 min-w-0">
            <div className={p.fehler ? 'text-err' : ''}>{p.fehler ?? p.text}</div>
            {d && <div className="h-1 bg-bg rounded overflow-hidden mt-1.5"><div className="h-full bg-accent anim-streifen transition-[width] duration-700" style={{ width: `${Math.max(3, (fertig / Math.max(1, p.einstellungen.length)) * 100)}%` }} /></div>}
          </div>
          {d && <span className="klein">{fertig}/{p.einstellungen.length} Einstellungen</span>}
        </div>
      )}

      {p.film && (
        <div className="karte !p-0 overflow-hidden anim-enthuellen">
          <video src={url(p.film, p.geaendert)} controls className="w-full bg-black" />
          <div className="px-3 py-2 flex gap-3 text-sm">
            <span className="flex-1">🎬 Fertiger Anime</span>
            <a className="underline" href={url(p.film)} download>Video speichern</a>
          </div>
        </div>
      )}

      {training?.laeuft && (
        <div className="karte !py-2.5 text-sm">
          <div>🎓 {training.text}</div>
          {training.schritte > 0 && <div className="h-1 bg-bg rounded overflow-hidden mt-1.5"><div className="h-full bg-gold anim-streifen transition-[width] duration-700" style={{ width: `${(training.schritt / training.schritte) * 100}%` }} /></div>}
          <button className="btn mt-2" onClick={() => socket.send({ type: 'trainingAbbrechen' })}>Training abbrechen</button>
        </div>
      )}
      {d && <Figuren d={d} p={p} training={training} />}
      {d && <Storyboard d={d} p={p} />}
    </div>
  );
}

function Figuren({ d, p, training }: { d: Drehbuch; p: AnimeProjekt; training: TrainingStand | null }) {
  return (
    <section>
      <h2 className="font-medium mb-2">Figuren</h2>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))' }}>
        {d.figuren.map((f) => (
          <div key={f.id} className="karte !p-0 overflow-hidden">
            <div className="aspect-video bg-bg">{p.figurenBilder[f.id] ? <img src={url(p.figurenBilder[f.id])} alt={f.name} className="w-full h-full object-cover anim-enthuellen" /> : <div className="w-full h-full anim-fluss" />}</div>
            <div className="p-2.5 text-sm">
              <div className="font-medium flex items-center gap-2">{f.name}{p.stimmen[f.id] && <audio src={url(p.stimmen[f.id])} controls className="h-6 w-28" />}</div>
              <div className="klein line-clamp-2" title={f.charakter}>{f.charakter}</div>
              <div className="klein line-clamp-2 mt-0.5" title={f.stimme}>🎙 {f.stimme}</div>
              {p.loras?.[f.id] ? <div className="text-[11.5px] text-ok mt-1">🎓 trainiert · „{p.loras[f.id].ausloeser}“</div>
                : p.figurenBilder[f.id] && <button className="chip mt-1 !px-1.5" disabled={!training?.bereit || training.laeuft || p.laeuft}
                  title={training?.bereit ? 'Erzeugt 16 Trainingsbilder aus dem Charakterblatt, die Jury sortiert aus, dann wird eine eigene LoRA trainiert (ca. 1–3 h)' : 'Zuerst links unter Werkzeuge „Training“ laden'}
                  onClick={() => socket.send({ type: 'figurTrainieren', id: p.id, figur: f.id })}>🎓 Figur trainieren</button>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Storyboard({ d, p }: { d: Drehbuch; p: AnimeProjekt }) {
  const [bearbeiten, setBearbeiten] = useState(false);
  const [entwurf, setEntwurf] = useState<Drehbuch>(d);
  useEffect(() => { if (!bearbeiten) setEntwurf(d); }, [d, bearbeiten]);
  const namen = useMemo(() => new Map(d.figuren.map((f) => [f.id, f.name])), [d]);
  let nr = -1;
  const aendere = (si: number, ei: number, f: (e: Drehbuch['szenen'][0]['einstellungen'][0]) => void) => setEntwurf((x) => { const n = structuredClone(x); f(n.szenen[si].einstellungen[ei]); return n; });
  return (
    <section>
      <div className="flex items-center mb-2 gap-2">
        <h2 className="font-medium flex-1">Drehbuch &amp; Storyboard</h2>
        {!p.laeuft && (bearbeiten
          ? <><button className="btn" onClick={() => setBearbeiten(false)}>Verwerfen</button><button className="btn-primary" onClick={() => { socket.send({ type: 'animeDrehbuchSpeichern', id: p.id, drehbuch: entwurf }); setBearbeiten(false); }}>Speichern</button></>
          : <button className="btn" onClick={() => setBearbeiten(true)}>Bearbeiten</button>)}
      </div>
      {(bearbeiten ? entwurf : d).szenen.map((s, si) => (
        <div key={si} className="mb-4">
          <div className="klein mb-1.5">Szene {si + 1} · {d.orte.find((o) => o.id === s.ort)?.name ?? s.ort} · 🎵 {s.musik}</div>
          <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
            {s.einstellungen.map((e, ei) => {
              nr++;
              const st = p.einstellungen[nr] ?? {};
              const istAktiv = p.laeuft && !st.clip && (nr === 0 || p.einstellungen[nr - 1]?.clip) && p.phase === 'einstellungen';
              return (
                <div key={ei} className={`karte !p-0 overflow-hidden ${istAktiv ? 'anim-kante' : ''} ${e.wichtig ? '!border-gold/60' : ''}`}>
                  <div className="aspect-video bg-bg relative group">
                    {st.clip ? <video src={url(st.clip)} poster={st.bild ? url(st.bild) : undefined} muted loop playsInline className="w-full h-full object-cover anim-enthuellen" onMouseEnter={(v) => void v.currentTarget.play().catch(() => {})} onMouseLeave={(v) => v.currentTarget.pause()} />
                      : st.bild ? <img src={url(st.bild)} alt="" className="w-full h-full object-cover anim-enthuellen" />
                      : <div className={`w-full h-full ${istAktiv ? 'anim-fluss' : 'bg-panel'}`} />}
                    <span className="absolute top-1 left-1 pille !bg-black/60 !text-white !border-white/20 !text-[10.5px]">{nr + 1} · {e.dauer.toFixed(1)} s · {e.kamera}</span>
                    {st.note != null && <span className="absolute top-1 right-1 pille !bg-black/60 !text-white !border-white/20 !text-[10.5px]">✦ {st.note.toFixed(1)}</span>}
                    {st.art && <span className="absolute bottom-1 right-1 pille !bg-black/60 !text-white !border-white/20 !text-[10px]">{st.art === 's2v' ? '👄 Lippen' : st.art === 'ltx' ? 'LTX' : 'Wan'}</span>}
                  </div>
                  <div className="p-2 text-[12.5px] space-y-1">
                    {bearbeiten
                      ? <textarea value={e.handlung} onChange={(v) => aendere(si, ei, (x) => { x.handlung = v.target.value; })} className="feld w-full min-h-[60px] text-[12px]" />
                      : <div className="klein line-clamp-3" title={e.handlung}>{e.handlung}</div>}
                    {e.dialog.map((z, zi) => (
                      <div key={zi} className="leading-snug">
                        <span className="font-medium">{namen.get(z.figur) ?? z.figur}:</span>{' '}
                        {bearbeiten
                          ? <><input value={z.ja} onChange={(v) => aendere(si, ei, (x) => { x.dialog[zi].ja = v.target.value; })} className="feld w-full text-[12px]" /><input value={z.de} onChange={(v) => aendere(si, ei, (x) => { x.dialog[zi].de = v.target.value; })} className="feld w-full text-[12px] mt-0.5" /></>
                          : <><span>{z.ja}</span><div className="klein">„{z.de}“ <span className="opacity-70">({z.emotion})</span></div></>}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
