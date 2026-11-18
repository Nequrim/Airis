import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { schachZug, sspErgebnis, sspZug, tttGewinner, tttZug, vgGewinner, vgLeer, vgWerfen, vgZug, type Feld, type Stein } from '../begleiter/spieleLogik';
import { appName } from '../../../agent-host/src/medienLogik';

describe('Tic-Tac-Toe', () => {
  it('gewinnt sofort, wenn es geht, sonst blockt sie', () => {
    const b: Feld[] = ['O', 'O', null, 'X', 'X', null, null, null, null];
    expect(tttZug(b, 'O')).toBe(2);                       // eigener Sieg vor Blocken
    const c: Feld[] = ['X', 'X', null, null, 'O', null, null, null, null];
    expect(tttZug(c, 'O')).toBe(2);                       // blockt
  });
  it('perfekt gegen sich selbst: immer unentschieden', () => {
    const b: Feld[] = Array(9).fill(null);
    let am: 'X' | 'O' = 'X';
    while (!tttGewinner(b)) { b[tttZug(b, am)] = am; am = am === 'X' ? 'O' : 'X'; }
    expect(tttGewinner(b)).toBe('unentschieden');
  });
});

describe('Vier gewinnt', () => {
  it('Steine fallen nach unten, volle Spalte → null', () => {
    let b = vgLeer();
    for (let i = 0; i < 6; i++) b = vgWerfen(b, 0, 1)!;
    expect(b[0][0]).toBe(1);
    expect(vgWerfen(b, 0, 2)).toBeNull();
  });
  it('erkennt vier in einer Reihe (waagrecht und diagonal)', () => {
    let b = vgLeer();
    for (const x of [0, 1, 2, 3]) b = vgWerfen(b, x, 1)!;
    expect(vgGewinner(b)).toBe(1);
    const d: Stein[][] = vgLeer();
    d[5][0] = 2; d[4][1] = 2; d[3][2] = 2; d[2][3] = 2;
    expect(vgGewinner(d)).toBe(2);
  });
  it('gewinnt, wenn sie kann, und blockt drei Steine', () => {
    let b = vgLeer();
    for (const x of [0, 1, 2]) b = vgWerfen(b, x, 2)!;
    expect(vgZug(b, 2)).toBe(3);
    let c = vgLeer();
    for (const x of [0, 1, 2]) c = vgWerfen(c, x, 1)!;                  // nur rechts offen
    expect(vgZug(c, 2)).toBe(3);
  });
});

describe('Schere, Stein, Papier', () => {
  it('Regeln', () => {
    expect(sspErgebnis('stein', 'schere')).toBe('du');
    expect(sspErgebnis('stein', 'papier')).toBe('ich');
    expect(sspErgebnis('papier', 'papier')).toBe('unentschieden');
  });
  it('kontert deine Lieblingshand', () => {
    expect(sspZug(['stein', 'stein', 'stein', 'stein'], () => 0.9)).toBe('papier');
  });
});

describe('Schach', () => {
  it('liefert einen gültigen Zug und nimmt eine freie Dame', () => {
    const fen = 'rnb1kbnr/pppp1ppp/8/4p3/3P3q/8/PPP1PPPP/RNBQKBNR w KQkq - 0 1';   // Weiß kann die schwarze Dame nicht nehmen
    const z = schachZug(fen)!;
    expect(new Chess(fen).moves()).toContain(z);
    const frei = '4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1';                             // Dame gegen Dame auf offener Linie
    expect(schachZug(frei)).toBe('Qxd5');
  });
  it('setzt matt, wenn es in einem Zug geht', () => {
    expect(schachZug('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1')).toBe('Ra8#');
  });
});

describe('Mini-Player', () => {
  it('kurze App-Namen', () => {
    expect(appName('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify')).toBe('Spotify');
    expect(appName('Chrome')).toBe('Chrome');
    expect(appName('msedge.exe')).toBe('Edge');
  });
});
