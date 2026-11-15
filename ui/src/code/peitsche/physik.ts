// Peitschen-Physik: starrer Griff an der Maus + Seil aus Gliedern (Verlet-Integration, feste 120-Hz-Schritte).
// Ein Knall entsteht wie in echt: Die Welle läuft zum dünnen, leichten Ende, die Spitze wird extrem schnell –
// erreicht ihre Geschwindigkeit ein Maximum oberhalb der Schwelle, „knallt“ es.

export interface Punkt { x: number; y: number; px: number; py: number; invMasse: number }
export interface Knall { x: number; y: number; staerke: number; zeit: number; spur: { x: number; y: number }[] }

export const DT = 1 / 120;
const GLIEDER = 28;
const GRIFF = 70;
const SCHWERKRAFT = 1400;          // px/s²
const ITERATIONEN = 8;
export const KNALL_SCHWELLE = 2400; // px/s an der Spitze
const ABKLINGEN = 0.2;             // s zwischen zwei Knallen
export const HAND_SCHWUNG = 900;   // px/s – so schnell muss die Hand in den letzten ~0,3 s gewesen sein

export class Peitsche {
  punkte: Punkt[] = [];
  laengen: number[] = [];
  hand = { x: 0, y: 0 };
  private handAlt = { x: 0, y: 0 };
  private winkel = -Math.PI / 4;      // Griffrichtung (nach rechts oben)
  private tempoSpitze: number[] = [0, 0, 0];
  private letzterKnall = -1;
  zeit = 0;
  breite = 1000;
  hoehe = 800;

  constructor(x: number, y: number) { this.setze(x, y); }

  /** Seil hängend an der Position neu aufbauen. */
  setze(x: number, y: number) {
    this.hand = { x, y }; this.handAlt = { x, y };
    this.punkte = []; this.laengen = [];
    const gx = x + Math.cos(this.winkel) * GRIFF, gy = y + Math.sin(this.winkel) * GRIFF;
    this.punkte.push({ x, y, px: x, py: y, invMasse: 0 }, { x: gx, y: gy, px: gx, py: gy, invMasse: 0 });
    for (let i = 0; i < GLIEDER; i++) {
      const t = i / (GLIEDER - 1);
      const l = 15 - 6 * t;                       // Glieder werden zur Spitze hin kürzer …
      const py = gy + this.laengen.reduce((a, b) => a + b, 0) + l;
      this.laengen.push(l);
      this.punkte.push({ x: gx, y: py, px: gx, py, invMasse: 1 + 7 * t * t }); // … und leichter
    }
    // Still einschwingen lassen (ohne Knall), damit das Seil nicht beim Start durchpeitscht
    this.ruhig = true;
    for (let i = 0; i < 360; i++) this.schritt();
    for (const q of this.punkte) { q.px = q.x; q.py = q.y; }
    this.tempoSpitze = [0, 0, 0];
    this.handTempo = [];
    this.ruhig = false;
  }

  private ruhig = false;
  /** Handgeschwindigkeiten der letzten ~0,3 s (für die Knall-Bedingung). */
  private handTempo: number[] = [];

  get spitze() { return this.punkte[this.punkte.length - 1]; }
  /** Geschwindigkeit der Spitze in px/s (letzter Schritt). */
  get spitzenTempo() { return this.tempoSpitze[2]; }

  /** Ein fester Physik-Schritt. Gibt einen Knall zurück, falls einer entstanden ist. */
  schritt(): Knall | null {
    this.zeit += DT;
    const p = this.punkte;
    // Eine echte Hand springt nicht: höchstens MAX_HAND px pro Schritt (sonst reißt das Seil auseinander)
    const MAX_HAND = 80;
    const sx = this.hand.x - this.handAlt.x, sy = this.hand.y - this.handAlt.y, sd = Math.hypot(sx, sy);
    if (sd > MAX_HAND) this.hand = { x: this.handAlt.x + sx / sd * MAX_HAND, y: this.handAlt.y + sy / sd * MAX_HAND };
    const hvx = (this.hand.x - this.handAlt.x) / DT, hvy = (this.hand.y - this.handAlt.y) / DT;
    this.handAlt = { ...this.hand };
    this.handTempo = [...this.handTempo.slice(-35), Math.hypot(hvx, hvy)];

    // Griff: Handgelenk dreht den Griff in Bewegungsrichtung (gedämpft), Ruhelage leicht schräg nach oben
    const tempoHand = Math.hypot(hvx, hvy);
    if (tempoHand > 60) {
      const ziel = Math.atan2(hvy, hvx);
      let d = ziel - this.winkel;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      this.winkel += d * Math.min(1, tempoHand / 4000) * 0.35;
    }
    p[0].px = p[0].x; p[0].py = p[0].y; p[0].x = this.hand.x; p[0].y = this.hand.y;
    p[1].px = p[1].x; p[1].py = p[1].y;
    p[1].x = this.hand.x + Math.cos(this.winkel) * GRIFF; p[1].y = this.hand.y + Math.sin(this.winkel) * GRIFF;

    // Verlet für das Seil, Luftwiderstand wächst mit dem Tempo (sonst schaukelt es ewig)
    for (let i = 2; i < p.length; i++) {
      const q = p[i];
      let vx = q.x - q.px, vy = q.y - q.py;
      const v = Math.hypot(vx, vy) / DT;
      // langsam: kräftig gedämpft (kein Zittern in Ruhe), schnell: wenig Dämpfung (Peitschenwelle läuft durch)
      const daempfung = (v < 400 ? 0.975 + 0.02 * (v / 400) : 0.995) - Math.min(0.04, v / 200000);
      vx *= daempfung; vy *= daempfung;
      q.px = q.x; q.py = q.y;
      q.x += vx; q.y += vy + SCHWERKRAFT * DT * DT;
    }

    // Abstände einhalten + leichte Biegesteifigkeit nahe am Griff + weiche Ränder
    for (let k = 0; k < ITERATIONEN; k++) {
      for (let i = 1; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1], soll = this.laengen[i - 1];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6;
        const w = a.invMasse + b.invMasse;
        if (!w) continue;
        const f = (d - soll) / d / w;
        a.x += dx * f * a.invMasse; a.y += dy * f * a.invMasse;
        b.x -= dx * f * b.invMasse; b.y -= dy * f * b.invMasse;
      }
      for (let i = 2; i < Math.min(8, p.length); i++) {
        const s = 0.18 * (1 - (i - 2) / 6);
        const zx = 2 * p[i - 1].x - p[i - 2].x, zy = 2 * p[i - 1].y - p[i - 2].y;   // gerade Verlängerung
        p[i].x += (zx - p[i].x) * s * 0.5; p[i].y += (zy - p[i].y) * s * 0.5;
      }
      for (let i = 2; i < p.length; i++) {
        const q = p[i], r = 8;
        if (q.x < -r) q.x = -r; if (q.x > this.breite + r) q.x = this.breite + r;
        if (q.y < -r) q.y = -r; if (q.y > this.hoehe + r) q.y = this.hoehe + r;
      }
    }

    // Harte Längengrenze vom Griff zur Spitze („follow the leader“): kein Glied länger als 115 %
    for (let i = 2; i < p.length; i++) {
      const a = p[i - 1], b = p[i], max = this.laengen[i - 2] * 1.15;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > max) { b.x = a.x + dx / d * max; b.y = a.y + dy / d * max; }
    }

    // NaN-Schutz (z. B. bei extremen Sprüngen der Maus): Seil neu aufbauen
    if (!p.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))) { this.setze(this.hand.x, this.hand.y); return null; }

    // Knall-Erkennung: lokales Maximum der Spitzengeschwindigkeit oberhalb der Schwelle
    const s = this.spitze;
    const tempo = Math.hypot(s.x - s.px, s.y - s.py) / DT;
    this.tempoSpitze = [this.tempoSpitze[1], this.tempoSpitze[2], tempo];
    const [a, b, c] = this.tempoSpitze;
    // Echte Peitschen knallen nur, wenn die Hand kurz vorher kräftig geschwungen hat
    const handSchwung = Math.max(0, ...this.handTempo);
    if (!this.ruhig && handSchwung > HAND_SCHWUNG && b > KNALL_SCHWELLE && b >= a && b > c && this.zeit - this.letzterKnall > ABKLINGEN) {
      this.letzterKnall = this.zeit;
      return {
        x: s.px, y: s.py, zeit: this.zeit,
        staerke: Math.min(1, (b - KNALL_SCHWELLE) / (KNALL_SCHWELLE * 2.5) + 0.25),
        spur: p.slice(-10).map((q) => ({ x: q.x, y: q.y })),
      };
    }
    return null;
  }
}
