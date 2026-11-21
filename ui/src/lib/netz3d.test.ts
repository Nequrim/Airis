// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  MAX_AUFTRAEGE_GERAET, MAX_BILD_BYTES, NETZ3D_PORT, NETZ3D_STANDARD, PIN_VERSUCHE, adresseLesen, auftragAnnehmen, auftragIdGueltig, auftragOeffentlich,
  aufraeumen, basisUrl, bildArt, bindeAdressen, fernAnteil, geraeteName, gleich, groesseErlaubt, istGlb, istNetzAdresse, netz3dNormal, optionenLesen,
  ortWaehlen, pinAus, pinPruefen, rateErlaubt, rueckfall, tokenGueltig, tokenPruefen, type Netz3dAuftrag, type Netz3dGeraet, type LokalInfo, type FernInfo,
} from '../../../agent-host/src/netz3dLogik';
import { FERN_STANDARD } from '../../../agent-host/src/fernLogik';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const T1 = 'a'.repeat(64), T2 = '0123456789abcdef'.repeat(4);
const geraete: Netz3dGeraet[] = [
  { id: 'g1', name: 'Pop-PC', tokenHash: sha(T1), erstellt: 1 },
  { id: 'g2', name: 'Laptop', tokenHash: sha(T2), erstellt: 2 },
];

describe('3D-Rechner – Einstellung', () => {
  it('ist aus, eigener Port neben dem Fernzugriff', () => {
    expect(NETZ3D_STANDARD.anbieten).toBe(false);
    expect(NETZ3D_PORT).not.toBe(FERN_STANDARD.port);
  });
  it('begrenzt Werte und säubert den Namen', () => {
    const e = netz3dNormal(NETZ3D_STANDARD, { port: 80, name: 'Win<script>-PC', modus: 'quatsch' as never, anbieten: 'ja' as never });
    expect(e).toMatchObject({ port: 1024, name: 'Winscript-PC', modus: 'auto', anbieten: false });
    expect(geraeteName('../../etc/passwd')).toBe('....etcpasswd');
    expect(geraeteName(42)).toBe('Gerät');
  });
});

describe('3D-Rechner – Token', () => {
  it('erkennt nur gültige Tokens gekoppelter Geräte', () => {
    expect(tokenPruefen(T1, geraete, sha)?.id).toBe('g1');
    expect(tokenPruefen([T2], geraete, sha)?.id).toBe('g2');
    expect(tokenPruefen('b'.repeat(64), geraete, sha)).toBeNull();
  });
  it('lehnt falsche Formate ab, ohne zu hashen', () => {
    let gerufen = 0;
    const h = (s: string) => { gerufen++; return sha(s); };
    for (const t of [undefined, '', 'A'.repeat(64), 'a'.repeat(63), `${T1} `, sha(T1).toUpperCase(), 123, null]) expect(tokenPruefen(t, geraete, h)).toBeNull();
    expect(gerufen).toBe(0);
  });
  it('ein gespeicherter Hash taugt nicht als Token', () => {
    expect(tokenPruefen(sha(T1), geraete, sha)).toBeNull();
  });
  it('nach dem Entkoppeln ist der Token wertlos', () => {
    expect(tokenPruefen(T1, geraete.filter((g) => g.id !== 'g1'), sha)).toBeNull();
  });
  it('Formatprüfung und Vergleich', () => {
    expect(tokenGueltig(T2)).toBe(true);
    expect(tokenGueltig('xyz')).toBe(false);
    expect(gleich('abc', 'abc')).toBe(true);
    expect(gleich('abc', 'abd')).toBe(false);
    expect(gleich('abc', 'abcd')).toBe(false);
  });
});

describe('3D-Rechner – PIN', () => {
  it('erzeugt immer sechs Ziffern', () => {
    expect(pinAus(new Uint8Array([0, 0, 0, 7]))).toBe('000007');
    expect(pinAus(new Uint8Array([255, 255, 255, 255]))).toMatch(/^\d{6}$/);
  });
  it('richtige PIN koppelt genau einmal', () => {
    const r = pinPruefen({ pin: '123456', bis: 1000, versuche: 0 }, '123 456', 500);
    expect(r).toMatchObject({ ok: true, pin: null });
  });
  it('abgelaufen oder nicht offen', () => {
    expect(pinPruefen({ pin: '123456', bis: 1000, versuche: 0 }, '123456', 1001).ok).toBe(false);
    expect(pinPruefen(null, '123456', 0).ok).toBe(false);
  });
  it('sperrt nach zu vielen Fehlversuchen', () => {
    let p = { pin: '123456', bis: 1e9, versuche: 0 } as ReturnType<typeof pinPruefen>['pin'];
    for (let i = 1; i < PIN_VERSUCHE; i++) { const r = pinPruefen(p, '000000', 0); expect(r.ok).toBe(false); p = r.pin; expect(p?.versuche).toBe(i); }
    const letzt = pinPruefen(p, '000000', 0);
    expect(letzt.pin).toBeNull();
    expect(pinPruefen(letzt.pin, '123456', 0).ok).toBe(false); // auch die richtige PIN hilft dann nicht mehr
  });
});

describe('3D-Rechner – Grenzen', () => {
  it('Größe: zu groß, leer, Unsinn', () => {
    expect(groesseErlaubt(String(MAX_BILD_BYTES)).ok).toBe(true);
    expect(groesseErlaubt(String(MAX_BILD_BYTES + 1))).toMatchObject({ ok: false, code: 413 });
    expect(groesseErlaubt('0')).toMatchObject({ ok: false, code: 400 });
    expect(groesseErlaubt('abc')).toMatchObject({ ok: false, code: 400 });
    expect(groesseErlaubt(undefined).ok).toBe(true); // wird beim Lesen hart begrenzt
  });
  it('Bildart nur an den Bytes', () => {
    expect(bildArt(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(bildArt(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(bildArt(new TextEncoder().encode('#!/bin/sh\nrm -rf /'))).toBeNull();
    expect(bildArt(new TextEncoder().encode('GIF89a'))).toBeNull();
  });
  it('GLB-Kopf', () => {
    expect(istGlb(new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
    expect(istGlb(new TextEncoder().encode('<html>nope</html>'))).toBe(false);
  });
  it('Rate: gleitendes Fenster', () => {
    let v: number[] = [];
    for (let i = 0; i < 3; i++) { const r = rateErlaubt(v, 1000 + i, 3, 60_000); expect(r.ok).toBe(true); v = r.verlauf; }
    expect(rateErlaubt(v, 1010, 3, 60_000).ok).toBe(false);
    expect(rateErlaubt(v, 61_001, 3, 60_000).ok).toBe(true);
  });
  it('Warteschlange je Gerät und insgesamt', () => {
    const a = (geraet: string, status: Netz3dAuftrag['status']): Netz3dAuftrag => ({ id: 'x', geraet, stufe: 'normal', status, anteil: 0, text: '', erstellt: 0 });
    const liste = Array.from({ length: MAX_AUFTRAEGE_GERAET }, () => a('g1', 'wartet'));
    expect(auftragAnnehmen(liste, 'g1').ok).toBe(false);
    expect(auftragAnnehmen([...liste, a('g1', 'fertig')], 'g2').ok).toBe(true);
    expect(auftragAnnehmen(Array.from({ length: 6 }, (_, i) => a(`g${i}`, 'laeuft')), 'neu').ok).toBe(false);
  });
  it('Auftrags-Id und Optionen', () => {
    expect(auftragIdGueltig('0123456789abcdef01234567')).toBe(true);
    expect(auftragIdGueltig('../../geheim')).toBe(false);
    expect(optionenLesen(new URLSearchParams('stufe=fein&pfad=/etc')).stufe).toBe('fein');
    expect(optionenLesen(new URLSearchParams('stufe=;rm')).stufe).toBe('normal');
  });
  it('nach außen keine Pfade', () => {
    const o = auftragOeffentlich({ id: 'x', geraet: 'g1', stufe: 'fein', status: 'fertig', anteil: 1, text: 'Fertig.', erstellt: 0, datei: 'C:\\Users\\x\\AIRIS\\3D\\a.glb', bild: '/tmp/a.png' });
    expect(JSON.stringify(o)).not.toMatch(/AIRIS|tmp|geraet/);
  });
  it('räumt alte Ergebnisse weg', () => {
    const r = aufraeumen([
      { id: 'a', geraet: 'g', stufe: 'normal', status: 'fertig', anteil: 1, text: '', erstellt: 0, fertig: 0 },
      { id: 'b', geraet: 'g', stufe: 'normal', status: 'laeuft', anteil: 0, text: '', erstellt: 0 },
    ], 2 * 60 * 60_000);
    expect(r.weg.map((x) => x.id)).toEqual(['a']);
    expect(r.bleiben.map((x) => x.id)).toEqual(['b']);
  });
});

describe('3D-Rechner – Adressen', () => {
  it('nur Heimnetz/Tailscale', () => {
    for (const ip of ['192.168.1.20', '10.0.0.5', '172.20.1.1', '100.101.102.103', '::ffff:192.168.0.2', 'fd7a:115c:a1e0::1', 'fe80::1%eth0']) expect(istNetzAdresse(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2001:db8::1', '1.1.1.1']) expect(istNetzAdresse(ip)).toBe(false);
    expect(istNetzAdresse('127.0.0.1')).toBe(true);
    expect(istNetzAdresse('127.0.0.1', false)).toBe(false);
  });
  it('bindet nie an alle oder öffentliche Adressen', () => {
    const r = bindeAdressen({
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      eth0: [{ address: '192.168.1.20', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
      wan: [{ address: '84.12.3.4', family: 'IPv4', internal: false }],
      tailscale0: [{ address: '100.88.1.2', family: 4, internal: false }],
    });
    expect(r).toEqual(['192.168.1.20', '100.88.1.2']);
  });
  it('liest Adresse und Port, lehnt Pfade und öffentliche IPs ab', () => {
    expect(adresseLesen('192.168.1.20')).toEqual({ adresse: '192.168.1.20', port: NETZ3D_PORT });
    expect(adresseLesen('http://Win-PC.tail1234.ts.net:47999/')).toEqual({ adresse: 'win-pc.tail1234.ts.net', port: 47999 });
    expect(adresseLesen('192.168.1.20/../x')).toHaveProperty('fehler');
    expect(adresseLesen('8.8.8.8')).toHaveProperty('fehler');
    expect(adresseLesen('192.168.1.20:80')).toHaveProperty('fehler');
    expect(basisUrl({ adresse: '192.168.1.20', port: 47321 })).toBe('http://192.168.1.20:47321/netz3d/v1');
  });
});

describe('3D-Rechner – wo rechnen?', () => {
  const popPC: LokalInfo = { bereit: true, motor: 'cpp' };
  const nichts: LokalInfo = { bereit: false, motor: 'keiner' };
  const win: FernInfo = { erreichbar: true, bereit: true, warteschlange: 0, name: 'Windows-PC', motor: 'python' };
  const aus: FernInfo = { ...win, erreichbar: false };

  it('Fein → Windows-PC, wenn erreichbar', () => {
    expect(ortWaehlen({ stufe: 'fein', modus: 'auto', lokal: popPC, fern: win })).toMatchObject({ ziel: 'fern' });
  });
  it('Windows-PC aus → lokal', () => {
    const e = ortWaehlen({ stufe: 'fein', modus: 'auto', lokal: popPC, fern: aus });
    expect(e.ziel).toBe('lokal');
    expect(e.grund).toMatch(/nicht erreichbar/);
  });
  it('kein Gerät gekoppelt → lokal', () => {
    expect(ortWaehlen({ stufe: 'normal', modus: 'auto', lokal: popPC, fern: null }).ziel).toBe('lokal');
  });
  it('lokal nicht eingerichtet → fern, sonst keins', () => {
    expect(ortWaehlen({ stufe: 'schnell', modus: 'auto', lokal: nichts, fern: win }).ziel).toBe('fern');
    expect(ortWaehlen({ stufe: 'schnell', modus: 'auto', lokal: nichts, fern: aus }).ziel).toBe('keins');
  });
  it('trellis.cpp hier, CUDA drüben → Normal geht nach drüben, Schnell bleibt hier', () => {
    expect(ortWaehlen({ stufe: 'normal', modus: 'auto', lokal: popPC, fern: win }).ziel).toBe('fern');
    expect(ortWaehlen({ stufe: 'schnell', modus: 'auto', lokal: popPC, fern: win }).ziel).toBe('lokal');
  });
  it('drüben voll → hier', () => {
    expect(ortWaehlen({ stufe: 'fein', modus: 'auto', lokal: popPC, fern: { ...win, warteschlange: MAX_AUFTRAEGE_GERAET } }).ziel).toBe('lokal');
  });
  it('hier läuft schon etwas → drüben', () => {
    expect(ortWaehlen({ stufe: 'schnell', modus: 'auto', lokal: { ...popPC, laeuft: true }, fern: win }).ziel).toBe('fern');
  });
  it('Modus erzwingt, fern fällt zurück', () => {
    expect(ortWaehlen({ stufe: 'fein', modus: 'lokal', lokal: popPC, fern: win }).ziel).toBe('lokal');
    expect(ortWaehlen({ stufe: 'schnell', modus: 'fern', lokal: popPC, fern: win }).ziel).toBe('fern');
    expect(ortWaehlen({ stufe: 'schnell', modus: 'fern', lokal: popPC, fern: aus }).ziel).toBe('lokal');
  });
  it('Rückfall nach Fehler drüben', () => {
    const e = ortWaehlen({ stufe: 'fein', modus: 'auto', lokal: popPC, fern: win });
    expect(rueckfall(e, popPC, 'Zeitüberschreitung')).toMatchObject({ ziel: 'lokal' });
    expect(rueckfall(e, nichts, 'weg').ziel).toBe('keins');
    expect(rueckfall({ ziel: 'lokal', grund: '' }, popPC, 'x').ziel).toBe('lokal');
  });
  it('Fortschritt wächst über die Phasen', () => {
    expect(fernAnteil('hoch', 1)).toBeCloseTo(0.05);
    expect(fernAnteil('rechnen', 0.5)).toBeCloseTo(0.5);
    expect(fernAnteil('runter', 1)).toBe(1);
  });
});
