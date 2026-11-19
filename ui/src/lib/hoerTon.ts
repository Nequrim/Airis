// Kurzer, leiser Ton, sobald AIRIS nach „Hey AIRIS“ zuhört: zwei weiche, aufsteigende Sinus-Töne (A5 → E6, ≈ 0,25 s).
// Erzeugt mit WebAudio – keine Datei nötig. Während der Ton läuft, ignoriert die Spracherkennung das Mikrofon
// (sonst hört sie sich selbst).

let ctx: AudioContext | null = null;
let an = true;
let stummBis = 0;

/** Ton an/aus (Einstellung „Ton beim Zuhören“, Standard an) */
export const setzeHoerTon = (wert: boolean) => { an = wert; };
export const hoerTonAn = () => an;
/** true, solange der Ton gerade klingt (+ Nachhall) */
export const tonKlingt = () => Date.now() < stummBis;

export function hoerTon() {
  if (!an) return;
  stummBis = Date.now() + 400;
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    const t = ctx.currentTime + 0.01;
    for (const [frequenz, ab, laut] of [[880, 0, 0.11], [1318.5, 0.085, 0.09]] as const) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = frequenz;
      g.gain.setValueAtTime(0, t + ab);
      g.gain.linearRampToValueAtTime(laut, t + ab + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0005, t + ab + 0.17);
      o.connect(g).connect(ctx.destination);
      o.start(t + ab);
      o.stop(t + ab + 0.2);
    }
  } catch { /* kein Audio (z. B. Tests) – egal */ }
}
