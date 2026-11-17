// Sprachausgabe: Standard ist die AIRIS-Anime-Stimme (Qwen3-TTS, lokal, wie im Chat);
// wählt man eine System-Stimme, spricht speechSynthesis (Windows/Linux), deutsch bevorzugt.
import { abonniere, vorlesen as animeVorlesen, stoppen as animeStoppen } from '../lib/vorlesen';
export interface StimmenOptionen { an: boolean; name?: string; tonhoehe?: number; tempo?: number }

export function stimmen(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices();
}

export function deutscheStimme(name?: string): SpeechSynthesisVoice | undefined {
  const alle = stimmen();
  return alle.find((v) => v.name === name)
    ?? alle.find((v) => v.lang.startsWith('de') && /Katja|Hedda/i.test(v.name))
    ?? alle.find((v) => v.lang.startsWith('de'));
}

/** Entfernt Emojis, Markdown und Code, damit nichts Seltsames vorgelesen wird. */
export function vorlesbar(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1')
    .replace(/[*_#>~|]/g, ' ')
    .replace(/\p{Extended_Pictographic}|\p{Emoji_Presentation}|️|‍/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Spricht den Text; ruft start/ende für die Mundbewegung. Gibt eine Abbruchfunktion zurück. */
export function sprich(text: string, opt: StimmenOptionen, start: () => void, ende: () => void): () => void {
  const sauber = vorlesbar(text);
  if (!sauber) { ende(); return () => {}; }
  if (!opt.an || !('speechSynthesis' in window)) {
    // Ohne Stimme: Mund trotzdem passend zur Textlänge bewegen
    start();
    const t = window.setTimeout(ende, Math.min(6000, 400 + sauber.length * 55));
    return () => { clearTimeout(t); ende(); };
  }
  if (!opt.name) return animeSprich(sauber, start, ende);
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(sauber);
  const v = deutscheStimme(opt.name);
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'de-DE';
  u.pitch = opt.tonhoehe ?? 1.3;
  u.rate = opt.tempo ?? 1.05;
  u.onstart = start;
  u.onend = ende;
  u.onerror = ende;
  speechSynthesis.speak(u);
  return () => { speechSynthesis.cancel(); ende(); };
}

/** AIRIS-Anime-Stimme: Mund bewegt sich, sobald der erste Satz spielt, und stoppt am Ende (auch bei Rückfall auf die System-Stimme). */
function animeSprich(text: string, start: () => void, ende: () => void): () => void {
  const id = `kid:${Date.now()}`;
  let gestartet = false, fertig = false;
  const schluss = () => { if (fertig) return; fertig = true; aus(); ende(); };
  const aus = abonniere((st) => {
    if (st.id === id && !gestartet && /^Satz|System-Stimme/.test(st.status)) { gestartet = true; start(); }
    if (st.id !== id && gestartet) schluss();
  });
  animeVorlesen(id, text);
  return () => { animeStoppen(); schluss(); };
}
