// Mini-Spiele neben der Desktop-Figur (Idee nach Capri): AIRIS spielt mit und kommentiert in der Sprechblase.
import { useEffect, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type { Stimmung } from './begleiterLogik';
import { schachZug, spruch, sspErgebnis, sspZug, tttGewinner, tttZug, vgGewinner, vgLeer, vgWerfen, vgZug, VG_B, type Feld, type Hand, type Stein } from './spieleLogik';

type Kommentar = (text: string, stimmung?: Stimmung) => void;
type Spiel = 'ttt' | 'vg' | 'ssp' | 'schach';
const NAMEN: Record<Spiel, string> = { ttt: 'Tic-Tac-Toe', vg: 'Vier gewinnt', ssp: 'Schere-Stein-Papier', schach: 'Schach' };
const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Spiele({ kommentar, schliessen }: { kommentar: Kommentar; schliessen: () => void }) {
  const [spiel, setSpiel] = useState<Spiel>('ttt');
  const [stand, setStand] = useState({ du: 0, ich: 0 });
  const ende = (wer: 'du' | 'ich' | 'unentschieden') => {
    setStand((s) => ({ du: s.du + (wer === 'du' ? 1 : 0), ich: s.ich + (wer === 'ich' ? 1 : 0) }));
    if (wer === 'ich') kommentar(spruch('gewonnen'), 'freut');
    else if (wer === 'du') kommentar(spruch('verloren'), 'glitch');
    else kommentar(spruch('unentschieden'), 'winkt');
  };
  useEffect(() => { kommentar(spruch('start'), 'freut'); }, [spiel]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="spiele rounded-xl p-2.5 text-[13px]" style={{ background: 'var(--color-panel)', border: '1.5px solid var(--color-accent)', color: 'var(--color-fg)', width: 400 }}>
      <div className="flex items-center gap-1 mb-2 flex-wrap">
        {(Object.keys(NAMEN) as Spiel[]).map((s) => (
          <button key={s} className={`chip !text-[11px] !py-0.5 ${spiel === s ? '!text-accent !border-accent' : ''}`} onClick={() => setSpiel(s)}>{NAMEN[s]}</button>
        ))}
        <span className="ml-auto klein">Du {stand.du} : {stand.ich} AIRIS</span>
        <button className="chip !text-[11px] !py-0.5" title="Spiele schließen" onClick={schliessen}>✕</button>
      </div>
      {spiel === 'ttt' && <TicTacToe ende={ende} kommentar={kommentar} />}
      {spiel === 'vg' && <VierGewinnt ende={ende} kommentar={kommentar} />}
      {spiel === 'ssp' && <SchereSteinPapier ende={ende} kommentar={kommentar} />}
      {spiel === 'schach' && <Schach ende={ende} kommentar={kommentar} />}
    </div>
  );
}

type Props = { ende: (wer: 'du' | 'ich' | 'unentschieden') => void; kommentar: Kommentar };
const knopf = 'flex items-center justify-center rounded-md font-bold transition-colors';

function TicTacToe({ ende, kommentar }: Props) {
  const [b, setB] = useState<Feld[]>(Array(9).fill(null));
  const [aus, setAus] = useState(false);
  const zug = async (i: number) => {
    if (b[i] || aus) return;
    let n = [...b]; n[i] = 'X'; setB(n);
    let g = tttGewinner(n);
    if (!g) { kommentar(spruch('zug'), 'denkt'); await warte(450); n = [...n]; n[tttZug(n, 'O')] = 'O'; setB(n); g = tttGewinner(n); }
    if (g) { setAus(true); ende(g === 'X' ? 'du' : g === 'O' ? 'ich' : 'unentschieden'); }
  };
  return (
    <div>
      <div className="grid grid-cols-3 gap-1 w-[180px] mx-auto">
        {b.map((f, i) => <button key={i} onClick={() => void zug(i)} className={`${knopf} h-[58px] text-2xl`} style={{ background: 'var(--color-bg)', color: f === 'O' ? 'var(--color-accent)' : 'var(--color-fg)' }}>{f ?? ''}</button>)}
      </div>
      {aus && <div className="text-center mt-2"><button className="btn" onClick={() => { setB(Array(9).fill(null)); setAus(false); }}>Neue Runde</button></div>}
    </div>
  );
}

function VierGewinnt({ ende, kommentar }: Props) {
  const [b, setB] = useState<Stein[][]>(vgLeer());
  const [aus, setAus] = useState(false);
  const [denkt, setDenkt] = useState(false);
  const zug = async (x: number) => {
    if (aus || denkt) return;
    let n = vgWerfen(b, x, 1); if (!n) return;
    setB(n);
    let g = vgGewinner(n);
    if (!g) {
      setDenkt(true); kommentar(spruch('zug'), 'denkt');
      await warte(350);
      const n2 = vgWerfen(n, vgZug(n, 2), 2); if (n2) { n = n2; setB(n); }
      g = vgGewinner(n); setDenkt(false);
    }
    if (g) { setAus(true); ende(g === 1 ? 'du' : g === 2 ? 'ich' : 'unentschieden'); }
  };
  return (
    <div>
      <div className="grid gap-[3px] p-1.5 rounded-lg mx-auto w-fit" style={{ gridTemplateColumns: `repeat(${VG_B}, 32px)`, background: 'var(--color-bg)' }}>
        {b.flatMap((reihe, z) => reihe.map((s, x) => (
          <button key={`${z}-${x}`} onClick={() => void zug(x)} className="w-8 h-8 rounded-full" title={`Spalte ${x + 1}`}
            style={{ background: s === 1 ? 'var(--color-fg)' : s === 2 ? 'var(--color-accent)' : 'var(--color-panel)' }} />
        )))}
      </div>
      <div className="text-center mt-1.5 klein">Du: weiß · AIRIS: Akzentfarbe {aus && <button className="btn ml-2" onClick={() => { setB(vgLeer()); setAus(false); }}>Neue Runde</button>}</div>
    </div>
  );
}

function SchereSteinPapier({ ende, kommentar }: Props) {
  const [verlauf, setVerlauf] = useState<Hand[]>([]);
  const [letzte, setLetzte] = useState<{ du: Hand; ich: Hand } | null>(null);
  const SYMBOL: Record<Hand, string> = { schere: '✌️', stein: '✊', papier: '✋' };
  const spiele = (du: Hand) => {
    const ich = sspZug(verlauf);
    setVerlauf((v) => [...v, du]); setLetzte({ du, ich });
    const e = sspErgebnis(du, ich);
    kommentar(`${SYMBOL[ich]} – ${e === 'ich' ? 'Ich gewinne!' : e === 'du' ? 'Du gewinnst.' : 'Gleich!'}`, e === 'ich' ? 'freut' : e === 'du' ? 'glitch' : 'winkt');
    if (e !== 'unentschieden') ende(e);
  };
  return (
    <div className="text-center">
      <div className="flex justify-center gap-2">{(Object.keys(SYMBOL) as Hand[]).map((h) => <button key={h} className={`${knopf} w-16 h-16 text-3xl`} style={{ background: 'var(--color-bg)' }} onClick={() => spiele(h)} title={h}>{SYMBOL[h]}</button>)}</div>
      {letzte && <div className="mt-2">Du {SYMBOL[letzte.du]} gegen {SYMBOL[letzte.ich]} AIRIS</div>}
    </div>
  );
}

const FIGUREN: Record<string, string> = { wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙', bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟' };
function Schach({ ende, kommentar }: Props) {
  const [c] = useState(() => new Chess());
  const [fen, setFen] = useState(c.fen());
  const [wahl, setWahl] = useState<Square | null>(null);
  const [aus, setAus] = useState(false);
  const ziele = wahl ? new Set(c.moves({ square: wahl, verbose: true }).map((m) => m.to)) : new Set<string>();
  const pruefeEnde = () => {
    if (c.isCheckmate()) { setAus(true); ende(c.turn() === 'w' ? 'ich' : 'du'); return true; }
    if (c.isDraw() || c.isStalemate()) { setAus(true); ende('unentschieden'); return true; }
    return false;
  };
  const klick = async (sq: Square) => {
    if (aus || c.turn() !== 'w') return;
    const q = c.get(sq);
    if (wahl && ziele.has(sq)) {
      c.move({ from: wahl, to: sq, promotion: 'q' }); setWahl(null); setFen(c.fen());
      if (pruefeEnde()) return;
      kommentar(spruch('zug'), 'denkt');
      await warte(300);
      const z = schachZug(c.fen());
      if (z) { c.move(z); setFen(c.fen()); if (c.inCheck()) kommentar(spruch('schach'), 'freut'); }
      pruefeEnde();
    } else setWahl(q && q.color === 'w' ? sq : null);
  };
  void fen;
  return (
    <div>
      <div className="grid mx-auto w-fit rounded-md overflow-hidden" style={{ gridTemplateColumns: 'repeat(8, 34px)' }}>
        {c.board().flatMap((reihe, r) => reihe.map((q, f) => {
          const sq = `${'abcdefgh'[f]}${8 - r}` as Square;
          const hell = (r + f) % 2 === 0;
          return (
            <button key={sq} onClick={() => void klick(sq)} className="w-[34px] h-[34px] text-[24px] leading-none flex items-center justify-center"
              style={{ background: wahl === sq ? 'var(--color-accent)' : ziele.has(sq) ? 'color-mix(in oklab, var(--color-accent) 45%, var(--color-bg))' : hell ? 'color-mix(in oklab, var(--color-fg) 22%, var(--color-panel))' : 'var(--color-bg)', color: q?.color === 'w' ? '#fff' : '#111', textShadow: q?.color === 'w' ? '0 0 2px #000' : '0 0 2px #fff' }}>
              {q ? FIGUREN[q.color + q.type] : ''}
            </button>
          );
        }))}
      </div>
      <div className="text-center mt-1.5 klein">Du spielst Weiß. {aus && <button className="btn ml-2" onClick={() => { c.reset(); setFen(c.fen()); setAus(false); }}>Neue Partie</button>}</div>
    </div>
  );
}
