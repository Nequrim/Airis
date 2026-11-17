import { describe, expect, it } from 'vitest';
import { KATALOG, BILD_KATALOG, erlaubtIn, waehle, fehlendFuer, downloadGb, SPRACHMODELLE, setzeVram, CODE_KLEIN, KATALOG_KLEIN } from '../../../agent-host/src/katalog';
import { planeInstanzen, parallelePlaetze, waehleInstanz, sichtbareKarten, modellVorschlag, summeGb, type Hardware } from '../../../agent-host/src/hardwareLogik';
import { schnittArgumente, atempoKette, filterPfad } from '../../../agent-host/src/videoRezepte';
import { saetze, sprechbar, spracheVon } from '../../../agent-host/src/vorlesenLogik';
import { gueltigerModus } from '../shell/app';

describe('Katalog: ein Modell pro Fenster und Aufwand', () => {
  // Große Grafikkarten (≥ 20 GB): die großen Modelle; der kleine Katalog wird in v012 geprüft
  setzeVram(24);
  it('jede Stufe hat genau ein Modell, Code nur Code-Modelle', () => {
    for (const f of ['chat', 'code'] as const) for (const a of ['niedrig', 'mittel', 'hoch', 'max'] as const) expect(KATALOG[f][a].modell.variante).toBeTruthy();
    for (const st of Object.values(KATALOG.code)) expect(st.modell.code).toBe(true);
    for (const st of Object.values(KATALOG.code)) expect(erlaubtIn('code', st.modell.quelle)).toBe(true);
  });
  it('Max ist das stärkste Modell, Unteragenten erst ab Mittel', () => {
    expect(KATALOG.chat.max.modell).toBe(SPRACHMODELLE.chatGross);
    expect(KATALOG.code.max.modell).toBe(SPRACHMODELLE.codeGross);
    expect(KATALOG.chat.niedrig.unteragenten).toBe(0);
    expect(KATALOG.code.max.unteragenten).toBeGreaterThan(0);
  });
  it('Code-Fenster lehnt Nicht-Code-Modelle ab, Chat erlaubt alles außer Einbettungen', () => {
    expect(erlaubtIn('code', 'qwen3.5:9b')).toBe(false);
    expect(erlaubtIn('code', 'qwen3-coder:30b')).toBe(true);
    expect(erlaubtIn('chat', 'qwen3-coder:30b')).toBe(true);
    expect(erlaubtIn('chat', 'embeddinggemma:latest')).toBe(false);
  });
  it('fehlendes Stufen-Modell wird gemeldet (Auto-Download), Ersatz wird genommen', () => {
    const r = waehle('code', 'max', 'auto', ['lc-qwen3-coder-30b:latest']);
    expect(r.modell).toBe('lc-qwen3-coder-30b');
    expect(r.fehlt?.quelle).toBe('qwen3.6:35b-a3b-coding');
  });
  it('geteilte Gewichte werden nicht doppelt geladen', () => {
    expect(downloadGb(SPRACHMODELLE.chatGross, ['qwen3.6:35b-a3b-coding'])).toBe(0);
    expect(fehlendFuer('chat', ['qwen3.5:9b']).map((m) => m.quelle)).toEqual(['qwen3.6:35b-a3b']);
  });
  it('Bilder: Max = Spitzenmodell + Hochskalieren', () => {
    expect(BILD_KATALOG.max.hochskalieren).toBe(true);
    expect(BILD_KATALOG.niedrig.bild).toBe('zimage');
  });
});

describe('Mehrere GPUs', () => {
  it('„Zusammen“: ein Ollama über alle Karten, keine Helfer', () => {
    const p = planeInstanzen({ karten: [0, 1, 2, 3], modus: 'zusammen' });
    expect(p.hauptKarten).toEqual([0, 1, 2, 3]);
    expect(p.helfer).toHaveLength(0);
    expect(parallelePlaetze(p)).toBe(1);   // 0.12: kein NUM_PARALLEL – sonst passt der KV-Cache nicht mehr in die Karten (0,4 tok/s)
  });
  it('„Verteilen“: Haupt auf Karte 0, Helfer je Karte, Bild-KI auf der letzten', () => {
    const p = planeInstanzen({ karten: [3, 0, 2, 1], modus: 'verteilen' });
    expect(p.hauptKarten).toEqual([0]);
    expect(p.helfer.map((h) => h.karte)).toEqual([1, 2, 3]);
    expect(new Set(p.helfer.map((h) => h.port)).size).toBe(3);
    expect(p.bildKarte).toBe(3);
    expect(parallelePlaetze(p)).toBe(4);
  });
  it('nur gewählte Karten, eine Karte = kein Verteilen', () => {
    expect(planeInstanzen({ karten: [2], modus: 'verteilen' })).toEqual({ hauptKarten: [2], helfer: [], bildKarte: undefined });
  });
  it('freieste Instanz, Unteragenten meiden das Haupt-Ollama', () => {
    expect(waehleInstanz([0, 0, 0], true)).toBe(1);
    expect(waehleInstanz([0, 2, 1], true)).toBe(2);
    expect(waehleInstanz([0], true)).toBe(0);
  });
  it('sichtbare Karten für Vulkan/CUDA/ROCm', () => {
    expect(sichtbareKarten([1, 2]).GGML_VK_VISIBLE_DEVICES).toBe('1,2');
    expect(sichtbareKarten([1]).CUDA_VISIBLE_DEVICES).toBe('1');
  });
  it('Vorschlag: 4× RX 580 zusammen → alle Modelle; kleiner PC → nur 9B', () => {
    const rx: Hardware = { gpus: [0, 1, 2, 3].map((i) => ({ index: i, name: 'Radeon RX 580', vramMiB: 8192, hersteller: 'amd' as const })), ramGB: 16, kerne: 8, freiGB: 200, system: 'Linux' };
    expect(modellVorschlag(rx, { karten: [0, 1, 2, 3], modus: 'zusammen' }).modelle).toHaveLength(4);
    const klein: Hardware = { gpus: [{ index: 0, name: 'GTX 1650', vramMiB: 4096, hersteller: 'nvidia' }], ramGB: 8, kerne: 4, freiGB: 50, system: 'Windows' };
    expect(modellVorschlag(klein, { karten: [0], modus: 'zusammen' }).modelle).toEqual([SPRACHMODELLE.chatSchnell]);
    expect(summeGb([SPRACHMODELLE.chatGross, SPRACHMODELLE.codeGross])).toBe(22.6);
  });
});

describe('Videoschnitt-Rezepte', () => {
  it('kürzen mit Start/Ende', () => {
    const a = schnittArgumente({ aktion: 'kuerzen', dateien: ['/v/a.mp4'], ziel: '/o/b.mp4', start: 2, ende: 12 });
    expect(a).toContain('-ss'); expect(a[a.indexOf('-t') + 1]).toBe('10'); expect(a.at(-1)).toBe('/o/b.mp4');
  });
  it('Tempo über 2× als atempo-Kette', () => {
    expect(atempoKette(4)).toBe('atempo=2,atempo=2');
    expect(atempoKette(0.25)).toBe('atempo=0.5,atempo=0.5');
  });
  it('Untertitel-Pfad unter Windows maskiert', () => {
    expect(filterPfad('C:\\x\\y.srt')).toBe('C\\:/x/y.srt');
  });
  it('Zusammenfügen braucht zwei Videos, Musik braucht eine zweite Datei', () => {
    expect(() => schnittArgumente({ aktion: 'zusammenfuegen', dateien: ['/a.mp4'], ziel: '/b.mp4' })).toThrow();
    expect(() => schnittArgumente({ aktion: 'musik_unterlegen', dateien: ['/a.mp4'], ziel: '/b.mp4' })).toThrow();
    expect(schnittArgumente({ aktion: 'zusammenfuegen', dateien: ['/a.mp4', '/b.mp4'], ziel: '/c.mp4' }).join(' ')).toContain('concat=n=2');
  });
});

describe('Vorlesen', () => {
  it('Code, Links und Markdown werden nicht vorgelesen', () => {
    const t = sprechbar('## Titel\nSiehe [Doku](https://x.de) und `npm i`.\n```js\nconsole.log(1)\n```');
    expect(t).not.toContain('console'); expect(t).not.toContain('https'); expect(t).toContain('Doku'); expect(t).not.toContain('#');
  });
  it('kurzer erster Satz, Japanisch erkannt', () => {
    const s = saetze('Hallo! Das ist ein Test. ' + 'Langer Satz mit vielen Wörtern. '.repeat(20));
    expect(s[0].length).toBeLessThanOrEqual(120);
    expect(s.every((x) => x.length <= 220)).toBe(true);
    expect(spracheVon('こんにちは、元気ですか')).toBe('ja');
    expect(spracheVon('Das ist nicht so schwer, und ich mache das.')).toBe('de');
  });
});

describe('Gespeicherter Modus', () => {
  it('alter Schnitt-/Anime-Modus fällt auf Chat zurück', () => {
    expect(gueltigerModus('schnitt')).toBe('chat');
    expect(gueltigerModus('anime')).toBe('chat');
    expect(gueltigerModus('code')).toBe('code');
  });
});
