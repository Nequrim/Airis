// Werkzeuge, die das Sprachmodell im Chat selbst aufrufen kann (Ollama-Tool-Calling).
// Der Chat kann alles: Bilder, Videos, Videoschnitt, Anime, Training, Web, Dateien, Gedächtnis, Unteragenten.
// Lange Aufträge (Anime-Produktion, Training, Videos > 1 min) starten erst nach Klick auf „Starten“ (Bestätigungs-Karte).
import { readFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { bildSerie, videoSerie, galerieEvents, BILDER } from './galerie.js';
import { merke, vergiss } from './gedaechtnis.js';
import { ffmpegAusfuehren, transkribieren, videoInfo } from './video.js';
import { schnittArgumente, ENDUNG, type SchnittAktion } from './videoRezepte.js';
import { projektAnlegen, drehbuchErstellen, projektLaden, projekteListe, produktionStoppen } from './anime/produktion.js';
import { KATALOG } from './katalog.js';
import { skillAnleitung, skillListe } from './skilltree.js';
import { dokumentErstellen } from './dokumente.js';
import { dokumentTyp, DOKUMENT_TYPEN } from './dokumenteLogik.js';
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
  fn('datei_lesen', 'Liest eine Textdatei vom PC des Nutzers (z. B. Code, Notizen, CSV).', {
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
  fn('dokument_erstellen', 'Erstellt eine Datei im Ordner Dokumente/AIRIS: Word (docx), PDF, Excel (xlsx), PowerPoint (pptx), Markdown, Text, CSV oder HTML. Inhalt als Markdown (# Überschriften, - Listen, **fett**, | Tabellen |); bei pptx ist jede ## Überschrift eine Folie, bei xlsx/csv eine Markdown-Tabelle.', {
    typ: { type: 'string', description: 'Dateityp', enum: [...DOKUMENT_TYPEN] },
    dateiname: { type: 'string', description: 'Dateiname ohne Pfad, z. B. "Lebenslauf Max Muster"' },
    titel: { type: 'string', description: 'Titel im Dokument (optional)' },
    inhalt: { type: 'string', description: 'Vollständiger Inhalt als Markdown' },
  }, ['typ', 'dateiname', 'inhalt']),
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

const UNTERAGENT = fn('unteragent', 'Startet einen Unteragenten (gleiches Modell, eigene Unterhaltung) für eine abgegrenzte Teilaufgabe, z. B. Recherche zu einem Teilthema, Dateien durchsehen, Gegenprüfen. Liefert nur dessen Zusammenfassung. Mehrere Unteragenten in derselben Runde laufen auf mehreren Grafikkarten gleichzeitig.', {
  rolle: { type: 'string', description: 'Kurzer Rollenname, z. B. "Rechercheur", "Prüfer", "Datei-Leser"' },
  aufgabe: { type: 'string', description: 'Genaue Aufgabe mit allen nötigen Infos (der Unteragent sieht den Chat nicht)' },
}, ['rolle', 'aufgabe']);

/** Nur lesende Werkzeuge für Unteragenten. */
const NUR_LESEN = new Set(['web_suche', 'webseite_lesen', 'datei_lesen', 'ordner_auflisten', 'video_info', 'skill_laden']);

const GRUNDWERKZEUGE = new Set(['dokument_erstellen', 'bild_erzeugen', 'web_suche', 'webseite_lesen', 'datei_lesen', 'ordner_auflisten', 'merken', 'vergessen', 'skill_laden']);
const VIDEO = new Set(['video_erzeugen', 'video_bearbeiten', 'video_info', 'transkribieren']);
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
  const liste = CHAT_WERKZEUGE.filter((w) => GRUNDWERKZEUGE.has(w.function.name) || (video && VIDEO.has(w.function.name)) || (anime && ANIME.has(w.function.name)));
  const mitPruef = WILL_PRUEF.test(gespraech) ? [...liste, ...PRUEF_WERKZEUGE] : liste;
  return KATALOG.chat[ctx.aufwand].unteragenten > 0 ? [...mitPruef, UNTERAGENT] : mitPruef;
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
