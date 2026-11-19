// Emotionen, Mimik und Gesten passend zu dem, was AIRIS sagt – reine, testbare Logik.
// Aus dem Antworttext wird eine Zeitleiste: Sätze mit geschätzter Sprechzeit, je Satz eine Emotion (Mimik) und eine Geste.
// Die Figur spielt sie ab, sobald die Stimme startet (ohne Stimme: in Lesegeschwindigkeit der Sprechblase).

export type Emotion = 'freude' | 'trauer' | 'wut' | 'staunen' | 'nachdenken' | 'neutral';
export type Geste = 'nicken' | 'kopfschuetteln' | 'kopfneigen' | 'winken' | 'armgeste' | 'zeigen' | 'handBrust' | 'schulterzucken' | 'nachdenken' | null;

export interface RedeTeil { start: number; dauer: number; satz: string; emotion: Emotion; staerke: number; geste: Geste }

/** Gesprochene Zeichen pro Sekunde (Qwen3-TTS spricht deutsch etwa so schnell). */
export const ZEICHEN_PRO_S = 14;

const MUSTER: [Emotion, RegExp][] = [
  ['freude', /(?<!\p{L})(super|toll|klasse|prima|genial|cool|gerne|gern|freu|juhu|yay|hurra|schön|wunderbar|perfekt|fertig|geschafft|danke|glückwunsch|haha|hihi|lieb)\p{L}*|[😊😄😁🥳🎉❤️♥😍👍✨]/iu],
  ['trauer', /(?<!\p{L})(leider|schade|traurig|tut mir leid|entschuldig|sorry|vermiss|verloren|schief ?gegangen|nicht geschafft|bedauer)\p{L}*|[😢😞😔💔]/iu],
  ['wut', /(?<!\p{L})(ärger|wütend|verdammt|mist|nervig|frech|unverschämt|hör auf|niemals)\p{L}*|[😠😡🤬]/iu],
  ['staunen', /(?<!\p{L})(wow|oh|ach was|wirklich|echt jetzt|unglaublich|krass|erstaunlich|überrasch|was\?!)\p{L}*|[😮😲🤯]/iu],
  ['nachdenken', /(?<!\p{L})(hmm+|vielleicht|ich glaube|ich denke|vermutlich|überleg|mal sehen|kommt darauf an|eventuell|möglicherweise)\p{L}*|🤔/iu],
];

/** Optionaler Tag des Modells: [emotion:freude] – hat Vorrang, wird aus dem Text entfernt. */
const TAG = /\[(?:emotion|gefühl)\s*:\s*(freude|trauer|wut|staunen|nachdenken|nachdenklich|neutral)\]/i;
export const ohneTags = (t: string) => t.replace(new RegExp(TAG.source, 'gi'), '').replace(/\s{2,}/g, ' ').trim();

export function emotionAus(satz: string): { emotion: Emotion; staerke: number } {
  const tag = TAG.exec(satz)?.[1]?.toLowerCase();
  if (tag) return { emotion: (tag === 'nachdenklich' ? 'nachdenken' : tag) as Emotion, staerke: 0.9 };
  for (const [e, r] of MUSTER) if (r.test(satz)) return { emotion: e, staerke: /!/.test(satz) ? 1 : 0.7 };
  if (/!\s*$/.test(satz)) return { emotion: 'freude', staerke: 0.4 };
  return { emotion: 'neutral', staerke: 0 };
}

export function gesteAus(satz: string, emotion: Emotion, istErster: boolean): Geste {
  const s = satz.toLowerCase();
  if (istErster && /^(hallo|hi|hey|huhu|guten (morgen|tag|abend)|servus|moin|tschüss|bis (bald|später|dann))\b/.test(s)) return 'winken';
  if (/^(nein|nö|nee|auf keinen fall|leider nicht|das geht nicht)(?!\p{L})/u.test(s)) return 'kopfschuetteln';
  if (/^(ja|jap|genau|richtig|stimmt|klar|okay|ok|natürlich|sicher|gern)\b/.test(s)) return 'nicken';
  if (/\?\s*$/.test(s)) return 'kopfneigen';
  if (emotion === 'nachdenken') return 'nachdenken';
  if (/^(ich weiß (es )?nicht|keine ahnung|wer weiß)/.test(s)) return 'schulterzucken';
  if (/(?<!\p{L})(ich|mir|mich)(?!\p{L})/u.test(s) && /(bin|habe|hab|mag|finde|freue|kann)\b/.test(s)) return 'handBrust';
  if (/(?<!\p{L})(hier|da drüben|dort|schau|guck|sieh)(?!\p{L})/u.test(s) || /^\s*(\d+[.)]|[-•])\s/.test(satz)) return 'zeigen';
  if (/!\s*$/.test(s)) return 'armgeste';
  return null;
}

/** Text in Sätze teilen (Satzzeichen, Zeilen, Aufzählungen). */
export function saetze(text: string): string[] {
  return ohneTags(text)
    .replace(/\s*\n+\s*/g, '\n')
    .split(/(?<=[.!?…])\s+|\n/)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/** Zeitleiste für die Figur. Mindestdauer je Satz 0,9 s, kurze Pausen zwischen den Sätzen. */
export function redePlan(text: string, zps = ZEICHEN_PRO_S): RedeTeil[] {
  const roh = text;
  const liste = saetze(roh);
  const out: RedeTeil[] = [];
  let t = 0;
  liste.forEach((satz, i) => {
    // Tag des Originalsatzes berücksichtigen (steht oft am Ende des Satzes)
    const original = roh.split(satz)[1]?.slice(0, 30) ?? '';
    const tagSatz = TAG.test(original) ? `${satz} ${TAG.exec(original)![0]}` : satz;
    const { emotion, staerke } = emotionAus(tagSatz);
    const dauer = Math.max(0.9, satz.length / zps);
    out.push({ start: t, dauer, satz, emotion, staerke, geste: gesteAus(satz, emotion, i === 0) });
    t += dauer + 0.25;
  });
  return out;
}
