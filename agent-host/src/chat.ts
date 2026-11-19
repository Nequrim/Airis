// Chat-Modus: Gespräch mit Werkzeugen (Bild, Web, Dateien, Gedächtnis), direkt über Ollama /api/chat (Streaming).
// Verläufe liegen als JSON in ~/.airis/chats/<id>.json.
import { merkeTokS } from './gpuVerbund.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, hostname, platform, release, userInfo } from 'node:os';
import { DATA_DIR, OLLAMA } from './env.js';
import { faehigkeitenSicher, kontextVon, passenderKontext } from './system.js';
import { fakten, automatischMerken } from './gedaechtnis.js';
import { werkzeugeFuer, fuehreAus, type WerkzeugKontext } from './chatWerkzeuge.js';
import { KATALOG } from './katalog.js';
import { leihe, plan } from './hardware.js';
import { parallelePlaetze } from './hardwareLogik.js';
import { quellenZusatz } from './quellen.js';
import type { Aufwand, ChatInfo, ChatKarte, ChatNachricht, ServerMsg } from './protocol.js';
import { ERWACHSEN_SYSTEM } from './schutz.js';
import { platzFuerSprachmodell } from './vorlesen.js';
import { bildMerken, bildUebersicht, ohneFremdschrift, will3dBauen, willBearbeiten, willFigur, type ChatBild } from './bildLogik.js';
import { willPcAktion } from './pcLogik.js';
import { kuerzeFuerKontext, verstaendlicherFehler } from './kontextLogik.js';
import { eigeneAgenten } from './agenten.js';
import { agentenUebersicht, agentFuerRolle, willErstellen } from './agentenLogik.js';
import { skillAnleitung, skillListe, skillsFuerText } from './skilltree.js';

const SYSTEMNAME: Record<string, string> = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' };

/** Passende Skills automatisch mitgeben (im Hintergrund – das Modell muss sie nicht erst laden). */
function skillZusatz(frage: string): string {
  const teile = skillsFuerText(frage).slice(0, 2)
    .map((id) => [id, skillAnleitung(id).replace(/^---[\s\S]*?---\s*/, '').slice(0, 3500)] as const)
    .filter(([, t]) => t);
  if (!teile.length) return '';
  return ['Passendes Fachwissen für diese Anfrage (Werkzeuge daraus, die du nicht hast, gibt es nur im Code-Fenster – dann darauf hinweisen):',
    ...teile.map(([id, t]) => `### Skill „${id}“\n${t}`)].join('\n\n');
}

const ORDNER = join(DATA_DIR, 'chats');
mkdirSync(ORDNER, { recursive: true });

interface ChatDatei { id: string; titel: string; aktualisiert: number; modell?: string; nachrichten: ChatNachricht[]; bilder?: ChatBild[] }

const datei = (id: string) => {
  if (!/^[a-z0-9-]{4,64}$/i.test(id)) throw new Error('Ungültige Chat-ID');
  return join(ORDNER, `${id}.json`);
};
function lies(id: string): ChatDatei | null {
  const f = datei(id);
  try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; }
}
const schreib = (c: ChatDatei) => writeFileSync(datei(c.id), JSON.stringify(c, null, 1));

export function chatListe(): ChatInfo[] {
  const out: ChatInfo[] = [];
  for (const f of readdirSync(ORDNER)) {
    if (!f.endsWith('.json')) continue;
    const c = lies(f.slice(0, -5));
    if (c) out.push({ id: c.id, titel: c.titel, aktualisiert: c.aktualisiert, modell: c.modell });
  }
  return out.sort((a, b) => b.aktualisiert - a.aktualisiert);
}
export const chatVerlauf = (id: string) => lies(id)?.nachrichten ?? [];
export function chatUmbenennen(id: string, titel: string) { const c = lies(id); if (c) { c.titel = titel.slice(0, 120) || c.titel; schreib(c); } }
export function chatLoeschen(id: string) { rmSync(datei(id), { force: true }); }

/** Systemprompt mit allem, was eine „schlaue“ Assistentin wissen sollte: Zeit, PC, Gedächtnis, Werkzeuge. */
function systemPrompt(werkzeuge: boolean, frage = ''): string {
  const jetzt = new Date();
  const datum = jetzt.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const uhr = jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const f = fakten();
  return [
    'Du bist AIRIS, eine kluge, freundliche Assistentin, die komplett lokal auf dem PC des Nutzers läuft.',
    'Antworte in der Sprache des Nutzers – kurz und direkt bei einfachen Fragen, gründlich und gut gegliedert bei komplexen (Markdown erlaubt, Code in ```-Blöcken).',
    'Wenn du nachdenkst, denke auf Deutsch.',
    `Heute ist ${datum}, es ist ${uhr} Uhr (${zone}).`,
    `PC: ${hostname()}, ${SYSTEMNAME[platform()] ?? platform()} ${release()}, Benutzer ${userInfo().username}, Benutzerordner ${homedir()}.`,
    f.length ? `Was du über den Nutzer weißt:\n${f.map((x) => `- ${x.text}`).join('\n')}` : '',
    werkzeuge
      ? [
        'Du kannst (mit Werkzeugen) ALLES, was AIRIS kann – nutze sie selbstständig, wenn sie helfen:',
        '- Bilder (bild_erzeugen, auch Anime-Stil und mit Referenzbild) und Videos von 2 s bis 10 min (video_erzeugen).',
        '- Bilder BEARBEITEN wie bei Gemini (bild_bearbeiten): Bezieht sich der Nutzer auf ein vorhandenes Bild („mach es heller“, „entferne …“, „füge … hinzu“, „ohne Hintergrund“), nimm bild_bearbeiten statt bild_erzeugen.',
        '- Videoschnitt: kürzen, zusammenfügen, Untertitel einbrennen, Tempo, Musik unterlegen, Format, GIF (video_bearbeiten), video_info, transkribieren (Untertitel aus Sprache).',
        '- Anime-Studio: aus einem Thema Drehbuch, Figuren, japanische Stimmen mit deutschen Untertiteln, Musik und fertigen Film (anime_erstellen → Nutzer klickt „Produzieren“; anime_stand, anime_stoppen, figur_trainieren).',
        '- Web (web_suche, webseite_lesen), Dateien/Ordner lesen, Fakten merken/vergessen, Dokumente erstellen (Word, PDF, Excel, PowerPoint).',
        '- Den PC steuern (pc_steuern): Programme öffnen/schließen, Fenster, Bildschirmfoto, Tippen/Klicken, Lautstärke, Helligkeit, Drucken, Bluetooth, Standby/Herunterfahren, Dateien, Smart Home (Home Assistant) und andere PCs per SSH. Riskantes bestätigt der Nutzer per Karte – mach einfach, was er sagt.',
        'WICHTIG: Bei jedem Wunsch, am PC etwas zu tun (öffnen, schließen, lauter, leiser, stumm, herunterfahren, neu starten, sperren, Licht an/aus, Screenshot, drucken, tippen …), rufe IMMER pc_steuern auf. Behaupte NIE, etwas getan zu haben, ohne das Werkzeug aufgerufen zu haben.',
        '- 3D-Modelle in Blender bauen (modell_3d) – der Nutzer sieht sie live.',
        '- Wenn jemand möchte, dass stundenlang/über Nacht an einem Projekt weitergearbeitet wird: dauerlauf_starten.',
        '- Bei großen Aufgaben: zerlege sie und gib Teilaufgaben an Unteragenten (unteragent), wenn verfügbar – mehrere in einer Runde laufen auf mehreren Grafikkarten gleichzeitig.',
        `- Fachwissen (Skills): Hole mit skill_laden die Anleitung, bevor du Spezialaufgaben planst oder erklärst. Verfügbar: ${skillListe().map((x) => x.id).join(', ')}.`,
        'Lange Aufträge (Anime-Produktion, Training, Videos über 1 min) startet der Nutzer selbst per Knopf – kündige sie nur an. Erfinde keine Fakten – suche lieber.',
      ].join('\n')
      : '',
    werkzeuge ? skillZusatz(frage) : '',
  ].filter(Boolean).join('\n');
}

/** Denken lohnt sich nur bei echten Aufgaben – bei „Hallo“ oder „Wie heiße ich?“ kostet es nur Zeit. Stufe laut Katalog. */
export function sollDenken(text: string, aufwand: Aufwand): boolean {
  const d = KATALOG.chat[aufwand].denken;
  if (d === 'aus') return false;
  if (d === 'immer') return true;
  const t = text.toLowerCase();
  if (t.length > 280 || /```/.test(t)) return true;
  return /\b(warum|wieso|erkl[äa]r|beweis|berechne|rechne|l[öo]se|analys|vergleich|plan|strategie|optimier|debug|fehler|schritt f[üu]r schritt|code|programm|funktion|algorithm|r[äa]tsel|logik)/.test(t);
}

const kontextCache = new Map<string, number | null>();
async function kontextFuer(modell: string): Promise<number | undefined> {
  if (/^lc(18)?-/.test(modell)) return undefined;                   // AIRIS-Varianten haben den passenden Kontext eingebaut
  if (!kontextCache.has(modell)) kontextCache.set(modell, await passenderKontext(modell));
  return kontextCache.get(modell) ?? undefined;
}

function bildBase64(pfad: string): string | null {
  try { return readFileSync(pfad).toString('base64'); } catch { return null; }
}

/** Kleine Modelle „erfinden“ gern Markdown-Bilder mit fremden URLs – die würden beim Anzeigen fremde Server kontaktieren. */
export const ohneFremdbilder = (t: string) => t.replace(/!\[[^\]]*\]\((?:https?:)?\/\/[^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim();

const laufend = new Map<string, AbortController>();

/** Karte in einer gespeicherten Chat-Nachricht ersetzen/ergänzen (z. B. Video im Hintergrund fertig) und melden. */
export function chatKarteSetzen(chatId: string, k: ChatKarte, senden: (m: ServerMsg) => void) {
  const c = lies(chatId);
  if (c) {
    for (let i = c.nachrichten.length - 1; i >= 0; i--) {
      const ks = c.nachrichten[i].karten;
      const j = ks?.findIndex((x) => x.id === k.id) ?? -1;
      if (ks && j >= 0) { ks[j] = k; schreib(c); break; }
    }
  }
  senden({ type: 'chatKarte', id: chatId, karte: k });
}

/** Ein Unteragent: eigene, kurze Unterhaltung mit demselben Modell, nur lesende Werkzeuge, liefert eine Zusammenfassung. */
async function unteragentLaufen(o: { modell: string; rolle: string; aufgabe: string; erwachsen: boolean; aufwand: Aufwand; chatId: string; signal: AbortSignal; schritt: (s: string) => void }): Promise<string> {
  const instanz = leihe(true);
  try {
    const ctx: WerkzeugKontext = { erwachsen: o.erwachsen, aufwand: o.aufwand, chatId: o.chatId, tiefe: 1 };
    const kann = await faehigkeitenSicher(o.modell);
    // eigener Agent (~/.airis/claude/agents/<name>.md), wenn die Rolle seinem Namen entspricht
    const eigener = agentFuerRolle(eigeneAgenten(), o.rolle);
    const nachrichten: any[] = [
      { role: 'system', content: (eigener ? `${eigener.prompt}\n\n` : '') + `Du bist ein Unteragent von AIRIS mit der Rolle „${o.rolle}“. Erledige genau die gegebene Aufgabe gründlich und selbstständig mit deinen (nur lesenden) Werkzeugen. Antworte am Ende mit einer kompakten, faktengenauen Zusammenfassung (Quellen/Dateipfade nennen). Denke und antworte auf Deutsch.` },
      { role: 'user', content: o.aufgabe },
    ];
    let text = '';
    let nachfragen = 0;
    for (let runde = 0; runde < 7; runde++) {
      const letzte = runde === 6;                       // letzte Runde: ohne Werkzeuge, nur noch zusammenfassen
      const r = await fetch(`${instanz.url}/api/chat`, {
        method: 'POST', signal: o.signal,
        body: JSON.stringify({ model: o.modell, messages: nachrichten, stream: false, keep_alive: '30m', ...(kann.includes('thinking') ? { think: true } : {}), ...(kann.includes('tools') && !letzte ? { tools: werkzeugeFuer(ctx) } : {}) }),
      });
      if (!r.ok) throw new Error(`Ollama (${instanz.url}): ${r.status} ${await r.text().catch(() => '')}`.trim());
      const d = await r.json() as { message?: { content?: string; thinking?: string; tool_calls?: { function: { name: string; arguments: Record<string, any> } }[] } };
      // Denk-Reste (<think>…</think>) gehören nicht ins Ergebnis
      text = (d.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>|<\/?think>/g, '').trim();
      const aufrufe = d.message?.tool_calls ?? [];
      if (!aufrufe.length) {
        if (text || nachfragen++ >= 1) break;
        // nur gedacht, nichts geschrieben → einmal ausdrücklich um die Zusammenfassung bitten
        nachrichten.push({ role: 'assistant', content: '' }, { role: 'user', content: 'Schreibe jetzt deine Zusammenfassung als normalen Text (keine Werkzeuge mehr).' });
        continue;
      }
      nachrichten.push({ role: 'assistant', content: text, tool_calls: aufrufe });
      for (const { function: f } of aufrufe) {
        const e = await fuehreAus(f.name, f.arguments ?? {}, ctx);
        o.schritt(e.info);
        nachrichten.push({ role: 'tool', tool_name: f.name, content: e.text });
      }
    }
    return ohneFremdbilder(text) || '(keine Antwort)';
  } finally { instanz.zurueck(); }
}

export function chatStopp(id: string) { laufend.get(id)?.abort(); }

interface OllamaZeile {
  message?: { content?: string; thinking?: string; tool_calls?: { function: { name: string; arguments: Record<string, any> } }[] };
  done?: boolean; eval_count?: number; eval_duration?: number; error?: string;
}

export async function chatSenden(
  o: { id: string; text: string; modell: string; aufwand: Aufwand; bilder?: string[]; neuErzeugen?: boolean; erwachsen?: boolean },
  senden: (m: ServerMsg) => void,
) {
  if (laufend.has(o.id)) throw new Error('In diesem Chat läuft schon eine Antwort.');
  platzFuerSprachmodell();   // kleine Grafikkarte: Stimme freigeben, damit das Sprachmodell ganz auf die GPU passt
  const c: ChatDatei = lies(o.id) ?? { id: o.id, titel: o.text.split('\n')[0].slice(0, 60) || 'Neuer Chat', aktualisiert: Date.now(), nachrichten: [] };
  if (o.neuErzeugen) {
    while (c.nachrichten.length && c.nachrichten[c.nachrichten.length - 1].rolle === 'assistant') c.nachrichten.pop();
  } else {
    c.nachrichten.push({ rolle: 'user', text: o.text, bilder: o.bilder?.length ? o.bilder : undefined });
    for (const b of o.bilder ?? []) c.bilder = bildMerken(c.bilder ?? [], { pfad: b, text: `vom Nutzer angehängt: ${o.text.slice(0, 70) || 'Bild'}`, herkunft: 'angehaengt' });
    automatischMerken(o.text);
  }
  c.modell = o.modell; c.aktualisiert = Date.now();
  schreib(c);
  senden({ type: 'chatListe', chats: chatListe() });

  const kann = await faehigkeitenSicher(o.modell);
  const sieht = kann.includes('vision');
  const letzteFrage = [...c.nachrichten].reverse().find((n) => n.rolle === 'user')?.text ?? '';
  const denken = kann.includes('thinking') && sollDenken(letzteFrage, o.aufwand);
  const mitWerkzeugen = kann.includes('tools');
  // eigene Agenten (wie Claude Code) – im Chat über das Werkzeug unteragent (rolle = Name)
  const agenten = mitWerkzeugen && KATALOG.chat[o.aufwand].unteragenten > 0 ? agentenUebersicht(eigeneAgenten()) : '';
  const sys = [systemPrompt(mitWerkzeugen, letzteFrage), mitWerkzeugen ? bildUebersicht(c.bilder ?? []) : '',
    agenten ? `${agenten}. Rufe sie mit dem Werkzeug unteragent auf (rolle = Name des Agenten).` : ''].filter(Boolean).join('\n');
  const nachrichten: any[] = [
    { role: 'system', content: o.erwachsen ? `${sys}\n${ERWACHSEN_SYSTEM}` : sys },
    ...c.nachrichten.filter((n) => !n.fehler).map((n) => {
      const bilder = sieht && n.rolle === 'user' && n.bilder ? n.bilder.map(bildBase64).filter((b): b is string => !!b) : [];
      return { role: n.rolle, content: n.text, ...(bilder.length ? { images: bilder } : {}) };
    }),
  ];
  const num_ctx = await kontextFuer(o.modell);
  // zu lange letzte Nachricht: Mitte auslassen statt still abschneiden (die Frage steht meist am Ende)
  let kuerzung = 0;
  const letzte = nachrichten[nachrichten.length - 1];
  const fenster = num_ctx ?? (await kontextVon(o.modell)) ?? undefined;   // lc-Varianten: Kontext steckt in der Variante
  if (fenster && letzte?.role === 'user' && typeof letzte.content === 'string') {
    const belegt = Math.ceil(nachrichten.slice(0, -1).reduce((s, n) => s + String(n.content ?? '').length, 0) / 3) + 4000;   // + Werkzeuge
    const k = kuerzeFuerKontext(letzte.content, fenster, belegt);
    if (k.ausgelassen) { letzte.content = k.text; kuerzung = k.ausgelassen; }
  }
  const abort = new AbortController();
  laufend.set(o.id, abort);
  const start = Date.now();
  const antwort: ChatNachricht = { rolle: 'assistant', text: '', denken: '', modell: o.modell };
  if (kuerzung) {
    const hinweis = `_(Deine Nachricht ist länger als das Kontextfenster – ${kuerzung.toLocaleString('de-DE')} Zeichen aus der Mitte wurden ausgelassen; Anfang und Ende sind drin.)_

`;
    antwort.text = hinweis; senden({ type: 'chatDelta', id: o.id, text: hinweis });
  }
  /** Quellen aus Websuche/Webseiten – werden angehängt, falls die Antwort sie nicht nennt */
  const quellen: string[] = [];
  /** Karte anzeigen bzw. aktualisieren – während der Antwort im Stream, danach in der gespeicherten Nachricht. */
  let fertig = false;
  const karte = (k: ChatKarte) => {
    if (fertig) return chatKarteSetzen(o.id, k, senden);
    const liste = (antwort.karten ??= []);
    const i = liste.findIndex((x) => x.id === k.id);
    if (i >= 0) liste[i] = k; else liste.push(k);
    senden({ type: 'chatDelta', id: o.id, karte: k });
  };
  const ctx: WerkzeugKontext = {
    erwachsen: !!o.erwachsen, aufwand: o.aufwand, chatId: o.id, tiefe: 0, karte, bilder: () => c.bilder ?? [],
    unteragent: (rolle, aufgabe, karteId) => {
      const schritte: string[] = [];
      return unteragentLaufen({ modell: o.modell, rolle, aufgabe, erwachsen: !!o.erwachsen, aufwand: o.aufwand, chatId: o.id, signal: abort.signal,
        schritt: (s) => { schritte.push(s); karte({ id: karteId, art: 'unteragent', rolle, aufgabe, laeuft: true, schritte: schritte.slice(-6) }); } });
    },
  };
  const maxUnteragenten = KATALOG.chat[o.aufwand].unteragenten;
  // Werkzeug-Auswahl nach Inhalt der letzten Nachrichten (Video/Anime nur, wenn es darum geht)
  const gespraech = c.nachrichten.slice(-4).map((n) => n.text).join('\n');
  let formatFehler = 0;
  let unteragentenBisher = 0;
  // Kleine Modelle behaupten manchmal „erledigt“, ohne das Werkzeug aufzurufen → einmal nachhaken, dann selbst ausführen
  const sollWerkzeug = !mitWerkzeugen ? undefined
    : willBearbeiten(letzteFrage, !!c.bilder?.length) ? 'bild_bearbeiten'
    : willFigur(letzteFrage) ? 'desktop_figur'
    : willPcAktion(letzteFrage) ? 'pc_steuern'
    : will3dBauen(letzteFrage) && werkzeugeFuer(ctx, gespraech).some((w) => w.function.name === 'modell_3d') ? 'modell_3d'
    : willErstellen(letzteFrage);
  let nachgehakt = false, werkzeugBenutzt = false;
  try {
    // Werkzeug-Schleife: höchstens 6 Runden (Modell → Werkzeug → Modell …)
    for (let runde = 0; runde < 6; runde++) {
      const r = await fetch(`${OLLAMA}/api/chat`, {
        method: 'POST', signal: abort.signal,
        body: JSON.stringify({
          model: o.modell, messages: nachrichten, stream: true, keep_alive: '30m',
          ...(kann.includes('thinking') ? { think: denken } : {}),
          // eindeutiger Figur-Wunsch: PC-Steuerung und Bild-Werkzeuge ausblenden (sonst machte das 9B-Modell Bildschirmfotos und malte)
          ...(mitWerkzeugen ? { tools: werkzeugeFuer(ctx, gespraech).filter((w) => sollWerkzeug !== 'desktop_figur' || !/^(pc_steuern|bild_erzeugen|bild_bearbeiten)$/.test(w.function.name)) } : {}),
          ...(num_ctx ? { options: { num_ctx } } : {}),
        }),
      });
      if (!r.ok || !r.body) {
        const fehlertext = await r.text().catch(() => '');
        // Modell hat einen Werkzeugaufruf im falschen Format erzeugt (Ollama-Parser) → einmal neu würfeln
        if (r.status === 500 && /expected element type|tool call|parse|unexpected/i.test(fehlertext) && formatFehler++ < 2) { runde--; continue; }
        throw new Error(`Ollama: ${r.status} ${fehlertext}`.trim());
      }
      const dec = new TextDecoder();
      let puffer = '', text = '', gedacht = '';
      const aufrufe: { name: string; arguments: Record<string, any> }[] = [];
      for await (const stueck of r.body as unknown as AsyncIterable<Uint8Array>) {
        puffer += dec.decode(stueck, { stream: true });
        let nl: number;
        while ((nl = puffer.indexOf('\n')) >= 0) {
          const zeile = puffer.slice(0, nl).trim(); puffer = puffer.slice(nl + 1);
          if (!zeile) continue;
          const d = JSON.parse(zeile) as OllamaZeile;
          if (d.error) throw new Error(d.error);
          const t = d.message?.content ?? '', th = d.message?.thinking ?? '';
          if (t || th) {
            text += t; gedacht += th;
            antwort.text += t; antwort.denken += th;
            senden({ type: 'chatDelta', id: o.id, text: t || undefined, denken: th || undefined });
          }
          for (const k of d.message?.tool_calls ?? []) aufrufe.push(k.function);
          if (d.done && d.eval_count && d.eval_duration) { antwort.tps = Math.round(d.eval_count / (d.eval_duration / 1e9)); merkeTokS(antwort.tps); }
        }
      }
      if (!aufrufe.length) {
        if (sollWerkzeug && !werkzeugBenutzt) {
          // Behauptung verwerfen (auch in der Oberfläche)
          antwort.text = antwort.text.slice(0, antwort.text.length - text.length);
          senden({ type: 'chatDelta', id: o.id, textNeu: true, text: antwort.text || undefined });
          if (!nachgehakt) {
            nachgehakt = true;
            nachrichten.push({ role: 'assistant', content: text }, { role: 'user', content: `(System: Du hast ${sollWerkzeug} NICHT aufgerufen – nichts ist passiert. Rufe JETZT ${sollWerkzeug} auf und behaupte nichts ohne Werkzeug.)` });
            continue;
          }
          if (sollWerkzeug === 'desktop_figur') {
            // Notfalls selbst: Figur zeigen (und tanzen/winken/verstecken, wenn das gewünscht war)
            aufrufe.push({ name: 'desktop_figur', arguments: { aktion: /tanz/i.test(letzteFrage) ? 'tanzen' : /wink/i.test(letzteFrage) ? 'winken' : /versteck/i.test(letzteFrage) ? 'verstecken' : 'zeigen' } });
          } else if (sollWerkzeug === 'bild_bearbeiten') {
            // Notfalls selbst: Anweisung = Nutzertext (Qwen3-VL versteht Deutsch)
            aufrufe.push({ name: 'bild_bearbeiten', arguments: { anweisung: letzteFrage } });
          } else {
            const ehrlich = sollWerkzeug === 'agent_erstellen' || sollWerkzeug === 'skill_erstellen'
              ? `Den ${sollWerkzeug === 'agent_erstellen' ? 'Agenten' : 'Skill'} habe ich noch nicht gespeichert – sag mir bitte Name und Aufgabe noch einmal genauer.`
              : sollWerkzeug === 'modell_3d'
              ? 'Das 3D-Modell habe ich noch nicht gebaut – bitte schick die Nachricht noch einmal oder wähle eine höhere Stufe.'
              : 'Das habe ich noch nicht ausgeführt – sag es bitte noch einmal etwas genauer (z. B. „öffne Firefox“).';
            antwort.text += ehrlich; senden({ type: 'chatDelta', id: o.id, text: ehrlich });
            break;
          }
        } else break;
      }
      werkzeugBenutzt = true;
      nachrichten.push({ role: 'assistant', content: text, ...(gedacht ? { thinking: gedacht } : {}), tool_calls: aufrufe.map((f) => ({ function: f })) });
      // Unteragenten derselben Runde parallel (so viele, wie es freie Grafikkarten gibt), Rest der Reihe nach
      const plaetze = parallelePlaetze(plan());
      const vorab = new Map<number, Promise<Awaited<ReturnType<typeof fuehreAus>>>>();
      const ua = aufrufe.map((f, i) => ({ f, i })).filter((x) => x.f.name === 'unteragent');
      for (const x of ua) {
        if (unteragentenBisher >= maxUnteragenten) { vorab.set(x.i, Promise.resolve({ ok: false, info: 'Unteragenten-Limit erreicht', text: `Fehler: höchstens ${maxUnteragenten} Unteragenten auf dieser Aufwand-Stufe. Mach den Rest selbst.` })); continue; }
        unteragentenBisher++;
      }
      if (plaetze > 1) {
        let aktiv = 0; const warte: (() => void)[] = [];
        const platz = async () => { while (aktiv >= plaetze) await new Promise<void>((ok) => warte.push(ok)); aktiv++; };
        const frei = () => { aktiv--; warte.shift()?.(); };
        for (const x of ua) if (!vorab.has(x.i)) vorab.set(x.i, (async () => { await platz(); try { return await fuehreAus('unteragent', x.f.arguments ?? {}, ctx); } finally { frei(); } })());
      }
      for (const [i, f] of aufrufe.entries()) {
        senden({ type: 'chatDelta', id: o.id, werkzeug: { name: f.name, info: '…', laeuft: true } });
        const e = await (vorab.get(i) ?? fuehreAus(f.name, f.arguments ?? {}, ctx));
        if (e.ok && f.name === 'web_suche') quellen.push(...(e.text.match(/https?:\/\/[^\s)\]]+/g) ?? []).slice(0, 3));
        if (e.ok && f.name === 'webseite_lesen' && typeof f.arguments?.url === 'string') quellen.unshift(f.arguments.url);
        (antwort.werkzeuge ??= []).push({ name: f.name, info: e.info, ok: e.ok });
        if (e.bild) (antwort.bilder ??= []).push(e.bild);
        // Bildgedächtnis: erzeugte und bearbeitete Bilder merken (für „mach den Himmel blau“ usw.)
        if (e.bild && (f.name === 'bild_erzeugen' || f.name === 'bild_bearbeiten')) {
          const aus = f.name === 'bild_bearbeiten' ? (c.bilder ?? []).find((b) => String(f.arguments?.bild ?? '').includes(String(b.nr)))?.nr ?? c.bilder?.[c.bilder.length - 1]?.nr : undefined;
          c.bilder = bildMerken(c.bilder ?? [], { pfad: e.bild, text: String(f.arguments?.prompt ?? f.arguments?.anweisung ?? '').slice(0, 120), herkunft: f.name === 'bild_bearbeiten' ? 'bearbeitet' : 'erzeugt', aus });
        }
        if (e.karte) karte(e.karte);
        senden({ type: 'chatDelta', id: o.id, werkzeug: { name: f.name, info: e.info, ok: e.ok }, bild: e.bild });
        nachrichten.push({ role: 'tool', tool_name: f.name, content: e.text });
        // Bildschirmfoto: Vision-Modelle bekommen das Bild direkt zu sehen
        if (e.bild && f.name === 'pc_steuern' && sieht) { const b64 = bildBase64(e.bild); if (b64) nachrichten.push({ role: 'user', content: '(Bildschirmfoto vom Werkzeug – nur zur Ansicht)', images: [b64] }); }
      }
      if (antwort.text && !antwort.text.endsWith('\n')) { antwort.text += '\n\n'; senden({ type: 'chatDelta', id: o.id, text: '\n\n' }); }
    }
    const zusatz = quellenZusatz(antwort.text, quellen);
    if (zusatz) { antwort.text += zusatz; senden({ type: 'chatDelta', id: o.id, text: zusatz }); }
  } catch (e) {
    if (!abort.signal.aborted) antwort.fehler = verstaendlicherFehler(e, o.modell);
  } finally {
    laufend.delete(o.id);
    antwort.text = ohneFremdschrift(ohneFremdbilder(antwort.text), letzteFrage);
    antwort.sekunden = +((Date.now() - start) / 1000).toFixed(1);
    if (!antwort.denken) delete antwort.denken;
    if (antwort.text || antwort.denken || antwort.fehler || antwort.bilder || antwort.karten) c.nachrichten.push(antwort);
    fertig = true;
    c.aktualisiert = Date.now();
    schreib(c);
    senden({ type: 'chatEnde', id: o.id, nachricht: antwort, fehler: antwort.fehler });
    senden({ type: 'chatListe', chats: chatListe() });
  }
}
