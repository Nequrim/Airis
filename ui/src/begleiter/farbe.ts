// Theme-Färbung des AIRIS-Modells: nur die Blautöne (Haare, Ohren, Kleid, Pfoten, Stiefel) bekommen den Farbton der
// Akzentfarbe – Gold, Haut, Braun und die goldenen Augen bleiben unverändert.

/** Farbton (0–360) einer CSS-Farbe wie #8fc3ff oder rgb(…); null, wenn unlesbar oder grau. */
export function farbtonVon(css: string): number | null {
  let r: number, g: number, b: number;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css.trim());
  const rgb = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(css);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if (rgb) [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(Number);
  else return null;
  const [h, s] = rgbZuHsl(r, g, b);
  return s < 0.12 ? null : h;
}

export function rgbZuHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslZuRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/** Blau-Bereich des Modells (Farbton 185–260°, genug Sättigung) auf den Ziel-Farbton drehen – in place auf RGBA-Daten. */
export function umfaerben(daten: Uint8ClampedArray, zielTon: number): void {
  for (let i = 0; i < daten.length; i += 4) {
    if (daten[i + 3] === 0) continue;
    // fast Weiß/Grau (weißes Fell, Lichter) nie umfärben – in HSL wirken sie trotzdem „gesättigt“
    if (Math.max(daten[i], daten[i + 1], daten[i + 2]) - Math.min(daten[i], daten[i + 1], daten[i + 2]) < 24) continue;
    const [h, s, l] = rgbZuHsl(daten[i], daten[i + 1], daten[i + 2]);
    if (h < 185 || h > 260 || s < 0.15) continue;
    const [r, g, b] = hslZuRgb((zielTon + (h - 220) + 360) % 360, s, l);
    daten[i] = r; daten[i + 1] = g; daten[i + 2] = b;
  }
}
