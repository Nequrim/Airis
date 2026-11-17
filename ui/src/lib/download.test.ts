// @vitest-environment node
// Download: hängende Verbindung wird erkannt und per Range fortgesetzt; abgebrochene Teile werden weitergeladen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const DATEN = Buffer.alloc(200_000, 7);
let server: Server; let url = '';
let anfragen = 0;

beforeAll(async () => {
  process.env.AIRIS_STILLSTAND_MS = '400';
  process.env.AIRIS_HOME = mkdtempSync(join(tmpdir(), 'airis-test-home-'));
  server = createServer((req, res) => {
    anfragen++;
    const range = /bytes=(\d+)-/.exec(req.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    const rest = DATEN.subarray(start);
    res.writeHead(range ? 206 : 200, { 'content-length': rest.length });
    if (anfragen === 1) { res.write(rest.subarray(0, 50_000)); return; }   // 1. Verbindung hängt nach 50 kB
    res.end(rest);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const a = server.address(); url = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}/datei`;
});
afterAll(() => { server.closeAllConnections(); server.close(); });

describe('ladeDatei', () => {
  it('hängt die Verbindung, wird nach dem Stillstand fortgesetzt (Range) und die Datei ist vollständig', async () => {
    const { ladeDatei } = await import('../../../agent-host/src/bildki');
    const dir = mkdtempSync(join(tmpdir(), 'airis-dl-'));
    const ziel = join(dir, 'x.bin');
    await ladeDatei(url, ziel, () => {});
    expect(readFileSync(ziel).equals(DATEN)).toBe(true);
    expect(anfragen).toBe(2);
    rmSync(dir, { recursive: true, force: true });
  }, 20_000);
});
