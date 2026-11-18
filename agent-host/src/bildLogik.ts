// Bild-Motorwahl und Bildgedächtnis – reine Logik (testbar).
import type { BildMotor } from './katalog.js';

/**
 * Welcher Motor erzeugt das Bild?
 * - Bearbeiten (Bild ändern/entfernen wie bei Gemini): Qwen-Image 2.1 Edit, sonst FLUX.2 mit Referenz, sonst Z-Image.
 * - Referenzbilder (Figur gleich halten): FLUX.2 (dafür gebaut).
 * - Sonst das Modell der Stufe, falls installiert, sonst Z-Image.
 */
export function bildMotorWahl(o: { da: Set<BildMotor>; stufe: BildMotor; bearbeiten: boolean; referenzen: boolean }): BildMotor {
  if (o.bearbeiten) return o.da.has('qwenimage') ? 'qwenimage' : o.da.has('flux2') ? 'flux2' : 'zimage';
  if (o.referenzen && o.da.has('flux2')) return 'flux2';
  return o.da.has(o.stufe) ? o.stufe : 'zimage';
}

export interface ChatBild { nr: number; pfad: string; text: string; herkunft: 'angehaengt' | 'erzeugt' | 'bearbeitet'; aus?: number }

/** Neues Bild ins Bildgedächtnis eines Chats (fortlaufende Nummer, höchstens 40 gemerkt). */
export function bildMerken(liste: ChatBild[], b: Omit<ChatBild, 'nr'>): ChatBild[] {
  const nr = (liste[liste.length - 1]?.nr ?? 0) + 1;
  return [...liste, { ...b, nr }].slice(-40);
}

/** Welches Bild ist gemeint? „Bild 2“, „2“, „#2“ → Nummer; leer/„zuletzt“ → das neueste. */
export function bildWaehlen(liste: ChatBild[], angabe?: string | number): ChatBild | undefined {
  if (!liste.length) return undefined;
  const nr = typeof angabe === 'number' ? angabe : Number(String(angabe ?? '').match(/\d+/)?.[0] ?? NaN);
  if (Number.isFinite(nr)) return liste.find((b) => b.nr === nr);
  return liste[liste.length - 1];
}

/** Kurze Übersicht für den Systemprompt (die letzten n Bilder). */
export function bildUebersicht(liste: ChatBild[], n = 6): string {
  if (!liste.length) return '';
  const letzte = liste.slice(-n);
  return ['Bilder in diesem Chat (für bild_bearbeiten; ohne Angabe = das zuletzt gezeigte):',
    ...letzte.map((b, i) => `- Bild ${b.nr}${i === letzte.length - 1 ? ' (zuletzt)' : ''}: ${b.text.slice(0, 90)}${b.aus ? ` (bearbeitet aus Bild ${b.aus})` : ''}`)].join('\n');
}

/**
 * Will der Nutzer ein vorhandenes Bild ändern? (entfernen, färben, hinzufügen …) – nur sinnvoll, wenn der Chat Bilder hat.
 * Neue Bilder („erzeuge/mal/zeichne ein Bild“) zählen nicht.
 */
export function willBearbeiten(text: string, hatBilder: boolean): boolean {
  if (!hatBilder) return false;
  const t = text.toLowerCase();
  if (/\b(erzeug|generier|mal(e)?|zeichne|erstell)\w*\b[^.?!]*\b(neues?|ein|eine)\b[^.?!]*\bbild/.test(t)) return false;
  return /(?<!\p{L})(entfern|lösch|loesch|radier|weg\b|ohne\b|färb|faerb|ersetz|tausch|änder|aender|füg\w* .*hinzu|fueg\w* .*hinzu|setz\w* .*(auf|in|an)\b|mach\w* (das|den|die|es|ihn|sie|alles|ihm)\b|heller|dunkler|größer|groesser|kleiner|schärfer|bunter|hintergrund|himmel)/u.test(t);
}

/**
 * Kurze Änderungswünsche („remove the cat“) für Qwen-Image Edit eindeutig machen – sonst zeichnet es das Bild
 * manchmal nur neu. Gemessen: „remove the cat“ → Katze blieb; mit Zusatz → Katze weg, Rest gleich.
 */
export function bearbeitenPrompt(anweisung: string): string {
  let a = anweisung.trim().replace(/[.!]+$/, '');
  if (/^(remove|delete|erase|get rid of|entferne|lösche|loesche)\b/i.test(a)) a += ' completely from the image and fill that area naturally with the surrounding background';
  return `${a}. Keep everything else in the image exactly unchanged.`;
}

/**
 * Will der Nutzer, dass AIRIS ein 3D-Modell BAUT (→ Werkzeug modell_3d)? Fragen („was ist ein 3D-Modell?“) und Code-
 * Wünsche (three.js, HTML) zählen nicht. Gemessen: Qwen3.5 9B schrieb bei „Bau mir ein 3D-Modell von einem Holzhaus“
 * HTML-Code und behauptete, es habe das Haus gebaut – ohne modell_3d aufzurufen.
 */
export function will3dBauen(text: string): boolean {
  const t = text.toLowerCase();
  if (/^(was|wie|warum|wieso|welche|erklär|erklaer)\b/.test(t.trim()) || /three\.?js|html|webgl|unity|godot|code\b/.test(t)) return false;
  return /(?<!\p{L})(bau|erstell|mach|modellier|erzeug|design|form|skulptier)\w*\b[^.?!]*(3d|3-d|blender|\.blend|\.glb|low.?poly|skulptur)/u.test(t)
    || /(3d|3-d)[- ]?(modell|figur|objekt)[^.?!]*(bau|erstell|mach|modellier|erzeug)/u.test(t);
}

/**
 * Qwen-Modelle setzen vereinzelt chinesische Zeichen mitten in deutsche Sätze („plattformüberg精准“, „Das是因为“).
 * Hat der Nutzer selbst keine CJK-Zeichen geschrieben und ist die Antwort überwiegend lateinisch, fallen kurze
 * CJK-Einsprengsel (bis 4 Zeichen) weg. Längere chinesische Passagen (gewollt) bleiben unberührt.
 */
export function ohneFremdschrift(antwort: string, frage: string): string {
  const cjk = /[぀-ヿ㐀-䶿一-鿿가-힯]/;
  if (cjk.test(frage) || !cjk.test(antwort)) return antwort;
  const latein = (antwort.match(/[A-Za-zÄÖÜäöüß]/g) ?? []).length;
  const fremd = (antwort.match(/[぀-ヿ㐀-䶿一-鿿가-힯]/g) ?? []).length;
  if (fremd > Math.max(8, latein * 0.05)) return antwort;
  return antwort.replace(/(?<![぀-ヿ㐀-䶿一-鿿가-힯])[぀-ヿ㐀-䶿一-鿿가-힯]{1,4}(?![぀-ヿ㐀-䶿一-鿿가-힯])/g, '');
}

/**
 * Meint der Nutzer die Desktop-Figur (→ Werkzeug desktop_figur, nicht pc_steuern)? Gemessen: Bei „Zeig dich auf meinem
 * Desktop und tanz“ nahm das 9B-Modell pc_steuern (Bildschirmfoto, Tippen) und malte ein Bild – die Figur kam nie.
 */
export function willFigur(text: string): boolean {
  const t = text.toLowerCase();
  if (/^(was|wie|warum|wieso|erklär|erklaer)\b/.test(t.trim())) return false;
  return /(zeig|komm|tauch|erschein|spring)\w*\b[^.?!]*\b(dich|du)\b[^.?!]*\b(desktop|bildschirm)/.test(t)
    || /\b(dich|du)\b[^.?!]*\b(auf|zu)\b[^.?!]*\b(desktop|bildschirm)\b/.test(t)
    || /(komm|spring|tauch|lauf)\w*\b[^.?!]*\b(auf|zu)\b[^.?!]*\b(desktop|bildschirm)\b/.test(t)
    || /(desktop-?figur|begleiter|deine figur)/.test(t)
    || /^(tanz|wink|versteck dich|geh schlafen|wach auf)/.test(t.trim());
}
