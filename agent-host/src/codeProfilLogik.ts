// Schlankes Code-Profil (Etappe 2): nur die Skills und Werkzeuge, die zur Aufgabe und zum Projekt passen.
// Recherche Nov. 2026: Werkzeugwahl kleiner Modelle wird ab ~20–30 Werkzeugen deutlich schlechter; AIRIS zeigte ~38 + 45 Skills.
// Reine Logik (testbar).

/** Immer im Code-Fenster: Planen, Selbstprüfung, Tests, Software, Recherche (Websuche gegen Raten). */
export const KERN_SKILLS = ['planen', 'selbstpruefung', 'software', 'tests', 'recherche'];
/** AIRIS-Basiswerkzeuge, die im schlanken Profil immer bleiben. */
export const KERN_AIRIS = ['code_karte', 'vorschau_starten', 'vorschau_stoppen', 'prozesse'];

/** Projektart aus Dateinamen im Projektordner (oberste Ebene + bekannte Unterordner). */
export function projektSkills(dateien: string[]): string[] {
  const hat = (re: RegExp) => dateien.some((d) => re.test(d));
  const r: string[] = [];
  if (hat(/(^|\/)package\.json$|\.html?$|vite\.config|next\.config/i)) r.push('web_apps');
  if (hat(/\.py$|pyproject\.toml$|requirements\.txt$/i)) r.push('python_programme');
  if (hat(/\.blend$/i)) r.push('blender');
  if (hat(/(^|\/)project\.godot$/i)) r.push('godot');
  if (hat(/\.uproject$/i)) r.push('unreal');
  if (hat(/\.rbxlx?$|(^|\/)default\.project\.json$/i)) r.push('roblox');
  if (hat(/(^|\/)ProjectSettings\/|(^|\/)Assets\/.*\.unity$/i)) r.push('unity');
  if (hat(/tauri\.conf\.json$|electron/i)) r.push('programme_bauen');
  if (hat(/\.(mp4|mov|mkv|webm)$/i)) r.push('schnitt');
  return r;
}

/** Werkzeuge, die der Text ausdrücklich braucht (PC steuern, eigener PC, installieren, Exe, Dauerlauf, Firma, Bilder). */
export function textWerkzeuge(text: string): string[] {
  const r: string[] = [];
  if (/\b(pc|computer|fenster|bildschirm|lautst|maus|tastatur|programm (öffnen|starten|beenden))/i.test(text)) r.push('pc_steuern');
  if (/deinem pc|airis-?pc|sandbox|\bvm\b/i.test(text)) r.push('airis_pc');
  if (/installier/i.test(text)) r.push('programm_installieren');
  if (/\bexe\b|installer|programm bauen|setup|\.deb|appimage|ausliefern/i.test(text)) r.push('exe_bauen');
  if (/dauerlauf|über nacht|stundenlang|bis (es )?fertig/i.test(text)) r.push('dauerlauf_starten');
  if (/firma|team|ganzes projekt|komplett(es)? projekt/i.test(text)) r.push('firma_starten');
  if (/\bbild(er)?\b|logo|icon|grafik|illustration/i.test(text)) r.push('bild_erzeugen');
  if (/musik|soundtrack|\bsong|melodie|komponier|hintergrundmusik|\bbeat\b|\blied\b/i.test(text)) r.push('musik_erzeugen');
  return r;
}

export interface SchlankAuswahl { skills: string[]; airis: Set<string> }
/**
 * Auswahl für eine Sitzung: Kern + passende Skills (Stichwörter + Projektart) + deren Werkzeuge + Text-Werkzeuge.
 * `skillWerkzeuge` = Werkzeugliste je Skill aus baum.json (mcp__airis__… oder SDK-Namen).
 */
export function schlankeAuswahl(o: { text: string; dateien: string[]; passend: string[]; vorhanden: string[]; skillWerkzeuge: Record<string, string[]> }): SchlankAuswahl {
  const skills = [...new Set([...KERN_SKILLS, ...o.passend, ...projektSkills(o.dateien)])].filter((s) => o.vorhanden.includes(s));
  const airis = new Set<string>(KERN_AIRIS.map((w) => `mcp__airis__${w}`));
  for (const s of skills) for (const w of o.skillWerkzeuge[s] ?? []) airis.add(w);
  for (const w of textWerkzeuge(o.text)) airis.add(`mcp__airis__${w}`);
  return { skills, airis };
}
