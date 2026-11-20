// AIRIS als Desktop-Figur (Idee nach Capri – github.com/lachydotmcg/capri-desktop; eigene Umsetzung und eigene Figur).
// Läuft im transparenten Tauri-Fenster „begleiter“ (?ansicht=begleiter): sitzt unten am Bildschirm oder auf dem aktiven
// Fenster, lässt sich ziehen und fallen, spricht in einer Sprechblase (auf Wunsch laut), reagiert auf Chat, Code-Agent
// und Bild-KI und schläft ein, wenn lange nichts passiert.
import { useCallback, useEffect, useRef, useState } from 'react';
import { socket } from '../lib/socket';
import { abonniere, mundAnalyseAn, mundForm, mundPegel, vorlesen } from '../lib/vorlesen';
import { RigFigur } from './rig/RigFigur';
import type { Clip } from './rig/rigLogik';
import { ohneTags } from './rig/sprachGesten';
import type { BegleiterEinstellung, ServerMsg } from '../../../agent-host/src/protocol';
import { blasenText, EINSCHLAFEN_MS, fallSchritte, kommentarAnlass, landePosition, laufWeg, naechstesZiel, werkzeugAnimation, werkzeugText, type LaufZiel, type Stimmung } from './begleiterLogik';
import { GESTEN_CLIP } from './rig/clips';
import { kommentarErlaubt, offenSatz, zwischenKommentar } from '../../../agent-host/src/figurPersona';
import { RASTER_B, RASTER_H, WOLF_CSS, WolfFigur } from './WolfFigur';
import { AirisModell, MODELL_CSS } from './AirisModell';
import { Spiele } from './Spiele';
import { abonniereHoeren, setzeUnterbrechen, starteZuhoeren, stoppeZuhoeren, useSprachBestaetigung, type HoerStand } from '../lib/sprachsteuerung';
import { setzeHoerTon } from '../lib/hoerTon';
import { IAbspielen, IChat, IGamepad, IMikro, INote, IPause, IStopp, IWeiter, IWellen, IX, IZurueck } from '../ui/icons';

/** „Hey AIRIS, stopp“ & Co. */
const STOPP = /^(stopp?|halt|abbrechen|brich (das )?ab|hör auf|hoer auf|lass es)\b/i;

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
  const [hoer, setHoer] = useState<HoerStand>({ zustand: 'aus' });
  const [karte, setKarte] = useState<{ id: string; text: string } | null>(null);
  const [aufgabeLaeuft, setAufgabeLaeuft] = useState(false);
  const aufgabeRef = useRef(false);
  aufgabeRef.current = aufgabeLaeuft;
  const [aktion, setAktion] = useState<{ name: string; nr: number } | null>(null);
  const [eigene, setEigene] = useState<Record<string, Clip>>({});
  const [rede, setRede] = useState<{ text: string; nr: number } | null>(null);
  const [auftritt, setAuftritt] = useState<{ richtung: 1 | -1; nr: number } | null>(null);
  const [taetigkeit, setTaetigkeitRoh] = useState<string | null>(null);
  const [richtung, setRichtung] = useState<1 | -1>(1);
  const taetigkeitRef = useRef<string | null>(null);
  const setTaetigkeit = useCallback((t: string | null) => { taetigkeitRef.current = t; setTaetigkeitRoh(t); }, []);
  const player = !!medien?.titel && !spiele;
  const r = useRef({ wartendeRede: null as string | null, zuletzt: Date.now(), sitzt: false, perch: null as [number, number, number, number] | null, beschaeftigt: false, antwort: '', sichtbar: false, blaseZeit: 0, spricht: false, player: false,
    // Dialog mit ihrem eigenen Modell: Antwort-Id, Nachschlagen, Ergebnis; „erst reden, dann handeln“
    dialogId: '', ergebnisId: '', nachschlagen: '', oeffnen: null as { id: string; ziel: string } | null, nachSprechen: null as (() => void) | null, sprachGestartet: false,
    kommentar: null as { zeit: number; anlass: string } | null, laeuft: false, naechsterLauf: Date.now() + 20_000, zurArbeit: false });
  r.current.player = player;
  const groesse = conf.groesse ?? 1;

  const aktiv = () => { r.current.zuletzt = Date.now(); };
  const setStimmung = useCallback((s: Stimmung, dauerMs?: number) => {
    aktiv();
    setStimmungRoh(s);
    if (dauerMs) window.setTimeout(() => setStimmungRoh((jetzt) => (jetzt === s ? (r.current.beschaeftigt ? 'arbeitet' : 'ruhe') : jetzt)), dauerMs);
  }, []);
  const sag = useCallback((text: string, ms = 9000, laut = false, gefuehl?: string): boolean => {
    const t = blasenText(ohneTags(text));
    setBlase(t); r.current.blaseZeit = Date.now();
    const zeit = r.current.blaseZeit;
    if (ms) window.setTimeout(() => { if (r.current.blaseZeit === zeit && !tippt) setBlase(''); }, ms);
    // Hört sie auf „Hey AIRIS“, antwortet sie auch laut (wer mit ihr spricht, schaut nicht auf die Sprechblase)
    const stimme = laut && (conf.laut || (conf.an && conf.hoeren !== false)) && !!t;
    // Mimik und Gesten zum Gesagten: mit Stimme ab dem ersten gesprochenen Satz, sonst sofort
    // Gefühl des eigenen Modells vorn als Tag → Mimik ab dem ersten Satz (wird nicht gesprochen/angezeigt)
    const rede = gefuehl && gefuehl !== 'neutral' ? `[emotion:${gefuehl}] ${t}` : t;
    if (stimme) { r.current.wartendeRede = rede; r.current.sprachGestartet = false; vorlesen(`begleiter-${Date.now()}`, t); } else if (t) setRede({ text: rede, nr: Date.now() });
    return stimme;
  }, [conf.laut, conf.an, conf.hoeren, tippt]);

  /** Erst reden, dann handeln: `danach` läuft, sobald sie zu Ende gesprochen hat (ohne Stimme: nach dem Lesen der Blase). */
  const nachDemSprechen = useCallback((danach: () => void, laut: boolean) => {
    if (!laut) { window.setTimeout(danach, 1100); return; }
    r.current.nachSprechen = danach;
    // Sicherheitsnetz: spätestens nach 30 s handeln, auch wenn die Stimme hängt
    window.setTimeout(() => { if (r.current.nachSprechen === danach) { r.current.nachSprechen = null; danach(); } }, 30_000);
  }, []);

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
    socket.send({ type: 'figurAnimationen' });
    mundAnalyseAn(); // Lippen folgen der echten Lautstärke der Stimme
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
        if ((conf.modell ?? 'cyber') === 'cyber') setAuftritt({ richtung: 1, nr: Date.now() });
        await fenster.show();
        await landen(true);
        setStimmung('winkt', 2500); sag('Hallo! Ich bin jetzt auf deinem Desktop.', 5000);
      })();
    } else if (!conf.an && r.current.sichtbar) {
      r.current.sichtbar = false;
      if ((conf.modell ?? 'cyber') === 'cyber') { setAuftritt({ richtung: -1, nr: Date.now() }); window.setTimeout(() => { if (!r.current.sichtbar) void fenster.hide(); }, 2400); }
      else void fenster.hide();
    }
    void fenster.setIgnoreCursorEvents(!!conf.durchklicken);
  }, [conf.an, conf.durchklicken, landen, sag, setStimmung]);

  // ---------- „Hey AIRIS“: dauerhaft zuhören, solange die Figur da ist ----------
  const sagRef = useRef(sag); sagRef.current = sag;
  const stimmungRef = useRef(setStimmung); stimmungRef.current = setStimmung;
  useEffect(() => abonniereHoeren(setHoer), []);
  useEffect(() => {
    if (!conf.an || conf.hoeren === false) { stoppeZuhoeren(); return; }
    void starteZuhoeren({
      weckwort: () => { stimmungRef.current('freut', 1500); sagRef.current('Ja?', 6000); },
      befehl: () => {},
      // Mitten im Satz unterbrochen: geplante „danach“-Aktion verwerfen, kurz aufhorchen (Kopf neigen) – die Stimme hält die Sprachsteuerung an
      unterbrochen: (u) => {
        r.current.nachSprechen = null; r.current.wartendeRede = null;
        setAktion({ name: u.art === 'stopp' ? 'nicken' : 'kopfneigen', nr: Date.now() });
        if (u.art === 'stopp' && !aufgabeRef.current) { stimmungRef.current('ruhe'); setBlase(''); }
      },
      meldung: (t, fehler) => { if (fehler) sagRef.current(`Mikrofon: ${t}`, 6000); },
      // „Stopp!“/„Halt!“ ohne „Hey AIRIS“ zählt, solange eine Aufgabe läuft (in kurzen Sätzen verschluckt Whisper das
      // Weckwort manchmal – gemessen bei „Hey AIRIS, stopp.“)
      ohneWeckwort: (text) => {
        if (!aufgabeRef.current || !STOPP.test(text.replace(/^[^\p{L}]+/u, ''))) return false;
        socket.send({ type: 'aufgabeStoppen' }); stimmungRef.current('ruhe'); sagRef.current('Okay, ich höre auf.', 4000, true);
        return true;
      },
      ausfuehren: (text) => {
        if (STOPP.test(text.trim())) { socket.send({ type: 'aufgabeStoppen' }); stimmungRef.current('ruhe'); sagRef.current('Okay, ich höre auf.', 4000, true); return true; }
        r.current.antwort = '';
        stimmungRef.current('denkt');
        setBlase('…');
        r.current.dialogId = `d-${Date.now()}`;
        socket.send({ type: 'figurSprechen', id: r.current.dialogId, text });
        return true;
      },
    }).catch(() => sagRef.current('Ich komme nicht ans Mikrofon – erlaubst du es mir?', 8000));
    return () => stoppeZuhoeren();
  }, [conf.an, conf.hoeren]);

  // Bestätigung per Sprache („Ja, bestätigen“) für die Karte der laufenden Aufgabe
  const karteAntwort = useCallback((ja: boolean) => {
    setKarte((k) => { if (k) socket.send({ type: 'permissionResponse', id: k.id, decision: ja ? 'allow' : 'deny', ...(ja ? {} : { message: 'Der Nutzer hat das abgelehnt. Such einen anderen Weg ohne diese Aktion oder hör auf.' }) }); return null; });
    setStimmung(ja ? 'arbeitet' : 'ruhe');
  }, [setStimmung]);
  useSprachBestaetigung(!!karte, () => karteAntwort(true));

  // ---------- Ereignisse von AIRIS ----------
  useEffect(() => socket.on((m: ServerMsg) => {
    switch (m.type) {
      case 'einstellungen': setConf(m.einstellungen.begleiter ?? { an: false }); setzeHoerTon(m.einstellungen.begleiter?.hoerTon !== false); setzeUnterbrechen(m.einstellungen.begleiter?.unterbrechen !== false); break;
      case 'medien': setMedien(m.stand); break;
      case 'figurAnimationen': setEigene(m.clips); break;
      case 'begleiterAktion': {
        const a = m.aktion;
        if (a === 'sagen') { setStimmung('spricht', 3000); sag(m.text ?? '', 10000, true); }
        else if (a === 'winken' || a === 'tanzen' || a === 'freuen' || a === 'glitch') setStimmung(a === 'winken' ? 'winkt' : a === 'tanzen' ? 'tanzt' : a === 'freuen' ? 'freut' : 'glitch', a === 'tanzen' ? 6000 : 2500);
        else if (a === 'schlafen') setStimmungRoh('schlaeft');
        else if (a === 'aufwachen') setStimmung('freut', 1500);
        else if (a === 'zeigen' && (conf.modell ?? 'cyber') === 'cyber') setAuftritt({ richtung: 1, nr: Date.now() });
        else if (a === 'animation' && m.text) { aktiv(); setStimmungRoh('ruhe'); setAktion({ name: m.text, nr: Date.now() }); }
        if (m.text && a !== 'sagen' && a !== 'animation') sag(m.text);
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
          setTaetigkeit(null);
          if (r.current.nachschlagen) {
            // Recherche fertig: Ergebnis von ihr selbst kurz und menschlich sagen lassen
            r.current.ergebnisId = `e-${Date.now()}`;
            socket.send({ type: 'figurErgebnis', id: r.current.ergebnisId, ziel: r.current.nachschlagen, status: m.fehler ? 'gescheitert' : 'erledigt', antwort: t });
            r.current.nachschlagen = '';
            break;
          }
          if (m.fehler) setStimmung('glitch', 2000); else setStimmung('ruhe');
          sag(t, 14000, true);
        }
        break;
      case 'figurOffen': {
        const o = r.current.oeffnen;
        if (!o || o.id !== m.id) break;
        r.current.oeffnen = null; setTaetigkeit(null);
        if (m.ok) { setStimmung('freut', 1500); setAktion({ name: 'nicken', nr: Date.now() }); sag(offenSatz(Math.random()), 5000, true, 'freude'); }
        else { setStimmungRoh('arbeitet'); socket.send({ type: 'aufgabeStarten', ziel: o.ziel, quelle: 'sprache' }); }
        break;
      }
      case 'figurAntwort': {
        const ergebnis = m.id === r.current.ergebnisId;
        if (m.id !== r.current.dialogId && !ergebnis) break;
        aktiv();
        if (m.geste && m.geste !== 'keine' && GESTEN_CLIP[m.geste]) setAktion({ name: GESTEN_CLIP[m.geste], nr: Date.now() });
        if (ergebnis) {
          setStimmung(m.gefuehl === 'freude' ? 'freut' : 'ruhe', 2500);
          sag(m.sagen, 14000, true, m.gefuehl);
          break;
        }
        setStimmungRoh('spricht');
        const laut = sag(m.sagen, 12000, true, m.gefuehl);
        if (m.art === 'handeln' && m.programm) {
          // Nur öffnen: AIRIS startet es selbst (Startmenü-Suche) – sofort, ohne Agent; klappt es nicht, übernimmt der Agent
          const ziel = m.ziel, programm = m.programm, id = `o-${Date.now()}`;
          nachDemSprechen(() => { r.current.oeffnen = { id, ziel }; setTaetigkeit('zeigen'); socket.send({ type: 'figurOeffnen', id, programm }); }, laut);
        } else if (m.art === 'handeln') {
          const ziel = m.ziel;
          nachDemSprechen(() => { setStimmungRoh('arbeitet'); socket.send({ type: 'aufgabeStarten', ziel, quelle: 'sprache' }); }, laut);
        } else if (m.art === 'nachschlagen') {
          const ziel = m.ziel;
          nachDemSprechen(() => {
            r.current.nachschlagen = ziel; r.current.antwort = '';
            setStimmungRoh('denkt'); setTaetigkeit('suchen');
            socket.send({ type: 'chatSenden', id: CHAT, text: ziel, modell: 'auto', aufwand: 'mittel' });
          }, laut);
        } else window.setTimeout(() => setStimmung('ruhe'), 2500);
        break;
      }
      // Code-Agent – wie Capris Husk Mode: zeigen, was er tut, und Bescheid sagen, wenn er dich braucht
      case 'sdk': {
        const msg = m.msg as { type?: string; message?: { content?: { type: string; name?: string; input?: Record<string, unknown> }[] } };
        if (msg?.type === 'assistant') {
          const werkzeug = msg.message?.content?.find((b) => b.type === 'tool_use');
          r.current.beschaeftigt = true;
          setStimmungRoh('arbeitet');
          if (werkzeug?.name && m.key.startsWith('aufgabe-')) {
            const t = werkzeugAnimation(werkzeug.name);
            if (t) setTaetigkeit(t);
            const anlass = kommentarAnlass(werkzeug.name);
            const k = anlass && kommentarErlaubt(r.current.kommentar, anlass, Date.now()) ? zwischenKommentar(anlass, Math.random()) : null;
            // Kommentar nur in der Blase: Die Stimme würde auf 12-GB-Karten das arbeitende Modell aus dem Grafikspeicher drängen
            if (k) { r.current.kommentar = { zeit: Date.now(), anlass: anlass! }; sag(k, 0); } else sag(werkzeugText(werkzeug.name, werkzeug.input), 0);
          } else if (werkzeug?.name) sag(`Code-Agent: ${werkzeugText(werkzeug.name, werkzeug.input)}`, 6000);
          aktiv();
        }
        break;
      }
      // „Hey AIRIS“-Aufgabe: Fortschritt, Nachdenken, Ergebnis
      case 'aufgabe': {
        const a = m.aufgabe;
        if (a.status === 'laeuft') {
          setAufgabeLaeuft(true); r.current.beschaeftigt = true; setStimmungRoh(a.schritt?.startsWith('Hat nicht') ? 'denkt' : 'arbeitet');
          if (a.schritt?.startsWith('Hat nicht')) setTaetigkeit('ueberlegen');
          // zur Arbeit gehen: einmal pro Aufgabe zum aktiven Fenster laufen
          if (!r.current.zurArbeit) { r.current.zurArbeit = true; void laufeLos(true); }
          if (a.schritt) sag(a.gedanke && a.versuch > 0 ? `${a.schritt}\n(${a.gedanke})` : a.schritt, 0, a.versuch > 0 && !a.schritt.startsWith('Hat nicht'));
        } else {
          setAufgabeLaeuft(false); r.current.beschaeftigt = false; setKarte(null); setTaetigkeit(null); r.current.zurArbeit = false;
          setStimmung(a.status === 'erledigt' ? 'freut' : 'ruhe', 2500);
          if (a.status === 'gescheitert') setAktion({ name: 'schulterzucken', nr: Date.now() });
          // Ergebnis menschlich sagen: ihr eigenes Modell fasst den Bericht in 1–2 Sätze
          r.current.ergebnisId = `e-${Date.now()}`;
          setBlase('…');
          socket.send({ type: 'figurErgebnis', id: r.current.ergebnisId, ziel: a.ziel, status: a.status, antwort: a.antwort ?? '' });
        }
        break;
      }
      case 'aufgabeFehler': setStimmung('wartet', 3000); sag(m.text, 8000, true); break;
      case 'permissionCancelled': setKarte((k) => (k?.id === m.id ? null : k)); break;
      case 'permissionRequest':
        if (m.key.startsWith('aufgabe-')) {
          const text = String(m.input.beschreibung ?? m.toolName);
          setKarte({ id: m.id, text });
          setStimmungRoh('wartet');
          sag(`Darf ich das? ${text}`, 0, true);
          break;
        }
        setStimmungRoh('wartet');
        sag(m.toolName === 'AskUserQuestion' ? 'Der Code-Agent hat eine Frage an dich.' : m.toolName === 'ExitPlanMode' ? 'Der Plan ist fertig – schau ihn dir an.' : 'Der Code-Agent braucht deine Freigabe.', 0, true);
        break;
      case 'turnEnd':
        if (m.key.startsWith('aufgabe-')) break;   // Ergebnis meldet die Aufgabe selbst (nach der Prüfung)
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
  useEffect(() => abonniere((s) => {
    r.current.spricht = !!s.id && s.status !== 'fertig';
    if (r.current.spricht) r.current.sprachGestartet = true;
    if (r.current.nachSprechen && (s.fehler || (r.current.sprachGestartet && !r.current.spricht))) { const f = r.current.nachSprechen; r.current.nachSprechen = null; f(); }
    if (r.current.wartendeRede && (/^Satz 1\//.test(s.status) || s.status === 'System-Stimme' || s.fehler)) { setRede({ text: r.current.wartendeRede, nr: Date.now() }); r.current.wartendeRede = null; }
  }), []);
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

  // Frei herumlaufen: unten am Bildschirm, aufs aktive Fenster hinauf und wieder herunter – in Laufrichtung gedreht
  const laufeLos = useCallback(async (arbeitet = false) => {
    if (!fenster || r.current.laeuft || druck.current) return;
    const [pos, gr, arbeit, akt, skala] = await Promise.all([fenster.outerPosition(), fenster.outerSize(), arbeitsbereich(), aktivesFenster(), fenster.scaleFactor()]);
    if (!arbeit) return;
    const fuss = (FUSS + (r.current.player ? PLAYER_H : 0)) * skala * groesse;
    const ziel: LaufZiel = naechstesZiel({ x: pos.x, y: pos.y, b: gr.width, h: gr.height }, arbeit, akt, r.current.sitzt, fuss, Math.random, arbeitet);
    const weg = laufWeg(pos, ziel, 140 * skala);
    if (!weg.length) return;
    r.current.laeuft = true;
    const vorher = taetigkeitRef.current;
    // Im Bild schaut sie nach rechts: nach links laufen = gespiegelt
    if (Math.abs(ziel.x - pos.x) > 8) setRichtung(ziel.x < pos.x ? -1 : 1);
    setTaetigkeit(ziel.art === 'laufen' ? 'laufen' : null);
    if (ziel.art !== 'laufen') setStimmungRoh('faellt');
    await new Promise((res) => setTimeout(res, 260));                  // erst umdrehen, dann los
    for (const p of weg) {
      if (druck.current) break;                                        // wird gezogen: sofort aufhören
      await fenster.setPosition(physisch(p.x, p.y));
      await new Promise((res) => setTimeout(res, 16));
    }
    r.current.sitzt = ziel.sitzt; r.current.perch = ziel.sitzt ? akt : null;
    if (ziel.art !== 'laufen') setStimmung('freut', 900);
    setTaetigkeit(arbeitet || r.current.beschaeftigt ? (vorher === 'laufen' ? 'tippen' : vorher ?? 'tippen') : vorher === 'laufen' ? null : vorher);
    r.current.laeuft = false;
  }, [groesse, setStimmung, setTaetigkeit]);

  useEffect(() => {
    const t = window.setInterval(() => {
      const jetzt = Date.now();
      if (!fenster || !conf.an || jetzt < r.current.naechsterLauf || r.current.beschaeftigt || stimmung !== 'ruhe' || tippt || spiele || r.current.spricht || r.current.laeuft) return;
      r.current.naechsterLauf = jetzt + 15_000 + Math.random() * 25_000;   // alle 15–40 s
      void laufeLos(false);
    }, 2000);
    return () => clearInterval(t);
  }, [conf.an, stimmung, tippt, spiele, laufeLos]);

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
        .begleiter .fknopf { width: 32px; height: 32px; border-radius: 999px; display: flex; align-items: center; justify-content: center; gap: 5px; font-size: 12px; color: var(--color-fg);
          background: color-mix(in srgb, var(--color-panel) 82%, transparent); backdrop-filter: blur(8px); border: 1px solid color-mix(in srgb, var(--color-accent) 75%, transparent);
          box-shadow: 0 3px 10px #0006, inset 0 1px 0 #ffffff14; cursor: pointer; transition: transform .12s, box-shadow .15s, border-color .15s, color .15s; }
        .begleiter .fknopf:hover { color: var(--color-accent); border-color: var(--color-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-accent) 22%, transparent), 0 3px 12px #0007; transform: translateY(-1px); }
        .begleiter .fknopf:active { transform: scale(.94); }
        .begleiter .hoer { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 999px; color: var(--color-accent);
          background: color-mix(in srgb, var(--color-panel) 70%, transparent); backdrop-filter: blur(8px); border: 1px solid color-mix(in srgb, var(--color-accent) 45%, transparent); transition: opacity .2s; }
        .begleiter .hoer.ruhig { opacity: .55; }
        .begleiter .hoer.aktiv { opacity: 1; animation: hoer-ring 1.3s ease-out infinite; }
        .begleiter .hoer.stumm { opacity: .3; }
        @keyframes hoer-ring { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-accent) 55%, transparent) } 100% { box-shadow: 0 0 0 10px transparent } }
        .begleiter .punkte span { width: 4px; height: 4px; border-radius: 9px; background: currentColor; display: inline-block; margin: 0 1px; animation: punkt 1s ease-in-out infinite; }
        .begleiter .punkte span:nth-child(2) { animation-delay: .15s } .begleiter .punkte span:nth-child(3) { animation-delay: .3s }
        @keyframes punkt { 0%,100% { opacity: .3; transform: translateY(0) } 50% { opacity: 1; transform: translateY(-2px) } }
        .begleiter .player { background: color-mix(in srgb, var(--color-panel) 78%, transparent); backdrop-filter: blur(8px); border: 1px solid color-mix(in srgb, var(--color-accent) 55%, transparent); color: var(--color-fg); box-shadow: 0 4px 14px #0006; }
      `}</style>
      {spiele && <div className="mb-6 mr-2"><Spiele kommentar={(t, st) => { if (st) setStimmung(st, 2500); sag(t, 5000); }} schliessen={() => void spieleUmschalten(false)} /></div>}
      <div style={{ width: BREITE * groesse, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      {karte && (
        <div className="blase relative rounded-xl px-3 py-2 text-[13px] leading-snug mb-2 max-w-[260px]" onPointerDown={(e) => e.stopPropagation()}>
          <div className="font-medium mb-1">Darf ich das?</div>
          <div className="mb-2 break-words">{karte.text}</div>
          <div className="flex gap-1.5">
            <button className="fknopf !w-auto px-2.5 text-[12px]" onClick={() => karteAntwort(true)}>Ja</button>
            <button className="fknopf !w-auto px-2.5 text-[12px]" onClick={() => karteAntwort(false)}>Nein</button>
          </div>
          <div className="text-[11px] opacity-70 mt-1">oder sag „Ja, bestätigen“</div>
        </div>
      )}
      {!karte && (blase || tippt) && (
        <div className="blase relative rounded-xl px-3 py-2 text-[13px] leading-snug mb-2 max-w-[250px]" style={{ fontSize: 13 * Math.min(1.3, groesse) }}>
          {tippt ? (
            <input autoFocus value={eingabe} onChange={(e) => setEingabe(e.target.value)} placeholder="Sag mir was …"
              onKeyDown={(e) => { if (e.key === 'Enter') senden(); if (e.key === 'Escape') { setTippt(false); setEingabe(''); } }}
              className="bg-transparent outline-none w-[210px] placeholder:text-muted" />
          ) : blase}
        </div>
      )}
      <div className={`relative ${medien?.spielt ? 'musik' : ''}`} onPointerDown={runter} onPointerMove={(e) => void bewegt(e)} onPointerUp={hoch} style={{ cursor: 'grab', touchAction: 'none' }}>
        {hoer.zustand !== 'aus' && (
          <span className={`hoer absolute left-1 top-[14%] select-none ${hoer.zustand === 'nimmt' || hoer.zustand === 'wartetAufBefehl' ? 'aktiv' : hoer.zustand === 'spricht' ? 'stumm' : hoer.zustand === 'erkennt' ? '' : 'ruhig'}`}
            title={hoer.zustand === 'wartetAufBefehl' ? 'Ja? Sag deinen Befehl' : hoer.zustand === 'nimmt' ? 'Ich höre …' : hoer.zustand === 'erkennt' ? 'Ich verstehe …' : 'Ich höre auf „Hey AIRIS“'}>
            {hoer.zustand === 'nimmt' || hoer.zustand === 'wartetAufBefehl' ? <IMikro groesse={16} /> : hoer.zustand === 'erkennt' ? <span className="punkte"><span /><span /><span /></span> : <IWellen groesse={16} />}
          </span>
        )}
        {aufgabeLaeuft && (
          <button className="fknopf absolute left-0 bottom-[8%] !w-auto px-2 text-[11px]" title="Aufgabe abbrechen (oder „Hey AIRIS, stopp“)" onPointerDown={(e) => e.stopPropagation()} onClick={() => socket.send({ type: 'aufgabeStoppen' })}><IStopp groesse={13} /> Stopp</button>
        )}
        {herzen.map((h, i) => <span key={h} className="herz text-lg" style={{ left: `${40 + i * 12}%`, top: -10 }}>♥</span>)}
        {(conf.modell ?? 'cyber') === 'cyber'
          ? <RigFigur profil="cyber" drei={conf.darstellung !== '2d'} stimmung={stimmung} hoehe={Math.round(270 * groesse)} sprechPegel={mundPegel} mundForm={mundForm} spricht={stimmung === 'spricht' || r.current.spricht} musik={!!medien?.spielt}
              aktion={aktion} rede={rede} auftritt={auftritt} taetigkeit={taetigkeit} richtung={richtung} eigene={eigene} nutzerWeg={() => (Date.now() - r.current.zuletzt) / 1000} erfinden={() => socket.send({ type: 'figurErfinden' })} />
          : (conf.modell ?? 'cyber') === 'airis'
          ? (conf.lebendig !== false && !conf.themeFarben
            ? <RigFigur profil="klassisch" rede={rede} stimmung={stimmung} hoehe={Math.round(270 * groesse)} sprechPegel={mundPegel} spricht={stimmung === 'spricht' || r.current.spricht} musik={!!medien?.spielt}
                aktion={aktion} eigene={eigene} nutzerWeg={() => (Date.now() - r.current.zuletzt) / 1000} erfinden={() => socket.send({ type: 'figurErfinden' })} />
            : <AirisModell stimmung={stimmung} hoehe={Math.round(270 * groesse)} mundOffen={mund} themeFarben={conf.themeFarben === true} />)
          : <WolfFigur stimmung={stimmung} pixel={pixel} mundOffen={mund} />}
        <div className={`leiste absolute right-0 top-[18%] flex flex-col gap-1 ${tippt ? 'an' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <button className="fknopf" title="Mit AIRIS schreiben" onClick={() => { setTippt(true); aktiv(); }}><IChat groesse={16} /></button>
          <button className="fknopf" title="Tanzen" onClick={() => setStimmung('tanzt', 5000)}><INote groesse={16} /></button>
          <button className="fknopf" title="Mini-Spiele: Tic-Tac-Toe, Vier gewinnt, Schere-Stein-Papier, Schach" onClick={() => void spieleUmschalten(!spiele)}><IGamepad groesse={17} /></button>
          <button className="fknopf" title="Ausblenden (Einstellungen → Desktop-Figur)" onClick={() => socket.send({ type: 'begleiterSetzen', einstellung: { an: false } })}><IX groesse={15} /></button>
        </div>
      </div>
      {player && (
        <div className="player flex items-center gap-1.5 rounded-xl px-2.5 mt-1 text-[12px]" style={{ height: PLAYER_H - 6, width: Math.min(270, BREITE * groesse - 10) }} title={medien?.app}>
          <INote groesse={14} className="text-accent shrink-0" />
          <span className="flex-1 truncate">{medien!.titel}{medien!.kuenstler ? ` – ${medien!.kuenstler}` : ''}</span>
          <button className="opacity-75 hover:opacity-100 hover:text-accent transition-colors" title="Zurück" onClick={() => socket.send({ type: 'medienSteuern', aktion: 'zurueck' })}><IZurueck groesse={14} /></button>
          <button className="opacity-75 hover:opacity-100 hover:text-accent transition-colors" title={medien!.spielt ? 'Pause' : 'Abspielen'} onClick={() => socket.send({ type: 'medienSteuern', aktion: 'play_pause' })}>{medien!.spielt ? <IPause groesse={15} /> : <IAbspielen groesse={15} />}</button>
          <button className="opacity-75 hover:opacity-100 hover:text-accent transition-colors" title="Weiter" onClick={() => socket.send({ type: 'medienSteuern', aktion: 'weiter' })}><IWeiter groesse={14} /></button>
        </div>
      )}
      </div>
    </div>
  );
}

export const FIGUR_GROESSE = { breite: RASTER_B, hoehe: RASTER_H };
