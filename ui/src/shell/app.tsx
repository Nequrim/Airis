// Gemeinsamer App-Zustand für Hülle, Seitenleiste und die drei Modi (Chat · Code · Bilder).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SkillAnsicht, Werkzeug, WerkzeugStand, Alles18Stand, LoraInfo, Artefakt, Aufwand, BildStatus, ChatInfo, Einstellungen, GalerieBild, ModelInfo, PullStand, SessionInfo, StatusInfo } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { useUi } from '../lib/ui';
import { erlaubtIn, setzeVram } from '../../../agent-host/src/katalog';

export type Modus = 'chat' | 'code' | 'bilder';
const MODI_GUELTIG: Modus[] = ['chat', 'code', 'bilder'];
/** Gespeicherter Modus aus älteren Versionen (Schnitt/Anime gibt es nicht mehr – läuft jetzt über den Chat) → Chat. */
export const gueltigerModus = (m: unknown): Modus => (MODI_GUELTIG.includes(m as Modus) ? (m as Modus) : 'chat');
export type Bereich = 'kid' | 'vorschau' | 'einstellungen' | 'artefakte' | null;
/** Etwas, das in das Eingabefeld eines Modus übernommen werden soll (z. B. Bild aus der Galerie). */
export interface Einfuegen { ziel: 'chat' | 'code' | 'bilder'; text?: string; bild?: string; n: number }

const lies = <T,>(k: string, std: T): T => { try { const v = localStorage.getItem(k); return v === null ? std : JSON.parse(v); } catch { return std; } };
const schreib = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* egal */ } };
export const neuerSchluessel = (p = 'chat') => `${p}-${Math.random().toString(36).slice(2, 10)}`;

interface AppKontext {
  modus: Modus; setModus: (m: Modus) => void;
  bereich: Bereich; setBereich: (b: Bereich) => void;
  seitenleiste: boolean; setSeitenleiste: (b: boolean) => void;
  verbunden: boolean; models: ModelInfo[]; modelleGeladen: boolean; status?: StatusInfo;
  modell: (m: Modus) => string; setModell: (m: Modus, name: string) => void;
  aufwand: (m: Modus) => Aufwand; setAufwand: (m: Modus, a: Aufwand) => void;
  projekte: string[]; projekt?: string; setProjekt: (p?: string) => void;
  sitzungen: Record<string, SessionInfo[]>;
  codeAktiv: string; setCodeAktiv: (k: string) => void;
  chats: ChatInfo[]; chatAktiv: string; setChatAktiv: (id: string) => void;
  bilder: GalerieBild[]; bildStatus?: BildStatus; artefakte: Artefakt[];
  einfuegen: Einfuegen | null; schickeAn: (ziel: Einfuegen['ziel'], e: { text?: string; bild?: string }) => void;
  maxTps: number; meldeTps: (tps: number) => void;
  /** Titel des aktuell offenen Gesprächs (für die Titelzeile) */
  titel: string;
  /** 18+-Modus */
  erwachsen: boolean; bestaetigt: boolean; setzeErwachsen: (an: boolean) => void; einst: Einstellungen;
  modelle18: Record<string, boolean>; pulls: PullStand[];
  /** Anzahl im 18+-Modus erstellter Bilder/Videos, die gerade ausgeblendet sind */
  versteckt: number;
  alles18?: Alles18Stand; loras: LoraInfo[]; loraFehler: string;
  /** Grafikspeicher (GB), nach dem der Modell-Katalog gewählt ist */
  katalogStand: number;
  /** freier Speicherplatz (GB) laut letztem Hardware-Scan */
  freiGB: number | null;
  /** Skill-Tree */
  skills: SkillAnsicht[]; aeste: { id: string; name: string; icon: string }[]; eigeneSkills: string[]; werkzeuge?: Record<Werkzeug, WerkzeugStand>;
}
const Ctx = createContext<AppKontext>(null!);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [modus, setModusRoh] = useState<Modus>(() => gueltigerModus(lies('airis.modus', 'chat')));
  const [bereich, setBereich] = useState<Bereich>(null);
  const [seitenleiste, setSeitenleiste] = useState(() => lies('airis.seitenleiste', true));
  const [verbunden, setVerbunden] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelleGeladen, setModelleGeladen] = useState(false);
  const [status, setStatus] = useState<StatusInfo>();
  const [modelle, setModelle] = useState<Record<string, string>>(() => lies('airis.modelle', { code: lies('lc.model', '') }));
  const [aufwaende, setAufwaende] = useState<Record<string, Aufwand>>(() => lies('airis.aufwand', { chat: 'mittel', code: 'mittel' }));
  const [projekte, setProjekte] = useState<string[]>([]);
  const [projekt, setProjektRoh] = useState<string | undefined>(() => lies<string | undefined>('airis.projekt', undefined) ?? (localStorage.getItem('lc.project') ?? undefined));
  const [sitzungen, setSitzungen] = useState<Record<string, SessionInfo[]>>({});
  const [codeAktiv, setCodeAktiv] = useState(() => neuerSchluessel());
  const [chats, setChats] = useState<ChatInfo[]>([]);
  const [chatAktiv, setChatAktiv] = useState(() => neuerSchluessel('c'));
  const [bilder, setBilder] = useState<GalerieBild[]>([]);
  const [bildStatus, setBildStatus] = useState<BildStatus>();
  const [artefakte, setArtefakte] = useState<Artefakt[]>([]);
  const [einfuegen, setEinfuegen] = useState<Einfuegen | null>(null);
  const [maxTps, setMaxTps] = useState(() => lies('airis.maxTps', 60));
  const [einst, setEinst] = useState<Einstellungen>({ erwachsen: false, bestaetigt: false });
  const [modelle18, setModelle18] = useState<Record<string, boolean>>({});
  const [pulls, setPulls] = useState<PullStand[]>([]);
  const [alles18, setAlles18] = useState<Alles18Stand>();
  const [loras, setLoras] = useState<LoraInfo[]>([]);
  const [skills, setSkills] = useState<SkillAnsicht[]>([]);
  /** Grafikspeicher, nach dem der Modell-Katalog gewählt ist (Änderung zeichnet Composer/Katalog neu). */
  const [katalogStand, setKatalogStand] = useState(0);
  const [freiGB, setFreiGB] = useState<number | null>(null);
  const [aeste, setAeste] = useState<{ id: string; name: string; icon: string }[]>([]);
  const [eigeneSkills, setEigeneSkills] = useState<string[]>([]);
  const [werkzeuge, setWerkzeuge] = useState<Record<Werkzeug, WerkzeugStand>>();
  const ui = useUi();
  const [loraFehler, setLoraFehler] = useState('');
  const projektRef = useRef(projekt); projektRef.current = projekt;

  const setModus = useCallback((m: Modus) => { setModusRoh(m); setBereich(null); schreib('airis.modus', m); }, []);
  const setProjekt = useCallback((p?: string) => { setProjektRoh(p); schreib('airis.projekt', p ?? null); setCodeAktiv(neuerSchluessel()); }, []);
  useEffect(() => { schreib('airis.seitenleiste', seitenleiste); }, [seitenleiste]);

  useEffect(() => {
    const offConn = socket.onConn((ok) => {
      setVerbunden(ok);
      if (ok) for (const t of ['listModels', 'listProjects', 'status', 'chatListe', 'bilderListe', 'bildStatus', 'artefakte', 'einstellungen', 'lorasListe', 'skillBaum', 'hardware'] as const) socket.send({ type: t });
    });
    const off = socket.on((m) => {
      switch (m.type) {
        case 'models': setModels(m.models); setModelleGeladen(true); break;
        case 'projects':
          setProjekte(m.projects);
          if (m.selected) setProjekt(m.selected);
          // Noch kein (gültiges) Projekt gewählt → erstes nehmen
          else setProjektRoh((cur) => (cur && m.projects.includes(cur) ? cur : m.projects[0]));
          for (const p of m.projects) socket.send({ type: 'listSessions', cwd: p });
          break;
        case 'sessions': setSitzungen((s) => ({ ...s, [m.cwd]: m.sessions })); break;
        case 'status': setStatus(m.status); break;
        case 'chatListe': setChats(m.chats); break;
        case 'bilder': setBilder(m.bilder); break;
        case 'bildStatus': setBildStatus(m.status); break;
        case 'artefakte': setArtefakte(m.liste); break;
        case 'loras': setLoras(m.loras); setLoraFehler(''); break;
        case 'hardware': if (m.katalogVram) { setzeVram(m.katalogVram); setKatalogStand(m.katalogVram); } if (m.hardware) setFreiGB(m.hardware.freiGB); break;
        case 'modellInventar': setFreiGB(m.freiGB); break;
        case 'skillBaum': setSkills(m.skills); setAeste(m.aeste); setEigeneSkills(m.eigene); setWerkzeuge(m.werkzeuge); break;
        case 'loraFehler': setLoraFehler(m.fehler); break;
        case 'einstellungen': setEinst(m.einstellungen); setPulls(m.pulls); if (m.alles18) setAlles18(m.alles18); if (Object.keys(m.modelle18).length) setModelle18(m.modelle18); break;
        case 'turnEnd': if (projektRef.current) socket.send({ type: 'listSessions', cwd: projektRef.current }); break;
      }
    });
    socket.start();
    const t = setInterval(() => { if (!document.hidden) socket.send({ type: 'status' }); }, 4000);
    return () => { off(); offConn(); clearInterval(t); };
  }, [setProjekt, ui]);

  // Standard ist „Automatisch“ (= Katalog: ein Modell pro Aufwand-Stufe). Ein gewähltes Modell bleibt nur, wenn es
  // noch existiert und im Fenster erlaubt ist (Code: nur Code-Modelle).
  const modell = useCallback((m: Modus) => {
    const w = modelle[m];
    if (w && w !== 'auto' && models.some((x) => x.name === w) && (m === 'bilder' || erlaubtIn(m, w))) return w;
    return 'auto';
  }, [modelle, models]);
  const setModell = useCallback((m: Modus, name: string) => setModelle((x) => { const n = { ...x, [m]: name }; schreib('airis.modelle', n); return n; }), []);
  const aufwand = useCallback((m: Modus) => aufwaende[m] ?? 'mittel', [aufwaende]);
  const setAufwand = useCallback((m: Modus, a: Aufwand) => setAufwaende((x) => { const n = { ...x, [m]: a }; schreib('airis.aufwand', n); return n; }), []);

  const schickeAn = useCallback((ziel: Einfuegen['ziel'], e: { text?: string; bild?: string }) => {
    setEinfuegen({ ziel, ...e, n: Date.now() });
    setModus(ziel);
  }, [setModus]);
  const meldeTps = useCallback((tps: number) => setMaxTps((x: number) => { if (tps > x) { schreib('airis.maxTps', tps); return tps; } return x; }), []);

  const titel = useMemo(() => {
    if (bereich) return { kid: 'AIRIS-KID', vorschau: 'Vorschau & Prozesse', einstellungen: 'Einstellungen', artefakte: 'Artefakte', skills: 'Skill-Tree' }[bereich];
    if (modus === 'chat') return chats.find((c) => c.id === chatAktiv)?.titel ?? 'Neuer Chat';
    if (modus === 'code') return (projekt && sitzungen[projekt]?.find((s) => s.sessionId === codeAktiv)?.title) || (projekt ? projekt.split(/[\\/]/).pop()! : 'Code');
    return 'Bilder';
  }, [bereich, modus, chats, chatAktiv, projekt, sitzungen, codeAktiv]);

  const setzeErwachsen = useCallback((an: boolean) => { setEinst((e) => ({ ...e, erwachsen: an, bestaetigt: e.bestaetigt || an })); socket.send({ type: 'setzeErwachsen', an }); }, []);
  // Im 18+-Modus erstellte Bilder/Videos nur zeigen, wenn der Modus an ist
  const sichtbareBilder = useMemo(() => (einst.erwachsen ? bilder : bilder.filter((b) => !b.erwachsen)), [bilder, einst.erwachsen]);

  const wert: AppKontext = {
    modus, setModus, bereich, setBereich, seitenleiste, setSeitenleiste, verbunden, models, modelleGeladen, status,
    modell, setModell, aufwand, setAufwand, projekte, projekt, setProjekt, sitzungen, codeAktiv, setCodeAktiv,
    chats, chatAktiv, setChatAktiv, bilder: sichtbareBilder, bildStatus, artefakte, einfuegen, schickeAn, maxTps, meldeTps, titel,
    einst, erwachsen: einst.erwachsen, bestaetigt: einst.bestaetigt, setzeErwachsen, modelle18, pulls,
    versteckt: bilder.length - sichtbareBilder.length,
    alles18, loras, loraFehler, skills, aeste, eigeneSkills, werkzeuge, katalogStand, freiGB,
  };
  return <Ctx.Provider value={wert}>{children}</Ctx.Provider>;
}

export function vor(ms: number) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} min`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} h`;
  if (s < 86400 * 7) return `vor ${Math.round(s / 86400)} T`;
  return new Date(ms).toLocaleDateString('de-DE');
}
export const ordnerName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
export const dateiUrl = (p: string) => `/api/datei?pfad=${encodeURIComponent(p)}`;
