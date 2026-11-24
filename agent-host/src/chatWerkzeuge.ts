// Werkzeuge, die das Sprachmodell im Chat selbst aufrufen kann (Ollama-Tool-Calling).
// Der Chat kann alles: Bilder, Videos, Videoschnitt, Anime, Training, Web, Dateien, Gedächtnis, Unteragenten.
// Lange Aufträge (Anime-Produktion, Training, Videos > 1 min) starten erst nach Klick auf „Starten“ (Bestätigungs-Karte).
import { figurErfinden } from './figur.js';
import { readFileSync, readdirSync, statSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { agentSpeichern, EIGENE_SKILLS_ORDNER } from './agenten.js';
import { begleiterAktion } from './einstellungen.js';
import { erinnerungAnlegen, erinnerungen, erinnerungLoeschen } from './erinnerungen.js';
import { erinnerungsZeit, wannText } from './erinnerungenLogik.js';
import { medienStand, medienSteuern } from './medien.js';
import { agentDateiText, parseAgentDatei } from './agentenLogik.js';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, dirname, basename, extname } from 'node:path';
import { DOKUMENT_ENDUNGEN, textAusDokument } from './textAus.js';
import { randomUUID } from 'node:crypto';
import { bildSerie, videoSerie, galerieEvents, BILDER } from './galerie.js';
import { merke, vergiss } from './gedaechtnis.js';
import { ffmpegAusfuehren, transkribieren, videoInfo } from './video.js';
import { schnittArgumente, ENDUNG, type SchnittAktion } from './videoRezepte.js';
import { projektAnlegen, drehbuchErstellen, projektLaden, projekteListe, produktionStoppen } from './anime/produktion.js';
import { KATALOG } from './katalog.js';
import { skillAnleitung, skillListe } from './skilltree.js';
import { dokumentErstellen, dokumentOrdner } from './dokumente.js';
import { blenderAusfuehren } from './blender.js';
import { modell3dErzeugen, trellis2Bereit } from './trellis2.js';
import { stufeAusAufwand } from './trellis2Logik.js';
import { druckVorbereiten, modellDatei, slicen, sliceText } from './druck3d.js';
import { berichtText, druckWeg, materialAus } from './druck3dLogik.js';
import { cadErzeugen } from './cad.js';
import { dreiDHinweis, HELFER_KURZ } from './blenderHelfer.js';
import { spielBereit } from './spieleExport.js';
import { quelleWaehlen, zielAus, SPIEL_ZIELE } from './spieleExportLogik.js';
import { dokumentTyp, DOKUMENT_TYPEN } from './dokumenteLogik.js';
import { pcAusfuehren, pcErlaubt, neueKartenId } from './pc.js';
import { pcRisiko, pcBeschreibung, istPcAktion, PC_AKTIONEN, type PcArgs } from './pcLogik.js';
import { bildWaehlen, type ChatBild } from './bildLogik.js';
import type { Aufwand, ChatKarte } from './protocol.js';
import { IST_KLON, pruefstaende, pruefstandStoppen, pruefstandText } from './pruefstand.js';

export interface WerkzeugErgebnis { text: string; bild?: string; ok: boolean; info: string; karte?: ChatKarte }

/** Was ein Werkzeug über den laufenden Chat wissen muss. */
export interface WerkzeugKontext {
  erwachsen: boolean;
  aufwand: Aufwand;
  chatId: string;
  /** 0 = Haupt-Chat, 1 = Unteragent (darf keine weiteren starten und nur lesen) */
  tiefe: number;
  /** startet einen Unteragenten mit demselben Modell und liefert dessen Zusammenfassung */
  unteragent?: (rolle: string, aufgabe: string, karteId: string) => Promise<string>;
  /** zeigt/aktualisiert eine Karte im Chat (z. B. wenn ein Video im Hintergrund fertig wird) */
  karte?: (k: ChatKarte) => void;
  /** Bildgedächtnis dieses Chats (angehängte, erzeugte, bearbeitete Bilder) */
  bilder?: () => ChatBild[];
}

const fn = (name: string, description: string, properties: Record<string, { type: string; description: string; enum?: string[] }>, required: string[]) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });

export const CHAT_WERKZEUGE = [
  fn('bild_erzeugen', 'Erzeugt mit der lokalen Bild-KI ein Bild und zeigt es im Chat. Nur nutzen, wenn der Nutzer ein Bild möchte. Die Qualität folgt automatisch dem Aufwand.', {
    prompt: { type: 'string', description: 'Ausführliche Bildbeschreibung auf ENGLISCH (Motiv, Stil, Licht).' },
    format: { type: 'string', description: 'Seitenverhältnis', enum: ['quadrat', 'quer', 'hoch'] },
    stil: { type: 'string', description: 'anime = Anime/Manga-Look, normal = alles andere', enum: ['normal', 'anime'] },
    referenzbild: { type: 'string', description: 'Optional: Pfad zu einem Bild, dessen Figur/Inhalt erhalten bleiben soll' },
  }, ['prompt']),
  fn('bild_bearbeiten', 'Ändert ein vorhandenes Bild aus diesem Chat (wie bei Gemini): etwas hinzufügen, entfernen, Farben/Licht/Stil ändern, Text einfügen. Ohne bild = das zuletzt gezeigte Bild. Das Original bleibt erhalten.', {
    anweisung: { type: 'string', description: 'Was geändert werden soll, auf ENGLISCH und konkret, z. B. "make the sky purple", "remove the man on the left", "add the text AIRIS on the sign"' },
    bild: { type: 'string', description: 'Optional: Nummer des Bildes, z. B. "2" für Bild 2' },
  }, ['anweisung']),
  fn('video_erzeugen', 'Erzeugt mit der lokalen Video-KI ein Video (2 s bis 10 min) und zeigt es im Chat. Videos über 60 s brauchen die Bestätigung des Nutzers.', {
    prompt: { type: 'string', description: 'Ausführliche Beschreibung auf ENGLISCH: Motiv, Bewegung, Kamera, Stimmung.' },
    sekunden: { type: 'number', description: 'Länge in Sekunden (2–600), Standard 5' },
    format: { type: 'string', description: 'Seitenverhältnis', enum: ['quer', 'hoch', 'quadrat'] },
    stil: { type: 'string', description: 'anime oder normal', enum: ['normal', 'anime'] },
    startbild: { type: 'string', description: 'Optional: Pfad zu einem Bild, mit dem das Video beginnt' },
  }, ['prompt']),
  fn('video_bearbeiten', 'Schneidet/bearbeitet Videos mit festen Rezepten: kürzen, zusammenfügen, Untertitel einbrennen, Tempo, Ton entfernen, Musik unterlegen (automatisch leiser unter Sprache), Lautstärke, Format (quer/hoch/quadrat), GIF.', {
    aktion: { type: 'string', description: 'Was getan wird', enum: ['kuerzen', 'zusammenfuegen', 'untertitel_einbrennen', 'tempo', 'ton_entfernen', 'musik_unterlegen', 'lautstaerke', 'format', 'gif'] },
    dateien: { type: 'string', description: 'Eingabedatei(en), mehrere mit | getrennt. musik_unterlegen: "video|musik"' },
    start: { type: 'number', description: 'Startzeit in Sekunden (kürzen/gif)' },
    ende: { type: 'number', description: 'Endzeit in Sekunden (kürzen/gif)' },
    faktor: { type: 'number', description: 'Tempo (0.25–4) bzw. Lautstärke (0–4)' },
    untertitel: { type: 'string', description: 'Pfad zur .srt/.ass (untertitel_einbrennen)' },
    format: { type: 'string', description: 'Zielformat', enum: ['quer', 'hoch', 'quadrat'] },
  }, ['aktion', 'dateien']),
  fn('video_info', 'Zeigt Dauer, Auflösung, Bildrate und Tonspur eines Videos.', {
    datei: { type: 'string', description: 'Pfad zum Video' },
  }, ['datei']),
  fn('transkribieren', 'Erkennt die Sprache in einem Video/Audio und speichert Untertitel (.srt) daneben.', {
    datei: { type: 'string', description: 'Pfad zum Video/Audio' },
    sprache: { type: 'string', description: 'Optional: de, en, ja …' },
  }, ['datei']),
  fn('anime_erstellen', 'Plant einen Anime aus einem Thema: schreibt Drehbuch, Figuren und japanische Dialoge mit deutschen Untertiteln. Die Produktion startet erst, wenn der Nutzer auf „Produzieren“ klickt.', {
    thema: { type: 'string', description: 'Worum es geht (Story-Idee)' },
    minuten: { type: 'number', description: 'Länge in Minuten (0.5–30), Standard 5' },
    stil: { type: 'string', description: 'Zeichenstil, z. B. "Ghibli-artig", "Shonen-Action", "Shojo", "Cyberpunk"' },
  }, ['thema']),
  fn('anime_stand', 'Zeigt den Stand eines Anime-Projekts (oder der letzten, wenn keine id).', {
    id: { type: 'string', description: 'Projekt-ID (optional)' },
  }, []),
  fn('anime_stoppen', 'Stoppt die laufende Produktion eines Anime-Projekts (fortsetzbar).', {
    id: { type: 'string', description: 'Projekt-ID' },
  }, ['id']),
  fn('figur_trainieren', 'Trainiert eine Figur eines Anime-Projekts als LoRA, damit sie in allen Bildern gleich aussieht (dauert 1–3 h, braucht Bestätigung).', {
    id: { type: 'string', description: 'Projekt-ID' },
    figur: { type: 'string', description: 'Figuren-ID aus dem Drehbuch' },
  }, ['id', 'figur']),
  fn('web_suche', 'Sucht im Internet nach aktuellen Informationen (Nachrichten, Preise, Fakten nach deinem Wissensstand).', {
    anfrage: { type: 'string', description: 'Suchbegriffe' },
  }, ['anfrage']),
  fn('webseite_lesen', 'Lädt eine Webseite und liefert ihren Text.', {
    url: { type: 'string', description: 'Vollständige URL (https://…)' },
  }, ['url']),
  fn('datei_lesen', 'Liest eine Datei vom PC des Nutzers: Text, Code, CSV – und auch PDF, Word (docx), Excel (xlsx) und PowerPoint (pptx).', {
    pfad: { type: 'string', description: 'Absoluter Pfad oder relativ zum Benutzerordner' },
  }, ['pfad']),
  fn('ordner_auflisten', 'Listet Dateien und Unterordner eines Ordners auf.', {
    pfad: { type: 'string', description: 'Absoluter Pfad oder relativ zum Benutzerordner, z. B. "Desktop"' },
  }, ['pfad']),
  fn('merken', 'Merkt sich dauerhaft einen Fakt über den Nutzer (Name, Vorlieben, Projekte). Kurz und in der dritten Person.', {
    fakt: { type: 'string', description: 'z. B. "Der Nutzer mag Katzen."' },
  }, ['fakt']),
  fn('vergessen', 'Löscht gemerkte Fakten, die den Suchtext enthalten.', {
    suche: { type: 'string', description: 'Suchtext' },
  }, ['suche']),
  fn('dokument_erstellen', 'Erstellt eine Datei im Ordner AIRIS/Dokumente (im Benutzerordner): Word (docx), PDF, Excel (xlsx), PowerPoint (pptx), Markdown, Text, CSV oder HTML. Inhalt als Markdown (# Überschriften, - Listen, **fett**, | Tabellen |); bei pptx ist jede ## Überschrift eine Folie, bei xlsx/csv eine Markdown-Tabelle.', {
    typ: { type: 'string', description: 'Dateityp', enum: [...DOKUMENT_TYPEN] },
    dateiname: { type: 'string', description: 'Dateiname ohne Pfad, z. B. "Lebenslauf Max Muster"' },
    titel: { type: 'string', description: 'Titel im Dokument (optional)' },
    inhalt: { type: 'string', description: 'Vollständiger Inhalt als Markdown' },
  }, ['typ', 'dateiname', 'inhalt']),
  fn('modell_3d', `Baut oder ändert ein 3D-Modell in Blender (läuft unsichtbar, der Nutzer sieht das Modell LIVE als drehbare 3D-Ansicht). Python mit diesen Helfern: ${HELFER_KURZ} Alle Helfer sind Funktionen (kopie(obj, name, x, y, z) – nicht obj.kopie()); für Möbel gibt es fertige Einzeiler wie tisch(), stuhl(), lampe(). Beginne neue Modelle mit neu(); arbeite in mehreren kleinen Schritten (jeder Aufruf aktualisiert die Live-Ansicht); speichere am Ende mit speichern("name.blend"). Gespeichert wird in AIRIS/3D (im Benutzerordner).`, {
    skript: { type: 'string', description: 'Python-Code mit den Helfern, z. B. neu(); boden(); haus = kasten("Haus", 6, 4, 3, farbe="beige")' },
    datei: { type: 'string', description: 'Optional: vorhandene .blend in AIRIS/3D weiterbearbeiten, z. B. "haus.blend"' },
  }, ['skript']),
  fn('modell_3d_erzeugen', 'Erzeugt mit der lokalen 3D-KI TRELLIS.2 ein fertiges, texturiertes 3D-Modell (GLB) aus einer Beschreibung oder einem Bild aus diesem Chat. Nimm das für „mach mir ein 3D-Modell von …“ (Figuren, Tiere, Gegenstände, Requisiten). Nur für exakte technische Formen oder zum Weiterbearbeiten modell_3d (Blender) nehmen. Dauert 1–5 Minuten; der Nutzer sieht den Fortschritt und danach eine drehbare 3D-Ansicht.', {
    prompt: { type: 'string', description: 'Beschreibung des EINEN Objekts auf ENGLISCH (Form, Material, Farben, Stil), falls kein Bild' },
    bild: { type: 'string', description: 'Optional: Bild aus dem Chat als Vorlage – Nummer („1“) oder leer lassen; „letztes“ = das zuletzt gezeigte Bild' },
    blender: { type: 'string', description: 'ja = danach in Blender aufräumen (auf den Boden stellen, Ursprung unten) und als .blend speichern', enum: ['ja', 'nein'] },
  }, []),
  fn('spiel_bereit', 'Macht ein 3D-Modell (z. B. von TRELLIS.2) spielfertig für Roblox, Godot, Unity, Unreal oder Web: aufräumen, auf echte Größe bringen, Dreiecke aufs Budget der Engine reduzieren, UVs, Normal/AO/Farbe backen, 3 LOD-Stufen, Kollisionsnetz, bei Figuren auf Wunsch ein Skelett. Dauert 3–30 Minuten (Blender, CPU). Ergebnis in AIRIS/3D/<name>_spiel.', {
    datei: { type: 'string', description: 'Modell in AIRIS/3D (Dateiname oder Anfang davon) oder voller Pfad; leer = das neueste Modell' },
    ziel: { type: 'string', description: 'Engine', enum: [...SPIEL_ZIELE] },
    rigging: { type: 'string', description: 'Skelett: auto = nur bei erkannter Figur, ja = immer, nein = nie', enum: ['auto', 'ja', 'nein'] },
    hoehe: { type: 'number', description: 'Optional: echte Höhe in Metern (z. B. 1.8 für einen Menschen, 0.9 für einen Stuhl)' },
    art: { type: 'string', description: 'hart = technische/kantige Objekte (QuadriFlow), organisch = Figuren, Tiere, Felsen', enum: ['auto', 'organisch', 'hart'] },
  }, ['ziel']),
  fn('dauerlauf_starten', 'Startet einen Dauerlauf: der Code-Agent arbeitet stundenlang selbstständig an einem Projektordner weiter (z. B. „arbeite die Nacht durch an meinem Spiel“). Der Nutzer bestätigt per Karte.', {
    ordner: { type: 'string', description: 'Projektordner (absoluter Pfad oder ~/…)' },
    ziel: { type: 'string', description: 'Was am Ende fertig sein soll' },
    stunden: { type: 'number', description: 'Dauer in Stunden (0.25–24)' },
  }, ['ordner', 'ziel', 'stunden']),
  fn('firma_starten', 'Startet die AIRIS-FIRMA: ein selbstorganisiertes KI-Team (Projektleiter plant Rollen + Arbeitspakete, Fachrollen setzen um, Prüfer nehmen jedes Paket ab, bei Problemen wird recherchiert) stellt ein GANZES Projekt selbstständig fertig – egal welche Art (Software, Spiel, 3D, Video, Dokumente, Recherche, Daten …). Nutze es bei großen Aufträgen wie „bau mir …“, „erstelle ein komplettes …“, „mach ein ganzes Projekt“. Der Nutzer bestätigt per Karte.', {
    ordner: { type: 'string', description: 'Projektordner (absoluter Pfad oder ~/…); für neue Projekte z. B. ~/AIRIS/Projekte/<name>' },
    ziel: { type: 'string', description: 'Der vollständige Auftrag des Kunden – konkret, mit allen Wünschen' },
    stunden: { type: 'number', description: 'Höchstdauer in Stunden (0.5–48), Standard 6' },
  }, ['ordner', 'ziel']),
  fn('pc_steuern', 'Steuert den PC des Nutzers. aktion: programme_liste (name=Suchwort), programm_starten (name oder pfad, argumente), programm_beenden (name), fenster_liste, fenster_fokus (name=Fenstertitel), bildschirmfoto (du siehst danach den Bildschirm), tastatur (text ODER tasten im SendKeys-Format wie "^s", "{ENTER}"; name=Fenster), maus (x, y, klick=links|rechts|doppel|keiner), lautstaerke (wert 0-100, leer = abfragen), stumm (modus=an|aus), helligkeit (wert), drucken (pfad), bluetooth_geraete, energie (modus=sperren|standby|neustart|herunterfahren|abmelden), dateien_suchen (muster, ordner), datei_verschieben (pfad, ziel), in_papierkorb (pfad), home_assistant (ohne dienst = Zustände lesen; dienst z. B. "light.turn_on", entity z. B. "light.wohnzimmer"), ssh_befehl (host=Name eines eingerichteten Rechners, befehl). Riskante Aktionen bestätigt der Nutzer per Karte. Nie Passwörter eintippen.', {
    aktion: { type: 'string', description: 'Aktion', enum: Object.keys(PC_AKTIONEN) },
    name: { type: 'string', description: 'Programm-/Fenstername oder Suchwort' }, pfad: { type: 'string', description: 'Datei/Programmpfad' }, ziel: { type: 'string', description: 'Zielpfad' },
    argumente: { type: 'string', description: 'Programm-Argumente' }, text: { type: 'string', description: 'Einzutippender Text' }, tasten: { type: 'string', description: 'Tasten (SendKeys/xdotool)' },
    x: { type: 'number', description: 'Maus x' }, y: { type: 'number', description: 'Maus y' }, klick: { type: 'string', description: 'links|rechts|doppel|keiner' },
    wert: { type: 'number', description: 'Zahl 0-100' }, modus: { type: 'string', description: 'Modus' }, muster: { type: 'string', description: 'Dateiname-Teil' }, ordner: { type: 'string', description: 'Ordner' },
    host: { type: 'string', description: 'SSH-Rechner' }, befehl: { type: 'string', description: 'SSH-Befehl' }, entity: { type: 'string', description: 'Home-Assistant-Entity' }, dienst: { type: 'string', description: 'Home-Assistant-Dienst domain.service' },
  }, ['aktion']),
  fn('skill_laden', 'Lädt das Fachwissen (Anleitung mit Rezepten) eines AIRIS-Skills, z. B. blender, dokumente, tabellen, godot, schnitt, recherche. Vor Spezialaufgaben benutzen.', {
    name: { type: 'string', description: 'Skill-Name, z. B. "dokumente"' },
  }, ['name']),
];

const PRUEF_WERKZEUGE = [
  fn('pruefstand_starten', 'Startet den AIRIS-Prüfstand: AIRIS kopiert sich 1:1, startet die Kopie abgeschottet (Sandbox, unter Linux im Container) und ein Test-Agent testet sie selbstständig. Am Ende entsteht ein ausführlicher Bericht (Word + PDF) mit Fehlern, Verbesserungen und Ideen. Der Nutzer bestätigt den Start per Klick.', {
    auftrag: { type: 'string', description: 'Was getestet werden soll, in den Worten des Nutzers (z. B. "vor allem Dokumente und Vorlesen"). Leer = alles.' },
    stunden: { type: 'number', description: 'Maximale Dauer in Stunden (0.1–12, Standard 1)' },
  }, ['auftrag']),
  fn('pruefstand_stoppen', 'Hält den laufenden Prüfstand an. Die Kopie wird beendet und der Bericht mit dem bisherigen Stand geschrieben.', {
    id: { type: 'string', description: 'Id des Laufs (optional, sonst der laufende)' },
  }, []),
  fn('pruefstand_status', 'Zeigt Stand, Befunde und Berichte der letzten Prüfstand-Läufe.', {}, []),
];

/** AIRIS als animierte Figur auf dem Desktop (Idee nach Capri) – nur angeboten, wenn es darum geht. */
const FIGUR_WERKZEUG = fn('desktop_figur', 'Steuert deine animierte Figur auf dem Desktop des Nutzers: zeigen (auftauchen), verstecken, winken, tanzen, schlafen, aufwachen, freuen, glitch, sagen (Sprechblase), bewegung (eine Bewegung vorführen: gaehnen, umschauen, zeigen, erschrecken, nachdenken … oder eine selbst erfundene) oder neue_bewegung (du erfindest selbst eine neue Bewegung nach dem Wunsch des Nutzers, sie wird gespeichert und vorgeführt).', {
  aktion: { type: 'string', description: 'Was die Figur tun soll', enum: ['zeigen', 'verstecken', 'winken', 'tanzen', 'schlafen', 'aufwachen', 'freuen', 'glitch', 'sagen', 'bewegung', 'neue_bewegung'] },
  text: { type: 'string', description: 'bei sagen: kurzer Satz; bei bewegung: Name der Bewegung; bei neue_bewegung: was sie tun soll (z. B. „ein kleiner Siegestanz“)' },
}, ['aktion']);
/** Musik steuern (Idee nach Capri: sie spielt dir Songs vor und zeigt sie im Mini-Player) */
const MUSIK_WERKZEUG = fn('musik', 'Laufende Musik am PC (Spotify, Browser …): status = was läuft gerade, play_pause, weiter (nächstes Lied), zurueck.', {
  aktion: { type: 'string', description: 'status, play_pause, weiter oder zurueck', enum: ['status', 'play_pause', 'weiter', 'zurueck'] },
}, ['aktion']);
const WILL_MUSIK = /musik|lied|song|spotify|playlist|abspiel|pausier|nächste[ns]? (lied|song|titel)|naechste|was (läuft|laeuft|hör|hoer)/i;

/** Erinnerungen und Timer (Idee nach Capri) */
const ERINNERUNG_WERKZEUG = fn('erinnerung', 'Legt eine Erinnerung oder einen Timer an: zur Zeit taucht deine Figur auf dem Desktop auf und sagt den Text. Timer: minuten. Termin: uhrzeit (HH:MM) und optional datum (YYYY-MM-DD). aktion=liste zeigt offene Erinnerungen, aktion=loeschen mit id.', {
  aktion: { type: 'string', description: 'anlegen (Standard), liste oder loeschen', enum: ['anlegen', 'liste', 'loeschen'] },
  text: { type: 'string', description: 'Woran erinnert werden soll, z. B. "Mama anrufen"' },
  minuten: { type: 'number', description: 'Timer: in so vielen Minuten' },
  uhrzeit: { type: 'string', description: 'HH:MM' },
  datum: { type: 'string', description: 'YYYY-MM-DD (optional)' },
  id: { type: 'string', description: 'nur bei loeschen' },
}, []);
const WILL_ERINNERN = /erinner|timer|wecker|weck mich|in \d+ minuten|um \d{1,2}([:.]\d{2})? ?uhr|termin/i;

const WILL_FIGUR = /desktop|bildschirm|zeig dich|tauch|begleiter|maskottchen|eiswolf|\bwolf|figur|tanz|wink|versteck dich|geh schlafen|wach auf/i;

/** Sich selbst erweitern wie Claude Code (eigene Agenten / Skills) – nur angeboten, wenn es im Gespräch darum geht. */
const ERWEITERN_WERKZEUGE = [
  fn('agent_erstellen', 'Legt einen eigenen, wiederverwendbaren Agenten an (wie Claudes /agents). Danach im Chat über unteragent (rolle = name) und im Code-Fenster über das Agent-Werkzeug nutzbar.', {
    name: { type: 'string', description: 'Kurzer Name, klein, a–z/0–9/-, z. B. "uebersetzer"' },
    beschreibung: { type: 'string', description: 'Wann der Agent benutzt werden soll (ein konkreter Satz)' },
    anweisung: { type: 'string', description: 'Systemprompt des Agenten: Rolle, Vorgehen in Schritten, Grenzen, Antwortformat' },
    nur_lesen: { type: 'boolean', description: 'true = darf nur lesen/suchen (Prüfer, Rechercheure)' },
  } as any, ['name', 'beschreibung', 'anweisung']),
  fn('skill_erstellen', 'Speichert eine neue Fähigkeit dauerhaft als Skill (wie Claudes skill-creator): eine Anleitung, die AIRIS künftig automatisch lädt, wenn sie passt.', {
    name: { type: 'string', description: 'Kurzer Name, klein, a–z/0–9/_, z. B. "rechnung_schreiben"' },
    beschreibung: { type: 'string', description: 'Auslöser auf Englisch, beginnend mit "Use when …"' },
    anleitung: { type: 'string', description: 'Anleitung in Markdown: Schritte, Werkzeuge, Fallstricke, wie man das Ergebnis prüft' },
  }, ['name', 'beschreibung', 'anleitung']),
];
const WILL_ERWEITERN = /\bagent(en)?\b|\bskill|fähigkeit|faehigkeit|merk dir,? wie|lern(e|st)? (das|dir)|spezialist/i;

/** 3D-Druck: vorbereiten (reparieren, mm, Ausrichtung, Prüfung, 3MF/STL), slicen (OrcaSlicer), CAD (OpenSCAD). */
const DRUCK_WERKZEUGE = [
  fn('cad_erzeugen', 'Technisches Teil mit genauen Maßen (Halter, Box, Adapter, Distanzstück, Gehäuse, Ersatzteil) als OpenSCAD-CAD: das lokale Code-Modell schreibt den Code, AIRIS rendert, misst nach und korrigiert selbst. Für „druck mir …“ mit Maßen IMMER dieses Werkzeug, nicht TRELLIS. Ergebnis: STL + .scad in AIRIS/3D/CAD.', {
    wunsch: { type: 'string', description: 'Vollständige Beschreibung mit ALLEN Maßen in mm (z. B. "Wandhalter für Rohr Ø 32 mm, Grundplatte 60 x 40 x 4 mm, zwei Schraublöcher Ø 4,5 mm")' },
    name: { type: 'string', description: 'Kurzer Dateiname (optional)' },
    material: { type: 'string', description: 'PLA, PETG, ABS, ASA, TPU, PA, PC oder Harz (Standard PLA)' },
  }, ['wunsch']),
  fn('druck_vorbereiten', 'Macht ein 3D-Modell druckfertig: schließt Löcher, entfernt lose Teile, skaliert auf die Zielgröße in mm, legt es mit möglichst wenig Überhang flach aufs Bett, prüft Wandstärke und Überhänge, höhlt Harz-Modelle optional aus und speichert 3MF + STL. Für organische Modelle (TRELLIS/Blender) und fremde STL/OBJ/GLB.', {
    datei: { type: 'string', description: 'Pfad (~/…) oder Dateiname in AIRIS/3D; leer oder "letztes" = zuletzt erzeugtes Modell' },
    groesse_mm: { type: 'number', description: 'Zielgröße in mm (längste Seite, oder die gewählte Achse)' },
    achse: { type: 'string', description: 'Welche Seite groesse_mm misst', enum: ['max', 'x', 'y', 'z'] },
    material: { type: 'string', description: 'PLA, PETG, ABS, ASA, TPU, PA, PC oder Harz' },
    duese: { type: 'number', description: 'Düsendurchmesser in mm (Standard 0,4)' },
    aushoehlen: { type: 'string', description: 'ja = innen hohl mit Ablauflöchern (nur sinnvoll für Harz)', enum: ['ja', 'nein'] },
  }, []),
  fn('slicen', 'Erzeugt mit OrcaSlicer G-Code für einen bestimmten Drucker (alle gängigen Marken: Bambu, Prusa, Creality, Voron, Anycubic, Elegoo, Qidi …) inkl. Druckzeit und Filamentmenge. Vorher druck_vorbereiten. AIRIS sendet NIE an den Drucker.', {
    datei: { type: 'string', description: 'STL/3MF (meist *_druck.3mf aus druck_vorbereiten); leer = zuletzt vorbereitetes' },
    drucker: { type: 'string', description: 'Druckermodell, z. B. "Prusa MK4", "Bambu Lab P1S", "Creality Ender-3 V3", "Voron 2.4 350"' },
    qualitaet: { type: 'string', description: 'fein, standard, schnell oder stabil', enum: ['fein', 'standard', 'schnell', 'stabil'] },
    material: { type: 'string', description: 'PLA, PETG, ABS, ASA, TPU, PA, PC' },
    duese: { type: 'number', description: 'Düse in mm (Standard 0,4)' },
  }, ['drucker']),
];
const WILL_DRUCK = /3d-?druck|druck(e|en)? (mir|das|ein|es|ihn|sie)|druckbar|drucker|ausdrucken in 3d|\bstl\b|3mf|slic|g-?code|filament|openscad|\bcad\b|harz|resin|bambu|prusa|ender|voron|anycubic|elegoo|qidi|creality/i;

const UNTERAGENT = fn('unteragent', 'Startet einen Unteragenten (gleiches Modell, eigene Unterhaltung) für eine abgegrenzte Teilaufgabe, z. B. Recherche zu einem Teilthema, Dateien durchsehen, Gegenprüfen. Liefert nur dessen Zusammenfassung. Mehrere Unteragenten in derselben Runde laufen auf mehreren Grafikkarten gleichzeitig.', {
  rolle: { type: 'string', description: 'Kurzer Rollenname, z. B. "Rechercheur", "Prüfer", "Datei-Leser"' },
  aufgabe: { type: 'string', description: 'Genaue Aufgabe mit allen nötigen Infos (der Unteragent sieht den Chat nicht)' },
}, ['rolle', 'aufgabe']);

/** Nur lesende Werkzeuge für Unteragenten. */
const NUR_LESEN = new Set(['web_suche', 'webseite_lesen', 'datei_lesen', 'ordner_auflisten', 'video_info', 'skill_laden']);

const GRUNDWERKZEUGE = new Set(['bild_bearbeiten', 'pc_steuern', 'dauerlauf_starten', 'firma_starten', 'dokument_erstellen', 'bild_erzeugen', 'web_suche', 'webseite_lesen', 'datei_lesen', 'ordner_auflisten', 'merken', 'vergessen', 'skill_laden']);
const VIDEO = new Set(['video_erzeugen', 'video_bearbeiten', 'video_info', 'transkribieren']);
const DREI_D = new Set(['modell_3d', 'spiel_bereit']);
const WILL_3D = /\b3d\b|3-d|blender|\bmodell(?!e? ?wechsel)|\bfigur|\bmesh\b|\.blend\b|\.glb\b|low.?poly|skulptur/i;
const ANIME = new Set(['anime_erstellen', 'anime_stand', 'anime_stoppen', 'figur_trainieren', 'video_erzeugen']);
const WILL_VIDEO = /video|clip|film|schneid|schnitt|kürz|kuerz|tiktok|reel|short|untertitel|subtit|transkri|mp4|webm|mov|gif|tempo|zeitlupe|musik unter|hochformat|querformat/i;
const WILL_PRUEF = /prüfstand|pruefstand|teste? dich|selbst ?test|sandbox|klon|kopie von dir|prüfbericht|pruefbericht|test(e|lauf)? (dich|airis)/i;
const WILL_ANIME = /anime|manga|drehbuch|episode|figur|charakter|lora|trainier|serie|folge/i;

/**
 * Werkzeuge für Haupt-Chat bzw. Unteragent. Kleine Modelle verhaspeln sich bei sehr vielen Werkzeugen –
 * deshalb nur die passenden: Grundwerkzeuge immer, Video/Anime je nach Gesprächsinhalt, Unteragenten laut Katalog.
 */
export function werkzeugeFuer(ctx: Pick<WerkzeugKontext, 'aufwand' | 'tiefe'>, gespraech = '') {
  if (ctx.tiefe > 0) return CHAT_WERKZEUGE.filter((w) => NUR_LESEN.has(w.function.name));
  const video = WILL_VIDEO.test(gespraech), anime = WILL_ANIME.test(gespraech);
  const dreiD = WILL_3D.test(gespraech);
  // TRELLIS.2 nur anbieten, wenn es eingerichtet ist – sonst bleibt für 3D der Blender-Weg (modell_3d)
  const trellis = dreiD && trellis2Bereit();
  const liste = CHAT_WERKZEUGE.filter((w) => GRUNDWERKZEUGE.has(w.function.name) || (video && VIDEO.has(w.function.name)) || (anime && ANIME.has(w.function.name)) || (dreiD && DREI_D.has(w.function.name)) || (trellis && w.function.name === 'modell_3d_erzeugen'));
  const mitMusik = WILL_MUSIK.test(gespraech) ? [...liste, MUSIK_WERKZEUG] : liste;
  const mitErinnern = WILL_ERINNERN.test(gespraech) ? [...mitMusik, ERINNERUNG_WERKZEUG] : mitMusik;
  const mitFigur = WILL_FIGUR.test(gespraech) ? [...mitErinnern, FIGUR_WERKZEUG] : mitErinnern;
  const mitErweitern = WILL_ERWEITERN.test(gespraech) ? [...mitFigur, ...ERWEITERN_WERKZEUGE] : mitFigur;
  const mitDruck = WILL_DRUCK.test(gespraech)
    // Druck braucht für organische Formen auch den 3D-Weg (Blender, TRELLIS.2)
    ? [...mitErweitern, ...DRUCK_WERKZEUGE, ...CHAT_WERKZEUGE.filter((w) => !mitErweitern.includes(w) && (DREI_D.has(w.function.name) || (w.function.name === 'modell_3d_erzeugen' && trellis2Bereit())))]
    : mitErweitern;
  const mitPruef = WILL_PRUEF.test(gespraech) ? [...mitDruck, ...PRUEF_WERKZEUGE] : mitDruck;
  return KATALOG.chat[ctx.aufwand].unteragenten > 0 ? [...mitPruef, UNTERAGENT] : mitPruef;
}

/** Breite/Höhe eines PNG/JPG aus dem Dateikopf (für Bearbeiten im gleichen Format), auf das 64er-Raster der Bild-KI. */
function bildMasse(pfad: string): { breite: number; hoehe: number } {
  let b = 1024, h = 1024;
  try {
    const buf = readFileSync(pfad);
    if (buf.readUInt32BE(0) === 0x89504e47) { b = buf.readUInt32BE(16); h = buf.readUInt32BE(20); }
    else if (buf[0] === 0xff && buf[1] === 0xd8) {
      for (let i = 2; i < buf.length - 9;) {
        if (buf[i] !== 0xff) { i++; continue; }
        const typ = buf[i + 1], len = buf.readUInt16BE(i + 2);
        if (typ >= 0xc0 && typ <= 0xc3) { h = buf.readUInt16BE(i + 5); b = buf.readUInt16BE(i + 7); break; }
        i += 2 + len;
      }
    }
  } catch { /* Standard */ }
  const s = Math.min(1, 1344 / Math.max(b, h));
  const r = (v: number) => Math.max(512, Math.min(1536, Math.round((v * s) / 64) * 64));
  return { breite: r(b), hoehe: r(h) };
}

const kurz = (s: string, n: number) => (s.length > n ? s.slice(0, n) + ' …[gekürzt]' : s);
const pfadVon = (p: string) => resolve(isAbsolute(p) ? p : join(homedir(), p.replace(/^~[\\/]?/, '')));

function textAusHtml(html: string) {
  return html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

async function holen(url: string, ms = 12000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AIRIS', 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.6' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

/** Wartet auf genau diesen Galerie-Auftrag. */
function warteAufAuftrag(id: string, ms = 600_000): Promise<string> {
  return new Promise((ok, fehler) => {
    const t = setTimeout(() => { aus(); fehler(new Error('Die KI hat zu lange gebraucht.')); }, ms);
    const fertig = (datei: string, aid?: string) => { if (aid !== id) return; aus(); ok(datei); };
    const kaputt = (m: string, aid?: string) => { if (aid !== id) return; aus(); fehler(new Error(m)); };
    const aus = () => { clearTimeout(t); galerieEvents.off('fertig', fertig); galerieEvents.off('fehler', kaputt); };
    galerieEvents.on('fertig', fertig); galerieEvents.on('fehler', kaputt);
  });
}

const formatGroesse = (f: unknown, video = false): [number, number] => video
  ? (f === 'hoch' ? [480, 832] : f === 'quadrat' ? [640, 640] : [832, 480])
  : (f === 'quer' ? [1216, 832] : f === 'hoch' ? [832, 1216] : [1024, 1024]);
const dateiListe = (v: unknown) => String(v ?? '').split('|').map((x) => x.trim()).filter(Boolean).map(pfadVon);
const zeit = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min${Math.round(s % 60) ? ` ${Math.round(s % 60)} s` : ''}` : `${Math.round(s)} s`);
const auftragsId = (chatId: string) => `chat:${chatId}:${randomUUID().slice(0, 8)}`;

/** Startet einen Video-Auftrag (auch von der Bestätigungs-Karte aus) und aktualisiert die Video-Karte, wenn er fertig ist. */
export function videoStarten(o: Parameters<typeof videoSerie>[0] & { auftragId: string }, erwachsen: boolean, karte?: (k: ChatKarte) => void) {
  const titel = o.prompt.slice(0, 80);
  videoSerie(o, erwachsen);
  karte?.({ id: o.auftragId, art: 'video', titel, laeuft: true });
  void warteAufAuftrag(o.auftragId, 12 * 3600_000).then(
    (datei) => karte?.({ id: o.auftragId, art: 'video', titel, datei }),
    (e) => karte?.({ id: o.auftragId, art: 'video', titel, fehler: String((e as Error).message) }));
}

/** Hat die Datei eine Tonspur, wie lang ist sie? (über video_info / ffprobe) */
async function tonUndDauer(datei: string): Promise<{ ton: boolean; dauer: number }> {
  const r = await videoInfo(datei, dirname(datei));
  return { ton: !/Audio: keins/.test(r.text), dauer: Number(/Dauer: ([\d.]+)/.exec(r.text)?.[1] ?? 5) };
}

export async function fuehreAus(name: string, args: Record<string, any>, ctx: WerkzeugKontext): Promise<WerkzeugErgebnis> {
  const { erwachsen } = ctx;
  try {
    if (ctx.tiefe > 0 && !NUR_LESEN.has(name)) throw new Error('Unteragenten dürfen nur lesen.');
    switch (name) {
      case 'bild_erzeugen': {
        const [breite, hoehe] = formatGroesse(args.format);
        const auftragId = auftragsId(ctx.chatId);
        const ref = args.referenzbild ? pfadVon(String(args.referenzbild)) : undefined;
        const warten = warteAufAuftrag(auftragId);
        bildSerie({ prompt: String(args.prompt ?? ''), anzahl: 1, breite, hoehe, anime: args.stil === 'anime', aufwand: ctx.aufwand, herkunft: 'chat', auftragId, referenzen: ref && existsSync(ref) ? [ref] : undefined }, erwachsen);
        const datei = await warten;
        return { ok: true, bild: datei, info: 'Bild erzeugt', text: 'Das Bild wurde erzeugt und wird dem Nutzer automatisch direkt über deiner Antwort angezeigt. Sage nur kurz, was zu sehen ist. Schreibe KEIN Markdown-Bild, keinen Link und keinen Pfad.' };
      }
      case 'bild_bearbeiten': {
        const quelle = bildWaehlen(ctx.bilder?.() ?? [], args.bild as string | undefined);
        if (!quelle || !existsSync(quelle.pfad)) return { ok: false, info: 'Kein Bild', text: 'In diesem Chat gibt es dieses Bild nicht. Bitte den Nutzer, ein Bild anzuhängen oder erst eines zu erzeugen.' };
        const auftragId = auftragsId(ctx.chatId);
        const warten = warteAufAuftrag(auftragId);
        const { breite, hoehe } = bildMasse(quelle.pfad);
        bildSerie({ prompt: String(args.anweisung ?? ''), anzahl: 1, breite, hoehe, aufwand: ctx.aufwand, herkunft: 'chat', auftragId, bearbeiten: quelle.pfad }, erwachsen);
        const datei = await warten;
        return { ok: true, bild: datei, info: `✏️ Bild ${quelle.nr} bearbeitet`, text: `Bild ${quelle.nr} wurde bearbeitet; das neue Bild wird dem Nutzer automatisch gezeigt (das Original bleibt). Sage kurz, was sich geändert hat. Kein Markdown-Bild, kein Pfad.` };
      }
      case 'web_suche': {
        const q = String(args.anfrage ?? '').trim();
        const html = await holen(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=de-de`);
        const treffer = [...html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)]
          .slice(0, 6).map((m, i) => {
            let url = m[1];
            const u = url.match(/uddg=([^&]+)/); if (u) url = decodeURIComponent(u[1]);
            return `${i + 1}. ${textAusHtml(m[2])}\n   ${url}\n   ${textAusHtml(m[3])}`;
          });
        return { ok: true, info: `Websuche: ${q}`, text: treffer.length ? `Ergebnisse für "${q}":\n${treffer.join('\n')}\nNenne die Quellen (Domain) in deiner Antwort.` : 'Keine Treffer.' };
      }
      case 'webseite_lesen': {
        const url = String(args.url ?? '');
        if (!/^https?:\/\//i.test(url)) throw new Error('Nur http(s)-Adressen.');
        return { ok: true, info: `Gelesen: ${new URL(url).hostname}`, text: kurz(textAusHtml(await holen(url)), 8000) };
      }
      case 'datei_lesen': {
        const p = pfadVon(String(args.pfad ?? ''));
        const st = statSync(p);
        if (st.isDirectory()) throw new Error('Das ist ein Ordner – nutze ordner_auflisten.');
        // PDF, Word, Excel, PowerPoint: Text über das eingebettete Python
        if (DOKUMENT_ENDUNGEN.has(extname(p).toLowerCase())) {
          if (st.size > 60_000_000) throw new Error('Dokument ist zu groß (> 60 MB).');
          return { ok: true, info: `Dokument: ${basename(p)}`, text: await textAusDokument(p) };
        }
        if (st.size > 5_000_000) throw new Error('Datei ist zu groß (> 5 MB).');
        const inhalt = readFileSync(p, 'utf8');
        if (/\u0000/.test(inhalt.slice(0, 2000))) throw new Error('Keine Textdatei.');
        return { ok: true, info: `Datei: ${p}`, text: kurz(inhalt, 20000) };
      }
      case 'ordner_auflisten': {
        const p = pfadVon(String(args.pfad ?? ''));
        if (!existsSync(p)) throw new Error(`Gibt es nicht: ${p}`);
        const eintraege = readdirSync(p, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).slice(0, 200)
          .map((e) => (e.isDirectory() ? `📁 ${e.name}` : `📄 ${e.name}`));
        return { ok: true, info: `Ordner: ${p}`, text: `${p}\n${eintraege.join('\n') || '(leer)'}` };
      }
      case 'video_erzeugen': {
        const sekunden = Math.max(2, Math.min(600, Number(args.sekunden) || 5));
        const [breite, hoehe] = formatGroesse(args.format, true);
        const start = args.startbild ? pfadVon(String(args.startbild)) : undefined;
        const o = { prompt: String(args.prompt ?? ''), anzahl: 1, breite, hoehe, frames: Math.round(sekunden * 24) + 1, sekunden, fps: 24, anime: args.stil === 'anime', startbild: start && existsSync(start) ? start : undefined, aufwand: ctx.aufwand, herkunft: 'chat', auftragId: auftragsId(ctx.chatId) };
        if (!o.prompt.trim()) throw new Error('Beschreibung fehlt.');
        if (sekunden > 60) {
          return { ok: true, info: `Video (${zeit(sekunden)}) wartet auf Bestätigung`,
            karte: { id: o.auftragId, art: 'bestaetigen', titel: `Video mit ${zeit(sekunden)} erzeugen?`, text: `„${o.prompt.slice(0, 160)}“ – lange Videos entstehen Abschnitt für Abschnitt, Dauer je nach Aufwand ca. ${Math.round(sekunden / 6)}–${Math.round(sekunden / 2)} Minuten. Das Video erscheint danach hier und in der Galerie.`, knopf: 'Video starten', aktion: { type: 'videoSerie', ...o } },
            text: 'Das Video ist lang. Der Nutzer sieht eine Karte mit „Video starten“ und entscheidet selbst. Sage kurz, was geplant ist und wie lange es etwa dauert.' };
        }
        videoStarten(o, erwachsen, ctx.karte);
        return { ok: true, info: `Video (${zeit(sekunden)}) wird erzeugt`, karte: { id: o.auftragId, art: 'video', titel: o.prompt.slice(0, 80), laeuft: true },
          text: 'Das Video wird jetzt im Hintergrund erzeugt und erscheint automatisch in der Karte über deiner Antwort (und in der Galerie). Sage kurz, was entsteht. Kein Link, kein Pfad.' };
      }
      case 'video_bearbeiten': {
        const aktion = String(args.aktion) as SchnittAktion;
        const dateien = dateiListe(args.dateien);
        if (!dateien.length) throw new Error('Keine Datei angegeben.');
        for (const d of dateien) if (!existsSync(d)) throw new Error(`Datei nicht gefunden: ${d}`);
        const ordner = join(BILDER, 'schnitt'); mkdirSync(ordner, { recursive: true });
        const ziel = join(ordner, `${basename(dateien[0]).replace(/\.[^.]+$/, '')}_${aktion}_${Date.now().toString(36)}.${ENDUNG[aktion] ?? 'mp4'}`);
        const infos = await Promise.all(dateien.map((d) => tonUndDauer(d)));
        const argv = schnittArgumente({ aktion, dateien, ziel, ton: infos.map((x) => x.ton), dauern: infos.map((x) => x.dauer), start: args.start, ende: args.ende, faktor: args.faktor, untertitel: args.untertitel ? pfadVon(String(args.untertitel)) : undefined, format: args.format });
        const erg = await ffmpegAusfuehren(argv, dirname(ziel));
        if (!erg.ok) throw new Error(erg.text);
        const karte: ChatKarte = { id: randomUUID().slice(0, 8), art: 'video', titel: `${aktion.replace(/_/g, ' ')}: ${basename(dateien[0])}`, datei: ziel };
        return { ok: true, info: `Video bearbeitet (${aktion.replace(/_/g, ' ')})`, karte, text: `Fertig, gespeichert unter ${ziel}. Das Ergebnis wird dem Nutzer als Video-Karte angezeigt.` };
      }
      case 'video_info': {
        const erg = await videoInfo(pfadVon(String(args.datei ?? '')), homedir());
        return { ok: erg.ok, info: 'Video-Info', text: erg.text };
      }
      case 'transkribieren': {
        const d = pfadVon(String(args.datei ?? ''));
        const erg = await transkribieren(d, args.sprache ? String(args.sprache) : undefined, dirname(d), `${basename(d).replace(/\.[^.]+$/, '')}.srt`);
        return { ok: erg.ok, info: erg.ok ? 'Untertitel erstellt' : 'Transkription fehlgeschlagen', text: erg.text };
      }
      case 'anime_erstellen': {
        const sekunden = Math.round(Math.max(0.5, Math.min(30, Number(args.minuten) || 5)) * 60);
        const p = projektAnlegen({ thema: String(args.thema ?? ''), sekunden, stil: String(args.stil || 'moderner TV-Anime') });
        const karte: ChatKarte = { id: `anime-${p.id}`, art: 'anime', projektId: p.id };
        ctx.karte?.(karte);
        await drehbuchErstellen(p.id);
        const q = projektLaden(p.id);
        if (!q?.drehbuch) throw new Error(q?.fehler ?? 'Drehbuch konnte nicht geschrieben werden.');
        const d = q.drehbuch;
        const n = d.szenen.reduce((sum, x) => sum + x.einstellungen.length, 0);
        return { ok: true, info: `Drehbuch „${d.titel}“`, karte,
          text: `Drehbuch fertig (Projekt ${p.id}): „${d.titel}“ – ${d.logline}\nFiguren: ${d.figuren.map((f) => `${f.name} (${f.id})`).join(', ')}\n${d.szenen.length} Szenen, ${n} Einstellungen, ${zeit(sekunden)}.\nDie Produktion (Nachtauftrag, mehrere Stunden) startet erst, wenn der Nutzer in der Karte auf „Produzieren“ klickt. Fasse die Story kurz zusammen und frage, ob etwas geändert werden soll.` };
      }
      case 'anime_stand': {
        const liste = (args.id ? [projektLaden(String(args.id))] : projekteListe().slice(0, 8)).filter((x): x is NonNullable<typeof x> => !!x);
        if (!liste.length) return { ok: true, info: 'Keine Anime-Projekte', text: 'Es gibt noch keine Anime-Projekte.' };
        return { ok: true, info: 'Anime-Stand',
          text: liste.map((x) => `${x.id}: „${x.drehbuch?.titel ?? x.thema}“ – ${x.phase}${x.text ? `: ${x.text}` : ''}${x.film ? ` · Film: ${x.film}` : ''}${x.fehler ? ` · Fehler: ${x.fehler}` : ''}`).join('\n'),
          karte: args.id ? { id: `anime-${args.id}`, art: 'anime', projektId: String(args.id) } : undefined };
      }
      case 'anime_stoppen': { produktionStoppen(String(args.id)); return { ok: true, info: 'Anime gestoppt', text: 'Gestoppt – kann jederzeit fortgesetzt werden.' }; }
      case 'figur_trainieren': {
        const p = projektLaden(String(args.id));
        const f = p?.drehbuch?.figuren.find((x) => x.id === args.figur);
        if (!p || !f) throw new Error('Projekt oder Figur nicht gefunden.');
        return { ok: true, info: `Training „${f.name}“ wartet auf Bestätigung`,
          karte: { id: `train-${p.id}-${f.id}`, art: 'bestaetigen', titel: `Figur „${f.name}“ trainieren?`, text: 'AIRIS erzeugt Varianten der Figur und trainiert daraus eine LoRA (ca. 1–3 Stunden, Grafikkarte voll ausgelastet). Danach sieht die Figur in allen Bildern gleich aus.', knopf: 'Training starten', aktion: { type: 'figurTrainieren', id: p.id, figur: f.id } },
          text: 'Der Nutzer sieht eine Karte „Training starten“ und entscheidet selbst.' };
      }
      case 'unteragent': {
        if (!ctx.unteragent || ctx.tiefe > 0) throw new Error('Unteragenten sind auf dieser Aufwand-Stufe nicht verfügbar.');
        const rolle = String(args.rolle || 'Helfer').slice(0, 40), aufgabe = String(args.aufgabe ?? '');
        const karteId = `ua-${randomUUID().slice(0, 8)}`;
        ctx.karte?.({ id: karteId, art: 'unteragent', rolle, aufgabe, laeuft: true });
        const ergebnis = await ctx.unteragent(rolle, aufgabe, karteId);
        const karte: ChatKarte = { id: karteId, art: 'unteragent', rolle, aufgabe, ergebnis: kurz(ergebnis, 4000) };
        return { ok: true, info: `Unteragent „${rolle}“ fertig`, karte, text: `Ergebnis des Unteragenten „${rolle}“:\n${kurz(ergebnis, 8000)}` };
      }
      case 'dokument_erstellen': {
        const typ = dokumentTyp(String(args.typ ?? ''));
        if (!typ) return { ok: false, info: 'Unbekannter Dateityp', text: `Unbekannter Typ. Erlaubt: ${DOKUMENT_TYPEN.join(', ')}` };
        const datei = await dokumentErstellen(typ, String(args.dateiname ?? ''), String(args.inhalt ?? ''), String(args.titel ?? ''));
        const name = basename(datei);
        return { ok: true, info: `📄 ${name} erstellt`, karte: { id: `dok-${randomUUID().slice(0, 8)}`, art: 'datei', titel: name, datei },
          text: `Die Datei ${name} wurde gespeichert (${datei}). Der Nutzer sieht eine Karte mit „Öffnen“ und „Im Ordner zeigen“. Sage kurz, was drinsteht.` };
      }
      case 'modell_3d': {
        const ordner = join(dirname(dokumentOrdner()), '3D'); mkdirSync(ordner, { recursive: true });
        const datei = args.datei ? String(args.datei).split(/[\\/]/).pop() : undefined;
        const r = await blenderAusfuehren(String(args.skript ?? ''), datei, ordner);
        return { ok: r.ok, info: r.ok ? '🧊 3D-Modell aktualisiert (Live-Ansicht)' : '3D-Fehler', text: `${r.text}

${r.ok ? 'Der Nutzer sieht das Modell jetzt live. Beschreibe kurz, was zu sehen ist, oder verbessere es mit einem weiteren Schritt.' : `Korrigiere das Skript und RUFE modell_3d SOFORT erneut auf (nicht nur ankündigen). ${dreiDHinweis(String(r.text))}`}` };
      }
      case 'modell_3d_erzeugen': {
        if (!trellis2Bereit()) return { ok: false, info: 'TRELLIS.2 fehlt', text: 'TRELLIS.2 ist nicht eingerichtet. Baue das Modell stattdessen mit modell_3d (Blender).' };
        const wahl = args.bild != null && String(args.bild).trim() ? bildWaehlen(ctx.bilder?.() ?? [], String(args.bild) === 'letztes' ? undefined : String(args.bild)) : undefined;
        const prompt = String(args.prompt ?? '').trim();
        if (!wahl && !prompt) return { ok: false, info: 'Keine Vorlage', text: 'Gib eine Beschreibung (prompt) oder ein Bild aus dem Chat an.' };
        const id = `3d-${randomUUID().slice(0, 8)}`, titel = (prompt || `Bild ${wahl?.nr}`).slice(0, 80);
        ctx.karte?.({ id, art: 'modell3d', titel, laeuft: true, anteil: 0, text: 'Startet …' });
        let zuletzt = 0;
        try {
          const e = await modell3dErzeugen({ prompt: wahl ? undefined : prompt, bild: wahl?.pfad, blender: args.blender === 'ja', stufe: stufeAusAufwand(ctx.aufwand), aufwand: ctx.aufwand, erwachsen }, (s) => {
            if (!s.laeuft || Date.now() - zuletzt < 700) return;
            zuletzt = Date.now();
            ctx.karte?.({ id, art: 'modell3d', titel, laeuft: true, anteil: s.anteil, text: s.text, bild: s.bild });
          });
          ctx.karte?.({ id, art: 'modell3d', titel, datei: e.blender ?? e.datei, bild: e.bild, text: e.hinweis });
          return { ok: true, info: '🧊 3D-Modell erzeugt (TRELLIS.2)', text: `${e.text}\nDer Nutzer sieht das Modell als drehbare 3D-Ansicht in einer Karte. Beschreibe kurz, was entstanden ist; kein Pfad, kein Markdown-Bild. Für Änderungen an der Form kann es mit modell_3d (Blender) weiterbearbeitet werden.` };
        } catch (err) {
          const f = String((err as Error).message);
          ctx.karte?.({ id, art: 'modell3d', titel, fehler: f });
          return { ok: false, info: '3D-Fehler', text: `TRELLIS.2 ist fehlgeschlagen: ${f}\nErkläre dem Nutzer kurz den Grund. Falls sinnvoll, baue das Modell stattdessen mit modell_3d (Blender).` };
        }
      }
      case 'spiel_bereit': {
        const ordner3d = join(dirname(dokumentOrdner()), '3D');
        const wunsch = String(args.datei ?? '').trim();
        let quelle: string | undefined;
        if (wunsch && (isAbsolute(wunsch) || wunsch.startsWith('~'))) quelle = pfadVon(wunsch);
        else {
          const kandidaten: { pfad: string; zeit: number }[] = [];
          try { for (const f of readdirSync(ordner3d)) { const p = join(ordner3d, f); const st = statSync(p); if (st.isFile()) kandidaten.push({ pfad: p, zeit: st.mtimeMs }); } } catch { /* Ordner fehlt */ }
          quelle = quelleWaehlen(wunsch, kandidaten);
        }
        if (!quelle || !existsSync(quelle)) return { ok: false, info: 'Modell fehlt', text: `Kein passendes 3D-Modell gefunden${wunsch ? ` für „${wunsch}“` : ''} (gesucht in ${ordner3d}). Frag den Nutzer nach der Datei oder erzeuge erst ein Modell.` };
        const ziel = zielAus(String(args.ziel ?? ''));
        if (!ziel) return { ok: false, info: 'Ziel fehlt', text: `Unbekanntes Ziel. Möglich: ${SPIEL_ZIELE.join(', ')}.` };
        const id = `spiel-${randomUUID().slice(0, 8)}`, titel = `${basename(quelle)} → ${ziel}`;
        ctx.karte?.({ id, art: 'modell3d', titel, laeuft: true, anteil: 0, text: 'Startet …' });
        let zuletzt = 0;
        try {
          const rig = String(args.rigging ?? 'auto');
          const art = String(args.art ?? 'auto');
          const e = await spielBereit(quelle, ziel, {
            rigging: rig === 'ja' || rig === 'nein' ? rig : 'auto',
            art: art === 'hart' || art === 'organisch' ? art : 'auto',
            hoehe: Number(args.hoehe) > 0 ? Number(args.hoehe) : undefined,
          }, (f) => {
            if (Date.now() - zuletzt < 700) return;
            zuletzt = Date.now();
            ctx.karte?.({ id, art: 'modell3d', titel, laeuft: true, anteil: f.anteil, text: f.text });
          });
          ctx.karte?.({ id, art: 'modell3d', titel, datei: e.hauptdatei, text: `${e.bericht.lods.map((l, i) => `LOD${i} ${l.dreiecke}`).join(' · ')} Dreiecke` });
          return { ok: true, info: '🎮 Modell spielfertig', text: `${e.text}
Der Nutzer sieht das Ergebnis als drehbare 3D-Ansicht. Fasse kurz zusammen (Dreiecke, Texturen, wo die Dateien liegen, wie man sie in die Engine bringt).` };
        } catch (err) {
          const f = String((err as Error).message);
          ctx.karte?.({ id, art: 'modell3d', titel, fehler: f.slice(0, 400) });
          return { ok: false, info: 'Spielfertig fehlgeschlagen', text: `Spielfertig machen ist fehlgeschlagen: ${f}\nErkläre dem Nutzer kurz den Grund.` };
        }
      }
      case 'cad_erzeugen': {
        const wunsch = String(args.wunsch ?? '').trim();
        if (!wunsch) return { ok: false, info: 'Wunsch fehlt', text: 'Beschreibe das Teil mit allen Maßen in mm.' };
        if (druckWeg(wunsch) === 'netz') return { ok: false, info: 'Eher organisch', text: 'Das klingt nach einer organischen Form (Figur, Tier …) – dafür modell_3d_erzeugen (oder modell_3d) und danach druck_vorbereiten nehmen. CAD nur für technische Teile mit Maßen.' };
        const id = `cad-${randomUUID().slice(0, 8)}`;
        ctx.karte?.({ id, art: 'modell3d', titel: wunsch.slice(0, 80), laeuft: true, anteil: 0, text: 'CAD startet …' });
        try {
          const e = await cadErzeugen({ wunsch, name: args.name ? String(args.name) : undefined, material: materialAus(args.material), aufwand: ctx.aufwand },
            (t) => ctx.karte?.({ id, art: 'modell3d', titel: wunsch.slice(0, 80), laeuft: true, anteil: 0.5, text: t }));
          ctx.karte?.({ id, art: 'datei', titel: e.stl ? e.stl.split(/[\\/]/).pop()! : 'CAD', datei: e.stl ?? e.scad });
          return { ok: e.ok, info: e.ok ? '📐 CAD-Teil erzeugt' : 'CAD mit Mängeln', text: `${e.text}${e.bericht ? `\n${berichtText(e.bericht)}` : ''}\nNächster Schritt: druck_vorbereiten (datei = STL) und, wenn der Drucker bekannt ist, slicen.` };
        } catch (err) {
          const f = String((err as Error).message);
          ctx.karte?.({ id, art: 'modell3d', titel: wunsch.slice(0, 80), fehler: f });
          return { ok: false, info: 'CAD-Fehler', text: `CAD fehlgeschlagen: ${f}` };
        }
      }
      case 'druck_vorbereiten': {
        let datei: string;
        try { datei = modellDatei(args.datei ? String(args.datei) : undefined); } catch (e) { return { ok: false, info: 'Kein Modell', text: String((e as Error).message) }; }
        const material = materialAus(args.material);
        const b = await druckVorbereiten({ datei, zielMm: Number(args.groesse_mm) || undefined, achse: args.achse, material, duese: Number(args.duese) || undefined, aushoehlen: args.aushoehlen === 'ja' });
        const ziel = b.dateien?.['3mf'] ?? b.dateien?.stl;
        const karte: ChatKarte | undefined = ziel ? { id: `druck-${randomUUID().slice(0, 8)}`, art: 'datei', titel: ziel.split(/[\\/]/).pop()!, datei: ziel } : undefined;
        return { ok: b.ampel !== 'rot', info: b.ampel === 'gruen' ? '🖨️ Druckbereit' : b.ampel === 'gelb' ? '🖨️ Druckbar mit Hinweisen' : '🖨️ Nicht druckbereit', karte,
          text: `${berichtText(b)}\nErkläre dem Nutzer kurz das Ergebnis auf Deutsch. Bei Problemen: Lösung vorschlagen (z. B. größer skalieren). Zum Slicen nach dem Drucker fragen, falls unbekannt.` };
      }
      case 'slicen': {
        let datei: string;
        try { datei = modellDatei(args.datei ? String(args.datei) : undefined, undefined, /_druck\.(3mf|stl)$|\.(stl|3mf|obj)$/i); } catch (e) { return { ok: false, info: 'Kein Modell', text: String((e as Error).message) }; }
        if (!args.drucker) return { ok: false, info: 'Drucker fehlt', text: 'Frag den Nutzer, welchen Drucker (Marke + Modell) er hat.' };
        const e = await slicen({ datei, drucker: String(args.drucker), qualitaet: args.qualitaet, material: args.material, duese: Number(args.duese) || undefined });
        return { ok: true, info: '🧵 Geslict', karte: { id: `gcode-${randomUUID().slice(0, 8)}`, art: 'datei', titel: (e.gcode3mf ?? e.gcode).split(/[\\/]/).pop()!, datei: e.gcode3mf ?? e.gcode },
          text: `${sliceText(e)}\nNenne Druckzeit und Filament; erkläre, wie die Datei auf den Drucker kommt.` };
      }
      case 'dauerlauf_starten': {
        const ordner = pfadVon(String(args.ordner ?? ''));
        if (!existsSync(ordner)) return { ok: false, info: 'Ordner fehlt', text: `Den Ordner ${ordner} gibt es nicht. Frag den Nutzer nach dem Projektordner.` };
        const stunden = Math.min(24, Math.max(0.25, Number(args.stunden) || 1)), ziel = String(args.ziel ?? '').slice(0, 2000);
        return { ok: true, info: '🌙 Dauerlauf vorgeschlagen',
          karte: { id: `dauer-${randomUUID().slice(0, 8)}`, art: 'bestaetigen', titel: `Dauerlauf ${stunden} h starten?`, text: `Der Code-Agent arbeitet bis zu ${stunden} Stunden selbstständig in ${ordner}: „${ziel}“. Er darf dabei Tests und Builds ausführen, aber nichts außerhalb des Ordners ändern.`, knopf: 'Dauerlauf starten', aktion: { type: 'dauerStart', projekt: ordner, ziel, stunden, effort: 'hoch', befehle: true } },
          text: 'Der Nutzer sieht eine Karte „Dauerlauf starten“ und entscheidet selbst. Den Fortschritt sieht er im Code-Fenster.' };
      }
      case 'firma_starten': {
        const ordner = pfadVon(String(args.ordner ?? ''));
        const stunden = Math.min(48, Math.max(0.5, Number(args.stunden) || 6)), ziel = String(args.ziel ?? '').slice(0, 4000);
        if (!ziel.trim()) return { ok: false, info: 'Auftrag fehlt', text: 'Frag den Nutzer, was genau das Team bauen soll.' };
        return { ok: true, info: '🏢 AIRIS-Firma vorgeschlagen',
          karte: { id: `firma-${randomUUID().slice(0, 8)}`, art: 'bestaetigen', titel: `KI-Team für dieses Projekt starten (bis ${stunden} h)?`, text: `Ein Projektleiter stellt ein Team zusammen und plant Arbeitspakete; Fachrollen setzen um, ein Prüfer nimmt jedes Paket ab. Ordner: ${ordner}. Auftrag: „${ziel.slice(0, 400)}“. Es darf Tests und Builds ausführen, aber nichts außerhalb des Ordners ändern.`, knopf: 'Team starten', aktion: { type: 'firmaStart', projekt: ordner, ziel, stunden, effort: 'hoch', befehle: true } },
          text: 'Der Nutzer sieht eine Karte „Team starten“ und entscheidet selbst. Den Fortschritt (Rollen, Pakete, Abnahmen) sieht er im Code-Fenster unter „Team“.' };
      }
      case 'pc_steuern': {
        const aktion = String(args.aktion ?? '');
        if (!istPcAktion(aktion)) return { ok: false, info: 'Unbekannte PC-Aktion', text: `Unbekannt. Möglich: ${Object.keys(PC_AKTIONEN).join(', ')}` };
        const a = { ...args } as PcArgs & { aktion?: unknown }; delete a.aktion;
        const sitzung = `chat:${ctx.chatId}`;
        const risiko = pcRisiko(aktion, a, pcErlaubt(sitzung));
        if (risiko === 'nie') return { ok: false, info: 'abgelehnt', text: 'Das macht AIRIS nie selbst (Passwörter, PINs, Bankdaten). Der Nutzer muss das selbst eingeben.' };
        if (risiko === 'fragen') {
          const karteId = neueKartenId();
          return { ok: true, info: `🖥️ Bestätigung: ${pcBeschreibung(aktion, a)}`,
            karte: { id: karteId, art: 'bestaetigen', titel: `${pcBeschreibung(aktion, a)}?`, text: 'AIRIS möchte das auf deinem PC tun – nur nach deinem Klick (oder „Ja, bestätigen“).', knopf: 'Ja, ausführen', aktion: { type: 'pcAktion', aktion, args: a as Record<string, unknown>, sitzung, chatId: ctx.chatId, karteId } },
            text: 'Der Nutzer sieht eine Bestätigungskarte und entscheidet. Sag kurz, was passiert, wenn er bestätigt.' };
        }
        const r = await pcAusfuehren(aktion, a);
        return { ok: r.ok, info: `🖥️ ${aktion}`, text: r.text, ...(r.bild ? { bild: r.bild } : {}) };
      }
      case 'musik': {
        const a = String(args.aktion ?? 'status');
        if (a === 'play_pause' || a === 'weiter' || a === 'zurueck') { await medienSteuern(a); await new Promise((r) => setTimeout(r, 500)); }
        const s = await medienStand();
        if (!s?.titel) return { ok: true, info: '🎵 Keine Musik erkannt', text: 'Gerade läuft keine Musik, die AIRIS sehen kann (Spotify, Browser oder Mediaplayer starten).' };
        return { ok: true, info: `🎵 ${s.titel}`, text: `${s.spielt ? 'Läuft' : 'Pausiert'}: „${s.titel}“${s.kuenstler ? ` von ${s.kuenstler}` : ''}${s.app ? ` (${s.app})` : ''}.` };
      }
      case 'erinnerung': {
        const was = String(args.aktion ?? 'anlegen');
        if (was === 'liste') {
          const l = erinnerungen();
          return { ok: true, info: `⏰ ${l.length} Erinnerung(en)`, text: l.length ? l.map((e) => `- [${e.id}] ${wannText(e.zeit)}: ${e.text}`).join('\n') : 'Keine offenen Erinnerungen.' };
        }
        if (was === 'loeschen') { erinnerungLoeschen(String(args.id ?? '')); return { ok: true, info: '⏰ Erinnerung gelöscht', text: 'Gelöscht.' }; }
        const text = String(args.text ?? '').trim();
        const zeit = erinnerungsZeit(args);
        if (!text || !zeit) return { ok: false, info: 'Zeit oder Text fehlt', text: 'Gib text und entweder minuten oder uhrzeit (HH:MM, optional datum YYYY-MM-DD) an – die Zeit muss in der Zukunft liegen.' };
        const e = erinnerungAnlegen(text, zeit);
        return { ok: true, info: `⏰ Erinnerung ${wannText(e.zeit)}`, text: `Erinnerung gespeichert (${wannText(e.zeit)}): „${e.text}“. Zur Zeit taucht die Figur auf dem Desktop auf und sagt es.` };
      }
      case 'desktop_figur': {
        const roh = String(args.aktion ?? '').toLowerCase();
        if (roh === 'neue_bewegung') {
          const r = await figurErfinden(args.text ? String(args.text).slice(0, 300) : undefined);
          return { ok: r.ok, info: r.ok ? `🐺 Neue Bewegung „${r.name}“` : 'Bewegung nicht erfunden', text: r.text };
        }
        if (roh === 'bewegung') {
          const name = String(args.text ?? '').trim().toLowerCase();
          if (!name) return { ok: false, info: 'Name fehlt', text: 'Gib bei bewegung den Namen in text an.' };
          begleiterAktion('animation', name);
          return { ok: true, info: `🐺 Figur: ${name}`, text: `Die Figur führt „${name}“ vor.` };
        }
        const erlaubt = ['zeigen', 'verstecken', 'winken', 'tanzen', 'schlafen', 'aufwachen', 'freuen', 'glitch', 'sagen'] as const;
        const aktion = erlaubt.find((a) => a === roh);
        if (!aktion) return { ok: false, info: 'Unbekannte Aktion', text: `Erlaubt: ${erlaubt.join(', ')}` };
        begleiterAktion(aktion, args.text ? String(args.text).slice(0, 300) : undefined);
        const was = { zeigen: 'erscheint auf dem Desktop', verstecken: 'ist versteckt', winken: 'winkt', tanzen: 'tanzt', schlafen: 'schläft', aufwachen: 'ist wach', freuen: 'freut sich', glitch: 'glitcht', sagen: 'sagt etwas' }[aktion];
        return { ok: true, info: `🐺 Figur ${was}`, text: `Erledigt: Deine Figur ${was}. (Der Nutzer kann sie in Einstellungen → Desktop-Figur anpassen.)` };
      }
      case 'agent_erstellen': {
        const a = parseAgentDatei(agentDateiText({
          name: String(args.name ?? ''), description: String(args.beschreibung ?? ''), prompt: String(args.anweisung ?? ''),
          ...(args.nur_lesen === true || args.nur_lesen === 'true' ? { tools: ['Read', 'Grep', 'Glob', 'WebFetch', 'mcp__airis__web_suche', 'mcp__airis__webseite_lesen'] } : {}), model: 'inherit',
        }));
        if (!a) return { ok: false, info: 'Agent unvollständig', text: 'Name, Beschreibung und Anweisung sind nötig.' };
        if (['erkunder', 'tester', 'pruefer', 'planer', 'rechercheur'].includes(a.name)) return { ok: false, info: 'Name vergeben', text: `„${a.name}“ ist ein eingebauter Agent – wähle einen anderen Namen.` };
        const datei = agentSpeichern(a);
        return { ok: true, info: `🤖 Agent „${a.name}“ angelegt`, karte: { id: `ag-${randomUUID().slice(0, 8)}`, art: 'datei', titel: `${a.name}.md`, datei },
          text: `Agent „${a.name}“ gespeichert (${datei}). Ab der nächsten Nachricht nutzbar: im Chat über unteragent mit rolle "${a.name}", im Code-Fenster über das Agent-Werkzeug.` };
      }
      case 'skill_erstellen': {
        const name = String(args.name ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
        const beschreibung = String(args.beschreibung ?? '').replace(/\r?\n/g, ' ').replace(/"/g, "'").trim();
        const anleitung = String(args.anleitung ?? '').trim();
        if (!name || !beschreibung || !anleitung) return { ok: false, info: 'Skill unvollständig', text: 'Name, Beschreibung und Anleitung sind nötig.' };
        if (skillListe().some((s) => s.id === name) && !existsSync(join(EIGENE_SKILLS_ORDNER, name, '.eigen'))) return { ok: false, info: 'Name vergeben', text: `„${name}“ ist ein mitgelieferter Skill – wähle einen anderen Namen.` };
        const ordner = join(EIGENE_SKILLS_ORDNER, name);
        mkdirSync(ordner, { recursive: true });
        writeFileSync(join(ordner, 'SKILL.md'), `---\nname: ${name}\ndescription: "${beschreibung}"\n---\n\n${anleitung}\n`);
        writeFileSync(join(ordner, '.eigen'), '');
        return { ok: true, info: `🧩 Skill „${name}“ gespeichert`, karte: { id: `sk-${randomUUID().slice(0, 8)}`, art: 'datei', titel: 'SKILL.md', datei: join(ordner, 'SKILL.md') },
          text: `Skill „${name}“ gespeichert. AIRIS lädt ihn künftig automatisch, wenn er passt (im Chat mit skill_laden, im Code-Fenster über das Skill-Werkzeug).` };
      }
      case 'skill_laden': {
        const id = String(args.name ?? '').trim().toLowerCase();
        const text = skillAnleitung(id);
        if (!text) return { ok: false, info: `Skill „${id}“ nicht gefunden`, text: `Diesen Skill gibt es nicht. Verfügbar: ${skillListe().map((s) => s.id).join(', ')}` };
        return { ok: true, info: `📘 Skill „${id}“ geladen`, text: kurz(text.replace(/^---[\s\S]*?---\s*/, ''), 12000) };
      }
      case 'pruefstand_starten': {
        if (IST_KLON) return { ok: false, info: 'In der Kopie nicht möglich', text: 'Das ist selbst eine Prüfstand-Kopie – hier startet kein weiterer Prüfstand.' };
        if (pruefstaende().some((p) => p.laeuft)) return { ok: false, info: 'Prüfstand läuft schon', text: `Es läuft schon ein Prüfstand:\n${pruefstandText()}` };
        const stunden = Math.min(Math.max(Number(args.stunden) || 1, 0.1), 12);
        const auftrag = String(args.auftrag ?? '').trim() || 'Teste alle Bereiche von AIRIS gründlich.';
        return { ok: true, info: 'Prüfstand wartet auf Bestätigung',
          karte: { id: `pruef-${randomUUID().slice(0, 8)}`, art: 'bestaetigen', titel: `Prüfstand starten (bis ${zeit(stunden * 3600)})?`, text: `AIRIS kopiert sich 1:1, startet die Kopie abgeschottet und testet sie: „${auftrag.slice(0, 200)}“. Jederzeit anhaltbar (Einstellungen → Prüfstand). Danach liegt ein Bericht (Word + PDF) in Dokumente/AIRIS.`, knopf: 'Prüfstand starten', aktion: { type: 'pruefstandStart', auftrag, stunden, effort: ctx.aufwand === 'niedrig' ? 'mittel' : ctx.aufwand } },
          text: 'Der Nutzer sieht eine Karte „Prüfstand starten“ und startet selbst. Sage kurz, was passiert und dass er jederzeit anhalten kann („stopp den Prüfstand“).' };
      }
      case 'pruefstand_stoppen': {
        const p = args.id ? pruefstaende().find((x) => x.id === args.id) : pruefstaende().find((x) => x.laeuft);
        if (!p?.laeuft) return { ok: true, info: 'Kein laufender Prüfstand', text: 'Es läuft gerade kein Prüfstand.' };
        pruefstandStoppen(p.id);
        return { ok: true, info: `Prüfstand ${p.id} wird angehalten`, text: `Prüfstand ${p.id} wird angehalten. Die Kopie wird beendet und der Bericht mit ${p.befunde.length} Befunden geschrieben (Einstellungen → Prüfstand).` };
      }
      case 'pruefstand_status': {
        const p = pruefstaende()[0];
        const datei = p?.berichte.find((b) => b.endsWith('.pdf')) ?? p?.berichte[0];
        return { ok: true, info: 'Prüfstand-Stand', text: pruefstandText(), karte: datei && !p.laeuft ? { id: `pruefbericht-${p.id}`, art: 'datei', titel: basename(datei), datei } : undefined };
      }
      case 'merken': { const t = merke(String(args.fakt ?? '')); return { ok: true, info: t, text: t }; }
      case 'vergessen': { const t = vergiss(String(args.suche ?? '')); return { ok: true, info: t, text: t }; }
      default: throw new Error(`Unbekanntes Werkzeug ${name}`);
    }
  } catch (e) {
    const m = String((e as Error).message ?? e);
    return { ok: false, info: `${name}: ${m}`, text: `Fehler: ${m}` };
  }
}
