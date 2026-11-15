// Persönliches Design (RGB-Werte je App-Bereich) – liegt in ~/.airis/theme.json und überlebt Updates.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './env.js';

const datei = join(DATA_DIR, 'theme.json');
const FARBE = /^#[0-9a-f]{6}$/i;

export function ladeTheme(): { preset: string; farben: Record<string, string> } {
  try {
    if (existsSync(datei)) return JSON.parse(readFileSync(datei, 'utf8'));
  } catch { /* defekte Datei → Standard */ }
  return { preset: 'eis', farben: {} };
}

export function speichereTheme(t: { preset?: unknown; farben?: unknown }) {
  const farben: Record<string, string> = {};
  if (t.farben && typeof t.farben === 'object') {
    for (const [k, v] of Object.entries(t.farben as Record<string, unknown>)) {
      if (/^[a-z-]{2,32}$/.test(k) && typeof v === 'string' && FARBE.test(v)) farben[k] = v.toLowerCase();
    }
  }
  const preset = typeof t.preset === 'string' && /^[a-z-]{2,20}$/.test(t.preset) ? t.preset : 'eis';
  writeFileSync(datei, JSON.stringify({ preset, farben }, null, 2));
}
