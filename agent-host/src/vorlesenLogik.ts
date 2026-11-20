// Vorlesen: Antworttext in sprechbare Sätze zerlegen (ohne Code, Links, Markdown). Rein, testbar.

/** Entfernt alles, was man nicht vorlesen will: Codeblöcke, Inline-Code, Links (Text bleibt), Bilder, Markdown-Zeichen. */
export function sprechbar(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' (Code siehe Chat) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\|/g, ', ')
    .replace(/[*_~>]+/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Zerlegt in Stücke von höchstens maxZeichen, an Satzgrenzen (auch japanische 。！？). Erste Stücke kurz → schneller Start. */
export function saetze(md: string, maxZeichen = 220): string[] {
  const text = sprechbar(md);
  const roh = text.split(/(?<=[.!?。！？…])\s+|\n+/).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
  const aus: string[] = [];
  for (const s of roh) {
    const grenze = aus.length === 1 ? 120 : maxZeichen;     // erstes Stück kurz, damit die Stimme schnell startet
    const letzte = aus[aus.length - 1];
    if (letzte && letzte.length + s.length + 1 <= grenze && aus.length > 0) aus[aus.length - 1] = `${letzte} ${s}`;
    else if (s.length <= maxZeichen) aus.push(s);
    else aus.push(...teileLang(s, maxZeichen));
  }
  return aus;
}

/** Zu langen Satz teilen – bevorzugt an Komma/Semikolon/Doppelpunkt, sonst an einer Wortgrenze, nie mitten im Wort. */
function teileLang(s: string, max: number): string[] {
  const aus: string[] = [];
  let rest = s.trim();
  while (rest.length > max) {
    const fenster = rest.slice(0, max + 1);
    let schnitt = Math.max(fenster.lastIndexOf(', '), fenster.lastIndexOf('; '), fenster.lastIndexOf(': '), fenster.lastIndexOf('、'));
    if (schnitt < max * 0.4) schnitt = fenster.lastIndexOf(' ');
    if (schnitt < max * 0.4) schnitt = max;                     // ein einziges Riesenwort (z. B. Japanisch ohne Leerzeichen)
    else schnitt += 1;                                          // Satzzeichen bleibt am ersten Teil
    aus.push(rest.slice(0, schnitt).trim());
    rest = rest.slice(schnitt).trim();
  }
  if (rest) aus.push(rest);
  return aus;
}

/** Sprache grob erkennen: Japanisch an Kana/Kanji, sonst Deutsch (Englisch an typischen Wörtern). */
export function spracheVon(text: string): 'ja' | 'de' | 'en' {
  if (/[぀-ヿ]/.test(text)) return 'ja';
  const en = (text.match(/\b(the|and|is|are|you|with|this|that)\b/gi) ?? []).length;
  const de = (text.match(/\b(der|die|das|und|ist|sind|du|mit|nicht|ich)\b/gi) ?? []).length;
  return en > de * 1.5 ? 'en' : 'de';
}

/**
 * Teilt die Sätze in Stapel für die Stimm-KI: qwen-tts rechnet 4 Sätze gemeinsam etwa so schnell wie einen
 * (GPU sonst nur ~1/3 ausgelastet) – so entsteht die Sprache schneller, als sie abgespielt wird.
 */
export function stapel<T>(liste: T[], groesse = 4): T[][] {
  const aus: T[][] = [];
  for (let i = 0; i < liste.length; i += groesse) aus.push(liste.slice(i, i + groesse));
  return aus;
}

/**
 * Welches Stimmenmodell? Ohne NVIDIA rechnet Qwen3-TTS auf dem Prozessor in float32: das 1.7B-Modell belegt dann ~5–7 GB
 * Arbeitsspeicher (gemessen Pop!_OS, 8 GB RAM, 4× RX 580: 5,3 GB, nach 10 min noch „Stimme wird vorbereitet“, der ganze
 * Rechner im Swap). Darum dort das 0.6B-Modell (~2,5 GB), solange weniger als 24 GB RAM da sind. AIRIS_TTS_MODELL gewinnt immer.
 */
export function ttsModell(nvidia: boolean, ramBytes: number, fest?: string): string {
  if (fest) return fest;
  return !nvidia && ramBytes < 24e9 ? 'Qwen/Qwen3-TTS-12Hz-0.6B-Base' : 'Qwen/Qwen3-TTS-12Hz-1.7B-Base';
}

/** Reicht der freie Arbeitsspeicher für die Stimme auf dem Prozessor? (Modell + Puffer; sonst lieber eine klare Meldung) */
export function ttsPasstInRam(nvidia: boolean, freiBytes: number, modell: string): boolean {
  if (nvidia) return true;
  return freiBytes >= (/0\.6B/.test(modell) ? 3e9 : 7.5e9);
}

/**
 * Welche Stimme? Mit NVIDIA die geklonte Anime-Stimme (Qwen3-TTS, schnell auf der GPU). Ohne NVIDIA Piper: Qwen3-TTS
 * rechnet dort auf dem Prozessor (Minuten bis zum ersten Ton, 2,5–5 GB RAM), Piper spricht in Zehntelsekunden mit ~100 MB.
 * AIRIS_TTS=qwen bzw. =piper erzwingt eine Stimme.
 */
export function stimmeArt(nvidia: boolean, fest?: string): 'qwen' | 'piper' {
  if (fest === 'qwen' || fest === 'piper') return fest;
  return nvidia ? 'qwen' : 'piper';
}
