// Chat mit AIRIS-KID: Modi, Feedback, PC-Aktionen mit Bestätigung, Kamera-Befehle.
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { kidApi, type Aktion, type Nachricht, type Zustand } from './api';
import type { AvatarSteuerung } from './Avatar';
import type { KameraSteuerung } from './KidKamera';
import { useUi } from '../lib/ui';

const SCHNELL = [
  { cmd: '/hilfe', text: '❔ Befehle' },
  { cmd: '/lerne ', text: '👩‍🏫 Lerne Thema' },
  { cmd: '/teste', text: '📝 Teste dich' },
  { cmd: '/gespraech', text: '💬 Gespräche üben' },
  { cmd: '/schlafen', text: '😴 Schlafen' },
  { cmd: '/kamera an', text: '📷 Schau mich an' },
  { cmd: '/was siehst du', text: '👀 Was siehst du?' },
  { cmd: '/spiel ssp', text: '✊ Schnick-Schnack-Schnuck' },
];
const MODI = [
  { id: 'pur', text: '👶 Pur', info: 'Nur das eigene Gehirn – fragt nach, wenn es etwas nicht weiß' },
  { id: 'helfer', text: '🤝 + Helfer', info: 'Eigenes Gehirn zuerst, Helfer-Agent füllt Lücken und AIRIS-KID lernt sofort' },
  { id: 'voll', text: '✨ Volle KI', info: 'Sprachmodell antwortet immer, mit AIRIS-KIDs Gedächtnis' },
];

/** Befehle, die die Kamera im Browser brauchen, werden hier abgefangen. */
function kameraBefehl(t: string): { art: string; arg?: string } | null {
  const s = t.trim().replace(/[!?.]+$/, '');
  let m: RegExpMatchArray | null;
  if (/^\/kamera an$|^schau mich an$|^kamera an$/i.test(s)) return { art: 'an' };
  if (/^\/kamera aus$|^kamera aus$/i.test(s)) return { art: 'aus' };
  if (/^\/was siehst du$|^was siehst du$|^schau mal$|^was halte ich (?:da )?in der hand$/i.test(s)) return { art: 'sehen', arg: t };
  if (/^\/was ist das$|^was ist das$/i.test(s)) return { art: 'wasistdas' };
  if ((m = s.match(/^(?:\/das ist|(?:schau,?\s*)?das ist)\s+(?:mein(?:e|en)?\s+|dein(?:e)?\s+|ein(?:e)?\s+)?(.{2,40})$/i)) && !/^(richtig|falsch|gut|toll|super|lustig)$/i.test(m[1])) return { art: 'dasist', arg: m[1] };
  if ((m = s.match(/^(?:\/lerne aktion|schau mal,? das ist)\s+(.{2,40})$/i))) return { art: 'aktion', arg: m[1] };
  if ((m = s.match(/^\/spiel\s*(ssp|zeig|nachmachen)?$/i))) return { art: 'spiel', arg: (m[1] || 'ssp').toLowerCase() };
  return null;
}

function AktionKarte({ a }: { a: Aktion }) {
  const [ergebnis, setErgebnis] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const params = Object.entries(a.params || {}).map(([k, v]) => `${k}: ${String(v)}`).join('\n') || '(keine Angaben)';
  return (
    <div className="my-2 border border-warn/60 rounded-xl bg-panel p-3 max-w-[85%]">
      <div className="text-sm font-semibold">⚠️ {a.von} möchte: {a.titel}</div>
      <pre className="text-xs font-mono whitespace-pre-wrap text-muted my-2">{params}</pre>
      {ergebnis ? <div className="text-sm">{ergebnis}</div> : (
        <div className="flex items-center gap-2">
          <button className="btn-primary" disabled={laeuft} onClick={async () => {
            setLaeuft(true);
            try { const r = await kidApi<{ text: string }>('/api/aktion/erlauben', { id: a.id }); setErgebnis(`✅ ${r.text}`); }
            catch (e) { setErgebnis(`⚠️ ${(e as Error).message}`); }
          }}>✅ Erlauben</button>
          <button className="btn-gefahr" disabled={laeuft} onClick={async () => { await kidApi('/api/aktion/ablehnen', { id: a.id }).catch(() => {}); setErgebnis('❌ abgelehnt'); }}>❌ Ablehnen</button>
          <span className="klein">verfällt nach 10 Minuten</span>
        </div>
      )}
    </div>
  );
}

function Blase({ n, onFeedback }: { n: Nachricht; onFeedback: (gut: boolean, n: Nachricht) => Promise<void> }) {
  const [gegeben, setGegeben] = useState(false);
  if (n.art === 'aktion' && n.aktion) return <AktionKarte a={n.aktion} />;
  if (n.von === 'du') return <div className="my-2 flex"><div className="ml-auto max-w-[80%] bg-user rounded-2xl rounded-br-md px-3.5 py-2 whitespace-pre-wrap">{n.text}</div></div>;
  if (n.von === 'ereignis') return <div className="my-1.5 text-center"><span className="inline-block text-xs px-3 py-1 rounded-full bg-panel/70 border border-line text-muted whitespace-pre-wrap">{n.text}</span></div>;
  const feedbackBar = ['gehirn', 'helfer', 'llm', 'unsicher', 'sehen'].includes(n.art ?? '') && n.frage;
  const farbe = n.art === 'unsicher' ? 'border-warn/40' : n.art === 'gelernt' ? 'border-gold/50' : n.art === 'helfer' || n.art === 'llm' ? 'border-accent/30' : 'border-line';
  return (
    <div className="my-2 flex">
      <div className={`max-w-[85%] bg-ki border ${farbe} rounded-2xl rounded-bl-md px-3.5 py-2`}>
        <div className={`whitespace-pre-wrap ${n.art === 'hilfe' ? 'font-mono text-xs' : ''} ${n.art === 'denkt' ? 'italic text-muted' : ''}`}>{n.text}</div>
        {n.hinweis && <div className="text-xs text-warn mt-1">{n.hinweis}</div>}
        {(n.quelle || feedbackBar) && (
          <div className="flex items-center gap-2 mt-1.5 text-[11px] text-muted">
            <span>{n.quelle}</span>
            {feedbackBar && !gegeben && (
              <span className="ml-auto flex gap-1">
                <button title="Richtig – merk dir das" className="hover:scale-110" onClick={() => { setGegeben(true); void onFeedback(true, n); }}>👍</button>
                <button title="Falsch – ich sage dir die richtige Antwort" className="hover:scale-110" onClick={() => { setGegeben(true); void onFeedback(false, n); }}>👎</button>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function KidChat({ z, verlauf, fuegeHinzu, avatar, aktualisieren, kamera }: {
  z: Zustand | null; verlauf: Nachricht[]; fuegeHinzu: (n: Nachricht[], vorlesen?: boolean) => void;
  avatar: AvatarSteuerung; aktualisieren: () => Promise<void>; kamera: MutableRefObject<KameraSteuerung | null>;
}) {
  const [text, setText] = useState('');
  const [warten, setWarten] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const eingabe = useRef<HTMLTextAreaElement>(null);
  const { toast } = useUi();
  const modus = z?.einstellungen.modus ?? 'helfer';

  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }, [verlauf.length, warten]);

  async function senden(roh?: string) {
    // Schnellbefehle mit Leerzeichen am Ende (z. B. „/lerne “) nur ins Eingabefeld übernehmen
    if (roh?.endsWith(' ')) { setText(roh); eingabe.current?.focus(); return; }
    const t = (roh ?? text).trim();
    if (!t || warten) return;
    setText('');
    fuegeHinzu([{ von: 'du', text: t }], false);

    const kb = kameraBefehl(t);
    if (kb) {
      const k = kamera.current;
      if (!k) { fuegeHinzu([{ von: 'ki', art: 'befehl', text: 'Meine Augen sind noch nicht bereit 🙈 (Avatar-Bühne rechts einblenden).' }]); return; }
      setWarten(true);
      try { fuegeHinzu(await k.befehl(kb.art, kb.arg)); }
      catch (e) { fuegeHinzu([{ von: 'ki', art: 'unsicher', emotion: 'schuechtern', text: `⚠️ ${(e as Error).message}` }]); }
      setWarten(false);
      return;
    }

    setWarten(true);
    avatar.zeige('nachdenken', 60_000);
    try {
      const r = await kidApi<{ antworten: Nachricht[] }>('/api/chat', { text: t });
      fuegeHinzu((r.antworten || []).map((n) => ({ ...n, frage: t })));
    } catch (e) {
      fuegeHinzu([{ von: 'ki', art: 'unsicher', emotion: 'schuechtern', text: `⚠️ ${(e as Error).message}` }]);
    }
    setWarten(false);
    void aktualisieren();
  }

  async function feedback(gut: boolean, n: Nachricht) {
    try {
      const antwort = n.art === 'unsicher' ? (n.text ?? '').replace(/ …\? 🤔$/, '') : n.text;
      const r = await kidApi<{ antworten: Nachricht[] }>('/api/feedback', { gut, frage: n.frage, antwort });
      fuegeHinzu(r.antworten || []);
      if (!gut) eingabe.current?.focus();
    } catch (e) { toast((e as Error).message, true); }
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      <header className="h-12 shrink-0 border-b border-line flex items-center px-4 gap-3">
        <h1 className="font-semibold">Chat</h1>
        <div className="ml-auto flex bg-panel rounded-lg p-0.5 border border-line">
          {MODI.map((m) => (
            <button key={m.id} title={m.info} onClick={() => kidApi('/api/einstellungen', { modus: m.id }).then(aktualisieren)}
              className={`px-2.5 py-1 rounded-md text-xs ${modus === m.id ? 'bg-accent text-on-accent' : 'hover:bg-hover'}`}>{m.text}</button>
          ))}
        </div>
      </header>
      <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-3">
        <div className="max-w-3xl mx-auto">
          {verlauf.map((n) => <Blase key={n._id} n={n} onFeedback={feedback} />)}
          {warten && <div className="my-2"><span className="inline-block bg-ki border border-line rounded-2xl px-3 py-2.5 text-accent tippt"><i /><i /><i /></span></div>}
        </div>
      </div>
      <div className="max-w-3xl w-full mx-auto px-5 pb-3">
        <div className="flex flex-wrap gap-1.5 mb-2">
          {SCHNELL.map((s) => <button key={s.cmd} className="pille hover:border-accent/60 hover:text-accent" onClick={() => void senden(s.cmd)}>{s.text}</button>)}
        </div>
        <form className="flex gap-2 items-end" onSubmit={(e) => { e.preventDefault(); void senden(); }}>
          <textarea ref={eingabe} value={text} rows={Math.min(6, Math.max(1, text.split('\n').length))}
            onChange={(e) => { setText(e.target.value); if (e.target.value) avatar.zeige('zuhoeren', 3000); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void senden(); } }}
            placeholder={`Schreib ${z?.gehirn.name ?? 'AIRIS-KID'} etwas … (/hilfe für Befehle)`}
            className="feld resize-none !py-2.5 fell" />
          <button type="submit" className="btn-primary !py-2.5" disabled={warten || !text.trim()}>Senden</button>
        </form>
      </div>
    </div>
  );
}
