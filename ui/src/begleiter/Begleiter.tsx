// AIRIS als Desktop-Figur (Idee nach Capri – github.com/lachydotmcg/capri-desktop; eigene Umsetzung und eigene Figur).
// Läuft im transparenten Tauri-Fenster „begleiter“ (?ansicht=begleiter): sitzt unten am Bildschirm oder auf dem aktiven
// Fenster, lässt sich ziehen und fallen, spricht in einer Sprechblase (auf Wunsch laut), reagiert auf Chat, Code-Agent
// und Bild-KI und schläft ein, wenn lange nichts passiert.
import { useCallback, useEffect, useRef, useState } from 'react';
import { socket } from '../lib/socket';
import { abonniere, vorlesen } from '../lib/vorlesen';
import type { BegleiterEinstellung, ServerMsg } from '../../../agent-host/src/protocol';
import { blasenText, EINSCHLAFEN_MS, fallSchritte, landePosition, werkzeugText, type Stimmung } from './begleiterLogik';
import { RASTER_B, RASTER_H, WOLF_CSS, WolfFigur } from './WolfFigur';
import { AirisModell, MODELL_CSS } from './AirisModell';
import { Spiele } from './Spiele';

// Tauri (withGlobalTauri) – im normalen Browser fehlt es, dann ist die Figur nur eine Vorschau
type TauriWin = {
  show(): Promise<void>; hide(): Promise<void>; unminimize(): Promise<void>; startDragging(): Promise<void>;
  setPosition(p: unknown): Promise<void>; setSize(s: unknown): Promise<void>; setIgnoreCursorEvents(an: boolean): Promise<void>;
  outerPosition(): Promise<{ x: number; y: number }>; outerSize(): Promise<{ width: number; height: number }>; scaleFactor(): Promise<number>;
};
const T = (window as unknown as { __TAURI__?: any }).__TAURI__;
const fenster: TauriWin | null = T?.window?.getCurrentWindow?.() ?? null;
const physisch = (x: number, y: number) => new T.dpi.PhysicalPosition(Math.round(x), Math.round(y));
const aktivesFenster = async (): Promise<[number, number, number, number] | null> => { try { return (await T?.core?.invoke('aktives_fenster')) ?? null; } catch { return null; } };
async function arbeitsbereich() {
  const m = await T?.window?.currentMonitor?.();
  if (!m) return null;
  const w = m.workArea ?? { position: m.position, size: { width: m.size.width, height: m.size.height - Math.round(48 * m.scaleFactor) } };
  return { x: w.position.x, y: w.position.y, b: w.size.width, h: w.size.height };
}

const BREITE = 300, HOEHE = 480, FUSS = 8, PLAYER_H = 44, SPIELE_B = 430;   // logische Fenstergröße; FUSS = Abstand Pfoten → Fensterunterkante
const CHAT = 'begleiter';

export function Begleiter() {
  const [conf, setConf] = useState<BegleiterEinstellung>({ an: false });
  const [stimmung, setStimmungRoh] = useState<Stimmung>('ruhe');
  const [blase, setBlase] = useState('');
  const [tippt, setTippt] = useState(false);
  const [eingabe, setEingabe] = useState('');
  const [mund, setMund] = useState(false);
  const [herzen, setHerzen] = useState<number[]>([]);
  const [spiele, setSpiele] = useState(false);
  const [medien, setMedien] = useState<{ titel?: string; kuenstler?: string; app?: string; spielt: boolean } | null>(null);
  const player = !!medien?.titel && !spiele;
  const r = useRef({ zuletzt: Date.now(), sitzt: false, perch: null as [number, number, number, number] | null, beschaeftigt: false, antwort: '', sichtbar: false, blaseZeit: 0, spricht: false, player: false });
  r.current.player = player;
  const groesse = conf.groesse ?? 1;

  const aktiv = () => { r.current.zuletzt = Date.now(); };
  const setStimmung = useCallback((s: Stimmung, dauerMs?: number) => {
    aktiv();
    setStimmungRoh(s);
    if (dauerMs) window.setTimeout(() => setStimmungRoh((jetzt) => (jetzt === s ? (r.current.beschaeftigt ? 'arbeitet' : 'ruhe') : jetzt)), dauerMs);
  }, []);
  const sag = useCallback((text: string, ms = 9000, laut = false) => {
    const t = blasenText(text);
    setBlase(t); r.current.blaseZeit = Date.now();
    const zeit = r.current.blaseZeit;
    if (ms) window.setTimeout(() => { if (r.current.blaseZeit === zeit && !tippt) setBlase(''); }, ms);
    if (laut && conf.laut && t) vorlesen(`begleiter-${Date.now()}`, t);
  }, [conf.laut, tippt]);

  // ---------- Fenster: Größe, Sichtbarkeit, Landen ----------
  const landen = useCallback(async (sanft = true) => {
    if (!fenster) return;
    const [pos, gr, arbeit, akt] = await Promise.all([fenster.outerPosition(), fenster.outerSize(), arbeitsbereich(), aktivesFenster()]);
    if (!arbeit) return;
    const skala = await fenster.scaleFactor();
    const ziel = landePosition({ x: pos.x, y: pos.y, b: gr.width, h: gr.height }, akt, arbeit, (FUSS + (r.current.player ? PLAYER_H : 0)) * skala * groesse);
    r.current.sitzt = ziel.sitzt; r.current.perch = ziel.sitzt ? akt : null;
    if (sanft && ziel.y > pos.y + 4) {
      setStimmungRoh('faellt');
      for (const y of fallSchritte(pos.y, ziel.y)) { await fenster.setPosition(physisch(ziel.x, y)); await new Promise((res) => setTimeout(res, 16)); }
      setStimmung('freut', 1200);
    } else await fenster.setPosition(physisch(ziel.x, ziel.y));
  }, [groesse, setStimmung]);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    socket.start();
    socket.send({ type: 'einstellungen' });
  }, []);

  useEffect(() => {
    if (!fenster) return;
    void fenster.setSize(new T.dpi.LogicalSize(Math.round(BREITE * groesse), Math.round(HOEHE * groesse)));
  }, [groesse]);

  useEffect(() => {
    if (!fenster) return;
    if (conf.an && !r.current.sichtbar) {
      r.current.sichtbar = true;
      void (async () => {
        const arbeit = await arbeitsbereich();
        const gr = await fenster.outerSize();
        if (arbeit) await fenster.setPosition(physisch(arbeit.x + arbeit.b - gr.width - 40, arbeit.y + Math.round(arbeit.h * 0.2)));
        // Windows: ein unsichtbar angelegtes, rahmenloses Fenster kommt sonst minimiert (−32000/−32000) zurück
        await fenster.unminimize().catch(() => {});
        await fenster.show();
        await landen(true);
        setStimmung('winkt', 2500); sag('Hallo! Ich bin jetzt auf deinem Desktop.', 5000);
      })();
    } else if (!conf.an && r.current.sichtbar) { r.current.sichtbar = false; void fenster.hide(); }
    void fenster.setIgnoreCursorEvents(!!conf.durchklicken);
  }, [conf.an, conf.durchklicken, landen, sag, setStimmung]);

  // ---------- Ereignisse von AIRIS ----------
  useEffect(() => socket.on((m: ServerMsg) => {
    switch (m.type) {
      case 'einstellungen': setConf(m.einstellungen.begleiter ?? { an: false }); break;
      case 'medien': setMedien(m.stand); break;
      case 'begleiterAktion': {
        const a = m.aktion;
        if (a === 'sagen') { setStimmung('spricht', 3000); sag(m.text ?? '', 10000, true); }
        else if (a === 'winken' || a === 'tanzen' || a === 'freuen' || a === 'glitch') setStimmung(a === 'winken' ? 'winkt' : a === 'tanzen' ? 'tanzt' : a === 'freuen' ? 'freut' : 'glitch', a === 'tanzen' ? 6000 : 2500);
        else if (a === 'schlafen') setStimmungRoh('schlaeft');
        else if (a === 'aufwachen') setStimmung('freut', 1500);
        if (m.text && a !== 'sagen') sag(m.text);
        break;
      }
      // eigener Chat der Figur: Antwort in der Sprechblase
      case 'chatDelta':
        if (m.id === CHAT) {
          if (m.textNeu) r.current.antwort = '';
          if (m.text) { r.current.antwort += m.text; setStimmungRoh('spricht'); setBlase(blasenText(r.current.antwort, 400)); r.current.blaseZeit = Date.now(); }
          if (m.werkzeug && 'laeuft' in m.werkzeug) setStimmungRoh('arbeitet');
          aktiv();
        }
        break;
      case 'chatEnde':
        if (m.id === CHAT) {
          const t = m.nachricht?.text || m.fehler || '';
          r.current.antwort = '';
          if (m.fehler) setStimmung('glitch', 2000); else setStimmung('ruhe');
          sag(t, 14000, true);
        }
        break;
      // Code-Agent – wie Capris Husk Mode: zeigen, was er tut, und Bescheid sagen, wenn er dich braucht
      case 'sdk': {
        const msg = m.msg as { type?: string; message?: { content?: { type: string; name?: string; input?: Record<string, unknown> }[] } };
        if (msg?.type === 'assistant') {
          const werkzeug = msg.message?.content?.find((b) => b.type === 'tool_use');
          r.current.beschaeftigt = true;
          setStimmungRoh('arbeitet');
          if (werkzeug?.name) sag(`Code-Agent: ${werkzeugText(werkzeug.name, werkzeug.input)}`, 6000);
          aktiv();
        }
        break;
      }
      case 'permissionRequest':
        setStimmungRoh('wartet');
        sag(m.toolName === 'AskUserQuestion' ? 'Der Code-Agent hat eine Frage an dich.' : m.toolName === 'ExitPlanMode' ? 'Der Plan ist fertig – schau ihn dir an.' : 'Der Code-Agent braucht deine Freigabe.', 0, true);
        break;
      case 'turnEnd':
        r.current.beschaeftigt = false;
        if (m.error) { setStimmung('glitch', 2000); sag('Beim Code-Agenten ging etwas schief.', 8000); }
        else { setStimmung('freut', 2000); sag('Der Code-Agent ist fertig!', 6000, true); }
        break;
      case 'bildStatus':
        if (m.status.erzeugt?.laeuft) { r.current.beschaeftigt = true; setStimmungRoh('arbeitet'); if (!blase) sag('Ich male gerade …', 4000); }
        break;
      case 'bildFertig':
        r.current.beschaeftigt = false;
        if (m.fehler) setStimmung('glitch', 2000); else { setStimmung('freut', 2000); sag('Dein Bild ist fertig!', 5000); }
        break;
    }
  }), [blase, sag, setStimmung]);

  // ---------- Datei auf die Figur ziehen (Idee nach Capri): AIRIS liest sie bzw. sieht sich das Bild an ----------
  useEffect(() => {
    const webview = T?.webview?.getCurrentWebview?.();
    if (!webview?.onDragDropEvent) return;
    let aus: (() => void) | undefined;
    void webview.onDragDropEvent((e: { payload: { type: string; paths?: string[] } }) => {
      const p = e.payload;
      if (p.type === 'enter' || p.type === 'over') { if (p.type === 'enter') { setStimmung('freut', 1500); sag('Gib her!', 2000); } return; }
      if (p.type !== 'drop' || !p.paths?.length) return;
      const pfade = p.paths.slice(0, 4);
      const bilder = pfade.filter((x) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(x));
      const dateien = pfade.filter((x) => !bilder.includes(x));
      const text = bilder.length && !dateien.length
        ? 'Was siehst du auf diesem Bild? Beschreib es kurz.'
        : `Lies ${dateien.length > 1 ? 'diese Dateien' : 'diese Datei'} mit datei_lesen und fasse kurz zusammen, worum es geht:\n${dateien.join('\n')}`;
      r.current.antwort = '';
      setStimmung('denkt'); setBlase(dateien.length ? `Ich lese ${dateien.map((d) => d.split(/[\\/]/).pop()).join(', ')} …` : 'Ich schau mal …');
      socket.send({ type: 'chatSenden', id: CHAT, text, modell: 'auto', aufwand: 'mittel', ...(bilder.length ? { bilder } : {}) });
    }).then((f: () => void) => { aus = f; }).catch(() => {});
    return () => aus?.();
  }, [sag, setStimmung]);

  // ---------- Mini-Player: alle 5 s nachsehen, was läuft (nur wenn die Figur da ist) ----------
  useEffect(() => {
    if (!conf.an) return;
    socket.send({ type: 'medienStand' });
    const t = window.setInterval(() => socket.send({ type: 'medienStand' }), 5000);
    return () => clearInterval(t);
  }, [conf.an]);

  // ---------- Mini-Spiele: Fenster nach links vergrößern, Brett neben der Figur ----------
  const spieleUmschalten = async (an: boolean) => {
    setSpiele(an);
    aktiv();
    if (!fenster) return;
    // Monitor VOR dem Vergrößern bestimmen und erst verschieben, dann vergrößern – sonst ragt das Fenster kurz auf den
    // Nachbarmonitor, „currentMonitor“ meldet den und die Figur landet dort (gemessen mit 3 Monitoren)
    const skala = await fenster.scaleFactor();
    const pos = await fenster.outerPosition();
    const arbeit = await arbeitsbereich();
    const x = pos.x + (an ? -1 : 1) * Math.round(SPIELE_B * skala);
    await fenster.setPosition(physisch(arbeit ? Math.max(arbeit.x, x) : x, pos.y));   // nicht links aus dem Bildschirm
    await fenster.setSize(new T.dpi.LogicalSize(Math.round(BREITE * groesse) + (an ? SPIELE_B : 0), Math.round(HOEHE * groesse)));
  };

  // Mund bewegt sich, solange die Stimme spricht oder Text hereinkommt
  useEffect(() => abonniere((s) => { r.current.spricht = !!s.id && s.status !== 'fertig'; }), []);
  useEffect(() => {
    const t = window.setInterval(() => setMund((m) => (stimmung === 'spricht' || r.current.spricht ? !m : false)), 140);
    return () => clearInterval(t);
  }, [stimmung]);

  // ---------- Leben: einschlafen, auf dem Fenster mitfahren, herumlaufen ----------
  useEffect(() => {
    const t = window.setInterval(async () => {
      if (!fenster || !conf.an) return;
      const jetzt = Date.now();
      if (!r.current.beschaeftigt && jetzt - r.current.zuletzt > EINSCHLAFEN_MS) setStimmungRoh((s) => (s === 'ruhe' ? 'schlaeft' : s));
      if (r.current.sitzt) {
        const akt = await aktivesFenster();
        const alt = r.current.perch;
        if (!akt) { r.current.sitzt = false; await landen(true); }
        else if (alt && (akt[0] !== alt[0] || akt[1] !== alt[1] || akt[2] !== alt[2])) {
          // Fenster verschoben oder anderes Fenster vorn: mitfahren, wenn sie noch darüber ist – sonst fallen
          const pos = await fenster.outerPosition();
          const gr = await fenster.outerSize();
          const skala = await fenster.scaleFactor();
          const mitte = pos.x + gr.width / 2;
          if (mitte > akt[0] && mitte < akt[2] && akt[1] - gr.height > 0) { r.current.perch = akt; await fenster.setPosition(physisch(pos.x + (akt[0] - alt[0]), akt[1] - gr.height + (FUSS + (r.current.player ? PLAYER_H : 0)) * skala * groesse)); }
          else { r.current.sitzt = false; await landen(true); }
        }
      }
    }, 900);
    return () => clearInterval(t);
  }, [conf.an, groesse, landen]);

  useEffect(() => {
    // ab und zu ein paar Schritte laufen (nur unten am Bildschirm, wenn nichts los ist)
    const t = window.setInterval(async () => {
      if (!fenster || !conf.an || r.current.sitzt || r.current.beschaeftigt || stimmung !== 'ruhe' || tippt || Math.random() < 0.6) return;
      const [pos, gr, arbeit] = await Promise.all([fenster.outerPosition(), fenster.outerSize(), arbeitsbereich()]);
      if (!arbeit) return;
      const ziel = Math.max(arbeit.x, Math.min(arbeit.x + arbeit.b - gr.width, pos.x + (Math.random() < 0.5 ? -1 : 1) * (80 + Math.random() * 220)));
      const schritte = 40;
      for (let i = 1; i <= schritte; i++) { await fenster.setPosition(physisch(pos.x + ((ziel - pos.x) * i) / schritte, pos.y)); await new Promise((res) => setTimeout(res, 30)); }
    }, 25_000);
    return () => clearInterval(t);
  }, [conf.an, stimmung, tippt]);

  // ---------- Ziehen, Streicheln, Schreiben ----------
  const druck = useRef<{ x: number; y: number; gezogen: boolean } | null>(null);
  const runter = (e: React.PointerEvent) => { druck.current = { x: e.screenX, y: e.screenY, gezogen: false }; };
  const bewegt = async (e: React.PointerEvent) => {
    const d = druck.current;
    if (!d || d.gezogen || !fenster || Math.hypot(e.screenX - d.x, e.screenY - d.y) < 5) return;
    d.gezogen = true;
    setStimmungRoh('gezogen'); r.current.sitzt = false;
    void fenster.startDragging();
    // Ende des Ziehens erkennen: Position bleibt 400 ms gleich
    let letzte = await fenster.outerPosition(), gleich = 0;
    while (gleich < 4) {
      await new Promise((res) => setTimeout(res, 100));
      const p = await fenster.outerPosition();
      gleich = p.x === letzte.x && p.y === letzte.y ? gleich + 1 : 0; letzte = p;
    }
    druck.current = null;
    await landen(true);
  };
  const hoch = () => {
    const d = druck.current; druck.current = null;
    if (d && !d.gezogen) {
      // Kopf tätscheln
      if (stimmung === 'schlaeft') { setStimmung('freut', 1500); sag('Oh – hallo! Ich war kurz weg.', 4000); }
      else { setStimmung('freut', 1500); setHerzen((h) => [...h, Date.now()]); window.setTimeout(() => setHerzen((h) => h.slice(1)), 1500); }
    }
  };
  const senden = () => {
    const t = eingabe.trim();
    if (!t) return;
    setEingabe(''); setTippt(false);
    r.current.antwort = '';
    setStimmung('denkt'); setBlase('…');
    socket.send({ type: 'chatSenden', id: CHAT, text: t, modell: 'auto', aufwand: 'mittel' });
  };

  const pixel = Math.round(9 * groesse);
  return (
    <div className="begleiter group" style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'flex-end', paddingBottom: FUSS * groesse, userSelect: 'none', overflow: 'hidden' }}
      onMouseEnter={() => { aktiv(); if (stimmung === 'schlaeft') setStimmung('ruhe'); }}>
      <style>{WOLF_CSS}{MODELL_CSS}{`
        .begleiter .blase { background: var(--color-panel); color: var(--color-fg); border: 1.5px solid var(--color-accent); box-shadow: 0 4px 18px #0006; }
        .begleiter .blase:after { content: ''; position: absolute; left: 50%; bottom: -7px; width: 12px; height: 12px; background: var(--color-panel); border-right: 1.5px solid var(--color-accent); border-bottom: 1.5px solid var(--color-accent); transform: translateX(-50%) rotate(45deg); }
        .begleiter .leiste { opacity: 0; transition: opacity .15s; }
        .begleiter:hover .leiste, .begleiter .leiste.an { opacity: 1; }
        .begleiter .herz { position: absolute; animation: herz 1.4s ease-out forwards; color: var(--color-accent); }
        @keyframes herz { from { opacity: 1; transform: translateY(0) scale(.8) } to { opacity: 0; transform: translateY(-50px) scale(1.3) } }
        .begleiter .musik .airis-modell.wolf-ruhe, .begleiter .musik .wolf-ruhe { animation: musik-wippen .85s ease-in-out infinite; transform-origin: 50% 100%; }
        @keyframes musik-wippen { 0%,100% { transform: rotate(-2.5deg) translateY(0) } 50% { transform: rotate(2.5deg) translateY(-2%) } }
        .begleiter .fknopf { width: 30px; height: 30px; border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 15px; background: var(--color-panel); border: 1.5px solid var(--color-accent); box-shadow: 0 2px 8px #0005; cursor: pointer; }
        .begleiter .fknopf:hover { background: var(--color-hover); }
        .begleiter .player { background: var(--color-panel); border: 1.5px solid var(--color-accent); color: var(--color-fg); box-shadow: 0 4px 14px #0006; }
      `}</style>
      {spiele && <div className="mb-6 mr-2"><Spiele kommentar={(t, st) => { if (st) setStimmung(st, 2500); sag(t, 5000); }} schliessen={() => void spieleUmschalten(false)} /></div>}
      <div style={{ width: BREITE * groesse, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      {(blase || tippt) && (
        <div className="blase relative rounded-xl px-3 py-2 text-[13px] leading-snug mb-2 max-w-[250px]" style={{ fontSize: 13 * Math.min(1.3, groesse) }}>
          {tippt ? (
            <input autoFocus value={eingabe} onChange={(e) => setEingabe(e.target.value)} placeholder="Sag mir was …"
              onKeyDown={(e) => { if (e.key === 'Enter') senden(); if (e.key === 'Escape') { setTippt(false); setEingabe(''); } }}
              className="bg-transparent outline-none w-[210px] placeholder:text-muted" />
          ) : blase}
        </div>
      )}
      <div className={`relative ${medien?.spielt ? 'musik' : ''}`} onPointerDown={runter} onPointerMove={(e) => void bewegt(e)} onPointerUp={hoch} style={{ cursor: 'grab', touchAction: 'none' }}>
        {herzen.map((h, i) => <span key={h} className="herz text-lg" style={{ left: `${40 + i * 12}%`, top: -10 }}>♥</span>)}
        {(conf.modell ?? 'airis') === 'airis'
          ? <AirisModell stimmung={stimmung} hoehe={Math.round(270 * groesse)} mundOffen={mund} themeFarben={conf.themeFarben === true} />
          : <WolfFigur stimmung={stimmung} pixel={pixel} mundOffen={mund} />}
        <div className={`leiste absolute right-0 top-[18%] flex flex-col gap-1 ${tippt ? 'an' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <button className="fknopf" title="Mit AIRIS schreiben" onClick={() => { setTippt(true); aktiv(); }}>💬</button>
          <button className="fknopf" title="Tanzen" onClick={() => setStimmung('tanzt', 5000)}>🎵</button>
          <button className="fknopf" title="Mini-Spiele: Tic-Tac-Toe, Vier gewinnt, Schere-Stein-Papier, Schach" onClick={() => void spieleUmschalten(!spiele)}>🎮</button>
          <button className="fknopf" title="Ausblenden (Einstellungen → Desktop-Figur)" onClick={() => socket.send({ type: 'begleiterSetzen', einstellung: { an: false } })}>✕</button>
        </div>
      </div>
      {player && (
        <div className="player flex items-center gap-1.5 rounded-xl px-2.5 mt-1 text-[12px]" style={{ height: PLAYER_H - 6, width: Math.min(270, BREITE * groesse - 10) }} title={medien?.app}>
          <span className="text-accent">♪</span>
          <span className="flex-1 truncate">{medien!.titel}{medien!.kuenstler ? ` – ${medien!.kuenstler}` : ''}</span>
          <button className="opacity-80 hover:opacity-100" title="Zurück" onClick={() => socket.send({ type: 'medienSteuern', aktion: 'zurueck' })}>⏮</button>
          <button className="opacity-80 hover:opacity-100" title={medien!.spielt ? 'Pause' : 'Abspielen'} onClick={() => socket.send({ type: 'medienSteuern', aktion: 'play_pause' })}>{medien!.spielt ? '⏸' : '▶'}</button>
          <button className="opacity-80 hover:opacity-100" title="Weiter" onClick={() => socket.send({ type: 'medienSteuern', aktion: 'weiter' })}>⏭</button>
        </div>
      )}
      </div>
    </div>
  );
}

export const FIGUR_GROESSE = { breite: RASTER_B, hoehe: RASTER_H };
