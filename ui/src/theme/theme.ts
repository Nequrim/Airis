// Design-System: jeder Bereich = eine CSS-Variable, die Tailwind (@theme) als Farbe nutzt.
// Abgeleitete Farben (Linien, Hover, gedämpfter Text) werden aus den Grundfarben berechnet.

export interface Bereich { key: string; name: string; info: string }

export const BEREICHE: Bereich[] = [
  { key: 'accent', name: 'Akzent', info: 'Knöpfe, Links, aktive Elemente' },
  { key: 'gold', name: 'Gold', info: 'Hervorhebungen, Sterne, AIRIS-KID-Augen' },
  { key: 'bg', name: 'Hintergrund', info: 'Hauptfläche' },
  { key: 'side', name: 'Seitenleiste', info: 'Navigation links' },
  { key: 'panel', name: 'Panels', info: 'Karten, Eingabefelder, Tool-Karten' },
  { key: 'fg', name: 'Text', info: 'Schriftfarbe' },
  { key: 'user', name: 'Blase: Du', info: 'Deine Nachrichten' },
  { key: 'ki', name: 'Blase: AIRIS-KID', info: 'Antworten von AIRIS-KID' },
  { key: 'kid', name: 'AIRIS-KID-Bühne', info: 'Hintergrund hinter dem Avatar' },
  { key: 'status', name: 'Statusleiste', info: 'Leiste ganz unten' },
  { key: 'add', name: 'Diff: hinzugefügt', info: 'Neue Zeilen' },
  { key: 'del', name: 'Diff: entfernt', info: 'Gelöschte Zeilen' },
];

export type Farben = Record<string, string>;

export const PRESETS: Record<string, { name: string; farben: Farben }> = {
  eis: {
    name: 'Eis',
    farben: {
      accent: '#8fc3ff', gold: '#f2c94c', bg: '#131b25', side: '#0f161f', panel: '#1a2431', fg: '#e6eef8',
      user: '#22344a', ki: '#1b2838', kid: '#16212e', status: '#0d131b', add: '#173426', del: '#3a1c26',
    },
  },
  nacht: {
    name: 'Nacht',
    farben: {
      accent: '#4fb8a8', gold: '#e0b44c', bg: '#191919', side: '#141414', panel: '#202020', fg: '#e8e6e3',
      user: '#2a2a2a', ki: '#232323', kid: '#1c1c1c', status: '#141414', add: '#1e3a26', del: '#43201d',
    },
  },
  hell: {
    name: 'Hell',
    farben: {
      accent: '#2f7fd6', gold: '#c99a12', bg: '#f4f7fb', side: '#e7eef6', panel: '#ffffff', fg: '#1b2430',
      user: '#dbe9fb', ki: '#eef3f9', kid: '#e3edf8', status: '#e1e9f2', add: '#d8f3e1', del: '#fbe0e3',
    },
  },
  pixel: {
    name: 'Pixel-Pink',
    farben: {
      accent: '#ff8fc8', gold: '#ffd166', bg: '#1d1626', side: '#17111f', panel: '#271d33', fg: '#f6eafc',
      user: '#3a2850', ki: '#2b2038', kid: '#221a2c', status: '#140f1b', add: '#1c3a2c', del: '#45202d',
    },
  },
};

export const hexZuRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgbZuHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

const mische = (a: string, b: string, t: number) => {
  const [r1, g1, b1] = hexZuRgb(a), [r2, g2, b2] = hexZuRgb(b);
  return rgbZuHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
};
const helligkeit = (h: string) => { const [r, g, b] = hexZuRgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };

/** Setzt alle Variablen auf :root. Abgeleitete Töne folgen der Helligkeit des Hintergrunds. */
export function wendeAn(farben: Farben) {
  const f = { ...PRESETS.eis.farben, ...farben };
  const hell = helligkeit(f.bg) > 0.5;
  const kontrast = hell ? '#000000' : '#ffffff';
  const abgeleitet: Farben = {
    ...f,
    line: mische(f.panel, kontrast, hell ? 0.12 : 0.1),
    hover: mische(f.panel, kontrast, hell ? 0.05 : 0.06),
    muted: mische(f.fg, f.bg, 0.42),
    'add-fg': mische(f.add, hell ? '#0b3d1f' : '#d9ffe6', 0.75),
    'del-fg': mische(f.del, hell ? '#5c0f1c' : '#ffe0e4', 0.75),
    'on-accent': helligkeit(f.accent) > 0.55 ? '#0b1420' : '#ffffff',
    ok: hell ? '#1f9d55' : '#6fd39a',
    warn: f.gold,
    err: hell ? '#d63a4d' : '#ff7a8a',
    plan: hell ? '#7a4fd6' : '#c3a6ff',
  };
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(abgeleitet)) root.setProperty(`--color-${k}`, v);
  document.documentElement.dataset.hell = hell ? '1' : '0';
}

export async function ladeTheme(): Promise<{ preset: string; farben: Farben }> {
  try {
    const r = await fetch('/api/theme', { credentials: 'same-origin' });
    if (r.ok) return await r.json();
  } catch { /* offline/dev */ }
  return { preset: 'eis', farben: {} };
}

export async function speichereTheme(preset: string, farben: Farben) {
  await fetch('/api/theme', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset, farben }) });
}

/** Ergebnis-Farben = Preset + eigene Änderungen */
export const effektiv = (preset: string, eigene: Farben): Farben => ({ ...(PRESETS[preset] ?? PRESETS.eis).farben, ...eigene });
