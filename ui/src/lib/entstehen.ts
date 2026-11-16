/** Fortschritt (0…1) → wie stark das Zwischenbild verschwommen, durchsichtig und vergrößert ist. Anfangs fast nur Farbe, am Ende scharf. */
export function entstehungsStil(p: number): { blur: number; opacity: number; scale: number } {
  const x = Math.max(0, Math.min(1, Number.isFinite(p) ? p : 0));
  const rest = Math.pow(1 - x, 1.3);
  return { blur: +(28 * rest).toFixed(1), opacity: +(0.35 + 0.65 * x).toFixed(2), scale: +(1 + 0.06 * rest).toFixed(3) };
}
