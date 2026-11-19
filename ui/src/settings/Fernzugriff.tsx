// Einstellungen → Fernzugriff: AIRIS STREAM einschalten, Geräte koppeln, Bildqualität, Tailscale.
// Der Bildschirm wird per WebRTC mit Hardware-Encoder in den Browser gestreamt – nur im Heimnetz oder über Tailscale.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { FernEinstellung, FernStand, ServerMsg } from '../../../agent-host/src/protocol';
import { FERN_FPS, FERN_HOEHEN, empfohleneBitrate } from '../../../agent-host/src/fernLogik';

function Zusatz(p: { name: string; da: boolean | null; text: string; knopf: string; laeuft: boolean; los: () => void }) {
  return (
    <div className="flex items-center gap-2 klein">
      <span className="w-4">{p.da ? '✅' : '⚪'}</span>
      <span className="text-fg">{p.name}</span>
      <span className="flex-1">– {p.text}</span>
      {!p.da && <button className="btn !py-0.5" disabled={p.laeuft} onClick={p.los}>{p.laeuft ? 'Läuft …' : p.knopf}</button>}
    </div>
  );
}

const datum = (s: number) => (s ? new Date(s * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');

export function FernzugriffBereich() {
  const [s, setS] = useState<FernStand | null>(null);
  const [jetzt, setJetzt] = useState(Date.now());
  useEffect(() => {
    const aus = socket.on((m: ServerMsg) => { if (m.type === 'fern') setS(m.stand); });
    socket.send({ type: 'fernStand' });
    const t = setInterval(() => setJetzt(Date.now()), 1000);
    return () => { aus(); clearInterval(t); };
  }, []);
  if (!s) return <div className="klein">Lädt …</div>;
  const e = s.einstellung;
  const setzen = (teil: Partial<FernEinstellung>) => socket.send({ type: 'fernSetzen', einstellung: teil });
  const pinRest = s.pin ? Math.max(0, Math.round((s.pin.bis - jetzt) / 1000)) : 0;
  const haupt = s.adressen[0];
  const monitorHoehe = s.monitore.find((m) => m.index === e.monitor)?.hoehe || 1080;

  return (
    <div className="space-y-4 text-sm">
      <p className="klein">
        Steuere diesen PC von einem anderen Gerät aus, im Browser, mit möglichst wenig Verzögerung (Bild mit Hardware-Encoder, Übertragung per WebRTC).
        Erreichbar ist er nur im Heimnetz und über Tailscale, nie offen im Internet. Jedes Gerät wird einmal mit einer PIN gekoppelt, und jede Verbindung musst du hier bestätigen.
      </p>

      {!s.programm && <div className="text-err">Das Fernzugriff-Programm fehlt in dieser Installation (airis-stream).</div>}

      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={e.an} disabled={!s.programm} onChange={(x) => setzen({ an: x.target.checked })} />
        Fernzugriff erlauben
      </label>
      <div className="klein">
        Status: <span className={s.verbunden ? 'text-accent' : ''}>{s.status}</span>
        {s.encoderName && <> · Encoder: {s.encoderName}{s.hardware === false && <span className="text-warn"> (keine Hardware-Beschleunigung gefunden)</span>}</>}
      </div>
      {s.fehler && <div className="text-err">{s.fehler}</div>}
      {e.an && !s.laeuft && !s.status.startsWith('Startet') && !s.status.startsWith('Lade') && (
        <button className="btn" onClick={() => setzen({ an: true })}>Neu starten</button>
      )}

      {s.laeuft && (
        <>
          {s.verbunden && (
            <div className="flex items-center gap-2 rounded-lg border border-accent px-3 py-2">
              <span>🟢 <b>{s.verbunden}</b> ist gerade verbunden und kann diesen PC steuern.</span>
              <span className="flex-1" />
              <button className="btn" onClick={() => socket.send({ type: 'fernTrennen' })}>Sofort trennen</button>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="font-medium">📱 Verbinden</div>
            <div className="flex flex-wrap gap-4 items-start">
              {haupt && <div className="rounded-lg bg-white p-1 w-[150px] h-[150px] [&>svg]:w-full [&>svg]:h-full" title={haupt.url} dangerouslySetInnerHTML={{ __html: haupt.qr }} />}
              <div className="space-y-1 min-w-0 flex-1">
                <div className="klein">Öffne auf dem anderen Gerät im Browser (Chrome oder Edge sind am schnellsten):</div>
                {s.adressen.map((a) => (
                  <div key={a.url} className="flex items-center gap-2">
                    <code className="font-mono select-all">{a.url}</code>
                    {a.tailscale && <span className="chip !text-[11px]">Tailscale</span>}
                    <button className="text-muted hover:text-fg klein" onClick={() => navigator.clipboard?.writeText(a.url)}>kopieren</button>
                  </div>
                ))}
                {!s.adressen.some((a) => a.zertifikat) && (
                  <div className="klein">
                    Der Browser warnt beim ersten Mal vor dem Zertifikat, weil es nur auf diesem PC erstellt wurde. Das ist hier normal: „Erweitert → Weiter zu …“.
                    Zum Vergleichen, der Fingerabdruck ist <span className="font-mono break-all">{s.fingerabdruck}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-medium">🔗 Geräte</div>
            {s.pin ? (
              <div className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                <span>PIN zum Koppeln:</span>
                <span className="font-mono text-2xl tracking-[0.3em] text-accent">{s.pin.pin}</span>
                <span className="klein">noch {Math.floor(pinRest / 60)}:{String(pinRest % 60).padStart(2, '0')}</span>
                <span className="flex-1" />
                <button className="text-muted hover:text-fg" onClick={() => socket.send({ type: 'fernKopplung', an: false })}>Abbrechen</button>
              </div>
            ) : (
              <button className="btn" onClick={() => socket.send({ type: 'fernKopplung', an: true })}>Gerät koppeln …</button>
            )}
            {s.geraete.length === 0 && <div className="klein">Noch kein Gerät gekoppelt.</div>}
            {s.geraete.map((g) => (
              <div key={g.id} className="flex items-center gap-2 klein">
                <span className="text-fg">{g.name}</span>
                <span>gekoppelt {datum(g.erstellt)} · zuletzt {datum(g.zuletzt)}</span>
                <span className="flex-1" />
                <label className="flex items-center gap-1" title="Vertraute Geräte verbinden sich ohne Nachfrage">
                  <input type="checkbox" checked={g.vertraut} onChange={(x) => socket.send({ type: 'fernGeraet', id: g.id, aktion: x.target.checked ? 'vertrauen' : 'misstrauen' })} /> ohne Nachfrage
                </label>
                <button className="text-muted hover:text-err" onClick={() => socket.send({ type: 'fernGeraet', id: g.id, aktion: 'entfernen' })}>Entfernen</button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="space-y-1.5">
        <div className="font-medium">🎬 Bild</div>
        <div className="flex flex-wrap gap-3 items-center">
          {s.monitore.length > 1 && (
            <label className="flex items-center gap-1.5">Monitor
              <select className="feld" value={e.monitor} onChange={(x) => setzen({ monitor: Number(x.target.value) })}>
                {s.monitore.map((m) => <option key={m.index} value={m.index}>{m.index + 1}: {m.breite}×{m.hoehe}{m.x === 0 && m.y === 0 ? ' (Haupt)' : ''}</option>)}
              </select>
            </label>
          )}
          <label className="flex items-center gap-1.5">Auflösung
            <select className="feld" value={e.hoehe ?? ''} onChange={(x) => setzen({ hoehe: x.target.value ? Number(x.target.value) : null })}>
              {FERN_HOEHEN.map((h) => <option key={h ?? 'o'} value={h ?? ''}>{h ? `${h}p` : 'Original'}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5">Bilder/s
            <select className="feld" value={e.fps} onChange={(x) => setzen({ fps: Number(x.target.value) })}>
              {FERN_FPS.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5">Bitrate
            <input className="feld w-20" type="number" min={1} max={150} value={Math.round(e.bitrate / 1000)} onChange={(x) => setzen({ bitrate: Number(x.target.value) * 1000 })} /> Mbit/s
          </label>
          <button className="text-muted hover:text-fg klein" onClick={() => setzen({ bitrate: empfohleneBitrate(e.hoehe ?? monitorHoehe, e.fps) })}>empfohlen</button>
        </div>
        <div className="flex flex-wrap gap-3 items-center">
          <label className="flex items-center gap-1.5">Codec
            <select className="feld" value={e.codec ?? 'auto'} onChange={(x) => setzen({ codec: x.target.value as FernEinstellung['codec'] })}>
              <option value="auto">Automatisch (H.265, sonst H.264)</option>
              <option value="h264">H.264 – läuft überall</option>
              {(s.codecs ?? []).includes('h265') && <option value="h265">H.265/HEVC – schärfer bei gleicher Bitrate</option>}
              {(s.codecs ?? []).includes('av1') && <option value="av1">AV1 – am besten bei wenig Bandbreite</option>}
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={e.adaptiv !== false} onChange={(x) => setzen({ adaptiv: x.target.checked })} /> Bitrate automatisch ans Netz anpassen</label>
        </div>
        <div className="klein">
          Mehr Bilder pro Sekunde senken die Verzögerung deutlich (bei 144 Bildern/s gemessen: ≈ 26 ms von Bildschirm zu Bildschirm).
          Mit „automatisch anpassen“ ist die Bitrate oben das Maximum: Bei Paketverlust oder Stau im WLAN geht sie sofort runter und danach langsam wieder hoch – ohne Ruckler, weil der neue Encoder erst übernimmt, wenn sein erstes Bild fertig ist.
          H.265 bietet der Browser nur an, wenn das Gerät es per Hardware kann; AV1 braucht auf dem Gerät meist ebenfalls Hardware-Dekodierung (neuere Handys, RTX 30/40, Radeon 6000+, Intel Arc). Änderungen gelten ab der nächsten Verbindung.
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="font-medium">🛡️ Sicherheit</div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={e.nachfragen} onChange={(x) => setzen({ nachfragen: x.target.checked })} /> Jede Verbindung hier bestätigen (außer bei Geräten mit „ohne Nachfrage“)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={e.eingaben} onChange={(x) => setzen({ eingaben: x.target.checked })} /> Maus und Tastatur vom anderen Gerät erlauben (sonst nur zuschauen)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={e.ton} onChange={(x) => setzen({ ton: x.target.checked })} /> Ton des PCs mitsenden</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!e.mikrofon} onChange={(x) => setzen({ mikrofon: x.target.checked })} /> Mikrofon vom anderen Gerät annehmen (Knopf 🎤 im Browser)</label>
        <div className="klein">Fenster, die als Administrator laufen (z. B. der Task-Manager), kann Windows aus Sicherheitsgründen nicht fernsteuern lassen.</div>
      </div>

      {s.extras && s.extras.controller !== null && (
        <div className="space-y-1.5">
          <div className="font-medium">🧩 Zusätze (kostenlos)</div>
          <Zusatz name="Firewall-Freigabe" da={s.extras.firewall} text="Damit Handy oder Laptop im Heimnetz den PC erreichen. Nur für airis-stream, nur im privaten Netzwerk." knopf="Freigeben" laeuft={s.extras.laeuft === 'firewall'} los={() => socket.send({ type: 'fernInstallieren', was: 'firewall' })} />
          <Zusatz name="Controller-Treiber (ViGEmBus)" da={s.extras.controller} text="Damit Gamepads vom anderen Gerät hier als Xbox-Controller ankommen." knopf="Installieren" laeuft={s.extras.laeuft === 'controller'} los={() => socket.send({ type: 'fernInstallieren', was: 'controller' })} />
          <Zusatz name="Tailscale" da={s.tailscale.installiert} text="Für den Zugriff von unterwegs (privates Netz, keine offenen Ports)." knopf="Installieren" laeuft={s.extras.laeuft === 'tailscale'} los={() => socket.send({ type: 'fernInstallieren', was: 'tailscale' })} />
          <div className="flex items-center gap-2 klein">
            <span className="w-4">{s.extras.kabel ? '✅' : '⚪'}</span>
            <span className="text-fg">Virtuelles Mikrofon (VB-CABLE)</span>
            <span>– fürs Mikrofon vom anderen Gerät. {s.extras.kabel ? 'Gefunden: In Programmen „CABLE Output“ als Mikrofon wählen.' : <>Kostenlos von <a className="underline" href="https://vb-audio.com/Cable/" target="_blank" rel="noreferrer">vb-audio.com/Cable</a> (nicht über winget erhältlich; Installer als Administrator ausführen, danach neu starten).</>}</span>
          </div>
          {s.extras.meldung && <div className="klein text-accent">{s.extras.meldung}</div>}
          <div className="klein">Windows fragt bei jedem dieser Knöpfe nach Administrator-Rechten – das bestätigst du selbst. AIRIS ändert nichts ohne deine Bestätigung.</div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="font-medium">🌍 Von unterwegs: Tailscale</div>
        {s.tailscale.installiert ? (
          <div className="klein">
            Tailscale ist installiert{s.tailscale.ip ? <> und hat die Adresse <span className="font-mono">{s.tailscale.ip}</span></> : ' (nicht angemeldet?)'}.
            Installiere Tailscale auch auf dem anderen Gerät und melde dich mit demselben Konto an. Dann klappt eine der Adressen oben von überall.
            {!s.adressen.some((a) => a.zertifikat) && <> Tipp: Schaltest du in der Tailscale-Verwaltung „HTTPS Certificates“ ein, bekommt AIRIS ein echtes Zertifikat, und die Warnung verschwindet.</>}
          </div>
        ) : (
          <div className="klein">
            Für den Zugriff von unterwegs installiere das kostenlose <b>Tailscale</b> (tailscale.com) auf diesem PC und auf dem anderen Gerät und melde dich auf beiden mit demselben Konto an.
            Das ist ein privates, verschlüsseltes Netz nur für deine Geräte; es braucht keine offenen Ports am Router. Danach den Fernzugriff einmal aus- und wieder einschalten.
          </div>
        )}
      </div>
    </div>
  );
}
