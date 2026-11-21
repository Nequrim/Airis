import { describe, expect, it } from 'vitest';
import {
  adapterName, alsJsonl, aufteilen, ausExportDateiname, BASIS_MODELLE, basisModell, createAdapterBody, createGgufBody, dauerMinuten,
  exportDateiname, fehlerKlartext, gedaechtnisBeispiele, pruefeJsonl, skriptMeldung, trainingMoeglich, trainingsPlan, zuBeispiel,
  type Beispiel,
} from '../../../agent-host/src/feintuningLogik';
import type { Fakt } from '../../../agent-host/src/gedaechtnisLogik';
import type { Lektion } from '../../../agent-host/src/lektionenLogik';

const D = 'sha256:' + 'a'.repeat(64);
const chat = (u: string, a: string) => JSON.stringify({ messages: [{ role: 'user', content: u }, { role: 'assistant', content: a }] });

describe('Feintuning: Datensatz', () => {
  it('nimmt das Chat-Format (BauBot training.jsonl) an', () => {
    const r = pruefeJsonl([chat('Bau ein Haus', 'Ich baue ein Haus.'), chat('Hallo', 'Hi!')].join('\n'));
    expect(r.beispiele).toHaveLength(2);
    expect(r.formate).toEqual({ chat: 2 });
    expect(r.fehlerAnzahl).toBe(0);
    expect(r.token).toBeGreaterThan(0);
  });
  it('wandelt ShareGPT, Alpaca und prompt/completion um', () => {
    expect(zuBeispiel({ conversations: [{ from: 'human', value: 'a' }, { from: 'gpt', value: 'b' }] })).toEqual({ beispiel: { messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }, format: 'sharegpt' });
    expect(zuBeispiel({ instruction: 'Übersetze', input: 'Hund', output: 'dog' })).toEqual({ beispiel: { messages: [{ role: 'user', content: 'Übersetze\n\nHund' }, { role: 'assistant', content: 'dog' }] }, format: 'alpaca' });
    expect(zuBeispiel({ prompt: 'p', completion: 'c' })).toMatchObject({ format: 'paar' });
  });
  it('fasst gleiche Rollen zusammen, lässt Werkzeug-Nachrichten aus und schneidet ein offenes Ende ab', () => {
    const r = zuBeispiel({ messages: [
      { role: 'system', content: 'S' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' },
      { role: 'tool', content: 'x' }, { role: 'assistant', content: [{ type: 'text', text: 'c' }] }, { role: 'user', content: 'offen' },
    ] });
    expect(r).toEqual({ beispiel: { messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'a\n\nb' }, { role: 'assistant', content: 'c' }] }, format: 'chat' });
  });
  it.each([
    [{ messages: [{ role: 'user', content: 'nur Frage' }] }, 'keine Antwort'],
    [{ messages: [{ role: 'assistant', content: 'a' }] }, 'keine Nutzer-Nachricht'],
    [{ messages: [{ role: 'assistant', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }] }, 'beginnt mit einer Antwort'],
    [{ messages: [{ role: 'user', content: 'a' }, { role: 'system', content: 's' }, { role: 'assistant', content: 'c' }] }, 'nur am Anfang'],
    [{ messages: [{ role: 'hacker', content: 'a' }] }, 'unbekannte Rolle'],
    [{ messages: [{ role: 'user', content: 5 }] }, 'kein Text'],
    [{ text: 'roh' }, 'unbekanntes Format'],
    [[1, 2], 'kein JSON-Objekt'],
  ])('lehnt ab: %j', (o, grund) => { const r = zuBeispiel(o); expect('fehler' in r && r.fehler).toContain(grund); });
  it('meldet kaputte Zeilen mit Nummer, überspringt Leerzeilen/Kommentare und entfernt Doppelte', () => {
    const r = pruefeJsonl(['# Kommentar', chat('a', 'b'), '', '{kaputt', chat('A', 'B'), chat('x', 'y')].join('\r\n'));
    expect(r.beispiele).toHaveLength(2);
    expect(r.doppelt).toBe(1);
    expect(r.fehler).toEqual([{ zeile: 4, grund: 'kein gültiges JSON' }]);
  });
  it('führt höchstens 20 Fehler einzeln auf, zählt aber alle', () => {
    const r = pruefeJsonl(Array.from({ length: 30 }, () => 'x').join('\n'));
    expect(r.fehler).toHaveLength(20);
    expect(r.fehlerAnzahl).toBe(30);
  });
  it('macht aus Gedächtnis und Lektionen Chat-Beispiele (mit AIRIS-System)', () => {
    const fakten: Fakt[] = [{ text: 'Der Nutzer heißt Dani.', seit: 1, art: 'person' }, { text: 'Der Nutzer mag Tee.', seit: 2, art: 'vorliebe' }, { text: 'x', seit: 3 }];
    const lektionen: Lektion[] = [
      { id: '1', art: 'oeffnen', schluessel: 'gimp', text: '„gimp“ ließ sich nicht direkt starten.', anzahl: 2, seit: 1, zuletzt: 1 },
      { id: '2', art: 'verstanden', schluessel: 'mach musik an', text: 'Bei „mach musik an“ wolltest du handeln.', anzahl: 1, seit: 1, zuletzt: 1 },
    ];
    const b = gedaechtnisBeispiele(fakten, lektionen);
    expect(b).toHaveLength(5);                                    // 2 Fakten + Übersicht + 2 Lektionen (zu kurzer Fakt fällt weg)
    expect(b.every((x) => x.messages[0].role === 'system' && x.messages.at(-1)!.role === 'assistant')).toBe(true);
    expect(b[0].messages[2].content).toBe('Ich habe mir gemerkt: Der Nutzer heißt Dani.');
    expect(b[2].messages[2].content).toContain('- Der Nutzer mag Tee.');
    expect(b[3].messages[1].content).toBe('Öffne gimp.');
    expect(b.every((x) => 'beispiel' in zuBeispiel(x))).toBe(true);   // gültiges Chat-Format
  });
  it('mischt reproduzierbar, entfernt Doppelte über Quellen hinweg und zweigt ab 40 Beispielen eine Prüfmenge ab', () => {
    const q = (n: number, p: string): Beispiel[] => Array.from({ length: n }, (_, i) => ({ messages: [{ role: 'user', content: `${p}${i}` }, { role: 'assistant', content: 'ok' }] }));
    const a = aufteilen([q(50, 'a'), q(10, 'a')]);
    expect(a.training.length + a.pruefung.length).toBe(50);
    expect(a.pruefung).toHaveLength(3);
    expect(aufteilen([q(50, 'a')])).toEqual(a);
    expect(aufteilen([q(20, 'b')]).pruefung).toHaveLength(0);
    expect(alsJsonl(q(2, 'c')).split('\n')).toHaveLength(3);
  });
});

describe('Feintuning: Trainingsplan', () => {
  it('RTX 4070 Ti (12 GB): 4B als bf16-LoRA', () => {
    const p = trainingsPlan('qwen3.5-4b', 12, { beispiele: 500 });
    expect(p).toMatchObject({ ok: true, art: 'lora', knapp: false, seqLaenge: 1024, epochen: 2, schritte: 125 });
  });
  it('9B nur als QLoRA – mit Qualitätswarnung', () => {
    const p = trainingsPlan('qwen3.5-9b', 12, { beispiele: 500 });
    expect(p).toMatchObject({ ok: true, art: 'qlora', knapp: false, seqLaenge: 2048 });
    expect(p.warnungen.join(' ')).toContain('rät bei Qwen3.5 davon ab');
  });
  it('14B ist auf 12 GB knapp', () => {
    const p = trainingsPlan('qwen3-14b', 12, { beispiele: 500 });
    expect(p).toMatchObject({ ok: true, art: 'qlora', knapp: true, seqLaenge: 1024 });
    expect(p.warnungen.join(' ')).toContain('Knapp');
  });
  it('mit 24 GB auch 9B als bf16-LoRA, mit 8 GB kein 14B', () => {
    expect(trainingsPlan('qwen3.5-9b', 24, { beispiele: 500 }).art).toBe('lora');
    expect(trainingsPlan('qwen3-14b', 8, { beispiele: 500 })).toMatchObject({ ok: false });
    expect(trainingsPlan('qwen3.5-4b', 0, { beispiele: 500 }).grund).toContain('NVIDIA');
  });
  it('braucht mindestens 10 Beispiele und warnt unter 100', () => {
    expect(trainingsPlan('qwen3.5-4b', 12, { beispiele: 5 }).ok).toBe(false);
    const p = trainingsPlan('qwen3.5-4b', 12, { beispiele: 50, token: 50 * 3000 });
    expect(p).toMatchObject({ ok: true, epochen: 3 });
    expect(p.warnungen.join(' ')).toMatch(/100 oder mehr.*gekürzt/);
  });
  it('Epochen lassen sich wählen (1–10) und die Dauer ist plausibel', () => {
    const p = trainingsPlan('qwen3.5-4b', 12, { beispiele: 800, epochen: 30 });
    expect(p.epochen).toBe(10);
    expect(dauerMinuten(trainingsPlan('qwen3.5-4b', 12, { beispiele: 800 }))).toBeGreaterThan(1);
  });
  it('jedes Basismodell hat ein Ollama-Gegenstück und ein HF-Repo', () => {
    for (const b of BASIS_MODELLE) { expect(b.ollama).toMatch(/^qwen3/); expect(b.hf).toMatch(/^unsloth\//); expect(b.hfBasis).toMatch(/^Qwen\//); }
    expect(basisModell('gibtsnicht')).toBeUndefined();
  });
});

describe('Feintuning: Plattform', () => {
  it('Windows mit NVIDIA trainiert', () => { expect(trainingMoeglich({ plattform: 'win32', nvidia: true, vramGB: 12 })).toEqual({ training: true }); });
  it('Linux mit RX 580: klarer Hinweis statt Training', () => {
    const m = trainingMoeglich({ plattform: 'linux', nvidia: false, vramGB: 0 });
    expect(m.training).toBe(false);
    expect(m.grund).toContain('ROCm');
    expect(m.hinweis).toContain('Adapter einbinden');
  });
  it('Mac trainiert nicht', () => { expect(trainingMoeglich({ plattform: 'darwin', nvidia: false, vramGB: 0 }).training).toBe(false); });
});

describe('Feintuning: Namen und Ollama', () => {
  it.each([
    ['Mein Stil!', 'airis-ft-mein-stil'],
    ['Größe ÄÖÜ', 'airis-ft-grosse-aou'],
    ['airis-ft-baubot', 'airis-ft-baubot'],
    ['../../etc', 'airis-ft-etc'],
    ['', 'airis-ft-modell'],
    ['x'.repeat(80), 'airis-ft-' + 'x'.repeat(40)],
  ])('adapterName(%j) = %s', (e, n) => { expect(adapterName(e)).toBe(n); });
  it('Export-Dateiname trägt Name und Basis und lässt sich zurücklesen', () => {
    const d = exportDateiname('BauBot', 'qwen3.5-9b');
    expect(d).toBe('airis-ft-baubot.qwen3.5-9b.gguf');
    expect(ausExportDateiname(`C:\\Users\\x\\AIRIS\\Feintuning\\${d}`)).toEqual({ name: 'airis-ft-baubot', basis: 'qwen3.5-9b' });
    expect(ausExportDateiname('/home/x/irgendwas.gguf')).toEqual({ name: 'airis-ft-irgendwas' });
  });
  it('create-Body mit Adapter', () => {
    expect(createAdapterBody('BauBot', basisModell('qwen3.5-4b')!, D, ' Du baust. ')).toEqual({ model: 'airis-ft-baubot', from: 'qwen3.5:4b', adapters: { 'adapter.gguf': D }, system: 'Du baust.', stream: false });
    expect(() => createAdapterBody('x', basisModell('qwen3.5-4b')!, 'sha256:../../x')).toThrow('Prüfsumme');
  });
  it('create-Body für ein eingebackenes Modell übernimmt Vorlage und Parameter', () => {
    const b = createGgufBody('x', D, { template: '{{ .Prompt }}', parameters: 'temperature 0.6\nstop "<|im_end|>"\nstop "<|endoftext|>"\ntop_k 20', renderer: 'qwen3.5', parser: 'qwen3.5' });
    expect(b).toEqual({ model: 'airis-ft-x', files: { 'model.gguf': D }, stream: false, template: '{{ .Prompt }}', parameters: { temperature: 0.6, stop: ['<|im_end|>', '<|endoftext|>'], top_k: 20 }, renderer: 'qwen3.5', parser: 'qwen3.5' });
  });
  it('liest Fortschrittszeilen des Skripts', () => {
    expect(skriptMeldung('AIRIS {"schritt":3,"schritte":10,"verlust":1.2}')).toEqual({ schritt: 3, schritte: 10, verlust: 1.2 });
    expect(skriptMeldung('Unsloth: Fast Qwen patching')).toBeNull();
    expect(skriptMeldung('AIRIS {kaputt')).toBeNull();
  });
  it('übersetzt typische Fehler', () => {
    expect(fehlerKlartext('torch.OutOfMemoryError: CUDA out of memory')).toContain('Grafikspeicher');
    expect(fehlerKlartext('loras are not yet implemented')).toContain('einbacken');
    expect(fehlerKlartext('anderes')).toBe('anderes');
  });
});
