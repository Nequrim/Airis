// Einstellungen → AIRIS-PC: AIRIS' eigener Computer (Windows Sandbox als Wegwerf-PC, Hyper-V-VM als dauerhafter PC
// mit geteilter Grafikkarte). Darin darf AIRIS alles; Admin-Schritte macht der Nutzer selbst.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { ServerMsg, VmStand } from '../../../agent-host/src/protocol';

function Schritte({ liste }: { liste: string[] }) {
  if (!liste.length) return <div className="klein text-accent">✅ Alles bereit.</div>;
  return <ol className="klein list-decimal ml-5 space-y-0.5">{liste.map((s) => <li key={s}>{s}</li>)}</ol>;
}

export function AirisPcBereich() {
  const [s, setS] = useState<VmStand | null>(null);
  const [ip, setIp] = useState('');
  useEffect(() => {
    const aus = socket.on((m: ServerMsg) => { if (m.type === 'vm') { setS(m.stand); setIp((alt) => alt || m.stand.vm.ip || ''); } });
    socket.send({ type: 'vmStand' });
    return aus;
  }, []);
  if (!s) return <div className="klein">Prüfe den PC …</div>;
  if (!s.voraussetzung) return <div className="klein">AIRIS' eigener PC ist derzeit nur unter Windows (Pro) möglich.</div>;

  return (
    <div className="space-y-4 text-sm">
      <p className="klein">
        AIRIS bekommt einen eigenen Computer auf deiner Hardware. Darin darf sie alles – Programme installieren, ausprobieren, kaputt machen –,
        ohne dass dein PC davon betroffen ist. Sag z. B. „Hey AIRIS, probier das Programm auf deinem PC aus“. Kostenlos, beides ist in Windows Pro enthalten.
      </p>

      <div className="space-y-1.5">
        <div className="font-medium">🧪 Wegwerf-PC (Windows Sandbox)</div>
        <div className="klein">Startet in Sekunden, nutzt deine Grafikkarte mit, ist nach dem Schließen komplett weg. Du siehst alles im Sandbox-Fenster.</div>
        <Schritte liste={s.schritte.sandbox} />
        <div className="flex gap-2 items-center">
          <button className="btn" disabled={s.schritte.sandbox.length > 0} onClick={() => socket.send({ type: 'vmSandbox' })}>{s.sandbox.bereit ? 'Läuft' : 'Sandbox starten'}</button>
          {s.sandbox.bereit && <button className="btn" onClick={() => socket.send({ type: 'vmHallo', ziel: 'sandbox' })}>Verbindung testen</button>}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="font-medium">🖥️ Dauerhafter PC (Hyper-V-VM „AIRIS-PC“)</div>
        <div className="klein">
          Bleibt erhalten, bekommt die Hälfte von RAM und Kernen und einen Teil deiner Grafikkarte (GPU-Partitionierung).
          Du brauchst ein Windows-ISO (kostenlos bei microsoft.com/software-download/windows11). Ohne Aktivierung läuft Windows mit Hinweis-Wasserzeichen.
        </div>
        <Schritte liste={s.schritte.vm} />
        <div className="flex flex-wrap gap-2 items-center">
          <button className="btn" disabled={s.schritte.vm.length > 0} onClick={() => socket.send({ type: 'vmSkript' })}>Einrichtungs-Skript erzeugen</button>
          <label className="flex items-center gap-1.5 klein">IP des AIRIS-PC
            <input className="feld w-36 font-mono" value={ip} placeholder="z. B. 172.20.0.5" onChange={(e) => setIp(e.target.value)} onBlur={() => socket.send({ type: 'vmSetzen', ip })} />
          </label>
          {s.vm.ip && <button className="btn" onClick={() => socket.send({ type: 'vmHallo', ziel: 'vm' })}>Verbindung testen</button>}
        </div>
        {s.skript && <div className="klein">Skript: <span className="font-mono select-all">{s.skript}</span> – Rechtsklick → „Mit PowerShell ausführen“ als Administrator.</div>}
      </div>

      {s.meldung && <div className="klein text-accent">{s.meldung}</div>}
      <div className="klein">AIRIS selbst ändert nichts an BIOS, Windows-Funktionen oder Administrator-Einstellungen – diese Schritte machst du; AIRIS erklärt sie nur und erzeugt die Skripte.</div>
    </div>
  );
}
