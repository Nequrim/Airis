// Eigene Werkzeuge für den Coding-Agenten (in-process MCP-Server "airis"):
// Projekte lokal starten + Vorschau, Exe/Installer bauen, Bilder erzeugen.
// Jeder Aufruf geht über den Rechte-Dialog (canUseTool), solange er nicht für die Sitzung freigegeben ist.
import { codeKarte, codeSuche } from './codeKarte.js';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { starte, stoppe, liste } from './prozesse.js';
import { erzeugeBild, bildStatus } from './bildki.js';
import { pruefePrompt, ERWACHSEN_ZUSATZ } from './schutz.js';
import { einstellungen } from './einstellungen.js';
import { HELFER_KURZ } from './blenderHelfer.js';
import { blenderAusfuehren, blenderVorschau, blenderExport } from './blender.js';
import { videoInfo, videoEinzelbilder, ffmpegAusfuehren, transkribieren } from './video.js';
import { firmaStarten } from './firma.js';
import { fuehreAus } from './chatWerkzeuge.js';
import { WIN } from './plattform.js';
import { dauerlaufStarten } from './dauerlauf.js';
import { pcAusfuehren } from './pc.js';
import { PC_AKTIONEN, type PcAktion } from './pcLogik.js';
import { installBefehl } from './aufgabeLogik.js';
import { vmAuftrag, vmBildschirm } from './vm.js';
import { programmeText, programmAusfuehren, unityAusfuehren, godotAusfuehren, unrealAusfuehren } from './programme.js';
import { modell3dErzeugen, trellis2Bereit, trellis2Verfuegbar } from './trellis2.js';
import { spielBereit } from './spieleExport.js';
import { SPIEL_ZIELE } from './spieleExportLogik.js';
import { musikBereit, musikErzeugen } from './anime/ton.js';
import { druckVorbereiten, modellDatei, slicen, sliceText } from './druck3d.js';
import { berichtText, materialAus } from './druck3dLogik.js';
import { cadErzeugen } from './cad.js';

const text = (t: string, fehler = false) => ({ content: [{ type: 'text' as const, text: t }], isError: fehler });

function paket(ordner: string): Record<string, any> | null {
  try { return JSON.parse(readFileSync(join(ordner, 'package.json'), 'utf8')); } catch { return null; }
}

function suchDateien(start: string, muster: RegExp, tiefe = 4): string[] {
  const out: string[] = [];
  const geh = (d: string, t: number) => {
    if (t < 0 || !existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) geh(p, t - 1); else if (muster.test(e.name)) out.push(p);
    }
  };
  geh(start, tiefe);
  return out;
}

/** Erkennt den Projekttyp und liefert den Build-Befehl + wo die Ergebnisse liegen. */
function bauplan(ordner: string): { typ: string; befehl: string; ergebnisse: () => string[] } | null {
  const pkg = paket(ordner);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const ziel = join(ordner, 'airis-build');
  if (existsSync(join(ordner, 'src-tauri'))) {
    return { typ: 'Tauri-App', befehl: 'npm install && npx tauri build', ergebnisse: () => suchDateien(join(ordner, 'src-tauri', 'target', 'release', 'bundle'), WIN ? /\.(exe|msi)$/i : /\.(deb|AppImage|rpm)$/i) };
  }
  if (pkg && (deps['electron-builder'] || deps.electron)) {
    return { typ: 'Electron-App', befehl: `npm install && npx electron-builder ${WIN ? '--win' : '--linux AppImage deb'} --publish never`, ergebnisse: () => suchDateien(join(ordner, 'dist'), WIN ? /\.(exe|msi)$/i : /\.(deb|AppImage)$/i, 2) };
  }
  if (pkg && pkg.scripts?.build && (deps.vite || deps.react || deps.vue || deps.svelte || deps.next || deps.astro)) {
    const out = deps.next ? 'out' : 'dist';
    return { typ: 'Web-App (statisch, als ZIP)', befehl: WIN ? `npm install && npm run build && powershell -NoProfile -Command "Compress-Archive -Force '${out}\\*' '${ziel}\\${basename(ordner)}-web.zip'"` : `npm install && npm run build && mkdir -p "${ziel}" && cd ${out} && zip -qr "${join(ziel, basename(ordner) + '-web.zip')}" .`, ergebnisse: () => suchDateien(ziel, /\.zip$/i, 0) };
  }
  if (pkg && (pkg.bin || pkg.main)) {
    const einstieg = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin ? Object.values(pkg.bin)[0] : pkg.main;
    return { typ: 'Node-Programm (Einzel-Exe)', befehl: `npm install && npx --yes @yao-pkg/pkg "${einstieg}" --targets ${WIN ? 'node22-win-x64' : 'node22-linux-x64'} --output "${join(ziel, basename(ordner) + (WIN ? '.exe' : ''))}"`, ergebnisse: () => suchDateien(ziel, WIN ? /\.exe$/i : /^[^.]+$/, 0) };
  }
  const py = ['main.py', 'app.py', '__main__.py'].find((f) => existsSync(join(ordner, f))) ?? readdirSync(ordner).find((f) => f.endsWith('.py'));
  if (py) {
    return { typ: 'Python-Programm (PyInstaller)', befehl: `${WIN ? 'py' : 'python3'} -m pip install --disable-pip-version-check -q pyinstaller && ${WIN ? 'py' : 'python3'} -m PyInstaller --noconfirm --onefile --distpath "${ziel}" --workpath "${join(ordner, 'build', 'airis')}" "${py}"`, ergebnisse: () => suchDateien(ziel, WIN ? /\.exe$/i : /^[^.]+$/, 0) };
  }
  if (existsSync(join(ordner, 'index.html'))) {
    return { typ: 'Statische Webseite (ZIP)', befehl: WIN ? `powershell -NoProfile -Command "Compress-Archive -Force '*' '${ziel}\\${basename(ordner)}-web.zip'"` : `mkdir -p "${ziel}" && zip -qr "${join(ziel, basename(ordner) + '-web.zip')}" . -x 'airis-build/*'`, ergebnisse: () => suchDateien(ziel, /\.zip$/i, 0) };
  }
  return null;
}

/** Skill-Werkzeuge (Blender, Video, Recherche) – nur freigegeben, wenn der passende Skill aktiv ist. */
function skillWerkzeuge(cwd: () => string) {
  const t = (r: { ok: boolean; text: string }) => text(r.text, !r.ok);
  return [
    tool('programme_suchen', 'Listet installierte Programme mit Pfad zur .exe (Unity-Editoren, Unreal, Godot, OBS, Cura, LibreOffice, Office, GIMP …). Ohne Suchwort: alle.',
      { suche: z.string().optional().describe('z. B. unity, unreal, obs, libreoffice') },
      async (a) => text(programmeText(a.suche))),
    tool('programm_ausfuehren', 'Startet ein installiertes Programm über seine Kommandozeile (ohne Fenster, z. B. soffice --headless --convert-to pdf, Inkscape-Export, Cura-Engine) und gibt die Ausgabe zurück. Für Programme mit eigenem Werkzeug (Blender, Unity, Godot, Unreal, ffmpeg) diese nehmen.',
      { programm: z.string().describe('Name (wird gesucht) oder voller Pfad zur .exe'), argumente: z.array(z.string()).describe('einzelne Argumente, ohne Anführungszeichen-Tricks'), sekunden: z.number().optional().describe('Zeitlimit, Standard 300') },
      async (a) => t(await programmAusfuehren(a, cwd()))),
    tool('unity_ausfuehren', 'Unity ohne Fenster: legt das Projekt bei Bedarf an, kopiert ein C#-Editor-Skript nach Assets/Editor und ruft eine statische Methode auf (Szene/Prefabs bauen, Assets importieren) oder baut das Spiel (windows/webgl/linux). Gibt Fehler aus dem Unity-Log zurück.',
      { projekt: z.string().describe('Projektordner (relativ), wird angelegt wenn neu'), skript_datei: z.string().optional().describe('.cs-Datei mit using UnityEditor; public static class X { public static void Y() {…} }'), methode: z.string().optional().describe('z. B. SzeneBauer.Bauen'), build: z.enum(['windows', 'webgl', 'linux']).optional(), version: z.string().optional().describe('z. B. 6000 oder 2022 – Standard: neueste') },
      async (a) => t(await unityAusfuehren(a, cwd()))),
    tool('unity_bauen', 'Unity-Editor ist OFFEN: führt ein C#-Bau-Skript sichtbar im Editor aus. Schreibe zuerst Assets/Editor/Bau/<Name>Bauer.cs mit einer static-Methode und [MenuItem("AIRIS/Bau/<Name>")] (baut unter einem eigenen Elternobjekt, entfernt vorher dessen alte Kinder, speichert die Szene). Das Werkzeug liest ein, wartet aufs Kompilieren, ruft den Menüeintrag auf und meldet Konsolenfehler und die Objekte der Szene. Bei Fehlern: Skript korrigieren und erneut aufrufen.',
      { datei: z.string().describe('Pfad zum Bau-Skript, z. B. Assets/Editor/Bau/InselBauer.cs') },
      async (a) => { const { unityBauen } = await import('./unityBruecke.js'); return t(await unityBauen(a.datei, cwd())); }),
    tool('godot_ausfuehren', 'Godot 4 ohne Fenster: GDScript ausführen (Skript mit extends SceneTree, _init() baut Szenen und speichert sie mit ResourceSaver.save) oder ein Projekt exportieren. Legt project.godot an, falls nötig.',
      { projekt: z.string().describe('Projektordner (relativ)'), skript: z.string().optional().describe('GDScript-Code (extends SceneTree)'), skript_datei: z.string().optional(), export_preset: z.string().optional().describe('Name aus export_presets.cfg, z. B. "Windows Desktop"'), ausgabe: z.string().optional() },
      async (a) => t(await godotAusfuehren(a, cwd()))),
    tool('unreal_ausfuehren', 'Unreal Engine ohne Fenster: führt ein Python-Skript (import unreal) im Editor eines bestehenden .uproject aus – Assets importieren, Level bauen, Actors platzieren.',
      { uproject: z.string().describe('Pfad zur .uproject-Datei'), skript_datei: z.string().describe('.py-Datei mit import unreal') },
      async (a) => t(await unrealAusfuehren(a, cwd()))),
    tool('blender_ausfuehren', `Führt ein Python-Skript in Blender ohne Fenster aus (optional vorher eine .blend öffnen). Einfache Helfer sind schon geladen – nutze sie statt roher bpy-Befehle: ${HELFER_KURZ} Beispiel: neu(); boden(); haus = kasten('Haus', 6, 4, 3, farbe='beige'); tuer(haus); fenster(haus, versatz=-1.8); fenster(haus, versatz=1.8); satteldach('Dach', 6, 4, 1.8, z=3); speichern('haus.blend'). Lange Skripte: als .py-Datei mit Write anlegen und mit skript_datei ausführen (Fehler per Edit korrigieren, nicht neu senden).`,
      { skript: z.string().optional().describe('Python-Code für Blender (import bpy …)'), skript_datei: z.string().optional().describe('Statt skript: eine .py-Datei im Projekt ausführen (für lange Skripte – mit Write anlegen, mit Edit korrigieren, dann nur den Dateinamen schicken)'), datei: z.string().optional().describe('.blend-Datei, die vorher geöffnet wird') },
      async (a) => t(await blenderAusfuehren(a.skript ?? '', a.datei, cwd(), a.skript_datei))),
    tool('blender_vorschau', 'Rendert Vorschaubilder (PNG) einer .blend-Datei aus mehreren Blickwinkeln und nennt die Abmessungen. Sieh dir die PNGs danach mit Read an, um dein Modell zu prüfen.',
      { datei: z.string().describe('.blend-Datei'), ansichten: z.array(z.enum(['schraeg', 'vorne', 'seite', 'oben', 'hinten'])).optional().describe('Standard: schraeg, vorne') },
      async (a) => t(await blenderVorschau(a.datei, a.ansichten, cwd()))),
    tool('blender_export', 'Exportiert eine .blend-Datei als glb, gltf, fbx, obj, stl oder roblox (FBX für Roblox Studio) neben die .blend-Datei.',
      { datei: z.string(), format: z.enum(['glb', 'gltf', 'fbx', 'obj', 'stl', 'roblox']).describe('roblox = FBX passend für Roblox Studio (Maßstab in Studs, Dreiecksprüfung)') },
      async (a) => t(await blenderExport(a.datei, a.format, cwd()))),
    tool('spiel_bereit', 'Macht ein KI-3D-Modell (GLB von TRELLIS.2 o. ä., auch glTF/FBX/OBJ/.blend) spielfertig: aufräumen (doppelte Punkte, Normalen, Schwebeteile), Ursprung unten mittig, echte Größe, Dreiecke aufs Budget der Engine (Roblox 10k, Godot/Unity 30k, Unreal 50k, Web 20k; QuadriFlow für harte Oberflächen, sonst Decimate), Smart UV, Normal/AO/Farbe(/Rauheit/Metall) in Cycles auf der CPU backen, 3 LOD-Stufen, Kollisionsnetz (konvexe Hülle), optional Skelett mit Gewichten. Export: GLB, FBX für Unity/Unreal, Roblox-FBX. Ergebnis in ~/AIRIS/3D/<name>_spiel/ mit Bericht. Dauert 3–30 Minuten.',
      {
        datei: z.string().describe('Modell (relativ zum Projekt oder absolut)'),
        ziel: z.enum(SPIEL_ZIELE as [string, ...string[]]).describe('roblox, godot, unity, unreal oder web'),
        dreiecke: z.number().optional().describe('Dreiecke für LOD0 statt des Engine-Budgets'),
        textur: z.number().optional().describe('Texturgröße in Pixeln (512/1024/2048/4096)'),
        hoehe: z.number().optional().describe('Echte Höhe in Metern'),
        art: z.enum(['auto', 'organisch', 'hart']).optional().describe('hart = QuadriFlow versuchen'),
        uv: z.enum(['auto', 'neu', 'behalten']).optional(),
        backen: z.boolean().optional().describe('Standard ja'),
        lods: z.number().optional().describe('LOD-Stufen inkl. LOD0 (1–3)'),
        kollision: z.enum(['huelle', 'vereinfacht', 'keine']).optional(),
        rigging: z.enum(['auto', 'ja', 'nein']).optional().describe('auto = Skelett nur bei erkannter Figur'),
        kopie: z.string().optional().describe('Optional: Ordner im Projekt, in den die Ergebnisse zusätzlich kopiert werden (z. B. assets/drache)'),
      },
      async ({ datei, ziel, kopie, ...opt }) => {
        try {
          const e = await spielBereit(resolve(cwd(), datei), ziel as (typeof SPIEL_ZIELE)[number], opt);
          let extra = '';
          if (kopie) {
            const ziel2 = resolve(cwd(), kopie); mkdirSync(ziel2, { recursive: true });
            for (const d of e.dateien) copyFileSync(d, join(ziel2, basename(d)));
            extra = `\nKopiert nach ${ziel2}`;
          }
          return text(`${e.text}${extra}\n(Pfad: ${e.hauptdatei})`);
        } catch (err) { return text(String((err as Error).message), true); }
      }),
    tool('musik_erzeugen', 'Komponiert ein eigenes Musikstück lokal mit ACE-Step 1.5 (MIT-Lizenz, Ergebnis frei nutzbar): Stil/Stimmung/Instrumente/Tempo beschreiben (Englisch klappt am besten, z. B. "epic orchestral battle theme, 140 bpm, choir, taiko drums"), optional Liedtext mit [verse]/[chorus]. WAV im Projekt. Braucht eine NVIDIA-Karte (Windows-PC); 1–5 Minuten.',
      {
        beschreibung: z.string().describe('Stil, Stimmung, Instrumente, Tempo'),
        sekunden: z.number().optional().describe('Länge 10–240 s, Standard 60'),
        datei: z.string().optional().describe('Zieldatei im Projekt, Standard musik/<name>.wav'),
        liedtext: z.string().optional().describe('Optional: Liedtext mit [verse]/[chorus]; ohne = instrumental'),
      },
      async (a) => {
        if (!musikBereit()) return text('Musik-KI (ACE-Step 1.5) ist hier nicht eingerichtet: Einstellungen → Modelle & Downloads → „Musik (ACE-Step)“. Sie braucht eine NVIDIA-Grafikkarte (z. B. den Windows-PC mit RTX 4070 Ti); auf AMD/RX 580 läuft sie nicht.', true);
        const name = a.beschreibung.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'musik';
        const ziel = resolve(cwd(), a.datei ?? join('musik', `${name}.wav`));
        if (!ziel.startsWith(resolve(cwd()))) return text('Die Zieldatei muss im Projektordner liegen.', true);
        try {
          const d = await musikErzeugen({ beschreibung: a.beschreibung, sekunden: a.sekunden ?? 60, ziel, liedtext: a.liedtext, frei: true });
          return text(`Musik fertig: ${d} (${Math.round(a.sekunden ?? 60)} s${a.liedtext ? ', mit Gesang' : ', instrumental'}).\n(Pfad: ${d})`);
        } catch (err) { return text(String((err as Error).message), true); }
      }),
    tool('video_info', 'Zeigt Dauer, Auflösung, fps und Audio eines Videos (ffprobe).', { datei: z.string() },
      async (a) => t(await videoInfo(a.datei, cwd()))),
    tool('video_einzelbilder', 'Speichert gleichmäßig verteilte Einzelbilder eines Videos als JPG (Ordner vorschau/), um den Inhalt mit Read anzusehen.',
      { datei: z.string(), anzahl: z.number().optional().describe('1–12, Standard 6') },
      async (a) => t(await videoEinzelbilder(a.datei, a.anzahl ?? 6, cwd()))),
    tool('ffmpeg', 'Führt ffmpeg aus (Schnitt, Effekte, Untertitel einbrennen, Formate, Audio). Argumente wie auf der Kommandozeile, OHNE das Wort ffmpeg; die letzte Angabe ist die Ausgabedatei (neue Datei, nie das Original).',
      { argumente: z.string().describe('z. B. -i in.mp4 -ss 5 -to 20 -c:v libx264 -crf 20 ausgabe/v1.mp4') },
      async (a) => t(await ffmpegAusfuehren(a.argumente, cwd()))),
    tool('transkribieren', 'Spracherkennung (faster-whisper large-v3-turbo): erzeugt Untertitel als SRT plus Text mit Zeitstempeln. Dauert etwa 0,3–1× die Videolänge.',
      { datei: z.string().describe('Video- oder Audiodatei'), sprache: z.string().optional().describe('z. B. de, en; leer = automatisch'), ausgabe: z.string().optional().describe('Standard untertitel.srt') },
      async (a) => t(await transkribieren(a.datei, a.sprache, cwd(), a.ausgabe))),
    tool('web_suche', 'Sucht im Internet (DuckDuckGo) und liefert Titel, Link und Ausschnitt der besten Treffer.', { anfrage: z.string() },
      async (a) => { const r = await fuehreAus('web_suche', { anfrage: a.anfrage }, { erwachsen: false, aufwand: 'mittel', chatId: 'code', tiefe: 1 }); return text(r.text, !r.ok); }),
    tool('webseite_lesen', 'Lädt eine Webseite und gibt ihren Text zurück (gekürzt).', { url: z.string() },
      async (a) => { const r = await fuehreAus('webseite_lesen', { url: a.url }, { erwachsen: false, aufwand: 'mittel', chatId: 'code', tiefe: 1 }); return text(r.text, !r.ok); }),
  ];
}

/** `erlaubt` filtert die Skill-Werkzeuge, `basis` (schlankes Profil) zusätzlich die AIRIS-Grundwerkzeuge. */
export function airisTools(cwd: () => string, erlaubt?: Set<string>, basis?: Set<string>) {
  const extra = skillWerkzeuge(cwd).filter((w) => !erlaubt || erlaubt.has(`mcp__airis__${w.name}`));
  const nurBasis = <T extends { name: string }>(liste: T[]) => (basis ? liste.filter((w) => basis.has(`mcp__airis__${w.name}`)) : liste);
  return createSdkMcpServer({
    name: 'airis',
    version: '1.0.0',
    instructions: 'AIRIS-Werkzeuge: Projekte starten und als Vorschau zeigen, Programme/Installer bauen, Bilder mit einer lokalen Bild-KI erzeugen.',
    tools: [
      ...nurBasis([
      tool('code_karte', 'Übersicht über den Code des Projekts: ohne suche eine Karte Datei → Klassen/Funktionen; mit suche (ein Name) wo er definiert ist und wo er benutzt wird (Datei:Zeile). Schneller und genauer als viele Grep/Read-Aufrufe – zuerst benutzen, wenn du dich orientieren oder Aufrufer finden musst.',
        { suche: z.string().optional().describe('Name einer Funktion/Klasse/Variable (optional)') },
        async (a) => text(a.suche ? codeSuche(cwd(), a.suche) : codeKarte(cwd()).text || 'Keine Code-Dateien gefunden.')),
      tool('vorschau_starten', 'Startet einen Dev-Server oder ein Programm im Projektordner (z. B. "npm run dev" oder "python -m http.server 8000") und zeigt es in der AIRIS-Vorschau. Gibt URL und erste Logzeilen zurück.',
        { befehl: z.string().describe('Shell-Befehl, z. B. "npm run dev"'), ordner: z.string().optional().describe('Projektordner (Standard: aktueller Ordner)'), port: z.number().optional().describe('Port, falls bekannt') },
        async (a) => {
          try {
            const p = await starte({ befehl: a.befehl, ordner: resolve(cwd(), a.ordner ?? '.'), port: a.port, art: 'vorschau' });
            return text(`Prozess ${p.id} – ${p.status}${p.url ? ` – läuft unter ${p.url} (in der AIRIS-Vorschau sichtbar)` : ' – noch keine URL erkannt'}\nLetzte Ausgabe:\n${p.log.slice(-15).join('\n')}`, p.status === 'fehler');
          } catch (e) { return text(String((e as Error).message), true); }
        }),
      tool('pc_steuern', 'Steuert den PC des Nutzers: programme_liste/programm_starten/programm_beenden, fenster_liste/fenster_fokus, bildschirmfoto (PNG, danach mit Read ansehen), tastatur (text oder tasten), maus (x, y, klick), lautstaerke/stumm/helligkeit, drucken, bluetooth_geraete, energie (modus), dateien_suchen/datei_verschieben/in_papierkorb, home_assistant (dienst/entity), ssh_befehl (host, befehl). Riskantes fragt AIRIS den Nutzer.',
        {
          aktion: z.enum(Object.keys(PC_AKTIONEN) as [PcAktion, ...PcAktion[]]),
          name: z.string().optional(), pfad: z.string().optional(), ziel: z.string().optional(), argumente: z.string().optional(), text: z.string().optional(), tasten: z.string().optional(),
          x: z.number().optional(), y: z.number().optional(), klick: z.string().optional(), wert: z.number().optional(), modus: z.string().optional(), muster: z.string().optional(), ordner: z.string().optional(),
          host: z.string().optional(), befehl: z.string().optional(), entity: z.string().optional(), dienst: z.string().optional(),
        },
        async ({ aktion, ...a }) => { const r = await pcAusfuehren(aktion, a); return text(r.text + (r.bild ? `\nBild: ${r.bild}` : ''), !r.ok); }),
      tool('dauerlauf_starten', 'Startet einen DAUERLAUF: du arbeitest danach stundenlang selbstständig in Runden an diesem Projekt weiter (z. B. über Nacht), Fortschritt in AIRIS-FORTSCHRITT.md. Nutze es, wenn der Nutzer sagt „arbeite die Nacht durch“, „mach das in 3 Stunden fertig“, „arbeite weiter bis es fertig ist“ o. ä. Danach diese Antwort kurz beenden.',
        { ziel: z.string().describe('Was am Ende fertig sein soll – konkret und prüfbar'), stunden: z.number().describe('Dauer in Stunden (0.25–24)'), befehle: z.boolean().optional().describe('Darf Shell-Befehle (Tests, Builds) ausführen – Standard ja') },
        async (a) => {
          try {
            const d = dauerlaufStarten({ projekt: cwd(), ziel: a.ziel, stunden: a.stunden, effort: 'hoch', befehle: a.befehle ?? true });
            return text(`Dauerlauf ${d.id} gestartet: bis ${new Date(d.bis).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr. Der Nutzer sieht ihn oben mit Stopp-Knopf. Beende jetzt diese Antwort mit einem Satz.`);
          } catch (e) { return text(String((e as Error).message), true); }
        }),
      tool('firma_starten', 'Startet die AIRIS-FIRMA für dieses Projekt: ein selbstorganisiertes KI-Team (Projektleiter → Fachrollen → Prüfer, Recherche bei Problemen) stellt das GANZE Projekt selbstständig fertig. Nutze es, wenn der Nutzer ein komplettes Projekt will („bau mir das ganze …“, „mach das fertig wie eine Firma“). Danach diese Antwort kurz beenden.',
        { ziel: z.string().describe('Der vollständige Auftrag – konkret, mit allen Wünschen'), stunden: z.number().optional().describe('Höchstdauer in Stunden (0.5–48), Standard 6') },
        async (a) => {
          try {
            const f = firmaStarten({ projekt: cwd(), ziel: a.ziel, stunden: a.stunden ?? 6, effort: 'hoch', befehle: true });
            return text(`AIRIS-Firma ${f.id} gestartet. Der Projektleiter plant jetzt das Team; der Nutzer sieht den Fortschritt unter „Team“. Beende jetzt diese Antwort mit einem Satz.`);
          } catch (e) { return text(String((e as Error).message), true); }
        }),
      tool('vorschau_stoppen', 'Stoppt einen mit vorschau_starten gestarteten Prozess.', { id: z.string().describe('Prozess-ID, z. B. "p1"') },
        async (a) => text(stoppe(a.id) ? `Prozess ${a.id} gestoppt.` : `Prozess ${a.id} nicht gefunden.`)),
      tool('prozesse', 'Listet laufende/beendete Prozesse mit Status, URL und den letzten Logzeilen (zum Prüfen von Fehlern).', {},
        async () => text(liste().map((p) => `${p.id} [${p.status}] ${p.befehl} ${p.url ?? ''}\n  ${p.log.slice(-8).join('\n  ')}`).join('\n\n') || 'Keine Prozesse.')),
      tool('exe_bauen', 'Baut aus dem Projekt ein fertiges Programm: Tauri/Electron → Installer, Node → .exe, Python → .exe (PyInstaller), Web → ZIP. Ergebnisse landen in <projekt>/airis-build. Kann einige Minuten dauern.',
        { ordner: z.string().optional().describe('Projektordner (Standard: aktueller Ordner)') },
        async (a) => {
          const ordner = resolve(cwd(), a.ordner ?? '.');
          const plan = bauplan(ordner);
          if (!plan) return text('Projekttyp nicht erkannt (kein package.json, kein .py, kein index.html).', true);
          mkdirSync(join(ordner, 'airis-build'), { recursive: true });
          const p = await starte({ befehl: plan.befehl, ordner, titel: `Build: ${plan.typ}`, art: 'build' });
          if (p.code !== 0) return text(`Build (${plan.typ}) fehlgeschlagen (Code ${p.code}). Letzte Ausgabe:\n${p.log.slice(-25).join('\n')}`, true);
          const dateien = plan.ergebnisse();
          for (const f of dateien) if (!f.startsWith(join(ordner, 'airis-build'))) cpSync(f, join(ordner, 'airis-build', basename(f)));
          const fertig = readdirSync(join(ordner, 'airis-build')).filter((f) => statSync(join(ordner, 'airis-build', f)).isFile());
          return text(`✅ ${plan.typ} gebaut. Dateien in ${join(ordner, 'airis-build')}:\n${fertig.map((f) => `- ${f} (${(statSync(join(ordner, 'airis-build', f)).size / 1e6).toFixed(1)} MB)`).join('\n')}`);
        }),
      tool('bild_erzeugen', 'Erzeugt mit der lokalen Bild-KI (Z-Image-Turbo) ein Bild aus einer Beschreibung und speichert es als PNG. Beschreibung am besten auf Englisch und detailliert. Für Icons/Diagramme lieber per Code (SVG/Python) arbeiten.',
        { prompt: z.string().describe('Bildbeschreibung (englisch, detailliert)'), datei: z.string().describe('Zielpfad der PNG-Datei, relativ zum Projekt'), breite: z.number().optional(), hoehe: z.number().optional() },
        async (a) => {
          try {
            const grund = pruefePrompt(a.prompt);
            if (grund) throw new Error(grund);
            const erw = einstellungen().erwachsen;
            const p = await erzeugeBild({ prompt: erw ? a.prompt + ERWACHSEN_ZUSATZ : a.prompt, datei: resolve(cwd(), a.datei), breite: a.breite, hoehe: a.hoehe, erwachsen: erw && bildStatus().erwachsenBereit });
            return text(`✅ Bild gespeichert: ${p}`);
          } catch (e) { return text(String((e as Error).message), true); }
        }),
      tool('modell_3d_erzeugen', 'Erzeugt mit TRELLIS.2 (lokale Bild→3D-KI, Windows + NVIDIA) aus einem Bild oder einer Beschreibung ein texturiertes 3D-Modell (GLB) – gut für organische/realistische Objekte, Figuren, Requisiten. Beschreibung → erst ein Bild mit der Bild-KI, dann 3D. Dauert 1–5 Minuten. Ohne TRELLIS.2 (oder für exakte, technische Formen) baue das Modell stattdessen mit blender_ausfuehren. Das GLB liegt in ~/AIRIS/3D; mit datei wird es zusätzlich ins Projekt kopiert.',
        { prompt: z.string().optional().describe('Beschreibung des Objekts (englisch, ein einzelnes Objekt), falls kein Bild'), bild: z.string().optional().describe('Bilddatei (PNG/JPG/WebP), relativ zum Projekt – hat Vorrang vor prompt'), stufe: z.enum(['schnell', 'normal', 'fein']).optional().describe('Standard normal; fein braucht ≥ 14 GB freien Grafikspeicher (sonst automatisch kleiner)'), blender: z.boolean().optional().describe('Danach in Blender aufräumen (Boden, Ursprung, doppelte Punkte) und als *_blender.blend/.glb speichern'), datei: z.string().optional().describe('Optional: Kopie ins Projekt, z. B. assets/drache.glb') },
        async (a) => {
          if (!trellis2Bereit()) return text(`TRELLIS.2 ist nicht verfügbar: ${trellis2Verfuegbar().grund ?? 'noch nicht eingerichtet (Einstellungen → Modelle & Downloads → „TRELLIS.2 4B“)'}. Baue das Modell stattdessen mit blender_ausfuehren.`, true);
          try {
            const e = await modell3dErzeugen({ prompt: a.prompt, bild: a.bild ? resolve(cwd(), a.bild) : undefined, stufe: a.stufe, blender: a.blender, erwachsen: einstellungen().erwachsen });
            let kopie = '';
            if (a.datei) {
              const ziel = resolve(cwd(), a.datei.toLowerCase().endsWith('.glb') ? a.datei : `${a.datei}.glb`);
              mkdirSync(dirname(ziel), { recursive: true });
              copyFileSync(e.blender ?? e.datei, ziel);
              kopie = `\nKopie im Projekt: ${ziel}`;
            }
            return text(`✅ ${e.text}${kopie}\nVorlagebild: ${e.bild}\n(Pfad: ${e.blender ?? e.datei})`);
          } catch (err) { return text(String((err as Error).message), true); }
        }),
      tool('cad_erzeugen', 'Technisches 3D-Druck-Teil mit genauen Maßen (Halter, Box, Adapter, Gehäuse, Ersatzteil) per OpenSCAD: das lokale Code-Modell schreibt die .scad, AIRIS rendert headless (Manifold), misst Außenmaße/Volumen/Wandstärke nach und korrigiert bis zu 2 Runden mit konkreten Zahlen. Ergebnis: .scad + .stl (Standard ~/AIRIS/3D/CAD, mit ordner im Projekt). Für organische Formen stattdessen modell_3d_erzeugen + druck_vorbereiten.',
        { wunsch: z.string().describe('Beschreibung mit ALLEN Maßen in mm'), name: z.string().optional(), material: z.string().optional().describe('PLA (Standard), PETG, ABS, ASA, TPU, PA, PC, Harz'), ordner: z.string().optional().describe('Zielordner relativ zum Projekt (optional)') },
        async (a) => {
          try {
            const e = await cadErzeugen({ wunsch: a.wunsch, name: a.name, material: materialAus(a.material), ordner: a.ordner ? resolve(cwd(), a.ordner) : undefined });
            return text(`${e.text}${e.bericht ? `\n${berichtText(e.bericht)}` : ''}`, !e.ok);
          } catch (err) { return text(String((err as Error).message), true); }
        }),
      tool('druck_vorbereiten', 'Macht ein 3D-Modell (GLB/STL/OBJ/3MF) druckfertig: Löcher schließen, lose Teile weg, manifold, auf Zielgröße in mm skalieren, Lage mit wenig Überhang + flacher Boden, Wandstärke (Strahlen) und Überhänge > 45° prüfen, optional aushöhlen (Harz, Ablauflöcher). Schreibt <name>_druck.3mf + .stl und einen Bericht (JSON) nach ~/AIRIS/3D/Druck.',
        { datei: z.string().optional().describe('Modell relativ zum Projekt; leer = neuestes in ~/AIRIS/3D'), groesse_mm: z.number().optional(), achse: z.enum(['max', 'x', 'y', 'z']).optional(), einheit: z.enum(['auto', 'mm', 'cm', 'm', 'zoll']).optional().describe('auto: GLB = Meter, sonst mm'), material: z.string().optional(), duese: z.number().optional(), aushoehlen: z.boolean().optional() },
        async (a) => {
          try {
            const b = await druckVorbereiten({ datei: modellDatei(a.datei, cwd()), zielMm: a.groesse_mm, achse: a.achse, einheit: a.einheit, material: materialAus(a.material), duese: a.duese, aushoehlen: a.aushoehlen });
            return text(berichtText(b), b.ampel === 'rot');
          } catch (err) { return text(String((err as Error).message), true); }
        }),
      tool('slicen', 'Slict eine STL/3MF mit OrcaSlicer 2.5.1 (wird bei Bedarf installiert) für einen Drucker aus den mitgelieferten Profilen (Bambu, Prusa, Creality, Voron, Anycubic, Elegoo, Qidi …) → G-Code + .gcode.3mf, Druckzeit und Filament. Sendet NIE an einen Drucker.',
        { datei: z.string().optional().describe('STL/3MF relativ zum Projekt; leer = zuletzt vorbereitet'), drucker: z.string().describe('z. B. "Prusa MK4", "Bambu Lab P1S 0.4 nozzle"'), hersteller: z.string().optional().describe('Profil-Hersteller wie BBL, Prusa, Creality (sonst geraten)'), qualitaet: z.string().optional(), prozess: z.string().optional().describe('genauer Prozess-Profilname (optional)'), filament: z.string().optional().describe('genauer Filament-Profilname (optional)'), material: z.string().optional(), duese: z.number().optional() },
        async (a) => {
          try {
            const e = await slicen({ ...a, datei: modellDatei(a.datei, cwd(), /\.(stl|3mf|obj)$/i) });
            return text(sliceText(e));
          } catch (err) { return text(String((err as Error).message), true); }
        }),
      tool('airis_pc', 'Arbeitet auf AIRIS\' EIGENEM PC (Windows Sandbox = Wegwerf-PC, oder Hyper-V-VM „AIRIS-PC“) statt auf dem PC des Nutzers. Dort ist alles erlaubt: installieren, ausprobieren, löschen. Aktionen: befehl (PowerShell-Code im Gast, Ausgabe zurück), bildschirm (PNG, danach mit Read ansehen), hallo (läuft er?). Nimm ihn für riskante oder unbekannte Experimente und wenn der Nutzer „auf deinem PC“ sagt.',
        { aktion: z.enum(['befehl', 'bildschirm', 'hallo']), ziel: z.enum(['sandbox', 'vm']).optional().describe('Standard: sandbox'), befehl: z.string().optional().describe('PowerShell-Code für aktion=befehl'), sekunden: z.number().optional() },
        async (a) => {
          const ziel = a.ziel ?? 'sandbox';
          if (a.aktion === 'bildschirm') { const r = await vmBildschirm(ziel); return text(r.ok ? `${r.text}\nBild: ${r.pfad}` : r.text, !r.ok); }
          if (a.aktion === 'befehl' && !a.befehl) return text('befehl fehlt', true);
          const r = await vmAuftrag(ziel, a.aktion === 'hallo' ? { art: 'hallo' } : { art: 'befehl', befehl: a.befehl, sekunden: Math.min(Math.max(a.sekunden ?? 120, 5), 1800) }, (Math.min(a.sekunden ?? 120, 1800) + 30) * 1000);
          return text(r.text || (r.ok ? '(keine Ausgabe)' : 'Fehler'), !r.ok);
        }),
      tool('programm_installieren', `Installiert ein Programm über den Paketmanager (${WIN ? 'winget – Paket-Id wie VideoLAN.VLC, Mozilla.Firefox, 7zip.7zip; Id vorher mit „winget search <name>“ finden' : 'Flatpak/Flathub – App-Id wie org.videolan.VLC'}). Der Nutzer bestätigt vorher. Gibt die Ausgabe zurück.`,
        { paket: z.string().describe(WIN ? 'winget-Paket-Id, z. B. VideoLAN.VLC' : 'Flatpak-App-Id, z. B. org.videolan.VLC') },
        async (a) => {
          const b = installBefehl(a.paket, WIN ? 'windows' : process.platform === 'linux' ? 'linux' : 'mac');
          if (!b) return text('Ungültige Paket-Id (nur Buchstaben, Ziffern, . _ + -).', true);
          const r = await programmAusfuehren({ programm: b.programm, argumente: b.argumente, sekunden: 900 }, cwd());
          return text(r.text, !r.ok);
        }),
      ]),
      ...extra,
    ],
  });
}
