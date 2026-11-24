// Gemeinsames Protokoll zwischen agent-host und UI (WebSocket, JSON).
export type PermissionMode = 'default' | 'acceptEdits' | 'plan';

export interface ModelInfo { name: string; sizeGB: number; ctx: number | null; recommended?: 'default' | 'quality'; denkt?: boolean; sieht?: boolean; werkzeuge?: boolean }
/** Aufwand = wie viel das Modell vor der Antwort nachdenken darf. */
export type Aufwand = 'niedrig' | 'mittel' | 'hoch' | 'max';
export interface ChatInfo { id: string; titel: string; aktualisiert: number; modell?: string }
export interface ChatWerkzeug { name: string; info: string; ok?: boolean; laeuft?: boolean }
/** Ergebnis-/Rückfrage-Karten im Chat-Verlauf (Video, Anime, Unteragent, Bestätigung langer Aufträge). */
export type ChatKarte =
  | { id: string; art: 'video'; titel: string; datei?: string; laeuft?: boolean; fehler?: string }
  | { id: string; art: 'anime'; projektId: string }
  | { id: string; art: 'unteragent'; rolle: string; aufgabe: string; ergebnis?: string; laeuft?: boolean; schritte?: string[] }
  | { id: string; art: 'bestaetigen'; titel: string; text: string; knopf: string; aktion: ClientMsg; erledigt?: boolean; ergebnis?: string }
  | { id: string; art: 'datei'; titel: string; datei: string }
  /** 3D-Modell mit TRELLIS.2: Fortschritt, danach drehbare Vorschau */
  | { id: string; art: 'modell3d'; titel: string; laeuft?: boolean; anteil?: number; text?: string; datei?: string; bild?: string; fehler?: string };
export interface ChatNachricht { rolle: 'user' | 'assistant'; text: string; denken?: string; bilder?: string[]; werkzeuge?: ChatWerkzeug[]; karten?: ChatKarte[]; tps?: number; sekunden?: number; modell?: string; fehler?: string }
export interface GalerieBild { datei: string; prompt: string; seed: number; breite: number; hoehe: number; schritte: number; erstellt: number; art?: 'bild' | 'video'; erwachsen?: boolean; frames?: number; loras?: string[]; quelle?: string; sekunden?: number; team?: { modus: string; modell: string; note?: number; begruendung?: string }; herkunft?: string }
/** Desktop-Figur (AIRIS als animierter Begleiter auf dem Desktop, Idee nach Capri) */
export interface BegleiterEinstellung { an: boolean; laut?: boolean; durchklicken?: boolean; groesse?: number; /** 'cyber' = Haupt-Avatar ab 0.17 (Cyber-Wolfsmädchen), 'airis' = klassisches Pixel-Wolfsmädchen, 'eiswolf' = Pixel-Maskottchen */ modell?: 'cyber' | 'airis' | 'eiswolf'; /** Blautöne in die Akzentfarbe des Themes umfärben (Standard aus = Original-Blau) */ themeFarben?: boolean; /** Lebendige Figur (Rig mit Animationen) statt der einfachen; Standard an */ lebendig?: boolean; /** Immer auf „Hey AIRIS“ hören, solange die Figur da ist (Standard an) */ hoeren?: boolean; /** Kurzer Ton, sobald sie nach „Hey AIRIS“ zuhört (Standard an) */ hoerTon?: boolean; /** Man darf sie unterbrechen, während sie spricht (Standard an) */ unterbrechen?: boolean; /** Weckwort-Detektor (openWakeWord) vor der Erkennung: Empfindlichkeit, „aus“ = nur Textprüfung (Standard mittel) */ weckwort?: 'aus' | 'niedrig' | 'mittel' | 'hoch'; /** Cyber-Avatar als 3D-Modell (Standard) oder als 2D-Figur */ darstellung?: '3d' | '2d'; /** Bei Vollbild (Video, Spiel) auf ihrem Monitor ausblenden und danach wieder auftauchen (Standard an) */ vollbildAusblenden?: boolean; /** Bildschirm-Wahrnehmung (opt-in, Standard aus): nur aktives Fenster, bzw. auf Bitte hinschauen */ bildschirm?: 'aus' | 'fenster' | 'sehen' }
/** „Hey AIRIS, …“-Aufgabe: AIRIS handelt auf dem PC, prüft, denkt bei Misserfolg nach und versucht es anders */
export interface Aufgabe { id: string; ziel: string; quelle: 'sprache' | 'text'; status: 'laeuft' | 'erledigt' | 'gescheitert' | 'abgebrochen'; versuch: number; versuche: { strategie: string; erreicht: boolean; problem?: string }[]; start: number; ende?: number; schritt?: string; gedanke?: string; antwort?: string; stopp?: boolean; abgelehnt?: boolean }
/** AIRIS' eigener PC (Windows Sandbox / Hyper-V-VM) */
export interface VmStand { voraussetzung: { firmware: boolean; sandbox: boolean; hyperv: boolean; windowsPro: boolean; amd: boolean } | null; schritte: { sandbox: string[]; vm: string[] }; sandbox: { bereit: boolean }; vm: { ip?: string }; skript?: string; meldung?: string }
export type BegleiterAktion = 'zeigen' | 'verstecken' | 'winken' | 'tanzen' | 'schlafen' | 'aufwachen' | 'freuen' | 'glitch' | 'sagen' | /** Bewegung abspielen, text = Name */ 'animation';
export interface Einstellungen { erwachsen: boolean; bestaetigt: boolean; kontext?: 'schnell' | 'maximum'; kontextLaeuft?: boolean; begleiter?: BegleiterEinstellung; /** Code-Agent: vor „fertig“ Typprüfung/Tests laufen lassen (Standard an) */ codePruefen?: boolean; /** Code-Agent: schlankes Profil – nur passende Skills/Werkzeuge (Etappe 2, nach Messung) */ codeSchlank?: boolean; /** Avatar-Umstellung auf „AIRIS Cyber“ erledigt (0.17) */ avatar017?: boolean }
export interface PullStand { tag: string; groesse: string; laeuft: boolean; text: string; geladen: number; gesamt: number; fehler?: string }
export type Paket = 'bild' | 'bild18' | 'video';
/** ok: true = in Ordnung, false = Problem, null = nur Hinweis */
export interface Pruefung { name: string; ok: boolean | null; info: string }
export interface Auftrag { id: string; titel: string; prompt: string; projekt: string; uhrzeit: string; wiederholung: 'einmal' | 'taeglich'; aktiv: boolean; zuletzt?: number; laeuft?: boolean; ergebnis?: string; fehler?: string }
export type Werkzeug = 'blender' | 'ffmpeg' | 'whisper' | 'godot';
export interface WerkzeugStand { installiert: boolean; laeuft: boolean; text: string; geladen: number; gesamt: number; fehler?: string; gb: number }
export interface SkillAnsicht { id: string; name: string; ast: string; icon: string; beschreibung: string; eltern?: string; stufeNoetig?: number; wurzel?: boolean; manuell?: boolean; braucht?: string[]; werkzeuge?: string[]; xp: number; stufe: number; aktiv: boolean; frei: boolean; bereit: boolean }
export type { Gpu, Hardware, GpuEinstellung, InstanzPlan } from './hardwareLogik.js';
import type { Hardware, GpuEinstellung, InstanzPlan } from './hardwareLogik.js';
import type { Sprachmodell } from './katalog.js';
/** Einrichtungs-Assistent: ein Schritt je Teil (Treiber/Programme/Modelle), mit Zustimmung des Nutzers */
export interface EinrichtungPunkt { id: string; gruppe: 'system' | 'programm' | 'modell' | 'werkzeug'; name: string; zweck: string; gb?: number; status: 'fehlt' | 'ok' | 'laeuft' | 'fehler' | 'manuell'; text?: string; geladen?: number; gesamt?: number; empfohlen: boolean; link?: string }
export interface EinrichtungStand { punkte: EinrichtungPunkt[]; erledigt: boolean; laeuft: boolean }
export interface Alles18Stand { laeuft: boolean; schritt: number; schritte: number; text: string; fehler: string[] }
export type { LoraInfo } from './lorasLogik.js';
export type { FeintuningStand, FeintuningAuftrag, FeintuningQuellen, DatenUebersicht, FtModell, BasisId, TrainingsPlan } from './feintuningLogik.js';
import type { FeintuningStand, FeintuningAuftrag, FeintuningQuellen, DatenUebersicht, BasisId } from './feintuningLogik.js';
export type { Fakt, FaktArt } from './gedaechtnisLogik.js';
export type { Lektion } from './lektionenLogik.js';
export type { DesktopFaehigkeiten } from './bildschirmLogik.js';
import type { DesktopFaehigkeiten } from './bildschirmLogik.js';
import type { Fakt } from './gedaechtnisLogik.js';
import type { Lektion } from './lektionenLogik.js';
export type { OffloadArt, VerbundEinstellung, BenchErgebnis, BenchKonfig, Entscheidung, KartenPlan } from './gpuVerbundLogik.js';
import type { OffloadArt, VerbundEinstellung, BenchErgebnis, Entscheidung } from './gpuVerbundLogik.js';
/** GPU-Verbund: Einstellung + Plan je Sprachmodell (passt es komplett in die GPUs, was würde sonst passieren). */
export interface VerbundStand {
  einstellung: VerbundEinstellung;
  /** Summe aller gewählten Karten */ gesamtMiB: number; belegtMiB: number;
  plaene: { modell: string; kontext: number; geladen: boolean; entscheidung: Entscheidung }[];
  /** welche Modelle zusammen geladen bleiben können */ belegung: { bleiben: string[]; nichtGleichzeitig: string[] };
  warnungen: string[];
  ram: { gesamtGB: number; freiGB: number }; cpuLast: number;
  /** Tokens/s der letzten Antwort (Chat) */ letzteTokS?: number;
}
export interface BenchStand { laeuft: boolean; modell?: string; schritt: number; von: number; text: string; ergebnisse: BenchErgebnis[]; beste?: string; bericht?: string; fehler?: string }
/** Note der Jury-KI für einen Kandidaten (1–10). */
export interface TeamNote { kandidat: number; gesamt: number; prompt: number; anatomie: number; stil: number; fehler: number; figur?: number; begruendung: string; schwaechen: string[] }
export interface TeamKandidat { modell: string; datei?: string; note?: TeamNote; gewinner?: boolean }
export interface TeamStand { laeuft: boolean; phase: string; text: string; kandidaten: TeamKandidat[]; abschnitt?: { nr: number; von: number } }
export interface PaketStand { id: 'ltx' | 's2v' | 'anima' | 'flux2' | 'seedvr2' | 'qwenimage' | 'trellis2'; name: string; zweck: string; gb: number; bereit: boolean; laeuft: boolean; datei: string; geladen: number; gesamt: number; fehler?: string; /** Läuft auf diesem Rechner nicht (z. B. TRELLIS.2 ohne NVIDIA) – mit Grund */ gesperrt?: string }
import type { LoraInfo } from './lorasLogik.js';
export interface Artefakt { pfad: string; projekt: string; werkzeug: string; zeit: number }
export interface SessionInfo { sessionId: string; title: string; updatedAt: number; cwd?: string }
/** Auslastung einer Grafikkarte (index = GPU-Nummer wie in Einstellungen → Hardware). */
export interface GpuLast {
  index: number; name: string; util: number; usedMiB: number; totalMiB: number;
  /** GPU-Verbund (Linux/amdgpu, sonst fehlt das Feld): Temperatur, Leistung, Stromgrenze, PCIe-Link, PCI-Adresse */
  tempC?: number; watt?: number; grenzeW?: number; link?: string; bdf?: string;
}
export interface StatusInfo {
  ollama: boolean;
  /** Wer die Sprachmodelle ausführt: AIRIS-LLM (llama.cpp) oder Ollama – für die Beschriftung in der Oberfläche */
  dienst?: 'llama.cpp' | 'Ollama';
  /** alle (gewählten) Karten zusammen: Speicher summiert, Auslastung gemittelt */
  gpu?: { name: string; usedMiB: number; totalMiB: number; util: number };
  /** jede Karte einzeln */
  gpus?: GpuLast[];
  /** cpuProzent = Anteil des Modells im Arbeitsspeicher (vom Prozessor gerechnet – langsamer) */
  loaded: { name: string; sizeVramGB: number; sizeGB: number; ctx: number; cpuProzent?: number; /** GPU-Verbund: gpu | technisch (nur Token-Embeddings im RAM) | offload */ offload?: OffloadArt; cpuMiB?: number }[];
}

/** Fernzugriff (AIRIS STREAM): eigener Host-Dienst stream/ – Bildschirm per WebRTC an Browser im Heimnetz/Tailscale */
export interface FernEinstellung { an: boolean; fps: number; /** kbit/s */ bitrate: number; monitor: number; /** Zielhöhe, null = Original */ hoehe: number | null; eingaben: boolean; /** Systemton mitsenden */ ton: boolean; nachfragen: boolean; port: number; /** Video-Codec: auto = H.265 vor H.264 (AV1 nur auf Wunsch) */ codec: FernCodec; /** Bitrate ans Netz anpassen (eingestellte Bitrate = Maximum) */ adaptiv: boolean; /** Mikrofon vom Gerät annehmen (braucht ein virtuelles Audiokabel) */ mikrofon: boolean }
export type FernCodec = 'auto' | 'h264' | 'h265' | 'av1';
/** Zusätze für den Fernzugriff: null = unbekannt/nicht nötig auf diesem System */
export interface FernExtras { controller: boolean | null; kabel: boolean | null; firewall: boolean | null; laeuft?: string; meldung?: string }
export interface FernGeraet { id: string; name: string; erstellt: number; zuletzt: number; vertraut: boolean }
export interface FernAdresse { url: string; tailscale: boolean; zertifikat: boolean; qr: string }
export interface FernMonitor { index: number; name: string; x: number; y: number; breite: number; hoehe: number }
export interface FernStand {
  einstellung: FernEinstellung; laeuft: boolean; status: string; fehler?: string; programm: boolean;
  adressen: FernAdresse[]; fingerabdruck?: string; encoderName?: string; hardware?: boolean;
  geraete: FernGeraet[]; monitore: FernMonitor[]; verbunden: string | null; pin: { pin: string; bis: number } | null;
  tailscale: { installiert: boolean; ip?: string; name?: string };
  /** Codecs, die der Encoder hier kann (h264, h265, av1) */ codecs?: string[];
  extras?: FernExtras;
}

export type ClientMsg =
  | { type: 'listModels' }
  | { type: 'listProjects' }
  | { type: 'addProject'; path: string }
  | { type: 'pickFolder' }
  | { type: 'removeProject'; path: string }
  | { type: 'listSessions'; cwd: string }
  | { type: 'loadSession'; cwd: string; sessionId: string }
  | { type: 'send'; key: string; cwd: string; text: string; model: string; mode: PermissionMode; resume?: string; effort?: Aufwand; nurAeste?: string[] }
  | { type: 'interrupt'; key: string }
  | { type: 'setMode'; key: string; mode: PermissionMode }
  | { type: 'punktZurueck'; key: string; cwd: string }
  | { type: 'permissionResponse'; id: string; decision: 'allow' | 'allowSession' | 'deny'; message?: string; /** AskUserQuestion: Frage → Antwort */ antworten?: Record<string, string>; /** ExitPlanMode: Modus nach der Freigabe */ modus?: PermissionMode }
  | { type: 'status' }
  | { type: 'warmup'; model: string }
  // v0.2: Sitzungen, Dateien, Prozesse, Bild-KI
  | { type: 'renameSession'; cwd: string; sessionId: string; title: string }
  | { type: 'deleteSession'; cwd: string; sessionId: string }
  | { type: 'files'; cwd: string; query: string }
  | { type: 'prozesse' }
  | { type: 'prozessStarten'; befehl: string; ordner: string }
  | { type: 'prozessStoppen'; id: string }
  | { type: 'prozessEntfernen'; id: string }
  | { type: 'bildStatus' }
  | { type: 'bildInstallieren' }
  | { type: 'bildAbbrechen' }
  | { type: 'bildErzeugen'; prompt: string; datei: string; breite?: number; hoehe?: number }
  // v0.3: Chat-Modus, Galerie, Artefakte
  | { type: 'chatListe' }
  | { type: 'chatLaden'; id: string }
  | { type: 'chatSenden'; id: string; text: string; modell: string; aufwand: Aufwand; bilder?: string[]; neuErzeugen?: boolean }
  | { type: 'chatStopp'; id: string }
  | { type: 'chatUmbenennen'; id: string; titel: string }
  | { type: 'chatLoeschen'; id: string }
  | { type: 'chatLoeschenMehrere'; ids: string[] }
  | { type: 'gedaechtnis' }
  | { type: 'gedaechtnisVergessen'; text?: string }
  /** Figur: gelernte Lektionen (Paket 5) */
  | { type: 'lektionen' }
  | { type: 'lektionVergessen'; id?: string }
  /** Figur wurde vor einer angekündigten Handlung gestoppt/korrigiert → Missverständnis lernen */
  | { type: 'figurKorrektur'; eingabe: string; korrektur?: string }
  /** Kurzzeitgedächtnis der Figur (Gesprächsverlauf) leeren */
  | { type: 'figurGespraechVergessen' }
  /** Was kann die Figur auf diesem System (Fenster, Vollbild, Hinschauen)? */
  | { type: 'desktopFaehigkeiten' }
  | { type: 'bilderListe' }
  | { type: 'bildSerie'; prompt: string; anzahl: number; breite: number; hoehe: number; schritte?: number; seed?: number; startbild?: string; staerke?: number; team?: 'schnell' | 'team' | 'beste'; anime?: boolean; aufwand?: Aufwand; herkunft?: string; auftragId?: string; lightning?: boolean; bearbeiten?: string }
  | { type: 'bildLoeschen'; datei: string }
  | { type: 'imOrdnerZeigen'; pfad: string }
  | { type: 'dateiOeffnen'; pfad: string }
  | { type: 'artefakte' }
  | { type: 'dateiWaehlen'; zweck: string; nurBilder?: boolean }
  // v0.4: 18+-Modus, Video
  | { type: 'einstellungen' }
  | { type: 'setzeErwachsen'; an: boolean }
  | { type: 'setzeKontext'; modus: 'schnell' | 'maximum' }
  | { type: 'dauerListe' }
  | { type: 'dauerStart'; projekt: string; ziel: string; stunden: number; effort: Aufwand; befehle: boolean; modell?: string }
  | { type: 'dauerStopp'; id: string }
  | { type: 'dauerEntfernen'; id: string }
  | { type: 'firmaListe' }
  | { type: 'firmaStart'; projekt: string; ziel: string; stunden: number; effort: Aufwand; befehle: boolean }
  | { type: 'firmaStopp'; id: string }
  | { type: 'firmaEntfernen'; id: string }
  | { type: 'firmaAntwort'; id: string; paket: string; antwort: string }
  | { type: 'pruefstandListe' }
  | { type: 'pruefstandStart'; auftrag: string; stunden: number; effort?: Aufwand; modell?: string; behalten?: boolean }
  | { type: 'pruefstandStopp'; id: string }
  | { type: 'pruefstandEntfernen'; id: string }
  | { type: 'modell18Laden'; groesse: 'klein' | 'mittel' | 'gross' }
  | { type: 'sprachmodellLaden'; quelle: string }
  | { type: 'pullAbbrechen'; tag: string }
  | { type: 'paketInstallieren'; paket: Paket }
  | { type: 'alles18Laden' }
  // v0.6: Skill-Tree, Werkzeuge, Schnitt
  | { type: 'skillBaum' }
  | { type: 'skillSetzen'; id: string; aktiv?: boolean; freischalten?: boolean }
  | { type: 'skillAnleitung'; id: string }
  | { type: 'werkzeugInstallieren'; werkzeug: Werkzeug }
  | { type: 'werkzeugAbbrechen'; werkzeug: Werkzeug }
  | { type: 'chatKarteSetzen'; chatId: string; karte: ChatKarte }
  | { type: 'vorlesen'; id: string; text: string }
  | { type: 'vorlesenVorwaermen' }
  | { type: 'pcAktion'; aktion: string; args: Record<string, unknown>; sitzung: string; chatId?: string; karteId?: string }
  | { type: 'pcEinstellungen' }
  | { type: 'erweiterungen' }
  | { type: 'begleiterSetzen'; einstellung: Partial<BegleiterEinstellung> }
  | { type: 'aufgabeStarten'; ziel: string; quelle?: 'sprache' | 'text' }
  /** Desktop-Figur: Äußerung an ihr eigenes Modell (erst reden, dann handeln) bzw. Ergebnis menschlich sagen lassen */
  | { type: 'figurSprechen'; id: string; text: string }
  | { type: 'figurErgebnis'; id: string; ziel: string; status: 'erledigt' | 'gescheitert' | 'abgebrochen'; antwort: string }
  /** Direkt öffnen (Programm/Webseite), ohne Agent – Öffnen ist frei erlaubt */
  | { type: 'figurOeffnen'; id: string; programm: string }
  | { type: 'aufgabeStoppen'; id?: string }
  | { type: 'aufgabeEntfernen'; id: string }
  | { type: 'aufgaben' }
  | { type: 'figurAnimationen' }
  | { type: 'figurErfinden'; wunsch?: string }
  | { type: 'figurAnimationLoeschen'; name: string }
  | { type: 'vmStand' }
  | { type: 'vmSandbox' }
  | { type: 'vmSkript' }
  | { type: 'vmSetzen'; ip?: string }
  | { type: 'vmHallo'; ziel: 'sandbox' | 'vm' }
  | { type: 'erfahrungLoeschen' }
  | { type: 'fernStand' }
  | { type: 'fernSetzen'; einstellung: Partial<FernEinstellung> }
  | { type: 'fernKopplung'; an: boolean }
  | { type: 'fernAntwort'; id: string; ok: boolean }
  | { type: 'fernTrennen' }
  | { type: 'fernInstallieren'; was: 'controller' | 'tailscale' | 'firewall' }
  | { type: 'fernGeraet'; id: string; aktion: 'entfernen' | 'vertrauen' | 'misstrauen' }
  | { type: 'medienStand' }
  | { type: 'medienSteuern'; aktion: 'play_pause' | 'weiter' | 'zurueck' }
  | { type: 'begleiterAktion'; aktion: BegleiterAktion; text?: string }
  | { type: 'eigeneBefehle'; cwd: string }
  | { type: 'modellInventar' }
  | { type: 'modellLoeschen'; name: string }
  | { type: 'agentSpeichern'; agent: { name: string; description: string; prompt: string; tools?: string[] } }
  | { type: 'agentLoeschen'; name: string }
  | { type: 'eigenenSkillLoeschen'; name: string }
  | { type: 'mcpSpeichern'; text: string }
  | { type: 'pcEinstellungenSetzen'; einstellungen: Record<string, unknown> }
  | { type: 'vorlesenStopp' }
  | { type: 'hardware' }
  | { type: 'hardwareScannen' }
  | { type: 'gpuEinstellung'; einstellung: GpuEinstellung }
  | { type: 'gpuVerbund' }
  | { type: 'gpuVerbundEinstellung'; einstellung: VerbundEinstellung }
  | { type: 'gpuBenchmark'; aktion: 'stand' | 'start' | 'stopp' | 'uebernehmen'; modell?: string }
  | { type: 'einrichtung' }
  | { type: 'einrichtungSchritt'; schritt: string; optionen?: Record<string, unknown> }
  | { type: 'selbsttest' }
  | { type: 'auftraege' }
  | { type: 'auftragSpeichern'; auftrag: Auftrag }
  | { type: 'auftragLoeschen'; id: string }
  | { type: 'auftragJetzt'; id: string }
  | { type: 'lorasListe' }
  | { type: 'loraHinzufuegen'; url: string; ziel: 'bild' | 'video'; staerke: number; erwachsen: boolean }
  | { type: 'loraAendern'; name: string; ziel: 'bild' | 'video'; aktiv?: boolean; staerke?: number; erwachsen?: boolean }
  | { type: 'loraLoeschen'; name: string; ziel: 'bild' | 'video' }
  | { type: 'videoSerie'; prompt: string; anzahl: number; breite: number; hoehe: number; frames: number; seed?: number; startbild?: string; team?: 'schnell' | 'team' | 'beste'; sekunden?: number; fps?: number; anime?: boolean; aufwand?: Aufwand; herkunft?: string; auftragId?: string }
  | { type: 'modellPakete' }
  | { type: 'modellPaketLaden'; id: PaketStand['id'] }
  | { type: 'modellPaketAbbrechen'; id: PaketStand['id'] }
  | { type: 'animeListe' }
  | { type: 'animeNeu'; thema: string; sekunden: number; stil: string; direkt?: boolean }
  | { type: 'animeDrehbuch'; id: string }
  | { type: 'animeDrehbuchSpeichern'; id: string; drehbuch: unknown }
  | { type: 'animeProduzieren'; id: string }
  | { type: 'animeStoppen'; id: string }
  | { type: 'animeLoeschen'; id: string }
  | { type: 'tonStand' }
  | { type: 'tonInstallieren'; paket: 'stimmen' | 'musik' }
  | { type: 'trainingStand' }
  | { type: 'trellis2Stand' }
  | { type: 'trellis2Installieren' }
  | { type: 'varianten3dStart'; wunsch: string; bild?: string; stufe?: 'schnell' | 'normal' | 'fein' }
  | { type: 'varianten3dWahl'; wahl: string; wunsch?: string }
  | { type: 'varianten3dAbbrechen' }
  | { type: 'varianten3dStand' }
  | { type: 'modell3dStarten'; bild?: string; prompt?: string; stufe?: 'schnell' | 'normal' | 'fein'; blender?: boolean }
  | { type: 'modell3dAbbrechen' }
  // 3D-Rechner im Netz (0.22)
  | { type: 'netz3dStand' }
  | { type: 'netz3dSetzen'; einstellung: Partial<import('./netz3dLogik.js').Netz3dEinstellung> }
  | { type: 'netz3dPin' }
  | { type: 'netz3dGeraetEntfernen'; id: string }
  | { type: 'netz3dKoppeln'; adresse: string; pin: string }
  | { type: 'netz3dGegenstelleEntfernen'; id: string }
  | { type: 'netz3dPruefen' }
  | { type: 'hfTokenSetzen'; token: string }
  // 3D-Druck (0.22): vorbereiten, Profile, slicen – AIRIS sendet nie an einen Drucker
  | { type: 'druckStand' }
  | { type: 'editorLive'; an: boolean }
  | { type: 'spielExport'; datei: string; ziel: import('./spieleExportLogik.js').SpielZiel; rigging?: 'auto' | 'ja' | 'nein' }
  | { type: 'druckEinrichten'; teil: 'dienst' | 'slicer' }
  | { type: 'druckVorbereiten'; datei: string; zielMm?: number; achse?: 'max' | 'x' | 'y' | 'z'; material?: import('./druck3dLogik.js').Material; duese?: number; aushoehlen?: boolean }
  | { type: 'druckProfile'; hersteller?: string }
  | { type: 'druckSlicen'; datei: string; drucker: string; hersteller?: string; prozess?: string; filament?: string; material?: string; duese?: number }
  | { type: 'trainingInstallieren' }
  | { type: 'figurTrainieren'; id: string; figur: string }
  | { type: 'trainingAbbrechen' }
  // Sprachmodell feintunen (0.21)
  | { type: 'feintuningStand' }
  | { type: 'feintuningInstallieren' }
  | { type: 'feintuningDaten'; quellen: FeintuningQuellen }
  | { type: 'feintuningStarten'; auftrag: FeintuningAuftrag }
  | { type: 'feintuningAbbrechen' }
  | { type: 'feintuningExport'; modell: string }
  | { type: 'feintuningEinbinden'; datei: string; basis?: BasisId; name?: string };

export interface ProzessInfo {
  id: string; titel: string; befehl: string; ordner: string; art: 'vorschau' | 'build';
  status: 'startet' | 'läuft' | 'beendet' | 'fehler'; port: number | null; url: string | null;
  code: number | null; gestartet: number; log: string[];
}
export interface BildStatus {
  installiert: boolean; fehlend: string[]; ordner: string; groesseGB: number;
  installation: { laeuft: boolean; datei: string; geladen: number; gesamt: number; fehler: string };
  erzeugt: { laeuft: boolean; schritt: number; schritte: number; text: string };
  /** Bilder in der Galerie-Warteschlange (inkl. dem laufenden) */
  warteschlange?: number;
  /** ungefilterter Text-Encoder für den 18+-Modus vorhanden */
  erwachsenBereit?: boolean;
  /** 18+-Bild-KI komplett (Modell + VAE + ungefilterter Encoder) */
  erwachsenInstalliert?: boolean;
  video?: { installiert: boolean; fehlend: string[]; groesseGB: number };
  /** welches Paket gerade installiert wird */
  paket?: Paket;
}

export type ServerMsg =
  | { type: 'aufgabe'; aufgabe: Aufgabe }
  | { type: 'aufgaben'; liste: Aufgabe[]; erfahrungen: number }
  | { type: 'aufgabeFehler'; text: string }
  | { type: 'figurAntwort'; id: string; sagen: string; art: 'reden' | 'handeln' | 'nachschlagen'; ziel: string; programm?: string; gefuehl: string; geste: string; ms: number; modell?: boolean; /** sie hat (auf Bitte) auf das aktive Fenster geschaut */ geschaut?: boolean }
  | { type: 'figurOffen'; id: string; ok: boolean; text: string }
  | { type: 'vm'; stand: VmStand }
  | { type: 'figurAnimationen'; clips: Record<string, import('./figurLogik.js').Clip> }
  | { type: 'fern'; stand: FernStand }
  | { type: 'fernAnfrage'; id: string; geraet: string; ip: string }
  | { type: 'fernAnfrageEnde'; id: string }
  | { type: 'models'; models: ModelInfo[] }
  | { type: 'projects'; projects: string[]; selected?: string }
  | { type: 'sessions'; cwd: string; sessions: SessionInfo[] }
  | { type: 'history'; sessionId: string; messages: unknown[] }
  /** rohe SDK-Nachricht (system/assistant/user/stream_event/result) */
  | { type: 'sdk'; key: string; msg: any }
  | { type: 'turnEnd'; key: string; error?: string }
  | { type: 'permissionRequest'; key: string; id: string; toolName: string; input: Record<string, unknown>; original?: string | null }
  | { type: 'permissionCancelled'; id: string }
  | { type: 'modusGeaendert'; key: string; mode: PermissionMode }
  | { type: 'begleiterAktion'; aktion: BegleiterAktion; text?: string }
  | { type: 'eigeneBefehle'; cwd: string; befehle: { cmd: string; desc: string }[] }
  | { type: 'medien'; stand: { titel?: string; kuenstler?: string; app?: string; spielt: boolean } | null }
  | { type: 'modellInventar'; modelle: { name: string; gb: number; airis: boolean }[]; freiGB: number; meldung?: string }
  | { type: 'erweiterungen'; agenten: { name: string; description: string; prompt: string; tools?: string[]; quelle?: string }[]; eingebaut: string[]; skills: { name: string; beschreibung: string }[]; mcp: string; mcpAktiv: string[]; plugins: string[]; pfade: { agenten: string; skills: string; mcp: string; plugins: string }; meldung?: string }
  | { type: 'status'; status: StatusInfo }
  | { type: 'gpuVerbund'; verbund: VerbundStand }
  | { type: 'gpuBenchmark'; stand: BenchStand }
  | { type: 'error'; message: string }
  | { type: 'punktZurueck'; key: string; ok: boolean; ref: string | null }
  | { type: 'varianten3dStand'; stand: VariantenStand | null }
  | { type: 'files'; cwd: string; files: string[] }
  | { type: 'prozesse'; prozesse: ProzessInfo[] }
  | { type: 'bildStatus'; status: BildStatus }
  | { type: 'bildFertig'; datei?: string; fehler?: string }
  | { type: 'chatListe'; chats: ChatInfo[] }
  | { type: 'chatVerlauf'; id: string; nachrichten: ChatNachricht[] }
  | { type: 'chatDelta'; id: string; /** true = bisherigen Antworttext verwerfen */ textNeu?: boolean; text?: string; denken?: string; werkzeug?: ChatWerkzeug; bild?: string; karte?: ChatKarte }
  | { type: 'pcEinstellungen'; einstellungen: { bereiche: Record<string, boolean>; homeAssistant?: { url: string; token: string }; ssh: { name: string; adresse: string; benutzer: string; schluessel?: string }[] } }
  | { type: 'chatKarte'; id: string; karte: ChatKarte }
  | { type: 'gedaechtnis'; fakten: Fakt[] }
  | { type: 'lektionen'; liste: Lektion[] }
  | { type: 'desktopFaehigkeiten'; faehig: DesktopFaehigkeiten }
  | { type: 'chatEnde'; id: string; nachricht?: ChatNachricht; fehler?: string }
  | { type: 'bilder'; bilder: GalerieBild[] }
  | { type: 'artefakte'; liste: Artefakt[] }
  | { type: 'blenderLive'; projekt: string; pfad: string; zeit: number }
  | { type: 'bildVorschau'; pfad: string; zeit: number; schritt: number; schritte: number }
  | { type: 'teamStand'; stand: TeamStand }
  | { type: 'modellPakete'; pakete: PaketStand[] }
  | { type: 'animeListe'; projekte: AnimeProjekt[] }
  | { type: 'animeProjekt'; projekt: AnimeProjekt }
  | { type: 'tonStand'; stand: { stimmen: TonPaketStand; musik: TonPaketStand } }
  | { type: 'trainingStand'; stand: TrainingStand }
  | { type: 'feintuningStand'; stand: FeintuningStand }
  | { type: 'feintuningDaten'; uebersicht: DatenUebersicht }
  | { type: 'feintuningMeldung'; text: string; fehler?: boolean; datei?: string }
  | { type: 'trellis2Stand'; stand: Trellis2Stand }
  | { type: 'netz3d'; stand: Netz3dStand }
  | { type: 'netz3dKoppelAntwort'; fehler?: string; name?: string }
  | { type: 'hfTokenAntwort'; fehler?: string }
  | { type: 'druckStand'; stand: import('./druck3dLogik.js').DruckStand }
  | { type: 'editorLiveBild'; bild: string; zeit: number }
  | { type: 'editorLiveSchritte'; schritte: { zeit: number; text: string; wer?: string }[] }
  | { type: 'editorLiveFehler'; text: string }
  | { type: 'spielExportStand'; quelle: string; ziel: string; laeuft: boolean; anteil: number; text: string; datei?: string; ordner?: string; fehler?: string }
  | { type: 'druckProfile'; profile: import('./druck3dLogik.js').DruckProfile }
  | { type: 'dauerlaeufe'; liste: Dauerlauf[] }
  | { type: 'firmen'; liste: Firma[] }
  | { type: 'pruefstaende'; liste: Pruefstand[]; klon: boolean }
  /** original = gewählte Datei, kopie = Kopie in ~/.airis/anhaenge (für Vorschau und Chat-Bilder) */
  | { type: 'dateiGewaehlt'; zweck: string; original: string; kopie: string }
  | { type: 'einstellungen'; einstellungen: Einstellungen; modelle18: Record<string, boolean>; pulls: PullStand[]; alles18?: Alles18Stand }
  | { type: 'loras'; loras: LoraInfo[] }
  | { type: 'skillBaum'; aeste: { id: string; name: string; icon: string }[]; skills: SkillAnsicht[]; eigene: string[]; werkzeuge: Record<Werkzeug, WerkzeugStand> }
  | { type: 'skillAnleitung'; id: string; text: string }
  | { type: 'autoModell'; key: string; modell: string }
  | { type: 'skillXp'; xp: { id: string; name: string; n: number }[]; aufstiege: { id: string; name: string; stufe: number }[]; neuFrei: { id: string; name: string }[] }
  | { type: 'hardware'; hardware: Hardware | null; einstellung: GpuEinstellung; plan: InstanzPlan; vorschlag?: { modelle: Sprachmodell[]; hinweis: string }; katalogVram?: number }
  | { type: 'einrichtung'; stand: EinrichtungStand }
  | { type: 'vorleseTeil'; id: string; datei?: string; nr: number; von: number; fertig?: boolean; fehler?: string; status?: string; /** Echtzeit-Stimme: Audio-Stück (int16 mono, base64) */ pcm?: string; sr?: number }
  | { type: 'selbsttest'; ergebnis: Pruefung[] }
  | { type: 'auftraege'; liste: Auftrag[] }
  | { type: 'loraFehler'; fehler: string };

export interface DauerRunde { nr: number; start: number; ende: number; text: string; fehler?: string }
export interface Dauerlauf {
  id: string; projekt: string; ziel: string; start: number; bis: number; effort: Aufwand; befehle: boolean; modell?: string;
  runde: number; laeuft: boolean; stopp?: boolean; aktuell?: string; ende?: 'fertig' | 'zeit' | 'gestoppt' | 'fehler'; beendet?: number; runden: DauerRunde[];
}

// ---------- AIRIS-Firma: selbstorganisiertes KI-Team für ein Projekt ----------
export type FirmaPhase = 'planung' | 'arbeit' | 'endabnahme' | 'bericht' | 'wartet' | 'fertig' | 'gestoppt' | 'fehler';
export interface FirmaEintrag { zeit: number; text: string; paket?: string; rolle?: string }
export interface Firma {
  id: string; projekt: string; ziel: string; start: number; bis: number; effort: Aufwand; befehle: boolean;
  phase: FirmaPhase; laeuft: boolean; stopp?: boolean; aktuell?: string; beendet?: number; fehler?: string;
  /** Plan aus team.json (Rollen, Pakete mit Status) – für die Team-Ansicht */
  plan?: import('./firmaLogik.js').TeamPlan;
  protokoll: FirmaEintrag[];
  bericht?: string;
}

// ---------- Prüfstand: AIRIS testet eine 1:1-Kopie von sich selbst ----------
export type PruefPhase = 'kopieren' | 'starten' | 'testen' | 'bericht' | 'fertig' | 'gestoppt' | 'fehler';
export interface Pruefstand {
  id: string; auftrag: string; start: number; bis: number; effort: Aufwand; modell?: string; behalten?: boolean;
  phase: PruefPhase; text: string; runde: number; laeuft: boolean; stopp?: boolean;
  port?: number; container?: boolean; modus?: 'installiert' | 'entwicklung';
  befunde: import('./pruefstandLogik.js').Befund[];
  /** fertige Berichte (DOCX + PDF) */
  berichte: string[]; beendet?: number; fehler?: string;
}

// ---------- Anime-Studio ----------
export interface TrainingStand { laeuft: boolean; phase: string; text: string; schritt: number; schritte: number; fehler?: string; ergebnis?: string; bereit: boolean; installiertLaeuft?: boolean }
/** Bild → 3D mit TRELLIS.2 4B (nur Windows + NVIDIA) */
/** 3D-Rechner im Netz: anbieten (dieser PC rechnet für andere) und nutzen (andere PCs rechnen für diesen). */
export interface Netz3dStand {
  einstellung: import('./netz3dLogik.js').Netz3dEinstellung;
  anbieten: {
    laeuft: boolean; adressen: string[]; fehler?: string; pin: { pin: string; bis: number } | null;
    geraete: { id: string; name: string; erstellt: number; zuletzt?: number; auftraege?: number }[];
    auftraege: { id: string; geraet: string; status: string; anteil: number; text: string }[];
  };
  gegenstellen: { id: string; name: string; adresse: string; port: number; erstellt: number; info?: import('./netz3dLogik.js').FernInfo & { gpu?: string; fehler?: string } }[];
  /** Letzter/aktueller Lauf über fuehre3dAus */
  lauf?: Netz3dFortschritt;
}
export interface Netz3dFortschritt { ziel: 'lokal' | 'fern'; ort: string; text: string; anteil: number; grund?: string; laeuft: boolean; fehler?: string; datei?: string }
export interface Trellis2Stand {
  bereit: boolean; verfuegbar: boolean; grund?: string; tokenDa: boolean;
  /** python = TRELLIS.2 (Windows+NVIDIA), cpp = trellis.cpp (Vulkan/CUDA, auch RX 580) */ motor?: 'python' | 'cpp' | 'keiner';
  installiertLaeuft: boolean; installText: string; installFehler?: string;
  laeuft: boolean; phase: string; text: string; anteil: number; titel?: string; bild?: string; hinweis?: string; fehler?: string;
  ergebnis?: { datei: string; bild: string; sekunden: number; stufe: 'schnell' | 'normal' | 'fein'; dreiecke?: number; blender?: string };
  modelle: { datei: string; zeit: number; bild?: string }[];
}
export interface TonPaketStand { laeuft: boolean; text: string; fehler?: string; bereit: boolean }
export interface AnimeEinstellungStand { sig?: string; bild?: string; clip?: string; ton?: string; zeilen?: number[]; note?: number; art?: string; fehler?: string }
export interface AnimeProjekt {
  id: string; thema: string; sekunden: number; stil: string; erstellt: number; geaendert: number;
  phase: string; text: string; fehler?: string; laeuft?: boolean;
  drehbuch?: import('./anime/drehbuchLogik.js').Drehbuch;
  figurenBilder: Record<string, string>; stimmen: Record<string, string>;
  einstellungen: AnimeEinstellungStand[]; musik: { datei: string; start: number; dauer: number }[]; film?: string;
  /** trainierte Figuren-LoRAs: Figur-Id → LoRA-Name + Auslösewort */
  loras?: Record<string, { name: string; ausloeser: string }>;
}

/** 3D-Varianten-Runden (varianten3d.ts) */
export interface VariantenStand {
  id: string; wunsch: string; stufe: 'schnell' | 'normal' | 'fein'; runden: import('./variantenLogik.js').Runde[]; laeuft: boolean;
  phase: 'bilder' | '3d' | 'vorschau' | 'jury' | 'auswahl' | 'fertig' | 'fehler'; text: string; fehler?: string; ergebnis?: string;
  karten?: Record<string, number>;
}
