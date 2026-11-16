// Werkzeuge, die das Sprachmodell im Chat selbst aufrufen kann (Ollama-Tool-Calling).
// Alles nur lesend bzw. harmlos: Bild erzeugen, im Web suchen/lesen, Dateien lesen, Fakten merken.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { bildSerie, galerieEvents } from './galerie.js';
import { merke, vergiss } from './gedaechtnis.js';

export interface WerkzeugErgebnis { text: string; bild?: string; ok: boolean; info: string }

const fn = (name: string, description: string, properties: Record<string, { type: string; description: string; enum?: string[] }>, required: string[]) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });

export const CHAT_WERKZEUGE = [
  fn('bild_erzeugen', 'Erzeugt mit der lokalen Bild-KI ein Bild und zeigt es im Chat. Nur nutzen, wenn der Nutzer ein Bild möchte.', {
    prompt: { type: 'string', description: 'Ausführliche Bildbeschreibung auf ENGLISCH (Motiv, Stil, Licht).' },
    format: { type: 'string', description: 'Seitenverhältnis', enum: ['quadrat', 'quer', 'hoch'] },
  }, ['prompt']),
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
];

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

function warteAufBild(ms = 240_000): Promise<string> {
  return new Promise((ok, fehler) => {
    const t = setTimeout(() => { aus(); fehler(new Error('Die Bild-KI hat zu lange gebraucht.')); }, ms);
    const fertig = (datei: string) => { aus(); ok(datei); };
    const kaputt = (m: string) => { aus(); fehler(new Error(m)); };
    const aus = () => { clearTimeout(t); galerieEvents.off('fertig', fertig); galerieEvents.off('fehler', kaputt); };
    galerieEvents.on('fertig', fertig); galerieEvents.on('fehler', kaputt);
  });
}

export async function fuehreAus(name: string, args: Record<string, any>, erwachsen: boolean): Promise<WerkzeugErgebnis> {
  try {
    switch (name) {
      case 'bild_erzeugen': {
        const [breite, hoehe] = args.format === 'quer' ? [1216, 832] : args.format === 'hoch' ? [832, 1216] : [1024, 1024];
        const warten = warteAufBild();
        bildSerie({ prompt: String(args.prompt ?? ''), anzahl: 1, breite, hoehe }, erwachsen);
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
      case 'merken': { const t = merke(String(args.fakt ?? '')); return { ok: true, info: t, text: t }; }
      case 'vergessen': { const t = vergiss(String(args.suche ?? '')); return { ok: true, info: t, text: t }; }
      default: throw new Error(`Unbekanntes Werkzeug ${name}`);
    }
  } catch (e) {
    const m = String((e as Error).message ?? e);
    return { ok: false, info: `${name}: ${m}`, text: `Fehler: ${m}` };
  }
}
