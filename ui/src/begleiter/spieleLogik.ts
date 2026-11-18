// Mini-Spiele mit der Desktop-Figur (Idee nach Capri): Tic-Tac-Toe, Vier gewinnt, Schere-Stein-Papier, Schach.
// Reine Logik – AIRIS spielt mit; die Spielstärke ist bewusst schlagbar (außer Tic-Tac-Toe: das spielt sie perfekt).
import { Chess, type Move } from 'chess.js';

// ---------- Tic-Tac-Toe ----------
export type Feld = 'X' | 'O' | null;
const LINIEN = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
export function tttGewinner(b: Feld[]): 'X' | 'O' | 'unentschieden' | null {
  for (const [a, c, d] of LINIEN) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
  return b.every(Boolean) ? 'unentschieden' : null;
}
/** Bester Zug für `ich` (Minimax, perfekt). */
export function tttZug(b: Feld[], ich: 'X' | 'O'): number {
  const du = ich === 'X' ? 'O' : 'X';
  const wert = (s: Feld[], amZug: 'X' | 'O', tiefe: number): number => {
    const g = tttGewinner(s);
    if (g === ich) return 10 - tiefe;
    if (g === du) return tiefe - 10;
    if (g) return 0;
    const werte = s.map((f, i) => (f ? null : i)).filter((i): i is number => i != null).map((i) => { const n = [...s]; n[i] = amZug; return wert(n, amZug === 'X' ? 'O' : 'X', tiefe + 1); });
    return amZug === ich ? Math.max(...werte) : Math.min(...werte);
  };
  let best = -1, bestWert = -Infinity;
  b.forEach((f, i) => { if (f) return; const n = [...b]; n[i] = ich; const w = wert(n, du, 1); if (w > bestWert) { bestWert = w; best = i; } });
  return best;
}

// ---------- Vier gewinnt (7 Spalten × 6 Zeilen, Zeile 0 = oben) ----------
export type Stein = 1 | 2 | 0;
export const VG_B = 7, VG_H = 6;
export const vgLeer = (): Stein[][] => Array.from({ length: VG_H }, () => Array(VG_B).fill(0));
export function vgWerfen(b: Stein[][], spalte: number, s: 1 | 2): Stein[][] | null {
  for (let z = VG_H - 1; z >= 0; z--) if (!b[z][spalte]) { const n = b.map((r) => [...r]); n[z][spalte] = s; return n; }
  return null;
}
export function vgGewinner(b: Stein[][]): 1 | 2 | 'unentschieden' | null {
  const r = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let z = 0; z < VG_H; z++) for (let x = 0; x < VG_B; x++) {
    const s = b[z][x]; if (!s) continue;
    for (const [dz, dx] of r) {
      let k = 1;
      while (k < 4 && b[z + dz * k]?.[x + dx * k] === s) k++;
      if (k === 4) return s;
    }
  }
  return b[0].every(Boolean) ? 'unentschieden' : null;
}
function vgBewertung(b: Stein[][], ich: 1 | 2): number {
  const du = ich === 1 ? 2 : 1;
  let w = 0;
  for (let z = 0; z < VG_H; z++) if (b[z][3] === ich) w += 3;   // Mitte ist wertvoll
  const fenster = (f: Stein[]) => {
    const a = f.filter((x) => x === ich).length, g = f.filter((x) => x === du).length, l = f.filter((x) => !x).length;
    if (a === 4) return 1000; if (a === 3 && l === 1) return 6; if (a === 2 && l === 2) return 2;
    if (g === 3 && l === 1) return -8; return 0;
  };
  for (let z = 0; z < VG_H; z++) for (let x = 0; x < VG_B; x++) for (const [dz, dx] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const f: Stein[] = [];
    for (let k = 0; k < 4; k++) { const v = b[z + dz * k]?.[x + dx * k]; if (v === undefined) break; f.push(v); }
    if (f.length === 4) w += fenster(f);
  }
  return w;
}
/** Zug für `ich` (Alpha-Beta, Tiefe 5) – gewinnt sofort, wenn es geht, und blockt Dreier. */
export function vgZug(b: Stein[][], ich: 1 | 2, tiefe = 5): number {
  const du = ich === 1 ? 2 : 1;
  const reihenfolge = [3, 2, 4, 1, 5, 0, 6];
  const ab = (s: Stein[][], t: number, a: number, be: number, max: boolean): number => {
    const g = vgGewinner(s);
    if (g === ich) return 100000 + t; if (g === du) return -100000 - t; if (g || t === 0) return g ? 0 : vgBewertung(s, ich);
    let w = max ? -Infinity : Infinity;
    for (const x of reihenfolge) {
      const n = vgWerfen(s, x, max ? ich : du); if (!n) continue;
      const v = ab(n, t - 1, a, be, !max);
      if (max) { w = Math.max(w, v); a = Math.max(a, v); } else { w = Math.min(w, v); be = Math.min(be, v); }
      if (a >= be) break;
    }
    return w;
  };
  let best = reihenfolge.find((x) => vgWerfen(b, x, ich)) ?? 3, bestW = -Infinity;
  for (const x of reihenfolge) { const n = vgWerfen(b, x, ich); if (!n) continue; const v = ab(n, tiefe - 1, -Infinity, Infinity, false); if (v > bestW) { bestW = v; best = x; } }
  return best;
}

// ---------- Schere, Stein, Papier ----------
export type Hand = 'schere' | 'stein' | 'papier';
export const SCHLAEGT: Record<Hand, Hand> = { schere: 'papier', stein: 'schere', papier: 'stein' };
export function sspErgebnis(du: Hand, ich: Hand): 'du' | 'ich' | 'unentschieden' {
  return du === ich ? 'unentschieden' : SCHLAEGT[du] === ich ? 'du' : 'ich';
}
/** AIRIS rät, was du am häufigsten nimmst, und kontert – mit etwas Zufall, damit sie schlagbar bleibt. */
export function sspZug(verlauf: Hand[], zufall = Math.random): Hand {
  const alle: Hand[] = ['schere', 'stein', 'papier'];
  if (verlauf.length < 3 || zufall() < 0.35) return alle[Math.floor(zufall() * 3)];
  const n = alle.map((h) => verlauf.slice(-8).filter((x) => x === h).length);
  const lieblings = alle[n.indexOf(Math.max(...n))];
  return alle.find((h) => SCHLAEGT[h] === lieblings)!;
}

// ---------- Schach (Regeln: chess.js) ----------
const WERT: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
// einfache Stellungsboni: Bauern nach vorn, Figuren in die Mitte
const MITTE = (r: number, f: number) => 14 - (Math.abs(3.5 - r) + Math.abs(3.5 - f)) * 4;
function schachBewertung(c: Chess): number {
  let w = 0;
  c.board().forEach((reihe, r) => reihe.forEach((q, f) => {
    if (!q) return;
    const vor = q.type === 'p' ? (q.color === 'w' ? 6 - r : r - 1) * 8 : 0;
    const v = WERT[q.type] + vor + (q.type === 'n' || q.type === 'b' ? MITTE(r, f) : 0);
    w += q.color === 'w' ? v : -v;
  }));
  return w;
}
/** Zug für die Seite am Zug (Alpha-Beta, Tiefe 2 + Schlagzüge zuerst). Liefert den SAN-Zug oder null. */
export function schachZug(fen: string, tiefe = 2): string | null {
  const c = new Chess(fen);
  const weiss = c.turn() === 'w';
  const sortiert = (zuege: Move[]) => [...zuege].sort((a, b) => (b.captured ? WERT[b.captured] : 0) - (a.captured ? WERT[a.captured] : 0));
  const ab = (t: number, a: number, b: number): number => {
    if (c.isCheckmate()) return c.turn() === 'w' ? -100000 - t : 100000 + t;
    if (c.isDraw() || c.isStalemate()) return 0;
    if (t === 0) return schachBewertung(c);
    const max = c.turn() === 'w';
    let w = max ? -Infinity : Infinity;
    for (const z of sortiert(c.moves({ verbose: true }))) {
      c.move(z); const v = ab(t - 1, a, b); c.undo();
      if (max) { w = Math.max(w, v); a = Math.max(a, v); } else { w = Math.min(w, v); b = Math.min(b, v); }
      if (a >= b) break;
    }
    return w;
  };
  let best: Move | null = null, bestW = weiss ? -Infinity : Infinity;
  for (const z of sortiert(c.moves({ verbose: true }))) {
    c.move(z); const v = ab(tiefe - 1, -Infinity, Infinity) + Math.random() * 6; c.undo();   // etwas Zufall: nicht jede Partie gleich
    if (weiss ? v > bestW : v < bestW) { bestW = v; best = z; }
  }
  return best?.san ?? null;
}

/** Sprüche der Figur zu Spielereignissen. */
export const SPRUECHE = {
  start: ['Na dann – zeig, was du kannst!', 'Ich warne dich, ich bin gut.', 'Los geht’s!'],
  zug: ['Hmm …', 'Mal sehen …', 'Und jetzt ich.', 'Interessant.', 'Pass auf!'],
  gewonnen: ['Gewonnen! 🐺', 'Ha, das war meins!', 'Noch eine Runde? Ich bin warm.'],
  verloren: ['Oh nein … du warst besser.', 'Glückwunsch – Revanche?', 'Das zählt nicht, ich hab geblinzelt.'],
  unentschieden: ['Unentschieden – fair.', 'Gleichstand!'],
  schach: ['Schach!', 'Vorsicht, dein König!'],
};
export const spruch = (art: keyof typeof SPRUECHE, zufall = Math.random) => SPRUECHE[art][Math.floor(zufall() * SPRUECHE[art].length)];
