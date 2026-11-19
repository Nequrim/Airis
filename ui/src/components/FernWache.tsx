// Fernzugriff überall in AIRIS: Karte „Gerät möchte sich verbinden – Erlauben/Ablehnen“ und Leiste „verbunden – Trennen“.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { ServerMsg } from '../../../agent-host/src/protocol';

type Anfrage = { id: string; geraet: string; ip: string };

/** Fenster nach vorne holen (Tauri), damit die Anfrage nicht übersehen wird. */
async function nachVorne() {
  try {
    const w = (window as unknown as { __TAURI__?: { window?: { getCurrentWindow: () => { unminimize: () => Promise<void>; show: () => Promise<void>; setFocus: () => Promise<void>; requestUserAttention: (t: number) => Promise<void> } } } }).__TAURI__?.window?.getCurrentWindow();
    if (!w) return;
    await w.unminimize().catch(() => {});
    await w.show().catch(() => {});
    await w.setFocus().catch(() => {});
    await w.requestUserAttention(1).catch(() => {});
  } catch { /* im Browser ohne Tauri */ }
}

export function FernWache() {
  const [anfragen, setAnfragen] = useState<Anfrage[]>([]);
  const [verbunden, setVerbunden] = useState<string | null>(null);
  useEffect(() => {
    const aus = socket.on((m: ServerMsg) => {
      if (m.type === 'fernAnfrage') { setAnfragen((a) => (a.some((x) => x.id === m.id) ? a : [...a, { id: m.id, geraet: m.geraet, ip: m.ip }])); void nachVorne(); }
      if (m.type === 'fernAnfrageEnde') setAnfragen((a) => a.filter((x) => x.id !== m.id));
      if (m.type === 'fern') setVerbunden(m.stand.verbunden);
    });
    socket.send({ type: 'fernStand' });
    return aus;
  }, []);
  const antworten = (id: string, ok: boolean) => { socket.send({ type: 'fernAntwort', id, ok }); setAnfragen((a) => a.filter((x) => x.id !== id)); };

  return (
    <>
      {verbunden && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-full border border-accent bg-panel px-3 py-1 text-[12px] shadow-lg">
          <span className="inline-block w-2 h-2 rounded-full bg-accent animate-pulse" />
          <span>Fernzugriff: <b>{verbunden}</b> steuert diesen PC</span>
          <button className="underline text-muted hover:text-err" onClick={() => socket.send({ type: 'fernTrennen' })}>Trennen</button>
        </div>
      )}
      {anfragen.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 w-[360px] max-w-[calc(100vw-2rem)]">
          {anfragen.map((a) => (
            <div key={a.id} className="rounded-xl border border-accent bg-panel p-3 shadow-2xl">
              <div className="font-medium">🖥️ Fernzugriff-Anfrage</div>
              <div className="text-sm mt-1"><b>{a.geraet}</b> ({a.ip}) möchte diesen PC sehen und steuern.</div>
              <div className="klein mt-1">Nur erlauben, wenn du das gerade selbst bist oder es erwartest.</div>
              <div className="flex gap-2 mt-3">
                <button className="btn flex-1" onClick={() => antworten(a.id, true)}>Erlauben</button>
                <button className="chip flex-1 justify-center" onClick={() => antworten(a.id, false)}>Ablehnen</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
