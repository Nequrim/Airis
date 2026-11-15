// Peitschen-Sounds, live mit WebAudio erzeugt (keine Dateien):
//  - Sausen: gefiltertes Rauschen, Pegel ∝ Spitzentempo², Filter steigt mit dem Tempo, Stereo nach x-Position
//  - Knall: Überschallknall der Spitze = N-Welle (2–4 ms Druckstoß) + breitbandiger Rauschimpuls + kurzer Raumhall
//  - Treffer: dumpfes Klatschen (tiefes Rauschen + 120-Hz-Körper)

let ctx: AudioContext | null = null;
let master: GainNode;
let hall: ConvolverNode;
let sausQuelle: AudioBufferSourceNode | null = null;
let sausFilter: BiquadFilterNode;
let sausGain: GainNode;
let sausPan: StereoPannerNode;
let lautstaerke = 0.8;
let stumm = false;

function rauschen(c: AudioContext, sekunden: number) {
  const b = c.createBuffer(1, Math.floor(c.sampleRate * sekunden), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** Synthetische Raumantwort (kleiner Raum, ~0,35 s) für den Knall-Nachhall. */
function raum(c: AudioContext) {
  const len = Math.floor(c.sampleRate * 0.35);
  const b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 40 ? 0 : 1);
  }
  return b;
}

/** Muss nach einer Nutzeraktion aufgerufen werden (Taste P), sonst blockiert der Browser den Ton. */
export function startKlang() {
  if (ctx) { void ctx.resume(); return; }
  ctx = new AudioContext();
  master = ctx.createGain(); master.gain.value = stumm ? 0 : lautstaerke; master.connect(ctx.destination);
  hall = ctx.createConvolver(); hall.buffer = raum(ctx);
  const hallPegel = ctx.createGain(); hallPegel.gain.value = 0.35; hall.connect(hallPegel).connect(master);

  // Dauerhaftes Sausen (Pegel startet bei 0)
  sausQuelle = ctx.createBufferSource(); sausQuelle.buffer = rauschen(ctx, 2); sausQuelle.loop = true;
  sausFilter = ctx.createBiquadFilter(); sausFilter.type = 'bandpass'; sausFilter.Q.value = 1.4; sausFilter.frequency.value = 300;
  sausGain = ctx.createGain(); sausGain.gain.value = 0;
  sausPan = ctx.createStereoPanner();
  sausQuelle.connect(sausFilter).connect(sausGain).connect(sausPan).connect(master);
  sausQuelle.start();
}

export function stoppeSausen() { if (ctx) sausGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }

export function setzeLautstaerke(v: number, aus: boolean) {
  lautstaerke = v; stumm = aus;
  if (ctx) master.gain.setTargetAtTime(aus ? 0 : v, ctx.currentTime, 0.02);
}

/** Pro Frame: Spitzentempo (px/s) und x-Position (0..1) → Sausen. */
export function sausen(tempo: number, x01: number) {
  if (!ctx) return;
  const n = Math.min(1, tempo / 7000);
  const t = ctx.currentTime;
  sausGain.gain.setTargetAtTime(n * n * 0.55, t, 0.02);
  sausFilter.frequency.setTargetAtTime(300 + n * 2700, t, 0.03);
  sausPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, x01 * 2 - 1)) * 0.8, t, 0.05);
}

/** Überschallknall. staerke 0..1, x01 = Position für Stereo. */
export function knall(staerke: number, x01: number) {
  if (!ctx) return;
  const c = ctx, t = c.currentTime;
  const sr = c.sampleRate;
  const dauer = 0.06 + staerke * 0.03 + Math.random() * 0.015;
  const b = c.createBuffer(1, Math.floor(sr * (dauer + 0.01)), sr);
  const d = b.getChannelData(0);
  const nWelle = Math.floor(sr * (0.002 + Math.random() * 0.002));       // 2–4 ms Druckstoß
  for (let i = 0; i < d.length; i++) {
    let s = 0;
    if (i < nWelle) s = 1 - (2 * i) / nWelle;                             // N-Welle: + nach − linear
    const r = i / sr;
    s += (Math.random() * 2 - 1) * Math.exp(-r / (0.012 + staerke * 0.01)) * 0.9;
    d[i] = Math.tanh(s * (1.5 + staerke));                                // leichte Sättigung = „Biss“
  }
  const q = c.createBufferSource(); q.buffer = b;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 600 + Math.random() * 400;
  const hell = c.createBiquadFilter(); hell.type = 'highshelf'; hell.frequency.value = 4000; hell.gain.value = 4 + staerke * 6;
  const g = c.createGain(); g.gain.value = 0.55 + staerke * 0.6;
  const pan = c.createStereoPanner(); pan.pan.value = Math.max(-1, Math.min(1, x01 * 2 - 1)) * 0.7;
  q.connect(hp).connect(hell).connect(g).connect(pan);
  pan.connect(master); pan.connect(hall);
  q.start(t);
}

/** Dumpfer Treffer auf dem Chat. */
export function treffer(staerke: number) {
  if (!ctx) return;
  const c = ctx, t = c.currentTime;
  const q = c.createBufferSource(); q.buffer = rauschen(c, 0.12);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 350 + staerke * 300;
  const g = c.createGain(); g.gain.setValueAtTime(0.5 * staerke + 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  q.connect(lp).connect(g).connect(master); q.start(t);
  const o = c.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.1);
  const og = c.createGain(); og.gain.setValueAtTime(0.35 * staerke + 0.1, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  o.connect(og).connect(master); o.start(t); o.stop(t + 0.13);
}
