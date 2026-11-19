import { describe, expect, it } from 'vitest';
import { FERN_PAKETE, FERN_STANDARD, FIREWALL_REGEL, brauchtNeustart, firewallBefehl, wingetArgs, empfohleneBitrate, fernArgs, fernEinstellBefehl, fernNormal, fernVerarbeite, tailscaleAus } from '../../../agent-host/src/fernLogik';
import type { FernStand } from '../../../agent-host/src/protocol';

const leer: FernStand = { einstellung: FERN_STANDARD, laeuft: false, status: 'Aus', programm: true, adressen: [], geraete: [], monitore: [], verbunden: null, pin: null, tailscale: { installiert: false } };

describe('Fernzugriff – Einstellungen', () => {
  it('ist standardmäßig aus und fragt bei jeder Verbindung nach', () => {
    expect(FERN_STANDARD.an).toBe(false);
    expect(FERN_STANDARD.nachfragen).toBe(true);
  });
  it('begrenzt unsinnige Werte', () => {
    const e = fernNormal(FERN_STANDARD, { fps: 1000, bitrate: 5, monitor: -3, hoehe: 99999, port: 80 });
    expect(e).toMatchObject({ fps: 240, bitrate: 1000, monitor: 0, hoehe: 2160, port: 1024 });
    expect(fernNormal(FERN_STANDARD, { fps: Number.NaN }).fps).toBe(60);
    expect(fernNormal(FERN_STANDARD, { hoehe: null }).hoehe).toBeNull();
  });
  it('nur ein Portwechsel braucht einen Neustart', () => {
    expect(brauchtNeustart(FERN_STANDARD, { ...FERN_STANDARD, fps: 144 })).toBe(false);
    expect(brauchtNeustart(FERN_STANDARD, { ...FERN_STANDARD, port: 50000 })).toBe(true);
  });
  it('empfohlene Bitrate wächst mit Auflösung und Bildrate', () => {
    expect(empfohleneBitrate(1080, 60)).toBe(20_000);
    expect(empfohleneBitrate(1440, 60)).toBeGreaterThan(30_000);
    expect(empfohleneBitrate(1080, 144)).toBeGreaterThan(empfohleneBitrate(1080, 60));
  });
});

describe('Fernzugriff – Aufruf von airis-stream', () => {
  it('übergibt Bild, Eingaben, Nachfragen und optional das Tailscale-Zertifikat', () => {
    const a = fernArgs({ ...FERN_STANDARD, an: true, fps: 144, eingaben: false }, { daten: 'D', ffmpeg: 'F' });
    expect(a).toEqual(['--daten', 'D', '--ffmpeg', 'F', '--port', '47320', '--bild', '{"fps":144,"bitrate":20000,"monitor":0,"hoehe":null}', '--eingaben', '0', '--ton', '1', '--nachfragen', '1', '--codec', 'auto', '--adaptiv', '1', '--mikrofon', '0']);
    const b = fernArgs(FERN_STANDARD, { daten: 'D', ffmpeg: 'F', cert: 'c', key: 'k', nameUrl: 'https://pc.tail1.ts.net:47320/' });
    expect(b.slice(-6)).toEqual(['--cert', 'c', '--key', 'k', '--name-url', 'https://pc.tail1.ts.net:47320/']);
  });
  it('Live-Befehl für neue Bild-Einstellungen', () => {
    expect(fernEinstellBefehl({ ...FERN_STANDARD, hoehe: 1080 })).toEqual({ c: 'einstellungen', bild: { fps: 60, bitrate: 20000, monitor: 0, hoehe: 1080 }, eingaben: true, ton: true, nachfragen: true, codec: 'auto', adaptiv: true, mikrofon: false });
  });
});

describe('Fernzugriff – Meldungen des Hosts', () => {
  it('bereit → läuft, Adressen und Encoder', () => {
    const s = fernVerarbeite(leer, { e: 'bereit', adressen: [{ url: 'https://192.168.1.2:47320/', tailscale: false, zertifikat: false, qr: '<svg/>' }], encoderName: 'NVIDIA NVENC', hardware: true, geraete: [], monitore: [], kopplungOffen: false });
    expect(s.laeuft).toBe(true);
    expect(s.encoderName).toBe('NVIDIA NVENC');
    expect(s.adressen[0].url).toContain('47320');
  });
  it('PIN mit Ablaufzeit, verschwindet nach dem Koppeln', () => {
    const s = fernVerarbeite(leer, { e: 'pin', pin: '123456', sekunden: 300 }, 1000);
    expect(s.pin).toEqual({ pin: '123456', bis: 301_000 });
    expect(fernVerarbeite(s, { e: 'gekoppelt', geraet: 'Handy' }).pin).toBeNull();
    expect(fernVerarbeite(s, { e: 'pin', pin: null }).pin).toBeNull();
  });
  it('verbunden / getrennt', () => {
    const v = fernVerarbeite(leer, { e: 'verbunden', geraet: 'Laptop' });
    expect(v.verbunden).toBe('Laptop');
    const g = fernVerarbeite(v, { e: 'getrennt', grund: 'Verbindung abgebrochen' });
    expect(g.verbunden).toBeNull();
    expect(g.status).toContain('Verbindung abgebrochen');
  });
  it('unbekannte Meldungen ändern nichts', () => {
    expect(fernVerarbeite(leer, { e: 'quatsch' })).toBe(leer);
  });
});

describe('Tailscale', () => {
  it('liest IPv4-Adresse und MagicDNS-Namen', () => {
    expect(tailscaleAus({ Self: { TailscaleIPs: ['fd7a:115c:a1e0::1', '100.101.1.2'], DNSName: 'mein-pc.tail1234.ts.net.' } })).toEqual({ ip: '100.101.1.2', name: 'mein-pc.tail1234.ts.net' });
    expect(tailscaleAus({})).toEqual({});
    expect(tailscaleAus(null)).toEqual({});
  });
});

describe('Fernzugriff – Codec, adaptive Bitrate, Mikrofon, Zusätze', () => {
  it('Standard: Codec automatisch, Bitrate passt sich an, Mikrofon aus', () => {
    expect([FERN_STANDARD.codec, FERN_STANDARD.adaptiv, FERN_STANDARD.mikrofon]).toEqual(['auto', true, false]);
    // alte Einstellungsdateien ohne die neuen Felder bekommen die Standardwerte
    const alt = { ...FERN_STANDARD } as Record<string, unknown>; delete alt.codec; delete alt.adaptiv; delete alt.mikrofon;
    const n = fernNormal(FERN_STANDARD, alt as never);
    expect([n.codec, n.adaptiv, n.mikrofon]).toEqual(['auto', true, false]);
    expect(fernNormal(FERN_STANDARD, { codec: 'quatsch' as never }).codec).toBe('auto');
    expect(fernNormal(FERN_STANDARD, { codec: 'av1', mikrofon: true, adaptiv: false })).toMatchObject({ codec: 'av1', mikrofon: true, adaptiv: false });
  });
  it('gibt die neuen Einstellungen an airis-stream weiter (Start und live)', () => {
    const e = fernNormal(FERN_STANDARD, { codec: 'h265', adaptiv: false, mikrofon: true });
    const a = fernArgs(e, { daten: 'd', ffmpeg: 'f' }).join(' ');
    expect(a).toContain('--codec h265 --adaptiv 0 --mikrofon 1');
    expect(fernEinstellBefehl(e)).toMatchObject({ codec: 'h265', adaptiv: false, mikrofon: true });
  });
  it('übernimmt die Codec-Liste aus dem Stand von airis-stream', () => {
    expect(fernVerarbeite(leer, { e: 'stand', codecs: ['h264', 'h265', 'av1'] }).codecs).toEqual(['h264', 'h265', 'av1']);
  });
  it('Zusätze: winget-Pakete und Firewall-Regel nur fürs Programm im privaten Netz', () => {
    expect(FERN_PAKETE).toEqual({ controller: 'ViGEm.ViGEmBus', tailscale: 'Tailscale.Tailscale' });
    expect(wingetArgs('X.Y')).toEqual(['install', '--exact', '--id', 'X.Y', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity']);
    const b = firewallBefehl('C:\\Program Files\\AIRIS\\airis-stream.exe');
    expect(b).toContain('-Verb RunAs');
    expect(b).toContain(`name="${FIREWALL_REGEL}"`);
    expect(b).toContain('profile=private');
    expect(b).toContain('program="C:\\Program Files\\AIRIS\\airis-stream.exe"');
    // Pfad mit Anführungszeichen oder $ würde den PowerShell-Befehl aufbrechen → abgelehnt
    expect(() => firewallBefehl("C:\\x'; calc; '")).toThrow();
    expect(() => firewallBefehl('C:\\$(calc)\\a.exe')).toThrow();
  });
});
