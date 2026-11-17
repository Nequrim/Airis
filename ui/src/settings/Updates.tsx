// Private Updates: Das Backend liest Releases aus deinem privaten GitHub-Repo über die gh-Anmeldung,
// prüft die Signatur und installiert nach dem Beenden von AIRIS (danach startet AIRIS neu).
import { useCallback, useEffect, useState } from 'react';

declare global {
  interface Window { __TAURI__?: { process?: { exit: (code?: number) => Promise<void> }; app?: { getVersion: () => Promise<string> } } }
}

interface Info { aktuell: string; neueste: string | null; verfuegbar: boolean; notizen: string; inArbeit?: string; fehler?: string }
type Zustand = { art: 'ruhe' } | { art: 'pruefe' } | { art: 'aktuell'; i: Info } | { art: 'verfuegbar'; i: Info }
  | { art: 'laedt' } | { art: 'installiert'; version: string } | { art: 'fehler'; text: string };

const geteilt: { z: Zustand; hoerer: Set<(z: Zustand) => void> } = { z: { art: 'ruhe' }, hoerer: new Set() };
const setzeGeteilt = (z: Zustand) => { geteilt.z = z; geteilt.hoerer.forEach((h) => h(z)); };

function useUpdate() {
  const [z, setZ] = useState<Zustand>(geteilt.z);
  useEffect(() => { geteilt.hoerer.add(setZ); return () => { geteilt.hoerer.delete(setZ); }; }, []);

  const pruefe = useCallback(async (still = false) => {
    if (!still) setzeGeteilt({ art: 'pruefe' });
    try {
      const i = await (await fetch('/api/update/pruefen', { credentials: 'same-origin' })).json() as Info;
      if (i.fehler) { if (!still) setzeGeteilt({ art: 'fehler', text: i.fehler }); return; }
      setzeGeteilt(i.verfuegbar ? { art: 'verfuegbar', i } : still && !i.inArbeit ? { art: 'ruhe' } : { art: 'aktuell', i });
    } catch (e) { if (!still) setzeGeteilt({ art: 'fehler', text: String((e as Error).message) }); }
  }, []);

  const installiere = useCallback(async () => {
    setzeGeteilt({ art: 'laedt' });
    try {
      const r = await fetch('/api/update/installieren', { method: 'POST', credentials: 'same-origin' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.fehler || r.statusText);
      setzeGeteilt({ art: 'installiert', version: j.version });
      // AIRIS beenden – das Hilfsskript installiert dann und startet AIRIS neu
      setTimeout(() => { void window.__TAURI__?.process?.exit(0); }, 1500);
    } catch (e) { setzeGeteilt({ art: 'fehler', text: String((e as Error).message) }); }
  }, []);

  return { z, pruefe, installiere };
}

/** Schmales Banner oben, wenn ein Update bereitsteht. Prüft beim Start und dann alle 6 Stunden. */
export function UpdateBanner() {
  const { z, pruefe, installiere } = useUpdate();
  const [zu, setZu] = useState(false);
  // Beim Start und alle 6 Stunden prüfen – solange eine neue Version noch gebaut wird, alle 15 Minuten
  const inArbeit = (z.art === 'aktuell' || z.art === 'verfuegbar') && !!z.i.inArbeit;
  useEffect(() => {
    const t1 = setTimeout(() => void pruefe(true), 5000);
    return () => clearTimeout(t1);
  }, [pruefe]);
  useEffect(() => {
    const t2 = setInterval(() => void pruefe(true), (inArbeit ? 15 * 60 : 6 * 3600) * 1000);
    return () => clearInterval(t2);
  }, [pruefe, inArbeit]);
  if (zu || !['verfuegbar', 'laedt', 'installiert'].includes(z.art)) return null;
  return (
    // Schwebt unten rechts statt oben eingeschoben zu werden – sonst rutscht beim Erscheinen die ganze Oberfläche nach unten.
    <div className="fixed bottom-5 right-5 z-50 max-w-md flex items-center gap-3 pl-4 pr-3 py-2.5 text-sm rounded-2xl bg-panel border border-accent/40 shadow-2xl shadow-black/40">
      {z.art === 'verfuegbar' && <>
        <span>✨ <b>AIRIS {z.i.neueste}</b> ist da <span className="text-muted">(du hast {z.i.aktuell})</span></span>
        <button className="btn-primary !py-0.5" onClick={() => void installiere()}>Aktualisieren</button>
        <button className="text-muted hover:text-fg text-xs" onClick={() => setZu(true)}>später</button>
      </>}
      {z.art === 'laedt' && <span className="animate-pulse">⬇️ Update wird geladen, geprüft und installiert … (Linux: bitte Passwort eingeben)</span>}
      {z.art === 'installiert' && <span>✅ AIRIS {z.version} wird installiert – AIRIS schließt sich und startet neu …</span>}
    </div>
  );
}

export function UpdatesBereich() {
  const { z, pruefe, installiere } = useUpdate();
  const [version, setVersion] = useState('');
  const [protokoll, setProtokoll] = useState<{ zeilen: string[]; fehler: boolean } | null>(null);
  useEffect(() => {
    void fetch('/api/info', { credentials: 'same-origin' }).then((r) => r.json()).then((i) => setVersion(i.version)).catch(() => {});
    void fetch('/api/update/protokoll', { credentials: 'same-origin' }).then((r) => r.json()).then(setProtokoll).catch(() => {});
  }, []);
  return (
    <div className="space-y-2">
      <div className="text-sm">Installierte Version: <b>{version || '…'}</b></div>
      <div className="flex items-center gap-2">
        <button className="btn" disabled={z.art === 'pruefe' || z.art === 'laedt'} onClick={() => void pruefe()}>🔄 Nach Updates suchen</button>
        {z.art === 'verfuegbar' && <button className="btn-primary" onClick={() => void installiere()}>⬇️ {z.i.neueste} installieren</button>}
      </div>
      <div className="klein">
        {z.art === 'pruefe' && 'Prüfe …'}
        {z.art === 'aktuell' && !z.i.inArbeit && `✅ Du hast die neueste Version (${z.i.aktuell}).`}
        {z.art === 'aktuell' && z.i.inArbeit && `⏳ AIRIS ${z.i.inArbeit} wird gerade gebaut – das Update erscheint hier automatisch, sobald es fertig ist (Prüfung alle 15 Minuten). Installiert: ${z.i.aktuell}.`}
        {z.art === 'verfuegbar' && <>Neu in {z.i.neueste}: {z.i.notizen || '–'}{z.i.inArbeit ? ` (AIRIS ${z.i.inArbeit} wird noch gebaut.)` : ''}</>}
        {z.art === 'laedt' && 'Lade, prüfe die Signatur und installiere … (Linux fragt nach deinem Passwort)'}
        {z.art === 'fehler' && <span className="text-err">⚠️ {z.text}</span>}
      </div>
      {protokoll && protokoll.zeilen.length > 0 && (
        <details className="klein" open={protokoll.fehler}>
          <summary className={`cursor-pointer ${protokoll.fehler ? 'text-err' : ''}`}>{protokoll.fehler ? '⚠️ Letztes Update ist fehlgeschlagen – Protokoll' : 'Protokoll des letzten Updates'}</summary>
          <pre className="whitespace-pre-wrap bg-bg/60 border border-line rounded p-2 mt-1">{protokoll.zeilen.join('\n')}</pre>
          {protokoll.fehler && <p>Notfalls das Paket von der Release-Seite von Hand installieren (Windows: Setup per Doppelklick, Linux: <code>sudo apt install ./AIRIS_…_amd64.deb</code>).</p>}
        </details>
      )}
      <p className="klein">Updates kommen aus deinem <b>privaten</b> GitHub-Repo und werden über deine GitHub-CLI-Anmeldung (<code>gh</code>) geladen – kein Token in der App, nichts ist öffentlich.
        Jeder Installer wird vor dem Start mit deinem Signierschlüssel geprüft. Deine Daten bleiben erhalten.</p>
    </div>
  );
}
