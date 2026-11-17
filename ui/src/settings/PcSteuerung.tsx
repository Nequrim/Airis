// Einstellungen → PC-Steuerung: welche Bereiche die KI steuern darf, Home Assistant und SSH-Rechner.
// Riskante Aktionen fragt AIRIS immer per Karte nach – hier wird nur festgelegt, was überhaupt möglich ist.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { ServerMsg } from '../../../agent-host/src/protocol';
import { PC_BEREICHE, type PcBereich } from '../../../agent-host/src/pcLogik';

type Einst = Extract<ServerMsg, { type: 'pcEinstellungen' }>['einstellungen'];
type Host = Einst['ssh'][number];

export function PcSteuerungBereich() {
  const [e, setE] = useState<Einst | null>(null);
  const [ha, setHa] = useState({ url: '', token: '' });
  const [neu, setNeu] = useState<Host>({ name: '', adresse: '', benutzer: '', schluessel: '' });

  useEffect(() => {
    const aus = socket.on((m: ServerMsg) => {
      if (m.type !== 'pcEinstellungen') return;
      setE(m.einstellungen);
      setHa({ url: m.einstellungen.homeAssistant?.url ?? '', token: m.einstellungen.homeAssistant?.token ?? '' });
    });
    socket.send({ type: 'pcEinstellungen' });
    return aus;
  }, []);
  if (!e) return <div className="klein">Lädt …</div>;
  const speichern = (teil: Partial<Einst>) => socket.send({ type: 'pcEinstellungenSetzen', einstellungen: { ...teil } });

  return (
    <div className="space-y-4 text-sm">
      <p className="klein">Sag der KI einfach, was sie tun soll – „mach die Musik leiser“, „öffne OBS“, „mach einen Screenshot“, „schalte das Wohnzimmerlicht an“.
        Harmloses passiert sofort; Löschen, Herunterfahren, Drucken, Programme beenden, Tippen in fremde Fenster und Befehle auf anderen PCs nur nach deinem Klick. Passwörter tippt AIRIS nie ein.</p>
      <div className="grid sm:grid-cols-2 gap-2">
        {(Object.keys(PC_BEREICHE) as PcBereich[]).map((b) => (
          <label key={b} className="flex items-center gap-2">
            <input type="checkbox" checked={e.bereiche[b] !== false} onChange={(x) => speichern({ bereiche: { ...e.bereiche, [b]: x.target.checked } })} />
            {PC_BEREICHE[b]}
          </label>
        ))}
      </div>

      <div className="space-y-1.5">
        <div className="font-medium">🏠 Home Assistant</div>
        <p className="klein">Adresse deines Home Assistant im Heimnetz und ein langlebiges Zugangs-Token (Profil → Sicherheit → Langlebige Zugangs-Token). Bleibt nur auf diesem PC.</p>
        <div className="flex flex-wrap gap-2">
          <input className="feld flex-1 min-w-[200px]" placeholder="http://homeassistant.local:8123" value={ha.url} onChange={(x) => setHa({ ...ha, url: x.target.value })} />
          <input className="feld flex-1 min-w-[200px]" type="password" placeholder="Token" value={ha.token} onChange={(x) => setHa({ ...ha, token: x.target.value })} />
          <button className="btn" onClick={() => speichern({ homeAssistant: ha })}>Speichern</button>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="font-medium">🔐 Andere PCs per SSH</div>
        <p className="klein">Nur diese Rechner darf die KI ansprechen – mit deinem SSH-Schlüssel, ohne Passwort. Reine Abfragen (z. B. „ollama ps“, „uptime“) laufen sofort, alles andere nach Bestätigung.</p>
        {e.ssh.map((h, i) => (
          <div key={i} className="flex items-center gap-2 klein">
            <span className="font-mono">{h.name}</span><span>{h.benutzer}@{h.adresse}</span><span className="truncate">{h.schluessel}</span>
            <span className="flex-1" />
            <button className="text-muted hover:text-err" onClick={() => speichern({ ssh: e.ssh.filter((_, j) => j !== i) })}>Entfernen</button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <input className="feld w-28" placeholder="Name (popos)" value={neu.name} onChange={(x) => setNeu({ ...neu, name: x.target.value })} />
          <input className="feld w-40" placeholder="192.168.178.155" value={neu.adresse} onChange={(x) => setNeu({ ...neu, adresse: x.target.value })} />
          <input className="feld w-32" placeholder="Benutzer" value={neu.benutzer} onChange={(x) => setNeu({ ...neu, benutzer: x.target.value })} />
          <input className="feld flex-1 min-w-[160px]" placeholder="~/.ssh/airis-test (Schlüssel)" value={neu.schluessel} onChange={(x) => setNeu({ ...neu, schluessel: x.target.value })} />
          <button className="btn" disabled={!neu.name || !neu.adresse || !neu.benutzer}
            onClick={() => { speichern({ ssh: [...e.ssh, { ...neu, schluessel: neu.schluessel || undefined }] }); setNeu({ name: '', adresse: '', benutzer: '', schluessel: '' }); }}>Hinzufügen</button>
        </div>
      </div>
    </div>
  );
}
