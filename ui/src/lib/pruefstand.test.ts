import { describe, expect, it } from 'vitest';
import {
  nurEinstellungen, quelleErmitteln, umschreiben, startBefehl, befundPruefen, pruefRundenPrompt, berichtMarkdown, fehlerZeilen,
  pruefstandWerkzeugSperre, type Befund,
} from '../../../agent-host/src/pruefstandLogik';

describe('Prüfstand: Daten im Klon', () => {
  it('nimmt nur Einstellungen mit – keine Chats, kein Gedächtnis, kein Token', () => {
    expect(nurEinstellungen(['einstellungen.json', 'theme.json', 'hardware.json', 'einrichtung.json', 'gedaechtnis.json', 'chats', 'token', 'projects.json', 'bilder', 'auftraege.json']))
      .toEqual(['einstellungen.json', 'theme.json', 'hardware.json', 'einrichtung.json']);
  });
});

describe('Prüfstand: Quelle der 1:1-Kopie', () => {
  it('installierte Windows-App: ganzer Ressourcen-Ordner', () => {
    const da = new Set(['C:\\Users\\a\\AppData\\Local\\AIRIS\\ui', 'C:\\Users\\a\\AppData\\Local\\AIRIS\\kid', 'C:\\Users\\a\\AppData\\Local\\AIRIS\\python']);
    const q = quelleErmitteln('C:\\Users\\a\\AppData\\Local\\AIRIS\\sidecar\\server.mjs', (p) => da.has(p));
    expect(q.modus).toBe('installiert');
    expect(q.wurzel).toBe('C:\\Users\\a\\AppData\\Local\\AIRIS');
    expect(q.eintrag).toBe('sidecar/server.mjs');
    expect(q.teile.map((t) => t.rel)).toEqual(['sidecar', 'ui', 'kid', 'python']);
    expect(q.teile.every((t) => t.art === 'kopie')).toBe(true);
  });
  it('Linux-AppImage/deb: sd wird mitkopiert, wenn vorhanden', () => {
    const q = quelleErmitteln('/usr/lib/AIRIS/sidecar/server.mjs', (p) => /\/(ui|kid|python|sd)$/.test(p));
    expect(q.wurzel).toBe('/usr/lib/AIRIS');
    expect(q.teile.map((t) => t.rel)).toEqual(['sidecar', 'ui', 'kid', 'python', 'sd']);
  });
  it('Entwicklung: Quellcode kopieren, node_modules nur verlinken', () => {
    const q = quelleErmitteln('/home/x/Airis/agent-host/src/server.ts', () => true);
    expect(q.modus).toBe('entwicklung');
    expect(q.wurzel).toBe('/home/x/Airis');
    expect(q.eintrag).toBe('agent-host/src/server.ts');
    expect(q.teile.find((t) => t.rel === 'agent-host/node_modules')?.art).toBe('link');
    expect(q.teile.find((t) => t.rel === 'ui/dist')?.art).toBe('kopie');
  });
  it('schreibt Pfade aus dem Original in den Klon um', () => {
    expect(umschreiben('C:\\AIRIS\\python\\python.exe', 'C:\\AIRIS', 'D:\\klon\\app')).toBe('D:\\klon\\app\\python\\python.exe');
    expect(umschreiben('c:\\airis\\sd', 'C:\\AIRIS', 'D:\\k')).toBe('D:\\k\\sd');
    expect(umschreiben('/opt/AIRIS/python/bin/python3', '/opt/AIRIS', '/home/u/.airis/pruefstand/1/app')).toBe('/home/u/.airis/pruefstand/1/app/python/bin/python3');
    expect(umschreiben('/home/u/airis-cache/python/bin/python3', '/opt/AIRIS', '/k')).toBe('/home/u/airis-cache/python/bin/python3');
    expect(umschreiben('/opt/AIRIS2/x', '/opt/AIRIS', '/k')).toBe('/opt/AIRIS2/x');
    expect(umschreiben(undefined, '/opt/AIRIS', '/k')).toBeUndefined();
  });
});

describe('Prüfstand: Start (Linux-Container)', () => {
  it('ohne bubblewrap: node direkt', () => {
    const b = startBefehl({ node: '/usr/bin/node', nodeArgs: [], eintrag: '/k/app/sidecar/server.mjs', klonOrdner: '/k', bwrap: null });
    expect(b).toEqual({ programm: '/usr/bin/node', argumente: ['/k/app/sidecar/server.mjs'], container: false });
  });
  it('mit bubblewrap: System nur lesbar, nur der Klon beschreibbar, eigener Prozessraum', () => {
    const b = startBefehl({ node: '/usr/bin/node', nodeArgs: ['--import', 'tsx'], eintrag: '/k/app/x.ts', klonOrdner: '/k', bwrap: '/usr/bin/bwrap' });
    expect(b.container).toBe(true);
    expect(b.programm).toBe('/usr/bin/bwrap');
    const a = b.argumente.join(' ');
    expect(a).toContain('--ro-bind / /');
    expect(a).toContain('--bind /k /k');
    expect(a).toContain('--tmpfs /tmp');
    expect(a).toContain('--unshare-pid');
    expect(a).toContain('--die-with-parent');
    expect(a).not.toContain('--unshare-net');
    const mitLink = startBefehl({ node: 'n', nodeArgs: [], eintrag: 'e', klonOrdner: '/k', bwrap: 'b', nurLesen: ['/k/app/agent-host/node_modules'] }).argumente.join(' ');
    expect(mitLink).toContain('--bind /k /k --ro-bind /k/app/agent-host/node_modules /k/app/agent-host/node_modules');   // Ollama auf 127.0.0.1 muss erreichbar bleiben
    expect(b.argumente.slice(-4)).toEqual(['/usr/bin/node', '--import', 'tsx', '/k/app/x.ts']);
  });
});

describe('Prüfstand: Befunde', () => {
  it('nimmt gültige Befunde an und setzt bei Fehlern eine Schwere', () => {
    const r = befundPruefen({ art: 'Fehler', bereich: 'Chat', titel: 'Antwort hängt', details: 'chatEnde kommt nach 600 s nicht' }, 1);
    expect(r.befund).toMatchObject({ art: 'fehler', bereich: 'Chat', schwere: 'mittel', zeit: 1 });
    expect(befundPruefen({ art: 'fehler', titel: 'Absturz', details: 'Kopie beendet mit Code 1', schwere: 'kritisch' }).befund?.schwere).toBe('kritisch');
    expect(befundPruefen({ art: 'idee', titel: 'Dunkles PDF', details: 'Bericht auch im dunklen Design', schwere: 'hoch' }).befund?.schwere).toBeUndefined();
  });
  it('lehnt unvollständige Befunde mit Hinweis ab', () => {
    expect(befundPruefen({ art: 'kaputt', titel: 'x', details: 'y' }).fehler).toMatch(/art/);
    expect(befundPruefen({ art: 'ok', titel: '', details: 'lang genug hier' }).fehler).toMatch(/titel/);
    expect(befundPruefen({ art: 'ok', titel: 'Selbsttest', details: 'kurz' }).fehler).toMatch(/details/);
  });
});

describe('Prüfstand: Test-Agent', () => {
  it('erste Runde: Auftrag, Werkzeuge, Notiz-Datei anlegen', () => {
    const t = pruefRundenPrompt({ auftrag: 'Teste Dokumente', runde: 1, bis: Date.now() + 3600_000, notizen: null, port: 51234, container: true, befunde: 0 });
    expect(t).toContain('Teste Dokumente');
    expect(t).toContain('Port 51234');
    expect(t).toContain('Linux-Container');
    expect(t).toContain('mcp__pruefstand__befund');
    expect(t).toContain('ERSTE Runde');
  });
  it('Folgerunden: Notizen werden mitgegeben', () => {
    const t = pruefRundenPrompt({ auftrag: 'a', runde: 3, bis: Date.now(), notizen: 'STATUS: ARBEITET\n## Offen\n- Chat', port: 1, container: false, befunde: 4 });
    expect(t).toContain('## Offen');
    expect(t).toContain('Bisher 4 Befunde');
    expect(t).not.toContain('Linux-Container');
  });
  it('Test-Agent: keine Shell, Dateien nur im eigenen Klon-Ordner', () => {
    const cwd = '/home/u/.airis/pruefstand/ab12/arbeit';
    for (const w of ['Bash', 'PowerShell', 'mcp__airis__exe_bauen', 'mcp__airis__programm_ausfuehren', 'Agent', 'WebFetch'])
      expect(pruefstandWerkzeugSperre(w, '', cwd), w).toMatch(/gesperrt/);
    for (const w of ['mcp__pruefstand__klon_api', 'mcp__pruefstand__befund', 'TodoWrite', 'Skill'])
      expect(pruefstandWerkzeugSperre(w, '', cwd), w).toBeNull();
    expect(pruefstandWerkzeugSperre('Write', 'PRUEFSTAND-NOTIZEN.md', cwd)).toBeNull();
    expect(pruefstandWerkzeugSperre('Read', '/home/u/.airis/pruefstand/ab12/daten/einstellungen.json', cwd)).toBeNull();
    // Schreiben nur im Arbeitsordner – nie in app/ (könnte über Links aufs Original zeigen) oder daten/
    expect(pruefstandWerkzeugSperre('Write', '/home/u/.airis/pruefstand/ab12/app/python/lib/os.py', cwd)).toMatch(/Arbeitsordner/);
    expect(pruefstandWerkzeugSperre('Edit', '/home/u/.airis/pruefstand/ab12/daten/einstellungen.json', cwd)).toMatch(/Arbeitsordner/);
    expect(pruefstandWerkzeugSperre('Glob', '', cwd)).toBeNull();
    expect(pruefstandWerkzeugSperre('Read', '/home/u/.airis/gedaechtnis.json', cwd)).toMatch(/Klon-Ordner/);
    expect(pruefstandWerkzeugSperre('Read', '../../token', cwd)).toMatch(/Klon-Ordner/);
    expect(pruefstandWerkzeugSperre('Grep', '/home/u/.airis/pruefstand/cd34/daten', cwd)).toMatch(/Klon-Ordner/);
    expect(pruefstandWerkzeugSperre('Read', 'C:\\Users\\u\\.airis\\token', 'C:\\Users\\u\\.airis\\pruefstand\\x\\arbeit')).toMatch(/Klon-Ordner/);
    expect(pruefstandWerkzeugSperre('Write', 'C:\\Users\\u\\.airis\\pruefstand\\x\\arbeit\\n.md', 'C:\\Users\\u\\.airis\\pruefstand\\x\\arbeit')).toBeNull();
  });
});

describe('Prüfstand: Bericht', () => {
  const b = (art: Befund['art'], titel: string, schwere?: Befund['schwere']): Befund => ({ art, titel, bereich: 'Chat', details: `Details zu ${titel}`, schwere, zeit: 0, schritte: art === 'fehler' ? '1. öffnen\n2. senden' : undefined });
  const basis = { id: 'ab12', auftrag: 'Teste alles', start: 0, ende: 30 * 60000, version: '0.12.0', system: 'linux 6.9', modell: 'qwen3.5:9b', container: true, modus: 'installiert' as const, runden: 5, ende_grund: 'alle Bereiche geprüft' };
  it('enthält Zusammenfassung, Umgebung, sortierte Fehler, Details, Ideen und nächste Schritte', () => {
    const md = berichtMarkdown({ ...basis, befunde: [b('fehler', 'Kleiner Fehler', 'niedrig'), b('fehler', 'Absturz', 'kritisch'), b('verbesserung', 'Schneller'), b('idee', 'Neue Funktion'), b('ok', 'Selbsttest grün')] });
    expect(md).toContain('# AIRIS-Prüfbericht ab12');
    expect(md).toContain('2 Fehler, 1 Verbesserungen, 1 Ideen, 1 geprüft ohne Befund');
    expect(md).toContain('**Zuerst ansehen:** Absturz');
    expect(md).toContain('Linux-Container (bubblewrap)');
    expect(md.indexOf('### F1: Absturz')).toBeGreaterThan(0);
    expect(md.indexOf('### F1: Absturz')).toBeLessThan(md.indexOf('### F2: Kleiner Fehler'));
    expect(md).toContain('**Schritte zum Nachstellen:**');
    expect(md).toContain('## Ideen für neue Funktionen – Details');
    expect(md).toContain('## Nächste Schritte');
  });
  it('ohne Befunde: klarer Hinweis statt leerer Bericht; Tabellenzellen ohne |', () => {
    const md = berichtMarkdown({ ...basis, container: false, system: 'win | 11', befunde: [] });
    expect(md).toContain('keine Befunde gemeldet');
    expect(md).toContain('isolierter Klon');
    expect(md).toContain('| System | win / 11 |');
  });
  it('filtert Fehlerzeilen aus dem Log', () => {
    expect(fehlerZeilen(['AIRIS agent-host: http://127.0.0.1:1', 'Error: EADDRINUSE', 'ok', 'Traceback (most recent call last)'])).toBe('Error: EADDRINUSE\nTraceback (most recent call last)');
  });
});
