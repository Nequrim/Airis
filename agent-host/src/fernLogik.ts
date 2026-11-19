// Fernzugriff – reine Logik (getestet in ui/src/lib/fern.test.ts).
// Der eigentliche Host ist das Rust-Programm stream/ (airis-stream); AIRIS startet es und spricht JSON-Zeilen über stdin/stdout.
import type { FernCodec, FernEinstellung, FernStand } from './protocol.js';

export const FERN_STANDARD: FernEinstellung = { an: false, fps: 60, bitrate: 20_000, monitor: 0, hoehe: null, eingaben: true, ton: true, nachfragen: true, port: 47320, codec: 'auto', adaptiv: true, mikrofon: false };
const CODECS: FernCodec[] = ['auto', 'h264', 'h265', 'av1'];
export const FERN_FPS = [30, 60, 90, 120, 144, 165, 240] as const;
export const FERN_HOEHEN = [null, 720, 1080, 1440, 2160] as const;

const zahl = (v: unknown, min: number, max: number, sonst: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : sonst);

/** Teil-Einstellung übernehmen und auf gültige Werte begrenzen. */
export function fernNormal(alt: FernEinstellung, teil: Partial<FernEinstellung>): FernEinstellung {
  const n = { ...alt, ...teil };
  return {
    an: !!n.an,
    fps: zahl(n.fps, 15, 240, alt.fps),
    bitrate: zahl(n.bitrate, 1_000, 150_000, alt.bitrate),
    monitor: zahl(n.monitor, 0, 15, alt.monitor),
    hoehe: n.hoehe == null ? null : zahl(n.hoehe, 360, 2160, 1080),
    eingaben: n.eingaben !== false,
    ton: n.ton !== false,
    nachfragen: n.nachfragen !== false,
    port: zahl(n.port, 1024, 65535, alt.port),
    codec: CODECS.includes(n.codec) ? n.codec : alt.codec ?? 'auto',
    adaptiv: n.adaptiv !== false,
    mikrofon: n.mikrofon === true,
  };
}

/** Faustregel für die Bitrate (kbit/s) nach Auflösung und Bildrate – H.264, Spiele/Desktop gemischt. */
export function empfohleneBitrate(hoehe: number, fps: number): number {
  const pixel = (hoehe * 16) / 9 * hoehe;
  const basis = (pixel / (1920 * 1080)) * 20_000; // 1080p60 ≈ 20 Mbit/s
  return Math.round((basis * Math.sqrt(fps / 60)) / 1000) * 1000;
}

/** Ändert sich etwas, das einen Neustart des Host-Programms braucht? (Bild-Einstellungen gehen auch live) */
export const brauchtNeustart = (a: FernEinstellung, b: FernEinstellung) => a.port !== b.port;

/** Aufruf von airis-stream. */
export function fernArgs(e: FernEinstellung, o: { daten: string; ffmpeg: string; cert?: string; key?: string; nameUrl?: string }): string[] {
  const a = ['--daten', o.daten, '--ffmpeg', o.ffmpeg, '--port', String(e.port),
    '--bild', JSON.stringify({ fps: e.fps, bitrate: e.bitrate, monitor: e.monitor, hoehe: e.hoehe }),
    '--eingaben', e.eingaben ? '1' : '0', '--ton', e.ton ? '1' : '0', '--nachfragen', e.nachfragen ? '1' : '0',
    '--codec', e.codec ?? 'auto', '--adaptiv', e.adaptiv === false ? '0' : '1', '--mikrofon', e.mikrofon ? '1' : '0'];
  if (o.cert && o.key) a.push('--cert', o.cert, '--key', o.key);
  if (o.nameUrl) a.push('--name-url', o.nameUrl);
  return a;
}

/** Befehl an airis-stream, um Bild/Eingaben live zu ändern. */
export const fernEinstellBefehl = (e: FernEinstellung) => ({ c: 'einstellungen', bild: { fps: e.fps, bitrate: e.bitrate, monitor: e.monitor, hoehe: e.hoehe }, eingaben: e.eingaben, ton: e.ton, nachfragen: e.nachfragen, codec: e.codec ?? 'auto', adaptiv: e.adaptiv !== false, mikrofon: !!e.mikrofon });

/** Zusätze per winget (Windows). Die Admin-Abfrage (UAC) bestätigt der Nutzer selbst. */
export const FERN_PAKETE = { controller: 'ViGEm.ViGEmBus', tailscale: 'Tailscale.Tailscale' } as const;
export const wingetArgs = (id: string) => ['install', '--exact', '--id', id, '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'];

/** Name der Firewall-Regel (eingehend, nur private Netze, nur für airis-stream). */
export const FIREWALL_REGEL = 'AIRIS Fernzugriff';
/**
 * PowerShell-Befehl, der netsh mit Admin-Rechten startet (Windows zeigt die UAC-Abfrage, der Nutzer bestätigt).
 * Regel nur für das Programm airis-stream und nur im privaten Netzwerk (Heimnetz) – gilt für TCP (Seite) und UDP (Bild).
 */
export function firewallBefehl(exe: string): string {
  if (/["'`$\r\n]/.test(exe)) throw new Error('Ungültiger Programmpfad');
  const argumente = `advfirewall firewall add rule name="${FIREWALL_REGEL}" dir=in action=allow program="${exe}" enable=yes profile=private`;
  return `Start-Process netsh -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '${argumente}'`;
}

export type FernMeldung = { e: string; [k: string]: unknown };

/** Eine Meldung von airis-stream in den Stand einarbeiten. Liefert den neuen Stand (unverändert, wenn nichts zu tun ist). */
export function fernVerarbeite(s: FernStand, m: FernMeldung, jetzt = Date.now()): FernStand {
  switch (m.e) {
    case 'pruefe': return { ...s, status: String(m.text ?? 'Startet …') };
    case 'bereit':
    case 'stand':
      return {
        ...s,
        laeuft: true,
        fehler: undefined,
        status: s.verbunden ? `Verbunden mit ${s.verbunden}` : 'Bereit – wartet auf Verbindungen',
        adressen: Array.isArray(m.adressen) ? (m.adressen as FernStand['adressen']) : s.adressen,
        fingerabdruck: typeof m.fingerabdruck === 'string' ? m.fingerabdruck : s.fingerabdruck,
        encoderName: typeof m.encoderName === 'string' ? m.encoderName : s.encoderName,
        hardware: typeof m.hardware === 'boolean' ? m.hardware : s.hardware,
        geraete: Array.isArray(m.geraete) ? (m.geraete as FernStand['geraete']) : s.geraete,
        monitore: Array.isArray(m.monitore) ? (m.monitore as FernStand['monitore']) : s.monitore,
        codecs: Array.isArray(m.codecs) ? (m.codecs as string[]) : s.codecs,
        pin: m.kopplungOffen === false ? null : s.pin,
      };
    case 'pin':
      return { ...s, pin: typeof m.pin === 'string' ? { pin: m.pin, bis: jetzt + Number(m.sekunden ?? 300) * 1000 } : null };
    case 'gekoppelt': return { ...s, pin: null };
    case 'verbunden': return { ...s, verbunden: String(m.geraet ?? 'Gerät'), status: `Verbunden mit ${m.geraet ?? 'Gerät'}` };
    case 'getrennt': return { ...s, verbunden: null, status: `Getrennt${m.grund ? ` (${m.grund})` : ''}` };
    case 'fehler': return { ...s, fehler: String(m.text ?? 'Unbekannter Fehler') };
    default: return s;
  }
}

/** `tailscale status --json` → eigene Adresse und Name (MagicDNS, ohne Punkt am Ende). */
export function tailscaleAus(json: unknown): { ip?: string; name?: string } {
  const self = (json as { Self?: { TailscaleIPs?: string[]; DNSName?: string; Online?: boolean } })?.Self;
  if (!self) return {};
  const ip = self.TailscaleIPs?.find((x) => /^100\./.test(x));
  const name = self.DNSName ? self.DNSName.replace(/\.$/, '') : undefined;
  return { ...(ip ? { ip } : {}), ...(name ? { name } : {}) };
}
