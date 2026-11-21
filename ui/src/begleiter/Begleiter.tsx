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
import { blasenText, fallSchritte, kommentarAnlass, landePosition, laufWeg, naechstesZiel, werkzeugAnimation, werkzeugText, type LaufZiel, type Stimmung } from './begleiterLogik';
import { GESTEN_CLIP } from './rig/clips';
import { kommentarErlaubt, offenSatz, zwischenKommentar } from '../../../agent-host/src/figurPersona';
import { RASTER_B, RASTER_H, WOLF_CSS, WolfFigur } from './WolfFigur';
import { AirisModell, MODELL_CSS } from './AirisModell';
import { Spiele } from './Spiele';
import { abonniereHoeren, setzeUnterbrechen, starteZuhoeren, stoppeZuhoeren, useSprachBestaetigung, type HoerStand } from '../lib/sprachsteuerung';
import { setzeHoerTon } from '../lib/hoerTon';
import { IAbspielen, IAuge, IChat, IGamepad, IMikro, INote, IPause, IStopp, IWeiter, IWellen, IX, IZurueck } from '../ui/icons';
import { useVerhalten } from './verhalten/useVerhalten';
import { ausserhalb, bereichGeaendert, fensterAufMonitor, fensterUnterIhr, istEigenesFenster, istVollbild, perchWiederfinden, rueckzugSchritt, type StapelFenster } from './desktopLogik';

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
/** Alle sichtbaren Fenster, oberstes zuerst (Windows; sonst leer → null = nicht verfügbar, alter Weg über das aktive Fenster) */
const fensterStapel = async (): Promise<StapelFenster[] | null> => { try { const s = (await T?.core?.invoke('fenster_stapel')) as StapelFenster[] | undefined; return s?.length ? s : null; } catch { return null; } };
/** Arbeitsbereich ihres Monitors (ohne Taskleiste) + der ganze Monitor (für die Vollbild-Erkennung). Steht sie auf keinem
 *  Monitor mehr (abgesteckt), gilt der Hauptmonitor – dann holt `landen` sie dorthin zurück. */
async function arbeitsbereich() {
  const m = (await T?.window?.currentMonitor?.().catch(() => null)) ?? (await T?.window?.primaryMonitor?.().catch(() => null));
  if (!m) return null;
  const w = m.workArea ?? { position: m.position, size: { width: m.size.width, height: m.size.height - Math.round(48 * m.scaleFactor) } };
  return { x: w.position.x, y: w.position.y, b: w.size.width, h: w.size.height, voll: { x: m.position.x, y: m.position.y, b: m.size.width, h: m.size.height } };
}

const BREITE = 300, HOEHE = 480, FUSS = 8, PLAYER_H = 44, SPIELE_B = 430;   // logische Fenstergröße; FUSS = Abstand Pfoten → Fensterunterkante
const CHAT = 'begleiter';

export function Begleiter() {
  const [conf, setConf] = useState<BegleiterEinstellung>({ an: false });
  // Verhaltens-Engine (0.19 Paket 4): Ereignisse rein → Stimmung, Tätigkeit und Gesten raus (verhalten/)
  const verhalten = useVerhalten();
  const { stimmung, taetigkeit, sende, zeige } = verhalten;
  const [blase, setBlase] = useState('');
  const [tippt, setTippt] = useState(false);
  const [eingabe, setEingabe] = useState('');
  const [mund, setMund] = useState(false);
  const [herzen, setHerzen] = useState<number[]>([]);
  const [spiele, setSpiele] = useState(false);
  const [medien, setMedien] = useState<{ titel?: string; kuenstler?: string; app?: string; spielt: boolean } | null>(null);
  const [hoer, setHoer] = useState<HoerStand>({ zustand: 'aus' });
  const [karte, setKarte] = useState<{ id: string; text: string } | null>(null);
  /** sie hat (auf Bitte) aufs aktive Fenster geschaut – Auge kurz zeigen (Paket 7) */
  const [geschaut, setGeschaut] = useState(0);
  const [aufgabeLaeuft, setAufgabeLaeuft] = useState(false);
  const aufgabeRef = useRef(false);
  aufgabeRef.current = aufgabeLaeuft;
  const [eigene, setEigene] = useState<Record<string, Clip>>({});
  const [rede, setRede] = useState<{ text: string; nr: number } | null>(null);
  const [auftritt, setAuftritt] = useState<{ richtung: 1 | -1; nr: number } | null>(null);
  const [richtung, setRichtung] = useState<1 | -1>(1);
  const player = !!medien?.titel && !spiele;
  const r = useRef({ wartendeRede: null as string | null, zuletzt: Date.now(), sitzt: false, perch: null as [number, number, number, number] | null, perchRoh: null as [number, number, number, number] | null, antwort: '', sichtbar: false, blaseZeit: 0, spricht: false, player: false,
    // Dialog mit ihrem eigenen Modell: Antwort-Id, Nachschlagen, Ergebnis; „erst reden, dann handeln“
    dialogId: '', ergebnisId: '', nachschlagen: '', oeffnen: null as { id: string; ziel: string } | null, nachSprechen: null as (() => void) | null, sprachGestartet: false,
    kommentar: null as { zeit: number; anlass: string } | null, letzteEingabe: '', laeuft: false, laufStopp: false, pruefe: false,
    // Desktop (Paket 6): zuletzt gesehener Arbeitsbereich, Vollbild-Rücksicht
    bereich: null as { x: number; y: number; b: number; h: number } | null, rueckzug: { aktiv: false, zaehler: 0 }, rustVollbild: false, naechsterLauf: Date.now() + 20_000, zurArbeit: false });
  r.current.player = player;
  const groesse = conf.groesse ?? 1;

  const aktiv = () => { r.current.zuletzt = Date.now(); };
  /** Kurze Reaktion (freut, winkt, tanzt, glitch …) – danach entscheidet die Engine wieder selbst (kein eigener Timer). */
  const reagiere = useCallback((s: Stimmung, dauerMs: number) => { aktiv(); sende('EMOTION_CHANGED', { stimmung: s, dauerMs }); }, [sende]);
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
    const [pos, gr, arbeit, roh, stapel, skala] = await Promise.all([fenster.outerPosition(), fenster.outerSize(), arbeitsbereich(), aktivesFenster(), fensterStapel(), fenster.scaleFactor()]);
    if (!arbeit) return;
    const fuss = (FUSS + (r.current.player ? PLAYER_H : 0)) * skala * groesse;
    // Zuerst das Fenster UNTER ihr (Windows, Stapel-Reihenfolge, Oberkante sichtbar) – sonst wie bisher das aktive.
    // Nur Fenster auf ihrem Monitor – und nie ihr eigenes (nach Ziehen/Streicheln ist sie selbst vorn).
    const unter = stapel ? fensterUnterIhr(stapel, pos.x + gr.width / 2, pos.y + gr.height - fuss, arbeit) : null;
    const akt = unter?.fenster ?? (istEigenesFenster(roh, pos, gr) ? null : fensterAufMonitor(roh, arbeit));
    const ziel = landePosition({ x: pos.x, y: pos.y, b: gr.width, h: gr.height }, akt, arbeit, fuss);
    r.current.sitzt = ziel.sitzt; r.current.perch = ziel.sitzt ? akt : null;
    r.current.perchRoh = ziel.sitzt && unter && akt === unter.fenster ? unter.roh : null;
    if (sanft && ziel.y > pos.y + 4) {
      sende('AVATAR_POSITION_CHANGED', { art: 'faellt' });
      for (const y of fallSchritte(pos.y, ziel.y)) { await fenster.setPosition(physisch(ziel.x, y)); await new Promise((res) => setTimeout(res, 16)); }
      sende('AVATAR_POSITION_CHANGED', { art: 'gelandet' });
    } else { await fenster.setPosition(physisch(ziel.x, ziel.y)); sende('AVATAR_POSITION_CHANGED', { art: 'steht' }); }
    sende('DESKTOP_WINDOW_CHANGED', { sitztAuf: ziel.sitzt });
  }, [groesse, sende]);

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
        reagiere('winkt', 2500); sag('Hallo! Ich bin jetzt auf deinem Desktop.', 5000);
      })();
    } else if (!conf.an && r.current.sichtbar) {
      r.current.sichtbar = false;
      if ((conf.modell ?? 'cyber') === 'cyber') { setAuftritt({ richtung: -1, nr: Date.now() }); window.setTimeout(() => { if (!r.current.sichtbar) void fenster.hide(); }, 2400); }
      else void fenster.hide();
    }
    void fenster.setIgnoreCursorEvents(!!conf.durchklicken);
  }, [conf.an, conf.durchklicken, landen, sag, reagiere]);

  // ---------- „Hey AIRIS“: dauerhaft zuhören, solange die Figur da ist ----------
  const sagRef = useRef(sag); sagRef.current = sag;
  // Zuhören → Ereignisse: „nimmt“ = jemand spricht, „erkennt“ = Whisper arbeitet (die Engine zeigt das nur nach dem Weckwort)
  useEffect(() => abonniereHoeren((s) => {
    setHoer(s);
    if (s.zustand === 'nimmt') sende('VOICE_INPUT_STARTED');
    else if (s.zustand === 'erkennt') sende('VOICE_INPUT_FINISHED');
  }), [sende]);
  useEffect(() => {
    if (!conf.an || conf.hoeren === false) { stoppeZuhoeren(); return; }
    void starteZuhoeren({
      weckwort: () => { r.current.laufStopp = true; sende('VOICE_WAKE_WORD_DETECTED'); sagRef.current('Ja?', 6000); },
      befehl: () => {},
      // Mitten im Satz unterbrochen: geplante „danach“-Aktion verwerfen; nicken (Stopp) bzw. aufhorchen macht die Engine
      unterbrochen: (u) => {
        // Angekündigte Handlung noch nicht gelaufen und der Mensch stoppt/korrigiert → Missverständnis lernen (Paket 5)
        if (r.current.nachSprechen && r.current.letzteEingabe && (u.art === 'stopp' || u.art === 'neu'))
          socket.send({ type: 'figurKorrektur', eingabe: r.current.letzteEingabe, ...(u.art === 'neu' ? { korrektur: u.befehl } : {}) });
        r.current.nachSprechen = null; r.current.wartendeRede = null;
        sende('USER_INTERRUPTED', { art: u.art });
        if (u.art === 'stopp' && !aufgabeRef.current) setBlase('');
      },
      meldung: (t, fehler) => { if (fehler) sagRef.current(`Mikrofon: ${t}`, 6000); },
      // „Stopp!“/„Halt!“ ohne „Hey AIRIS“ zählt, solange eine Aufgabe läuft (in kurzen Sätzen verschluckt Whisper das
      // Weckwort manchmal – gemessen bei „Hey AIRIS, stopp.“)
      // Läuft keine Aufgabe, nimmt `ohneWeckwort` nichts an → der Weckwort-Detektor darf vorfiltern
      ohneWeckwortAktiv: () => !!aufgabeRef.current,
      ohneWeckwort: (text) => {
        if (!aufgabeRef.current || !STOPP.test(text.replace(/^[^\p{L}]+/u, ''))) return false;
        socket.send({ type: 'aufgabeStoppen' }); sende('EMOTION_CHANGED', { stimmung: 'ruhe', dauerMs: 0 }); sagRef.current('Okay, ich höre auf.', 4000, true);
        return true;
      },
      ausfuehren: (text) => {
        if (STOPP.test(text.trim())) { socket.send({ type: 'aufgabeStoppen' }); sende('EMOTION_CHANGED', { stimmung: 'ruhe', dauerMs: 0 }); sagRef.current('Okay, ich höre auf.', 4000, true); return true; }
        r.current.antwort = ''; r.current.letzteEingabe = text;
        sende('AI_THINKING_STARTED', { quelle: 'sprache' });
        setBlase('…');
        r.current.dialogId = `d-${Date.now()}`;
        socket.send({ type: 'figurSprechen', id: r.current.dialogId, text });
        return true;
      },
    }).catch(() => sagRef.current('Ich komme nicht ans Mikrofon – erlaubst du es mir?', 8000));
    return () => stoppeZuhoeren();
  }, [conf.an, conf.hoeren, sende]);

  // Bestätigung per Sprache („Ja, bestätigen“) für die Karte der laufenden Aufgabe
  const karteAntwort = useCallback((ja: boolean) => {
    setKarte((k) => { if (k) socket.send({ type: 'permissionResponse', id: k.id, decision: ja ? 'allow' : 'deny', ...(ja ? {} : { message: 'Der Nutzer hat das abgelehnt. Such einen anderen Weg ohne diese Aktion oder hör auf.' }) }); return null; });
    sende('TASK_WAITING_FOR_USER', { id: 'aufgabe', wartet: false });
  }, [sende]);
  useSprachBestaetigung(!!karte, () => karteAntwort(true));

  // ---------- Ereignisse von AIRIS ----------
  useEffect(() => socket.on((m: ServerMsg) => {
    switch (m.type) {
      case 'einstellungen': setConf(m.einstellungen.begleiter ?? { an: false }); setzeHoerTon(m.einstellungen.begleiter?.hoerTon !== false); setzeUnterbrechen(m.einstellungen.begleiter?.unterbrechen !== false); break;
      case 'medien': setMedien(m.stand); break;
      case 'figurAnimationen': setEigene(m.clips); break;
      case 'begleiterAktion': {
        const a = m.aktion;
        if (a === 'sagen') { reagiere('spricht', 3000); sag(m.text ?? '', 10000, true); }
        else if (a === 'winken' || a === 'tanzen' || a === 'freuen' || a === 'glitch') reagiere(a === 'winken' ? 'winkt' : a === 'tanzen' ? 'tanzt' : a === 'freuen' ? 'freut' : 'glitch', a === 'tanzen' ? 6000 : 2500);
        else if (a === 'schlafen') sende('EMOTION_CHANGED', { stimmung: 'schlaeft', dauerMs: 0 });
        else if (a === 'aufwachen') sende('AVATAR_WAKE');
        else if (a === 'zeigen' && (conf.modell ?? 'cyber') === 'cyber') setAuftritt({ richtung: 1, nr: Date.now() });
        else if (a === 'animation' && m.text) { aktiv(); sende('EMOTION_CHANGED', { stimmung: 'ruhe', dauerMs: 0 }); zeige(m.text, 'befehl'); }
        if (m.text && a !== 'sagen' && a !== 'animation') sag(m.text);
        break;
      }
      // eigener Chat der Figur: Antwort in der Sprechblase
      case 'chatDelta':
        if (m.id === CHAT) {
          if (m.textNeu) r.current.antwort = '';
          if (m.text) { r.current.antwort += m.text; sende('AI_RESPONSE_STREAMING'); setBlase(blasenText(r.current.antwort, 400)); r.current.blaseZeit = Date.now(); }
          if (m.werkzeug && 'laeuft' in m.werkzeug) sende('TASK_PROGRESS_UPDATED', { id: 'chat', art: 'chat' });
          aktiv();
        }
        break;
      case 'chatEnde':
        if (m.id === CHAT) {
          const t = m.nachricht?.text || m.fehler || '';
          r.current.antwort = '';
          sende('TASK_COMPLETED', { id: 'chat', leise: true });
          if (r.current.nachschlagen) {
            // Recherche fertig: Ergebnis von ihr selbst kurz und menschlich sagen lassen
            r.current.ergebnisId = `e-${Date.now()}`;
            sende('TASK_COMPLETED', { id: 'suche', leise: true });
            sende('AI_THINKING_STARTED', { quelle: 'text' });
            socket.send({ type: 'figurErgebnis', id: r.current.ergebnisId, ziel: r.current.nachschlagen, status: m.fehler ? 'gescheitert' : 'erledigt', antwort: t });
            r.current.nachschlagen = '';
            break;
          }
          sende('AI_RESPONSE_FINISHED', { fehler: !!m.fehler });
          sag(t, 14000, true);
        }
        break;
      case 'figurOffen': {
        const o = r.current.oeffnen;
        if (!o || o.id !== m.id) break;
        r.current.oeffnen = null;
        // Ergebnis geprüft: wirklich offen → Erfolg (freuen + nicken macht die Engine), sonst übernimmt der Agent
        // Fenster geöffnet: kurz warten, bis es vorn ist, dann hingehen und sich draufsetzen (Paket 6)
        if (m.ok) { sende('TASK_COMPLETED', { id: o.id }); sag(offenSatz(Math.random()), 5000, true, 'freude'); window.setTimeout(() => void laufeLosRef.current(true), 1800); }
        else { sende('TASK_CANCELLED', { id: o.id, leise: true }); sende('TASK_STARTED', { id: 'aufgabe', art: 'aufgabe' }); socket.send({ type: 'aufgabeStarten', ziel: o.ziel, quelle: 'sprache' }); }
        break;
      }
      case 'figurAntwort': {
        const ergebnis = m.id === r.current.ergebnisId;
        if (m.id !== r.current.dialogId && !ergebnis) break;
        aktiv();
        if (m.geschaut) { const nr = Date.now(); setGeschaut(nr); window.setTimeout(() => setGeschaut((g) => (g === nr ? 0 : g)), 8000); }
        if (m.geste && m.geste !== 'keine' && GESTEN_CLIP[m.geste]) zeige(GESTEN_CLIP[m.geste], 'modell');
        if (!ergebnis) sende('USER_INTENT_DETECTED', { art: m.art === 'handeln' && m.programm ? 'oeffnen' : m.art, ...(m.ziel ? { ziel: m.ziel } : {}) });
        sende('AI_RESPONSE_STARTED', {});
        if (ergebnis && m.gefuehl === 'freude') reagiere('freut', 2500);
        const laut = sag(m.sagen, ergebnis ? 14000 : 12000, true, m.gefuehl);
        // Ohne Stimme: nach dem Lesen der Blase fertig (mit Stimme meldet das Vorlesen das Ende)
        if (!laut) window.setTimeout(() => sende('AI_RESPONSE_FINISHED', {}), 2500);
        if (ergebnis) break;
        if (m.art === 'handeln' && m.programm) {
          // Nur öffnen: AIRIS startet es selbst (Startmenü-Suche) – sofort, ohne Agent; klappt es nicht, übernimmt der Agent
          const ziel = m.ziel, programm = m.programm, id = `o-${Date.now()}`;
          nachDemSprechen(() => { r.current.oeffnen = { id, ziel }; sende('TASK_STARTED', { id, art: 'oeffnen', taetigkeit: 'zeigen' }); socket.send({ type: 'figurOeffnen', id, programm }); }, laut);
        } else if (m.art === 'handeln') {
          const ziel = m.ziel;
          nachDemSprechen(() => { sende('TASK_STARTED', { id: 'aufgabe', art: 'aufgabe' }); socket.send({ type: 'aufgabeStarten', ziel, quelle: 'sprache' }); }, laut);
        } else if (m.art === 'nachschlagen') {
          const ziel = m.ziel;
          nachDemSprechen(() => {
            r.current.nachschlagen = ziel; r.current.antwort = '';
            sende('TASK_STARTED', { id: 'suche', art: 'suchen', taetigkeit: 'suchen' });
            socket.send({ type: 'chatSenden', id: CHAT, text: ziel, modell: 'auto', aufwand: 'mittel' });
          }, laut);
        }
        break;
      }
      // Code-Agent – wie Capris Husk Mode: zeigen, was er tut, und Bescheid sagen, wenn er dich braucht
      case 'sdk': {
        const msg = m.msg as { type?: string; message?: { content?: { type: string; name?: string; input?: Record<string, unknown> }[] } };
        if (msg?.type === 'assistant') {
          const werkzeug = msg.message?.content?.find((b) => b.type === 'tool_use');
          if (werkzeug?.name && m.key.startsWith('aufgabe-')) {
            const t = werkzeugAnimation(werkzeug.name);
            sende('TASK_PROGRESS_UPDATED', { id: 'aufgabe', art: 'aufgabe', ...(t ? { taetigkeit: t } : {}) });
            const anlass = kommentarAnlass(werkzeug.name);
            const k = anlass && kommentarErlaubt(r.current.kommentar, anlass, Date.now()) ? zwischenKommentar(anlass, Math.random()) : null;
            // Kommentar nur in der Blase: Die Stimme würde auf 12-GB-Karten das arbeitende Modell aus dem Grafikspeicher drängen
            if (k) { r.current.kommentar = { zeit: Date.now(), anlass: anlass! }; sag(k, 0); } else sag(werkzeugText(werkzeug.name, werkzeug.input), 0);
          } else {
            sende('TASK_PROGRESS_UPDATED', { id: m.key.startsWith('aufgabe-') ? 'aufgabe' : 'agent', art: m.key.startsWith('aufgabe-') ? 'aufgabe' : 'agent' });
            if (werkzeug?.name) sag(`Code-Agent: ${werkzeugText(werkzeug.name, werkzeug.input)}`, 6000);
          }
          aktiv();
        }
        break;
      }
      // „Hey AIRIS“-Aufgabe: Fortschritt, Nachdenken, Ergebnis
      case 'aufgabe': {
        const a = m.aufgabe;
        if (a.status === 'laeuft') {
          setAufgabeLaeuft(true);
          sende('TASK_PROGRESS_UPDATED', { id: 'aufgabe', art: 'aufgabe', schwierig: !!a.schritt?.startsWith('Hat nicht') });
          // zur Arbeit gehen: einmal pro Aufgabe zum aktiven Fenster laufen
          if (!r.current.zurArbeit) { r.current.zurArbeit = true; void laufeLos(true); }
          if (a.schritt) sag(a.gedanke && a.versuch > 0 ? `${a.schritt}\n(${a.gedanke})` : a.schritt, 0, a.versuch > 0 && !a.schritt.startsWith('Hat nicht'));
        } else {
          setAufgabeLaeuft(false); setKarte(null); r.current.zurArbeit = false;
          if (a.status === 'erledigt') sende('TASK_COMPLETED', { id: 'aufgabe', versuche: a.versuch + 1 });
          else if (a.status === 'gescheitert') sende('TASK_FAILED', { id: 'aufgabe' });
          else sende('TASK_CANCELLED', { id: 'aufgabe' });
          // Ergebnis menschlich sagen: ihr eigenes Modell fasst den Bericht in 1–2 Sätze
          r.current.ergebnisId = `e-${Date.now()}`;
          setBlase('…');
          socket.send({ type: 'figurErgebnis', id: r.current.ergebnisId, ziel: a.ziel, status: a.status, antwort: a.antwort ?? '' });
        }
        break;
      }
      case 'aufgabeFehler': reagiere('wartet', 3000); sag(m.text, 8000, true); break;
      case 'permissionCancelled': setKarte((k) => (k?.id === m.id ? null : k)); break;
      case 'permissionRequest':
        if (m.key.startsWith('aufgabe-')) {
          const text = String(m.input.beschreibung ?? m.toolName);
          setKarte({ id: m.id, text });
          sende('TASK_WAITING_FOR_USER', { id: 'aufgabe', wartet: true });
          sag(`Darf ich das? ${text}`, 0, true);
          break;
        }
        sende('TASK_WAITING_FOR_USER', { id: 'agent', wartet: true });
        sag(m.toolName === 'AskUserQuestion' ? 'Der Code-Agent hat eine Frage an dich.' : m.toolName === 'ExitPlanMode' ? 'Der Plan ist fertig – schau ihn dir an.' : 'Der Code-Agent braucht deine Freigabe.', 0, true);
        break;
      case 'turnEnd':
        if (m.key.startsWith('aufgabe-')) break;   // Ergebnis meldet die Aufgabe selbst (nach der Prüfung)
        if (m.error) { sende('TASK_FAILED', { id: 'agent', technisch: true }); sag('Beim Code-Agenten ging etwas schief.', 8000); }
        else { sende('TASK_COMPLETED', { id: 'agent' }); sag('Der Code-Agent ist fertig!', 6000, true); }
        break;
      case 'bildStatus':
        if (m.status.erzeugt?.laeuft) { sende('TASK_PROGRESS_UPDATED', { id: 'bild', art: 'bild' }); if (!blase) sag('Ich male gerade …', 4000); }
        break;
      case 'bildFertig':
        if (m.fehler) sende('TASK_FAILED', { id: 'bild', technisch: true }); else { sende('TASK_COMPLETED', { id: 'bild' }); sag('Dein Bild ist fertig!', 5000); }
        break;
    }
  }), [blase, sag, reagiere, sende, zeige]);

  // ---------- Datei auf die Figur ziehen (Idee nach Capri): AIRIS liest sie bzw. sieht sich das Bild an ----------
  useEffect(() => {
    const webview = T?.webview?.getCurrentWebview?.();
    if (!webview?.onDragDropEvent) return;
    let aus: (() => void) | undefined;
    void webview.onDragDropEvent((e: { payload: { type: string; paths?: string[] } }) => {
      const p = e.payload;
      if (p.type === 'enter' || p.type === 'over') { if (p.type === 'enter') { sende('USER_INTERACTED', { art: 'datei' }); reagiere('freut', 1500); sag('Gib her!', 2000); } return; }
      if (p.type !== 'drop' || !p.paths?.length) return;
      const pfade = p.paths.slice(0, 4);
      const bilder = pfade.filter((x) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(x));
      const dateien = pfade.filter((x) => !bilder.includes(x));
      const text = bilder.length && !dateien.length
        ? 'Was siehst du auf diesem Bild? Beschreib es kurz.'
        : `Lies ${dateien.length > 1 ? 'diese Dateien' : 'diese Datei'} mit datei_lesen und fasse kurz zusammen, worum es geht:\n${dateien.join('\n')}`;
      r.current.antwort = '';
      sende('AI_THINKING_STARTED', { quelle: 'datei' }); setBlase(dateien.length ? `Ich lese ${dateien.map((d) => d.split(/[\\/]/).pop()).join(', ')} …` : 'Ich schau mal …');
      socket.send({ type: 'chatSenden', id: CHAT, text, modell: 'auto', aufwand: 'mittel', ...(bilder.length ? { bilder } : {}) });
    }).then((f: () => void) => { aus = f; }).catch(() => {});
    return () => aus?.();
  }, [sag, reagiere, sende]);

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
    const vorher = r.current.spricht;
    r.current.spricht = !!s.id && s.status !== 'fertig';
    if (r.current.spricht !== vorher) sende(r.current.spricht ? 'AI_RESPONSE_STARTED' : 'AI_RESPONSE_FINISHED', { stimme: true });
    if (r.current.spricht) r.current.sprachGestartet = true;
    if (r.current.nachSprechen && (s.fehler || (r.current.sprachGestartet && !r.current.spricht))) { const f = r.current.nachSprechen; r.current.nachSprechen = null; f(); }
    if (r.current.wartendeRede && (/^Satz 1\//.test(s.status) || s.status === 'System-Stimme' || s.fehler)) { setRede({ text: r.current.wartendeRede, nr: Date.now() }); r.current.wartendeRede = null; }
  }), [sende]);
  useEffect(() => {
    const t = window.setInterval(() => setMund((m) => (stimmung === 'spricht' || r.current.spricht ? !m : false)), 140);
    return () => clearInterval(t);
  }, [stimmung]);

  // ---------- Leben: einschlafen, auf dem Fenster mitfahren, herumlaufen ----------
  useEffect(() => {
    const t = window.setInterval(async () => {
      if (!fenster || !conf.an || r.current.pruefe) return;
      r.current.pruefe = true;
      try { await desktopPruefen(); } finally { r.current.pruefe = false; }
    }, 900);
    // Desktop prüfen (Paket 6): Monitor/Auflösung, Rettung vom abgesteckten Monitor, Vollbild-Rücksicht, auf dem Fenster mitfahren
    async function desktopPruefen() {
      if (!fenster) return;
      const [arbeit, roh, pos, gr] = await Promise.all([arbeitsbereich(), aktivesFenster(), fenster.outerPosition(), fenster.outerSize()]);
      if (!arbeit) return;
      const beschaeftigt = r.current.laeuft || !!druck.current;
      // Auflösung, Skalierung oder Taskleiste geändert → neu landen (nicht mitten im Laufen/Ziehen)
      const geaendert = bereichGeaendert(r.current.bereich, arbeit);
      r.current.bereich = arbeit;
      if ((geaendert || ausserhalb(pos, gr, arbeit)) && !beschaeftigt && !r.current.rueckzug.aktiv) { r.current.sitzt = false; await landen(!geaendert); return; }
      // Vollbild (Video, Spiel) auf ihrem Monitor: Platz machen – ausblenden, danach wieder auftauchen.
      // Windows: das macht die Rust-Wache (Ereignis figur-vollbild) – versteckte Seiten drosseln ihre Timer.
      if (r.current.rustVollbild) { if (r.current.rueckzug.aktiv) return; }
      else if (conf.vollbildAusblenden !== false) {
        const z = rueckzugSchritt(r.current.rueckzug, istVollbild(roh, arbeit.voll));
        const vorher = r.current.rueckzug.aktiv;
        r.current.rueckzug = z;
        if (z.aktiv !== vorher) {
          sende('DESKTOP_WINDOW_CHANGED', { sitztAuf: false });
          if (z.aktiv) { r.current.sitzt = false; await fenster.hide(); }
          else {
            if ((conf.modell ?? 'cyber') === 'cyber') setAuftritt({ richtung: 1, nr: Date.now() });
            await fenster.show(); await landen(true);
          }
          return;
        }
        if (z.aktiv) return;
      } else if (r.current.rueckzug.aktiv) { r.current.rueckzug = { aktiv: false, zaehler: 0 }; await fenster.show(); }
      if (istEigenesFenster(roh, pos, gr)) return;                       // sie wurde angeklickt: nichts ändern
      // Sitzt sie auf einem Fenster aus dem Stapel (Windows): genau dieses wiederfinden – auch wenn es nicht (mehr) das
      // aktive ist. Verschoben → mitfahren; geschlossen/minimiert/maximiert/an ihrer Stelle verdeckt → fallen.
      if (r.current.sitzt && r.current.perchRoh) {
        const stapel = await fensterStapel();
        if (stapel) {
          const alt = r.current.perchRoh;
          const w = perchWiederfinden(stapel, alt, pos.x + gr.width / 2);
          if (!w) { r.current.sitzt = false; r.current.perchRoh = null; await landen(true); }
          else if (w.verschoben) {
            const skala = await fenster.scaleFactor();
            r.current.perchRoh = w.fenster; r.current.perch = fensterAufMonitor(w.fenster, arbeit);
            await fenster.setPosition(physisch(pos.x + (w.fenster[0] - alt[0]), w.fenster[1] - gr.height + (FUSS + (r.current.player ? PLAYER_H : 0)) * skala * groesse));
          }
          return;
        }
      }
      if (r.current.sitzt) {
        const akt = fensterAufMonitor(roh, arbeit);
        const alt = r.current.perch;
        if (!akt) { r.current.sitzt = false; await landen(true); }
        else if (alt && (akt[0] !== alt[0] || akt[1] !== alt[1] || akt[2] !== alt[2])) {
          // Fenster verschoben oder anderes Fenster vorn: mitfahren, wenn sie noch darüber ist – sonst fallen
          const skala = await fenster.scaleFactor();
          const mitte = pos.x + gr.width / 2;
          if (mitte > akt[0] && mitte < akt[2] && akt[1] - gr.height > 0) { r.current.perch = akt; await fenster.setPosition(physisch(pos.x + (akt[0] - alt[0]), akt[1] - gr.height + (FUSS + (r.current.player ? PLAYER_H : 0)) * skala * groesse)); }
          else { r.current.sitzt = false; await landen(true); }
        }
      }
    }
    return () => clearInterval(t);
  }, [conf.an, conf.vollbildAusblenden, conf.modell, groesse, landen, sende]);

  // Vollbild-Rücksicht in Rust (Windows): an/aus melden und auf die Wache hören. Rust versteckt/zeigt das Fenster selbst.
  useEffect(() => {
    const an = !!conf.an && conf.vollbildAusblenden !== false;
    let aus: (() => void) | undefined, weg = false;
    void (async () => {
      try { r.current.rustVollbild = (await T?.core?.invoke('vollbild_ruecksicht', { an })) === true; } catch { r.current.rustVollbild = false; }
      if (!r.current.rustVollbild || !T?.event?.listen) return;
      const f = await T.event.listen('figur-vollbild', (e: { payload: boolean }) => {
        const voll = e.payload === true;
        r.current.rueckzug = { aktiv: voll, zaehler: 0 };
        sende('DESKTOP_WINDOW_CHANGED', { sitztAuf: false });
        if (voll) { r.current.sitzt = false; r.current.perchRoh = null; return; }
        if (!r.current.sichtbar) return;                                  // Figur inzwischen ausgeschaltet
        if ((conf.modell ?? 'cyber') === 'cyber') setAuftritt({ richtung: 1, nr: Date.now() });
        void fenster?.show().then(() => landen(true));                  // Rust zeigt sie schon; nach „Einstellung aus“ zeigt sie sich selbst
      });
      if (weg) f(); else aus = f;
    })();
    return () => { weg = true; aus?.(); };
  }, [conf.an, conf.vollbildAusblenden, conf.modell, landen, sende]);

  // Frei herumlaufen: unten am Bildschirm, aufs aktive Fenster hinauf und wieder herunter – in Laufrichtung gedreht
  const laufeLos = useCallback(async (arbeitet = false) => {
    if (!fenster || r.current.laeuft || druck.current || r.current.rueckzug.aktiv) return;
    const [pos, gr, arbeit, roh, skala] = await Promise.all([fenster.outerPosition(), fenster.outerSize(), arbeitsbereich(), aktivesFenster(), fenster.scaleFactor()]);
    if (!arbeit) return;
    const akt = istEigenesFenster(roh, pos, gr) ? null : fensterAufMonitor(roh, arbeit);
    r.current.laufStopp = false;
    const fuss = (FUSS + (r.current.player ? PLAYER_H : 0)) * skala * groesse;
    const ziel: LaufZiel = naechstesZiel({ x: pos.x, y: pos.y, b: gr.width, h: gr.height }, arbeit, akt, r.current.sitzt, fuss, Math.random, arbeitet);
    const weg = laufWeg(pos, ziel, 140 * skala);
    if (!weg.length) return;
    r.current.laeuft = true;
    // Im Bild schaut sie nach rechts: nach links laufen = gespiegelt
    if (Math.abs(ziel.x - pos.x) > 8) setRichtung(ziel.x < pos.x ? -1 : 1);
    sende('AVATAR_POSITION_CHANGED', { art: ziel.art === 'laufen' ? 'laeuft' : 'faellt' });
    await new Promise((res) => setTimeout(res, 260));                  // erst umdrehen, dann los
    let angehalten = false;
    for (const p of weg) {
      if (druck.current) break;                                        // wird gezogen: sofort aufhören
      // angesprochen („Hey AIRIS“): stehen bleiben und sich dir zuwenden (3D: wieder nach vorn gedreht)
      if (r.current.laufStopp) { angehalten = true; break; }
      await fenster.setPosition(physisch(p.x, p.y));
      await new Promise((res) => setTimeout(res, 16));
    }
    if (angehalten && ziel.art !== 'laufen') {
      // mitten im Sprung angehalten: sauber landen statt in der Luft zu hängen
      r.current.laeuft = false;
      await landen(true);
      return;
    }
    r.current.sitzt = angehalten ? r.current.sitzt && ziel.sitzt : ziel.sitzt; r.current.perch = r.current.sitzt ? akt : null;
    // aufs Fenster hinaufgesprungen: dasselbe Fenster im Stapel merken (dann fährt sie mit, auch wenn es nicht mehr vorn ist)
    r.current.perchRoh = null;
    if (r.current.sitzt) {
      const [p2, st] = await Promise.all([fenster.outerPosition(), fensterStapel()]);
      const u = st ? fensterUnterIhr(st, p2.x + gr.width / 2, p2.y + gr.height - fuss, arbeit, 30) : null;
      if (u) r.current.perchRoh = u.roh;
    }
    // Angekommen: was sie danach tut (weiterarbeiten, ruhen), entscheidet die Engine aus dem Kontext
    sende('AVATAR_POSITION_CHANGED', { art: ziel.art === 'laufen' ? 'steht' : 'gelandet' });
    sende('DESKTOP_WINDOW_CHANGED', { sitztAuf: ziel.sitzt });
    r.current.laeuft = false;
  }, [groesse, sende, landen]);
  const laufeLosRef = useRef(laufeLos); laufeLosRef.current = laufeLos;

  useEffect(() => {
    const t = window.setInterval(() => {
      const jetzt = Date.now();
      if (!fenster || !conf.an || jetzt < r.current.naechsterLauf || verhalten.beschaeftigt() || stimmung !== 'ruhe' || taetigkeit || tippt || spiele || r.current.spricht || r.current.laeuft) return;
      r.current.naechsterLauf = jetzt + 15_000 + Math.random() * 25_000;   // alle 15–40 s
      void laufeLos(false);
    }, 2000);
    return () => clearInterval(t);
  }, [conf.an, stimmung, taetigkeit, tippt, spiele, laufeLos]);

  // ---------- Ziehen, Streicheln, Schreiben ----------
  const druck = useRef<{ x: number; y: number; gezogen: boolean } | null>(null);
  const runter = (e: React.PointerEvent) => { druck.current = { x: e.screenX, y: e.screenY, gezogen: false }; };
  const bewegt = async (e: React.PointerEvent) => {
    const d = druck.current;
    if (!d || d.gezogen || !fenster || Math.hypot(e.screenX - d.x, e.screenY - d.y) < 5) return;
    d.gezogen = true;
    sende('AVATAR_POSITION_CHANGED', { art: 'gezogen' }); r.current.sitzt = false;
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
      aktiv(); sende('USER_INTERACTED', { art: 'streicheln' });
      if (stimmung === 'schlaeft') sag('Oh – hallo! Ich war kurz weg.', 4000);
      else { setHerzen((h) => [...h, Date.now()]); window.setTimeout(() => setHerzen((h) => h.slice(1)), 1500); }
    }
  };
  const senden = () => {
    const t = eingabe.trim();
    if (!t) return;
    setEingabe(''); setTippt(false);
    r.current.antwort = '';
    sende('USER_INTERACTED', { art: 'tippen' }); sende('AI_THINKING_STARTED', { quelle: 'text' }); setBlase('…');
    socket.send({ type: 'chatSenden', id: CHAT, text: t, modell: 'auto', aufwand: 'mittel' });
  };

  const pixel = Math.round(9 * groesse);
  return (
    <div className="begleiter group" style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'flex-end', paddingBottom: FUSS * groesse, userSelect: 'none', overflow: 'hidden' }}
      onMouseEnter={() => { aktiv(); sende('USER_INTERACTED', { art: 'maus' }); }}>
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
      {spiele && <div className="mb-6 mr-2"><Spiele kommentar={(t, st) => { if (st) reagiere(st, 2500); sag(t, 5000); }} schliessen={() => void spieleUmschalten(false)} /></div>}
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
        {geschaut > 0 && (
          <span className="hoer aktiv absolute left-1 top-[26%] select-none" title="Sie hat gerade auf dein aktives Fenster geschaut (Bild schon gelöscht)"><IAuge groesse={16} /></span>
        )}
        {aufgabeLaeuft && (
          <button className="fknopf absolute left-0 bottom-[8%] !w-auto px-2 text-[11px]" title="Aufgabe abbrechen (oder „Hey AIRIS, stopp“)" onPointerDown={(e) => e.stopPropagation()} onClick={() => socket.send({ type: 'aufgabeStoppen' })}><IStopp groesse={13} /> Stopp</button>
        )}
        {herzen.map((h, i) => <span key={h} className="herz text-lg" style={{ left: `${40 + i * 12}%`, top: -10 }}>♥</span>)}
        {(conf.modell ?? 'cyber') === 'cyber'
          ? <RigFigur profil="cyber" drei={conf.darstellung !== '2d'} stimmung={stimmung} hoehe={Math.round(270 * groesse)} sprechPegel={mundPegel} mundForm={mundForm} spricht={stimmung === 'spricht' || r.current.spricht} musik={!!medien?.spielt}
              aktion={verhalten.aktion} rede={rede} auftritt={auftritt} taetigkeit={taetigkeit} richtung={richtung} eigene={eigene} nutzerWeg={() => (Date.now() - r.current.zuletzt) / 1000} erfinden={() => socket.send({ type: 'figurErfinden' })} />
          : (conf.modell ?? 'cyber') === 'airis'
          ? (conf.lebendig !== false && !conf.themeFarben
            ? <RigFigur profil="klassisch" rede={rede} stimmung={stimmung} hoehe={Math.round(270 * groesse)} sprechPegel={mundPegel} spricht={stimmung === 'spricht' || r.current.spricht} musik={!!medien?.spielt}
                aktion={verhalten.aktion} eigene={eigene} nutzerWeg={() => (Date.now() - r.current.zuletzt) / 1000} erfinden={() => socket.send({ type: 'figurErfinden' })} />
            : <AirisModell stimmung={stimmung} hoehe={Math.round(270 * groesse)} mundOffen={mund} themeFarben={conf.themeFarben === true} />)
          : <WolfFigur stimmung={stimmung} pixel={pixel} mundOffen={mund} />}
        <div className={`leiste absolute right-0 top-[18%] flex flex-col gap-1 ${tippt ? 'an' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <button className="fknopf" title="Mit AIRIS schreiben" onClick={() => { setTippt(true); aktiv(); }}><IChat groesse={16} /></button>
          <button className="fknopf" title="Tanzen" onClick={() => reagiere('tanzt', 5000)}><INote groesse={16} /></button>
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
