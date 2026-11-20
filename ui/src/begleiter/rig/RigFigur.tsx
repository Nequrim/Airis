// Die lebendige Desktop-Figur: zeichnet AIRIS aus Teilen auf ein Canvas und bewegt sie mit prozeduralen Schichten
// (Atmen, Gewicht, Blick, Blinzeln, Feder-Schwanz, echte Lippen zur Stimme), Keyframe-Clips, Mimik und Gesten passend
// zum Gesagten, einem Verhaltensplaner (auch selbst erfundene Bewegungen) und – beim Cyber-Avatar – der Erscheinungs-
// Animation aus Cyber-Fragmenten.
import { useEffect, useRef } from 'react';
import type { Stimmung } from '../begleiterLogik';
import { ausschliessen, blinzelWert, federSchritt, grundPose, GRENZEN, mische, mundGlaetten, naechstesBlinzeln, PRIO, type Clip, type Feder, type Pose, type Schicht } from './rigLogik';
import { formGlaetten, FORMEN, type MundForm } from '../../lib/visemeLogik';
import { CLIPS, clipFuerStimmung, emotionsClip, GESTEN_CLIP, waehleVerhalten, prioFuerStimmung } from './clips';
import { PROFILE, type GesichtsMeta, type Profil, type ProfilTeil } from './profile';
import { DAUER as ERSCHEINEN_DAUER, fragmentBei, materialisierenBei, verschwindenZeit, zielpunkt, type FragmentQuelle, type Rahmen } from './erscheinen';
import { redePlan } from './sprachGesten';
import type { Punkt } from './rigTeile';
import { knochenIndex, lagenAusPose, neueFedern, weltMatrizen, type Affin } from './netz';
import { NetzZeichner } from './NetzZeichner';
import type { Figur3DZeichner } from '../figur3d/Figur3DZeichner';

export interface RigProps {
  profil?: 'cyber' | 'klassisch';
  stimmung: Stimmung;
  hoehe: number;
  /** Sprechpegel 0–1 (aus der Stimme); ohne Wert bewegt sich der Mund im Takt, solange `spricht` */
  sprechPegel?: () => number;
  /** Mundform aus dem Klang der Stimme (Visemes); null = gerade keine – dann nur Öffnung nach Lautstärke */
  mundForm?: () => MundForm | null;
  spricht?: boolean;
  musik?: boolean;
  /** Einmalige Bewegung abspielen (neue `nr` = neu starten) */
  aktion?: { name: string; nr: number } | null;
  /** Gesagtes: Mimik und Gesten Satz für Satz (neue `nr` = ab jetzt) */
  rede?: { text: string; nr: number } | null;
  /** Erscheinen (richtung 1) bzw. Verschwinden (−1) abspielen – neue `nr` = neu starten */
  auftritt?: { richtung: 1 | -1; nr: number } | null;
  eigene?: Record<string, Clip>;
  /** Dauer-Tätigkeit (Schleifen-Clip, z. B. „tippen“, „laufen“) – weich ein- und ausgeblendet; null = keine */
  taetigkeit?: string | null;
  /** Blickrichtung: 1 = wie im Bild, −1 = gespiegelt (beim Laufen nach rechts); wechselt mit kurzem Umdrehen */
  richtung?: 1 | -1;
  /** 3D-Modell (three.js) statt des 2D-Netzes – gleiche Pose, Vorrang, Mimik und Lippen */
  drei?: boolean;
  nutzerWeg?: () => number;
  erfinden?: () => void;
}

interface Fragmente { daten: { quelle: { b: number; h: number }; voll: Rahmen; zerlegt: Rahmen; teile: (FragmentQuelle & { datei: string })[] }; bilder: HTMLImageElement[]; ziele: [number, number][] }

const rad = (g: number) => (g * Math.PI) / 180;

function pfad(ctx: CanvasRenderingContext2D, p: Punkt[]) {
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
  ctx.closePath();
}

function dreheUm(ctx: CanvasRenderingContext2D, [x, y]: Punkt, grad: number, dx = 0, dy = 0) {
  ctx.translate(x + dx, y + dy);
  ctx.rotate(rad(grad));
  ctx.translate(-x, -y);
}

const lade = (src: string) => new Promise<HTMLImageElement>((ok, f) => { const i = new Image(); i.onload = () => ok(i); i.onerror = f; i.src = src; });

export function RigFigur(p: RigProps) {
  const profil: Profil = PROFILE[p.profil ?? 'cyber'];
  const leinwand = useRef<HTMLCanvasElement>(null);
  const glLeinwand = useRef<HTMLCanvasElement>(null);
  const props = useRef(p);
  props.current = p;
  const zustand = useRef({
    schichten: [] as Schicht[], stimmungsSchicht: null as Schicht | null, mund: 0, form: { ...FORMEN.ruhe } as MundForm, formAn: false, schwanz: { wert: 0, tempo: 0 } as Feder,
    blinzeln: naechstesBlinzeln(0, Math.random()), blick: null as { x: number; y: number } | null, blickZeit: 0,
    letzteBewegung: 0, letztesErfinden: -1e9, letzteFigurY: 0, warWeg: false,
    auftritt: null as { start: number; richtung: 1 | -1 } | null,
    taetigkeitSchicht: null as Schicht | null, spiegel: 1,
    federn: neueFedern(),
  });
  const bilder = useRef<{ basis?: HTMLImageElement; extra?: HTMLImageElement; meta?: GesichtsMeta | null; fragmente?: Fragmente | null; netz?: NetzZeichner | null; drei?: Figur3DZeichner | null }>({});

  // Bilder laden (bei Profilwechsel neu)
  useEffect(() => {
    let weg = false;
    bilder.current = {};
    void (async () => {
      try {
        if (props.current.drei && glLeinwand.current) {
          // 3D: Modell laden; klappt es nicht (kein WebGL, Datei fehlt), bleibt die 2D-Figur
          try {
            const { Figur3DZeichner } = await import('../figur3d/Figur3DZeichner');
            const drei = await Figur3DZeichner.erstellen(glLeinwand.current);
            if (weg) { drei.freigeben(); return; }
            bilder.current = { drei };
            return;
          } catch (e) { console.warn('Figur 3D:', e); }
        }
        const basis = await lade(profil.bild);
        const extra = profil.extra ? await lade(profil.extra.bild) : undefined;
        const meta = profil.id === 'klassisch' ? await fetch('/figur/airis.json').then((r) => r.json() as Promise<GesichtsMeta>) : null;
        let fragmente: Fragmente | null = null;
        if (profil.id === 'cyber') {
          const daten = await fetch('/figur/cyber/teile.json').then((r) => r.json() as Promise<Fragmente['daten']>);
          const bilderF = await Promise.all(daten.teile.map((t) => lade(`/figur/cyber/teile/${t.datei}`)));
          fragmente = { daten, bilder: bilderF, ziele: daten.teile.map((t) => zielpunkt(t, daten.zerlegt, daten.voll)) };
        }
        // Ganze Figur als Netz (WebGL2); ohne WebGL2 oder bei einem Fehler: starre Teile auf dem Canvas
        let netz: NetzZeichner | null = null;
        if (profil.netz && glLeinwand.current) {
          try { netz = NetzZeichner.erstellen(glLeinwand.current, basis, profil.netz, profil.breite, profil.hoehe); }
          catch (e) { console.warn('Figur-Netz:', e); }
        }
        if (weg) { netz?.freigeben(); return; }
        bilder.current = { basis, extra, meta, fragmente, netz };
        (window as unknown as { __figurNetz?: unknown }).__figurNetz = netz?.groesse() ?? null;
      } catch { /* Bilder fehlen – Figur bleibt leer */ }
    })();
    return () => { weg = true; bilder.current.netz?.freigeben(); bilder.current.drei?.freigeben(); };
  }, [profil, p.drei]);

  const starte = (name: string, jetzt: number, dauerhaft = false, clip?: Clip, prio: number = PRIO.hintergrund): Schicht | null => {
    const c = clip ?? CLIPS[name] ?? props.current.eigene?.[name];
    if (!c) return null;
    const z = zustand.current;
    z.letzteBewegung = jetzt;
    const s: Schicht = { clip: c, start: jetzt, gewicht: 1, blende: 0.25, prio, ...(dauerhaft && !c.schleife ? { ende: Infinity } : {}) };
    // Ganzkörper-Haltungen schließen sich aus (z. B. laufen ↔ sitzen): die alte blendet weich aus
    ausschliessen([...z.schichten, ...(z.stimmungsSchicht ? [z.stimmungsSchicht] : []), ...(z.taetigkeitSchicht ? [z.taetigkeitSchicht] : [])], s, jetzt);
    // Übergang in eine Haltung (hinsetzen → sitzen): die Schleife übernimmt nahtlos, bis eine andere Haltung kommt
    const folge = c.uebergang ? CLIPS[c.uebergang] : undefined;
    if (folge) z.schichten.push({ clip: folge, start: jetzt + c.dauer - 0.25, gewicht: 1, blende: 0.25, prio });
    return s;
  };

  // Stimmung → dauerhafte Bewegung (weich überblenden)
  useEffect(() => {
    const z = zustand.current;
    const jetzt = performance.now() / 1000;
    if (z.stimmungsSchicht) { z.stimmungsSchicht.ende = jetzt + z.stimmungsSchicht.blende; z.schichten.push(z.stimmungsSchicht); z.stimmungsSchicht = null; }
    const name = clipFuerStimmung(p.stimmung);
    // Läuft gerade eine Tätigkeit (tippen, lesen …), übernimmt sie den Körper – die Stimmung nur, wenn sie etwas Eigenes zeigt
    if (z.taetigkeitSchicht && (name === 'arbeiten' || name === 'sprechen')) return;
    // Beim Sprechen übernimmt die Rede-Zeitleiste die Gesten
    if (name && !(name === 'sprechen' && props.current.rede)) {
      const s = starte(name, jetzt, true, undefined, prioFuerStimmung(name));
      if (s) { if (s.clip.schleife) z.stimmungsSchicht = s; else z.schichten.push(s); }
    }
  }, [p.stimmung]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!p.aktion) return;
    // Aktionen kommen vom Menschen bzw. aus dem Dialog (nicken beim Unterbrechen …) – Vorrang vor Arbeit und Leerlauf
    const s = starte(p.aktion.name, performance.now() / 1000, false, undefined, PRIO.unterbrechung);
    // Einmalige Aktion mit einem Schleifen-Clip (z. B. „tippen“): nach 4 s ausblenden statt endlos
    if (s?.clip.schleife) s.ende = s.start + Math.max(4, s.clip.dauer);
    if (s) zustand.current.schichten.push(s);
  }, [p.aktion?.nr]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tätigkeit: Dauer-Schleife weich wechseln
  useEffect(() => {
    const z = zustand.current;
    const jetzt = performance.now() / 1000;
    if (z.taetigkeitSchicht) { z.taetigkeitSchicht.ende = jetzt + 0.35; z.schichten.push(z.taetigkeitSchicht); z.taetigkeitSchicht = null; }
    const c = p.taetigkeit ? CLIPS[p.taetigkeit] ?? props.current.eigene?.[p.taetigkeit] : null;
    if (c) {
      z.taetigkeitSchicht = { clip: c.schleife ? c : { ...c, schleife: true }, start: jetzt, gewicht: 1, blende: 0.35, prio: PRIO.taetigkeit };
      ausschliessen(z.schichten, z.taetigkeitSchicht, jetzt);
      z.letzteBewegung = jetzt;
      // die Stimmungs-Schleife (z. B. „arbeiten“) weicht der Tätigkeit
      if (z.stimmungsSchicht) { z.stimmungsSchicht.ende = jetzt + 0.35; z.schichten.push(z.stimmungsSchicht); z.stimmungsSchicht = null; }
    }
  }, [p.taetigkeit]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rede: je Satz Mimik + Geste
  useEffect(() => {
    if (!p.rede?.text) return;
    const jetzt = performance.now() / 1000;
    for (const teil of redePlan(p.rede.text)) {
      const em = emotionsClip(teil.emotion, teil.staerke, teil.dauer);
      if (em) { const s = starte(em.name, jetzt + teil.start, false, em, PRIO.emotion); if (s) zustand.current.schichten.push(s); }
      if (teil.geste) { const s = starte(GESTEN_CLIP[teil.geste], jetzt + teil.start + 0.1, false, undefined, PRIO.sprechen); if (s) zustand.current.schichten.push(s); }
    }
  }, [p.rede?.nr]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!p.auftritt) return;
    zustand.current.auftritt = { start: performance.now() / 1000, richtung: p.auftritt.richtung };
  }, [p.auftritt?.nr]); // eslint-disable-line react-hooks/exhaustive-deps

  // Blick: Maus über dem Fenster
  useEffect(() => {
    const bewege = (e: PointerEvent) => {
      const c = leinwand.current;
      if (!c) return;
      const r = c.getBoundingClientRect();
      const pr = PROFILE[props.current.profil ?? 'cyber'];
      const skala = r.height / (pr.hoehe + pr.rand.oben + pr.rand.unten);
      const kopfX = r.left + (pr.rand.links + pr.kopfMitte[0]) * skala, kopfY = r.top + (pr.rand.oben + pr.kopfMitte[1]) * skala;
      zustand.current.blick = { x: Math.max(-1, Math.min(1, (e.clientX - kopfX) / (r.width * 0.6))), y: Math.max(-1, Math.min(1, (e.clientY - kopfY) / (r.height * 0.5))) };
      zustand.current.blickZeit = performance.now() / 1000;
    };
    window.addEventListener('pointermove', bewege);
    return () => window.removeEventListener('pointermove', bewege);
  }, []);

  // Zeichenschleife
  useEffect(() => {
    let rafId = 0;
    let vorher = performance.now() / 1000;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let planerZeit = 0;
    const schritt = () => {
      rafId = requestAnimationFrame(schritt);
      const c = leinwand.current, b = bilder.current;
      const pr = props.current, profil = PROFILE[pr.profil ?? 'cyber'];
      if (!c || (!b.basis && !b.drei) || (!b.drei && profil.extra && !b.extra)) return;
      const messStart = performance.now();
      const jetzt = messStart / 1000;
      const dt = Math.min(0.1, jetzt - vorher); vorher = jetzt;
      const z = zustand.current;

      // --- Verhaltensplaner (alle 3 s, nicht während des Auftritts) ---
      if (!still && !z.auftritt && jetzt - planerZeit > 3) {
        planerZeit = jetzt;
        const nutzerWeg = pr.nutzerWeg?.() ?? 0;
        const zurueck = z.warWeg && nutzerWeg < 3;
        z.warWeg = nutzerWeg > 300 ? true : zurueck ? false : z.warWeg;
        const blickFrisch = z.blick && jetzt - z.blickZeit < 2;
        const e = waehleVerhalten({
          stimmung: pr.stimmung, seitBewegung: jetzt - z.letzteBewegung, nutzerWeg, nutzerZurueck: zurueck, musik: !!pr.musik,
          mausNah: !!blickFrisch, stunde: new Date().getHours(), eigeneClips: Object.keys(pr.eigene ?? {}), seitErfunden: jetzt - z.letztesErfinden,
        }, Math.random());
        if (e?.art === 'clip') { const s = starte(e.name, jetzt, false, undefined, PRIO.leerlauf); if (s) z.schichten.push(s); }
        else if (e?.art === 'erfinden') { z.letztesErfinden = jetzt; z.letzteBewegung = jetzt; pr.erfinden?.(); }
      }

      // --- Reize und Pose ---
      if (jetzt > z.blinzeln.start + 0.5) z.blinzeln = naechstesBlinzeln(jetzt, Math.random());
      const blinzeln = still ? 0 : blinzelWert(jetzt - z.blinzeln.start, z.blinzeln.doppelt);
      const pegel = pr.sprechPegel?.() ?? 0;
      const ersatz = pr.spricht && pegel === 0 ? (Math.sin(jetzt * 18) > 0 ? 0.6 : 0.1) : 0;
      z.mund = mundGlaetten(z.mund, Math.max(pegel, ersatz), dt);
      const formZiel = pegel > 0 ? pr.mundForm?.() ?? null : null;
      z.formAn = !!formZiel || (z.formAn && z.mund > 0.06);
      z.form = formGlaetten(z.form, formZiel ?? FORMEN.ruhe, dt);
      z.schichten = z.schichten.filter((s) => (s.ende ?? (s.clip.schleife ? Infinity : s.start + s.clip.dauer)) > jetzt);
      const basisPose = grundPose(still ? 0 : jetzt, {
        blick: z.blick && jetzt - z.blickZeit < 2 ? z.blick : null, sprechen: z.mund, schlaeft: pr.stimmung === 'schlaeft', blinzeln, musik: !!pr.musik,
      }, z.schwanz.wert);
      const pose = mische(basisPose, still ? [] : [...z.schichten, ...(z.stimmungsSchicht ? [z.stimmungsSchicht] : []), ...(z.taetigkeitSchicht ? [z.taetigkeitSchicht] : [])], jetzt);
      // Umdrehen: in ≈ 0,25 s von einer Seite zur anderen (durch die Mitte = kurz „von der Seite“)
      const ziel = pr.richtung ?? 1;
      z.spiegel = still ? ziel : z.spiegel + Math.sign(ziel - z.spiegel) * Math.min(Math.abs(ziel - z.spiegel), dt * 8);
      const poseVoll = { ...pose };   // für 3D: beide Arme getrennt
      // Nur ein beweglicher Arm (Cyber: der andere liegt an der Hüfte)? Dann übernimmt er auch die Gesten des anderen.
      if (!profil.teile.some((t) => t.rot === 'armR.rot')) {
        const l = pose['armL.rot'], r = pose['armR.rot'];
        pose['armL.rot'] = Math.min(GRENZEN['armL.rot'][1], Math.abs(r) > Math.abs(l) ? r : l);
      }
      const wedel = pr.stimmung === 'freut' || pr.stimmung === 'tanzt' || pr.stimmung === 'winkt' ? Math.sin(jetzt * 14) * 22 : Math.sin(jetzt * 1.3) * 6;
      const sprung = (pose['figur.y'] - z.letzteFigurY) / Math.max(dt, 0.001);
      z.letzteFigurY = pose['figur.y'];
      z.schwanz = federSchritt(z.schwanz, wedel + pose['schwanz.rot'] + Math.max(-25, Math.min(25, sprung * 0.15)), dt);
      const endPose = { ...pose, 'schwanz.rot': z.schwanz.wert * (profil.id === 'cyber' ? 0.45 : 1) };

      // --- Auftritt (Cyber-Fragmente) ---
      let auftrittT: number | null = null;
      if (z.auftritt) {
        const t = jetzt - z.auftritt.start;
        if (t >= ERSCHEINEN_DAUER || still || (!b.fragmente && !b.drei)) {
          if (z.auftritt.richtung === -1 && !still) auftrittT = 0; // nach dem Verschwinden leer lassen
          z.auftritt = z.auftritt.richtung === -1 ? z.auftritt : null;
        } else auftrittT = z.auftritt.richtung === 1 ? t : verschwindenZeit(t);
      }
      if (b.drei) {
        // 3D: dieselbe Pose (mit Feder-Schweif) an das Modell; der 2D-Canvas bleibt leer
        const sk = (pr.hoehe * profil.massstab) / profil.hoehe;
        const rahmen = { b: (profil.breite + profil.rand.links + profil.rand.rechts) * sk, h: (profil.hoehe + profil.rand.oben + profil.rand.unten) * sk,
          mitteX: (profil.rand.links + profil.huefte[0]) * sk, fussY: (profil.rand.oben + profil.hoehe) * sk, figurH: profil.hoehe * sk };
        const sichtbar = auftrittT === null ? 1 : Math.max(0, Math.min(1, auftrittT / ERSCHEINEN_DAUER));
        b.drei.zeichne({ ...poseVoll, 'schwanz.rot': z.schwanz.wert }, { richtung: z.spiegel, laeuft: pr.taetigkeit === 'laufen', zeit: jetzt, form: z.formAn ? z.form : null, mund: z.mund, dt }, rahmen, sichtbar);
        if (c.width) { c.width = 0; c.height = 0; }
        const w = window as unknown as { __figurMs?: number };
        w.__figurMs = (w.__figurMs ?? 0) * 0.95 + (performance.now() - messStart) * 0.05;
        return;
      }
      let netz: { zeichner: NetzZeichner; matrizen: Affin[] } | null = null;
      if (profil.netz && b.netz) {
        const lagen = lagenAusPose(pose, z.federn, z.schwanz.wert, jetzt, dt, !!still);
        netz = { zeichner: b.netz, matrizen: weltMatrizen(profil.netz, lagen) };
      }
      if (!b.basis) return;
      zeichne(c, pr.hoehe, profil, b.basis, b.extra, b.meta ?? null, endPose, pr.stimmung === 'glitch', jetzt, auftrittT, b.fragmente ?? null, netz, z.spiegel, z.formAn ? z.form : null);
      // Rechenzeit je Bild (ms, gleitend) – zum Messen in der Vorschau
      const w = window as unknown as { __figurMs?: number };
      w.__figurMs = (w.__figurMs ?? 0) * 0.95 + (performance.now() - messStart) * 0.05;
    };
    rafId = requestAnimationFrame(schritt);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const gesamtH = profil.hoehe + profil.rand.oben + profil.rand.unten, gesamtB = profil.breite + profil.rand.links + profil.rand.rechts;
  const skala = (p.hoehe * profil.massstab) / profil.hoehe;
  const voll = { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', imageRendering: profil.pixelig ? 'pixelated' : 'auto' } as const;
  return (
    <div className="airis-rig" style={{ position: 'relative', width: gesamtB * skala, height: gesamtH * skala, marginLeft: -profil.rand.links * skala, marginRight: -profil.rand.rechts * skala, marginTop: -profil.rand.oben * skala, pointerEvents: 'none' }}>
      {(profil.netz || p.drei) && <canvas key={`${profil.id}-${p.drei ? '3d' : '2d'}`} ref={glLeinwand} style={voll} />}
      <canvas ref={leinwand} style={voll} />
    </div>
  );
}

function zeichne(c: HTMLCanvasElement, hoehe: number, profil: Profil, basis: HTMLImageElement, extra: HTMLImageElement | undefined, meta: GesichtsMeta | null,
  pose: Pose, glitch: boolean, jetzt: number, auftrittT: number | null, fragmente: Fragmente | null, netz: { zeichner: NetzZeichner; matrizen: Affin[] } | null = null, spiegel = 1, form: MundForm | null = null) {
  const dpr = window.devicePixelRatio || 1;
  const skala = ((hoehe * profil.massstab) / profil.hoehe) * dpr;
  const { rand } = profil;
  const B = Math.round((profil.breite + rand.links + rand.rechts) * skala), H = Math.round((profil.hoehe + rand.oben + rand.unten) * skala);
  if (c.width !== B || c.height !== H) { c.width = B; c.height = H; }
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, B, H);
  ctx.imageSmoothingEnabled = !profil.pixelig;
  ctx.imageSmoothingQuality = 'high';
  const jitter = glitch ? (Math.random() - 0.5) * 8 : 0;
  // Spiegeln um die Hüfte (Körpermitte) – Füße bleiben stehen
  const achse = profil.huefte[0];
  const spiegeln = () => { if (spiegel !== 1) { ctx.translate(achse, 0); ctx.scale(spiegel, 1); ctx.translate(-achse, 0); } };
  const ursprung = () => { ctx.setTransform(skala, 0, 0, skala, (rand.links + pose['figur.x'] + jitter) * skala, (rand.oben + pose['figur.y']) * skala); spiegeln(); };
  ursprung();

  const mat = auftrittT === null ? null : materialisierenBei(auftrittT);
  const wischY = mat ? (profil.hoehe + rand.oben) * mat.wisch - rand.oben : Infinity;
  if (netz) {
    netz.zeichner.zeichne({
      matrizen: netz.matrizen, b: B, h: H, skala, ox: rand.links + jitter, oy: rand.oben,
      alpha: mat ? mat.alpha : 1, wisch: wischY, versatz: mat && mat.versatz > 0.3 ? mat.versatz : 0,
      farbDrehung: glitch ? Math.sin(jetzt * 30) * Math.PI / 2 : 0,
      spiegel: [achse, spiegel],
    });
  }
  if (mat && mat.alpha <= 0.001) {
    if (fragmente && auftrittT! > 0) zeichneFragmente(ctx, fragmente, auftrittT!);
    return;
  }

  ctx.save();
  if (glitch) ctx.filter = `hue-rotate(${Math.round(Math.sin(jetzt * 30) * 90)}deg)`;
  if (mat) {
    // Scanline-Wisch von oben: nur der bereits „geladene“ Teil ist sichtbar, mit leichtem RGB-Versatz
    ctx.beginPath(); ctx.rect(-rand.links, -rand.oben, profil.breite + rand.links + rand.rechts, (profil.hoehe + rand.oben) * mat.wisch); ctx.clip();
    ctx.globalAlpha = mat.alpha;
  }
  if (netz) {
    // Gesicht (Augen, Lider, Mund) folgt dem Kopf-Knochen des Netzes
    const k = netz.matrizen[knochenIndex('kopf')];
    ctx.setTransform(skala, 0, 0, skala, (rand.links + jitter) * skala, rand.oben * skala);
    spiegeln();
    if (mat) { ctx.beginPath(); ctx.rect(-rand.links, -rand.oben, profil.breite + rand.links + rand.rechts, wischY + rand.oben); ctx.clip(); }
    ctx.transform(k[0], k[1], k[2], k[3], k[4], k[5]);
    profil.gesicht(ctx, pose, meta, jetzt, form);
  } else zeichneFigur(ctx, profil, basis, extra, meta, pose, jetzt);
  ctx.restore();
  ursprung();

  if (mat && mat.versatz > 0.3) {
    // RGB-Versatz: zwei verschobene, eingefärbte Kopien (nur während des Materialisierens; beim Netz im Shader)
    if (!netz) for (const [dx, farbe] of [[-mat.versatz, 'rgba(255,0,90,0.35)'], [mat.versatz, 'rgba(0,240,255,0.35)']] as [number, string][]) {
      ctx.save(); ctx.translate(dx, 0); ctx.globalAlpha = 0.35; ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath(); ctx.rect(-rand.links, -rand.oben, profil.breite + rand.links + rand.rechts, (profil.hoehe + rand.oben) * mat.wisch); ctx.clip();
      ctx.drawImage(basis, 0, 0, profil.breite, profil.hoehe);
      ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = farbe; ctx.fillRect(0, 0, profil.breite, profil.hoehe);
      ctx.restore();
    }
    // Scanline am Wisch-Rand
    const y = (profil.hoehe + rand.oben) * mat.wisch - rand.oben;
    const g = ctx.createLinearGradient(0, y - 14, 0, y + 2);
    g.addColorStop(0, 'rgba(0,240,255,0)'); g.addColorStop(1, 'rgba(160,250,255,0.9)');
    ctx.fillStyle = g; ctx.fillRect(-20, y - 14, profil.breite + 40, 16);
  }
  if (mat && fragmente) zeichneFragmente(ctx, fragmente, auftrittT!);
  if (mat && mat.blitz > 0.01) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const r = ctx.createRadialGradient(profil.breite * 0.42, profil.hoehe * 0.45, 10, profil.breite * 0.42, profil.hoehe * 0.45, profil.hoehe * 0.6);
    r.addColorStop(0, `rgba(190,250,255,${0.7 * mat.blitz})`); r.addColorStop(1, 'rgba(0,180,255,0)');
    ctx.fillStyle = r; ctx.fillRect(-rand.links, -rand.oben, profil.breite + rand.links + rand.rechts, profil.hoehe + rand.oben + rand.unten);
    ctx.restore();
  }
}

function zeichneFragmente(ctx: CanvasRenderingContext2D, f: Fragmente, t: number) {
  const voll = f.daten.voll;
  f.daten.teile.forEach((teil, i) => {
    const s = fragmentBei(t, i, f.ziele[i], voll);
    if (s.alpha <= 0.01) return;
    const bild = f.bilder[i];
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(rad(s.rot)); ctx.scale(s.skala, s.skala);
    ctx.globalAlpha = s.alpha;
    if (s.leuchten > 0.05) { ctx.shadowColor = `rgba(0,230,255,${s.leuchten})`; ctx.shadowBlur = 14 * s.leuchten; }
    // Glitch-Streifen: gelegentlich ein horizontal verschobener Streifen
    if (teil.art === 'teil' && Math.sin(t * 40 + i) > 0.92) {
      ctx.drawImage(bild, 0, 0, teil.b, teil.h / 2, -teil.b / 2 + 4, -teil.h / 2, teil.b, teil.h / 2);
      ctx.drawImage(bild, 0, teil.h / 2, teil.b, teil.h / 2, -teil.b / 2, 0, teil.b, teil.h / 2);
    } else ctx.drawImage(bild, -teil.b / 2, -teil.h / 2);
    ctx.restore();
  });
}

function zeichneFigur(ctx: CanvasRenderingContext2D, profil: Profil, basis: HTMLImageElement, extra: HTMLImageElement | undefined, meta: GesichtsMeta | null, pose: Pose, zeit: number) {
  const teil = (t: ProfilTeil | null) => {
    ctx.save();
    ctx.beginPath();
    if (t) pfad(ctx, t.umriss);
    else { ctx.rect(0, 0, profil.breite, profil.hoehe); for (const x of profil.teile) pfad(ctx, x.umriss); }
    ctx.clip(t ? 'nonzero' : 'evenodd');
    ctx.drawImage(basis, 0, 0, profil.breite, profil.hoehe);
    ctx.restore();
  };
  const bewegt = (t: ProfilTeil) => {
    ctx.save();
    dreheUm(ctx, t.drehpunkt, t.rot ? pose[t.rot] * (t.vorzeichen ?? 1) : 0, t.x ? pose[t.x] : 0, t.y ? pose[t.y] : 0);
    teil(t);
    if (t.gesicht) profil.gesicht(ctx, pose, meta, zeit);
    ctx.restore();
  };
  // zusätzliches Bild (klassisch: Schwanz) hinter allem, hängt am Körper
  if (profil.extra && extra) {
    ctx.save();
    dreheUm(ctx, profil.huefte, pose['koerper.rot']);
    dreheUm(ctx, profil.extra.drehpunkt, pose[profil.extra.rot]);
    ctx.drawImage(extra, 0, 0, profil.breite, profil.hoehe);
    ctx.restore();
  }
  for (const t of profil.teile) if (t.eltern === 'figur') bewegt(t);
  ctx.save();
  dreheUm(ctx, profil.huefte, pose['koerper.rot']);
  ctx.translate(profil.huefte[0], profil.huefte[1]); ctx.scale(1, 1 + pose['koerper.sy']); ctx.translate(-profil.huefte[0], -profil.huefte[1]);
  for (const t of profil.teile) if (t.eltern === 'koerper' && t.ebene === 'hinten') bewegt(t);
  teil(null);
  for (const t of profil.teile) if (t.eltern === 'koerper' && t.ebene === 'vorne') bewegt(t);
  ctx.restore();
}
