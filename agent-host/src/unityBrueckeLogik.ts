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

export function rahmen(befehl: { type: string; params: Record<string, unknown> }): Buffer {
  const nutz = Buffer.from(JSON.stringify(befehl), 'utf8');
  const kopf = Buffer.alloc(8);
  kopf.writeBigUInt64BE(BigInt(nutz.length));
  return Buffer.concat([kopf, nutz]);
}

/** Vollständigen Rahmen aus einem Puffer lesen → [Text, Rest] oder null, wenn noch nicht alles da ist */
export function rahmenLesen(puffer: Buffer): [string, Buffer] | null {
  if (puffer.length < 8) return null;
  const laenge = Number(puffer.readBigUInt64BE(0));
  if (puffer.length < 8 + laenge) return null;
  return [puffer.subarray(8, 8 + laenge).toString('utf8'), puffer.subarray(8 + laenge)];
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
