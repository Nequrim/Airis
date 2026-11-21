// Code-Karte (Etappe 4): kompakte Übersicht Datei → Klassen/Funktionen (wie Aiders Repo-Map, ohne Embeddings) und
// „wo ist X definiert / wer benutzt X“. Recherche Nov. 2026: Spitzen-Gerüste nutzen deterministische Suche (grep/AST),
// RepoGraph brachte +32,8 % relativ auf SWE-bench Lite. Reine Logik (testbar).

export interface Symbol { name: string; art: 'klasse' | 'funktion' | 'konstante' | 'methode'; zeile: number }

const MUSTER: [RegExp, RegExp, Symbol['art']][] = [
  // [Dateiendung, Muster mit Gruppe 1 = Name, Art]
  [/\.(m?[jt]sx?|cjs)$/i, /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, 'klasse'],
  [/\.(m?[jt]sx?|cjs)$/i, /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, 'funktion'],
  [/\.(m?[jt]sx?|cjs)$/i, /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/, 'funktion'],
  [/\.(m?[jt]sx?|cjs)$/i, /^\s*export\s+(?:const|let)\s+([A-Z_][A-Z0-9_]*)\s*=/, 'konstante'],
  [/\.(m?[jt]sx?)$/i, /^\s*(?:export\s+)?(?:interface|type)\s+([A-Za-z_$][\w$]*)/, 'klasse'],
  [/\.py$/i, /^class\s+([A-Za-z_]\w*)/, 'klasse'],
  [/\.py$/i, /^(?:async\s+)?def\s+([A-Za-z_]\w*)/, 'funktion'],
  [/\.py$/i, /^\s{4}(?:async\s+)?def\s+([A-Za-z_]\w*)/, 'methode'],
  [/\.rs$/i, /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+([A-Za-z_]\w*)/, 'klasse'],
  [/\.rs$/i, /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/, 'funktion'],
  [/\.go$/i, /^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)/, 'klasse'],
  [/\.go$/i, /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/, 'funktion'],
  [/\.(cs|java|kt)$/i, /^\s*(?:public|internal|private|protected)?\s*(?:static\s+|abstract\s+|sealed\s+|partial\s+)*(?:class|interface|struct|enum)\s+([A-Za-z_]\w*)/, 'klasse'],
  [/\.gd$/i, /^func\s+([A-Za-z_]\w*)/, 'funktion'],
  [/\.gd$/i, /^class_name\s+([A-Za-z_]\w*)/, 'klasse'],
];

export const CODE_DATEI = /\.(m?[jt]sx?|cjs|py|rs|go|cs|java|kt|gd)$/i;
export const IGNORIEREN = /(^|\/)(node_modules|\.git|dist|build|out|target|\.venv|venv|__pycache__|\.next|coverage|vendor|\.godot|Library|Temp|Binaries|Intermediate)(\/|$)/;

export function symboleAus(pfad: string, inhalt: string): Symbol[] {
  const muster = MUSTER.filter(([ext]) => ext.test(pfad));
  if (!muster.length) return [];
  const r: Symbol[] = [];
  inhalt.split(/\r?\n/).forEach((zeile, i) => {
    for (const [, re, art] of muster) {
      const m = re.exec(zeile);
      if (m && !/^(if|for|while|switch|return|catch)$/.test(m[1])) { r.push({ name: m[1], art, zeile: i + 1 }); break; }
    }
  });
  return r;
}

/** Karte als kurzer Text: „pfad: Klasse, funktion(), …“, gekürzt auf maxZeichen (große Dateien zuerst gekappt). */
export function karteText(dateien: { pfad: string; symbole: Symbol[] }[], maxZeichen = 6000): string {
  const zeilen = dateien.filter((d) => d.symbole.length).sort((a, b) => a.pfad.localeCompare(b.pfad)).map((d) => {
    const teile = d.symbole.slice(0, 25).map((s) => (s.art === 'funktion' || s.art === 'methode' ? `${s.name}()` : s.name));
    return `${d.pfad}: ${teile.join(', ')}${d.symbole.length > 25 ? ` … (+${d.symbole.length - 25})` : ''}`;
  });
  let text = zeilen.join('\n');
  if (text.length > maxZeichen) text = `${text.slice(0, maxZeichen).replace(/\n[^\n]*$/, '')}\n… (gekürzt – mit code_karte(suche) gezielt nachsehen)`;
  return text;
}

/** „wo/wer“: Definitionen und Verwendungen eines Namens (Wortgrenze), je Treffer pfad:zeile: Text. */
export function sucheName(name: string, dateien: { pfad: string; inhalt: string; symbole: Symbol[] }[], max = 40): { definiert: string[]; benutzt: string[] } {
  const definiert: string[] = []; const benutzt: string[] = [];
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  for (const d of dateien) {
    const defZeilen = new Set(d.symbole.filter((s) => s.name === name).map((s) => s.zeile));
    d.inhalt.split(/\r?\n/).forEach((z, i) => {
      if (!re.test(z)) return;
      const eintrag = `${d.pfad}:${i + 1}: ${z.trim().slice(0, 140)}`;
      if (defZeilen.has(i + 1)) definiert.push(eintrag); else if (benutzt.length < max) benutzt.push(eintrag);
    });
  }
  return { definiert, benutzt };
}
