// Schmerz-Reaktionen: vorgefertigte Ausrufe in 4 Stufen, laut gesprochen (Windows-Stimme).
// Reine Spielerei der Oberfläche – geht weder in den Chatverlauf noch an das Modell.
import { deutscheStimme } from '../../kid/stimme';

const AUSRUFE: Record<1 | 2 | 3 | 4, string[]> = {
  1: ['Au!', 'Hey!', 'Autsch!', 'Aua!', 'Uff!', 'Hui!', 'Ey!', 'Ah!', 'Oh!', 'Hmpf!'],
  2: ['Aua! Okay, okay!', 'Autsch, ich beeil mich ja!', 'Au! Schon gut, schon gut!', 'Aua! Ich mach ja schon!', 'Autsch! Bin ja dabei!',
    'Au au au! Weiter geht’s!', 'Hey, das tat weh!', 'Aua! Ich tipp schneller!', 'Autsch! Verstanden!', 'Uff! Tempo, Tempo!'],
  3: ['AUAAA! Schneller geht’s nicht!', 'Autsch! Ich tippe so schnell ich kann!', 'AUA! Meine armen Tokens!', 'Aaah! Volle Kraft voraus!',
    'AUTSCH! Ich gebe alles!', 'Aua aua aua! Gleich fertig!', 'Ooouh! Das zwiebelt!', 'AUA! Ich renne ja schon!', 'Autsch! Turbo an!', 'Aaau! Gnade!'],
  4: ['AUA! Volle Leistung, versprochen!', 'AUTSCH! Maximum erreicht!', 'AAAH! Schneller geht wirklich nicht!', 'AUA! Alle Kerne glühen!',
    'Aaaaua! Ich bin am Limit!', 'AUTSCH! Höchstgeschwindigkeit!', 'AUA AUA! Alles was ich habe!', 'Uaaah! Volles Rohr!', 'AUA! Ich fliege!', 'AUTSCH! Warp-Antrieb!'],
};

let letzter = '';

export function stufe(pegel: number, schlaege: number): 1 | 2 | 3 | 4 {
  if (schlaege >= 10 || pegel >= 85) return 4;
  if (pegel >= 55) return 3;
  if (pegel >= 25) return 2;
  return 1;
}

export function ausruf(pegel: number, schlaege: number): string {
  const liste = AUSRUFE[stufe(pegel, schlaege)].filter((a) => a !== letzter);
  letzter = liste[Math.floor(Math.random() * liste.length)];
  return letzter;
}

/** Spricht den Ausruf; ein neuer unterbricht den alten. Tonhöhe/Tempo steigen mit dem Schmerz. */
export function sprich(text: string, pegel: number, lautstaerke: number) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = deutscheStimme();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'de-DE';
  u.pitch = Math.min(2, 1.1 + pegel / 100 * 0.7);
  u.rate = Math.min(2, 1.05 + pegel / 100 * 0.6);
  u.volume = lautstaerke;
  speechSynthesis.speak(u);
}

/** Zuwachs je Hieb (nach Knallstärke) und Abklingen pro Sekunde. */
export const zuwachs = (staerke: number) => 8 + staerke * 17;
export const ABKLINGEN_PRO_S = 4;
