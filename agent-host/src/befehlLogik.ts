// Reine Hilfsfunktionen (testbar): Befehlszeile zerlegen, ffmpeg-Argumente prüfen, SRT schreiben.

/** Zerlegt eine Argument-Zeichenkette wie eine Shell: "…" und '…' halten Leerzeichen zusammen. */
export function zerlegeArgumente(s: string): string[] {
  const out: string[] = [];
  let akt = '', q: '"' | "'" | null = null, hat = false;
  for (const c of s.trim()) {
    if (q) { if (c === q) q = null; else akt += c; continue; }
    if (c === '"' || c === "'") { q = c; hat = true; continue; }
    if (/\s/.test(c)) { if (akt || hat) { out.push(akt); akt = ''; hat = false; } continue; }
    akt += c;
  }
  if (q) throw new Error('Anführungszeichen nicht geschlossen.');
  if (akt || hat) out.push(akt);
  return out;
}

/** ffmpeg-Argumente vorbereiten: „ffmpeg“ am Anfang entfernen, -y/-hide_banner ergänzen, Ausgabe darf das Original nicht überschreiben. */
export function ffmpegArgumente(eingabe: string | string[]): string[] {
  let a = Array.isArray(eingabe) ? [...eingabe] : zerlegeArgumente(eingabe);
  if (a[0] && /^ffmpeg(\.exe)?$/i.test(a[0])) a = a.slice(1);
  if (!a.includes('-i')) throw new Error('Es fehlt eine Eingabe (-i datei).');
  const eingaben = a.flatMap((x, i) => (x === '-i' ? [a[i + 1]] : []));
  const ausgabe = a[a.length - 1];
  if (eingaben.some((e) => e && e.toLowerCase() === ausgabe?.toLowerCase())) throw new Error('Die Ausgabe darf nicht die Eingabedatei überschreiben – schreibe in eine neue Datei.');
  return ['-hide_banner', '-y', ...a.filter((x) => x !== '-y' && x !== '-hide_banner')];
}

const zeit = (s: number) => {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), sek = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sek).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};
export interface Segment { start: number; ende: number; text: string }
export function alsSrt(seg: Segment[]): string {
  return seg.map((s, i) => `${i + 1}\n${zeit(s.start)} --> ${zeit(s.ende)}\n${s.text.trim()}\n`).join('\n');
}
export function ausSrt(srt: string): Segment[] {
  const t = (x: string) => { const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(x)!; return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000; };
  return srt.replace(/\r/g, '').split(/\n\n+/).map((b) => b.trim().split('\n')).filter((z) => z.length >= 2 && z[1].includes('-->'))
    .map((z) => { const [a, e] = z[1].split('-->'); return { start: t(a), ende: t(e), text: z.slice(2).join('\n') }; });
}

/**
 * Setup/Deinstallation statt Programm? Die Windows-Registry nennt für viele Programme als Symbol das Installationsprogramm
 * (Python: „…\Package Cache\{…}\python-3.15.2-amd64.exe“). AIRIS startete so bei „python“ das Python-Setup – nie wieder.
 */
export function istInstallerPfad(pfad: string): boolean {
  const p = pfad.replace(/\\/g, '/').toLowerCase();
  const name = p.split('/').pop() ?? '';
  return /\/package cache\/|\/installer\/|\/\$uninstall|\/windows\/installer\//.test(p)
    || /^(unins\d*|uninstall|uninst|setup|install|installer|update|updater)[^/]*\.exe$/.test(name)
    || /(setup|installer|uninstall)[^/]*\.exe$/.test(name)
    || /^(python|node|git|java)-[\d.]+(-amd64|-x64|-win32|-arm64)?\.(exe|msi)$/.test(name)
    || /\.msi$/.test(name) || name === 'msiexec.exe';
}
