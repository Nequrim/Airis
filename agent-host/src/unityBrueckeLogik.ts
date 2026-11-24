/**
 * Direkte Brücke von AIRIS zum Unity-Editor (reine Logik): Rahmenformat von „MCP for Unity“ 10.3.0
 * (StdioBridgeHost: nach dem Gruß „WELCOME UNITY-MCP 1 FRAMING=1“ je Nachricht 8 Byte Länge Big-Endian + UTF-8-JSON
 * {"type": …, "params": {…}}) und die Entscheidung, wann AIRIS selbst einen Refresh auslöst.
 * Seiteneffekte: unityBruecke.ts.
 */

export const UNITY_BRUECKE_PORT = 6400;
export const UNITY_GRUSS = /^WELCOME UNITY-MCP \d+ FRAMING=1/;
/** Höchstens ein Refresh je so viele ms (mehrere Schreibvorgänge hintereinander → ein Refresh) */
export const REFRESH_ABSTAND_MS = 3000;

export function rahmen(befehl: { type: string; params: Record<string, unknown> }): Uint8Array {
  const nutz = new TextEncoder().encode(JSON.stringify(befehl));
  const aus = new Uint8Array(8 + nutz.length);
  new DataView(aus.buffer).setBigUint64(0, BigInt(nutz.length));   // Big-Endian
  aus.set(nutz, 8);
  return aus;
}

/** Vollständigen Rahmen aus einem Puffer lesen → [Text, Rest] oder null, wenn noch nicht alles da ist */
export function rahmenLesen(puffer: Uint8Array): [string, Uint8Array] | null {
  if (puffer.length < 8) return null;
  const laenge = Number(new DataView(puffer.buffer, puffer.byteOffset, 8).getBigUint64(0));
  if (puffer.length < 8 + laenge) return null;
  return [new TextDecoder().decode(puffer.subarray(8, 8 + laenge)), puffer.subarray(8 + laenge)];
}

/**
 * Betrifft ein Werkzeugaufruf Dateien unter Assets/ (dann muss Unity neu einlesen)?
 * Write/Edit/MultiEdit: Pfad; Bash: Befehl erwähnt Assets/ und schreibt (mkdir, cp, mv, >, tee, touch, rm …).
 */
export function betrifftAssets(tool: string, input: Record<string, unknown>): boolean {
  if (/^(Write|Edit|MultiEdit)$/.test(tool)) return /(^|[\\/])Assets[\\/]/.test(String(input.file_path ?? ''));
  if (tool === 'Bash') {
    const b = String(input.command ?? '');
    return /(^|[\s"'/=])Assets\//.test(b) && /\b(mkdir|cp|mv|rm|touch|tee|cat\s*>|echo|printf|sed\s+-i|unzip|tar)\b|>/.test(b);
  }
  return false;
}

/** Objektname für „Kamera hinfahren“ nach dem Anlegen/Ändern eines Objekts – sonst null */
export function rahmenZiel(tool: string, input: Record<string, unknown>): string | null {
  if (tool !== 'mcp__unity__manage_gameobject') return null;
  const a = String(input.action ?? '');
  if (a !== 'create' && a !== 'modify' && a !== 'duplicate') return null;
  const n = input.name ?? input.target;
  return typeof n === 'string' && n.trim() ? n.trim() : null;
}

export function refreshFaellig(letzter: number, jetzt: number): boolean {
  return jetzt - letzter >= REFRESH_ABSTAND_MS;
}

/** Menüpfad eines Bau-Skripts: [MenuItem("AIRIS/Bau/…")] – AIRIS ruft genau diesen Eintrag auf */
export function bauMenue(quelltext: string): string | null {
  const m = /\[MenuItem\(\s*"(AIRIS\/Bau\/[^"]+)"/.exec(quelltext);
  return m ? m[1]! : null;
}

/** Fehlermeldungen aus einer read_console-Antwort der Brücke (Form je nach Version: data als Liste oder {items}) */
export function konsolenFehler(antwort: unknown): string[] {
  const a = antwort as { result?: unknown; data?: unknown } | null;
  const daten = (a && typeof a === 'object' ? ((a.result as { data?: unknown })?.data ?? a.data ?? a.result) : null) as unknown;
  const liste = Array.isArray(daten) ? daten : Array.isArray((daten as { items?: unknown[] })?.items) ? (daten as { items: unknown[] }).items : [];
  return liste.map((x) => (typeof x === 'string' ? x : String((x as { message?: string })?.message ?? JSON.stringify(x)))).filter(Boolean).slice(0, 15);
}

/** Vorlage für ein Bau-Skript (Hinweis an den Agenten, wenn der Menüeintrag fehlt) */
export const BAU_VORLAGE = `using UnityEditor; using UnityEngine;
public static class InselBauer {
    [MenuItem("AIRIS/Bau/Insel")]
    public static void Bauen() {
        var wurzel = GameObject.Find("Insel") ?? new GameObject("Insel");   // eigenes Elternobjekt, wiederholbar
        // … Objekte unter wurzel anlegen (vorher alte Kinder entfernen, damit nichts doppelt entsteht)
        UnityEditor.SceneManagement.EditorSceneManager.MarkSceneDirty(wurzel.scene);
        UnityEditor.SceneManagement.EditorSceneManager.SaveOpenScenes();
    }
}`;

/**
 * Abnahme eines Unity-Pakets durch AIRIS selbst (Sekunden statt ≈ 25 min KI-Prüfung, gemessen 24.11.2026):
 * Konsole ohne Fehler UND im Paket wurde wirklich gebaut (Bau- oder Laufzeit-Skript geändert).
 */
export function unityAbnahme(fehler: string[], geaendert: string[]): { abgenommen: boolean; befunde: string[] } {
  const befunde = [
    ...fehler.slice(0, 5).map((f) => `Unity-Konsole: ${f.slice(0, 240)}`),
    ...(geaendert.length ? [] : ['Im Paket wurde kein Skript unter Assets/Editor/Bau oder Assets/Scripts geändert – es wurde nichts gebaut. Bau-Skript schreiben und mit mcp__airis__unity_bauen ausführen.']),
  ];
  return { abgenommen: befunde.length === 0, befunde };
}
