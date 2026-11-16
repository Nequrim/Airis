// Modelle: Katalog, Downloads mit Fortschritt, Chat-/Agenten-/Seh-Modell, eigene Modelle, 18+-Modus.
import { useCallback, useEffect, useState } from 'react';
import { kidApi, type Zustand } from './api';
import { useUi } from '../lib/ui';

interface KatalogModell { name: string; titel: string; groesse: string; info: string; ab18: boolean; installiert: boolean; sehen?: boolean }
interface ModelleAntwort { ollama: string | null; katalog: KatalogModell[]; installiert: { name: string; groesse_bytes: number; ab18: boolean; sehen?: boolean }[]; ab18_versteckt: boolean }
const gb = (b: number) => (b / 1e9).toFixed(1).replace('.', ',') + ' GB';

export function KidModelle({ z, aktualisieren }: { z: Zustand | null; aktualisieren: () => Promise<void> }) {
  const { toast, dialog } = useUi();
  const [m, setM] = useState<ModelleAntwort | null>(null);
  const [eigenes, setEigenes] = useState('');
  const e = z?.einstellungen ?? {};

  const lade = useCallback(async () => {
    try { setM(await kidApi<ModelleAntwort>('/api/modelle')); } catch (err) { toast((err as Error).message, true); }
  }, [toast]);
  useEffect(() => { void lade(); }, [lade]);
  // Fertige Downloads → Liste neu laden
  const fertig = (z?.downloads ?? []).filter((d) => d.status === 'fertig').length;
  useEffect(() => { if (fertig) void lade(); }, [fertig, lade]);

  async function nutze(schluessel: string, name: string) {
    try {
      await kidApi('/api/einstellungen', { [schluessel]: name });
      toast(`${schluessel === 'chat_modell' ? '💬 Chat' : schluessel === 'seh_modell' ? '👀 Seh' : '🤖 Agenten'}-Modell: ${name || 'Automatisch'}`);
      await aktualisieren(); void lade();
    } catch (err) { toast((err as Error).message, true); }
  }
  async function laden(name: string) {
    try { await kidApi('/api/modell/laden', { name }); toast(`⬇️ Lade ${name} …`); setTimeout(() => void aktualisieren(), 600); }
    catch (err) { toast((err as Error).message, true); }
  }
  async function ab18() {
    if (e.erwachsen) { await kidApi('/api/erwachsen', { an: false }); toast('18+ Modus aus – uncensored Modelle sind gesperrt'); }
    else {
      let bestaetigt = false;
      const ok = await dialog<boolean>('🔞 18+ Modus aktivieren', <>
        <p>Im 18+ Modus werden <b>uncensored / abliterierte</b> Sprachmodelle freigeschaltet. Diese Modelle haben keine oder kaum Inhaltsfilter und können anstößige, verstörende oder falsche Inhalte erzeugen.</p>
        <p>Du bist selbst verantwortlich für die Nutzung und musst die Gesetze deines Landes einhalten.</p>
        <label className="flex gap-2 items-center"><input type="checkbox" onChange={(ev) => { bestaetigt = ev.target.checked; }} /> Ich bestätige, dass ich mindestens 18 Jahre alt bin.</label>
      </>, [{ text: 'Abbrechen', wert: false }, { text: 'Aktivieren', wert: true, art: 'primary' }]);
      if (!ok) return;
      if (!bestaetigt) return toast('Bitte das Alter bestätigen', true);
      await kidApi('/api/erwachsen', { an: true, bestaetigung: 'ICH BIN 18' });
      toast('🔞 18+ Modus aktiv');
    }
    await aktualisieren(); void lade();
  }

  const inst = m?.installiert ?? [];
  const auswahl = (schluessel: string, filter?: (n: { sehen?: boolean }) => boolean) => (
    <select className="feld mt-1" value={e[schluessel] ?? ''} onChange={(ev) => void nutze(schluessel, ev.target.value)}>
      <option value="">Automatisch</option>
      {inst.filter((x) => !filter || filter(x)).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
    </select>
  );

  return (
    <div className="h-full overflow-y-auto">
      <header className="h-12 border-b border-line flex items-center px-4 sticky top-0 bg-bg/95 backdrop-blur z-10">
        <h1 className="font-semibold">Modelle</h1>
        <button className={`ml-auto ${e.erwachsen ? 'btn-gefahr' : 'btn'}`} onClick={() => void ab18()}>{e.erwachsen ? '🔞 18+ aktiv – ausschalten' : '🔞 18+ Modus'}</button>
      </header>
      <div className="p-4 space-y-4 max-w-5xl">
        <div className="karte flex items-center gap-2 text-sm">
          <span className={`w-2.5 h-2.5 rounded-full ${m?.ollama ? 'bg-ok' : 'bg-warn'}`} />
          {m?.ollama ? <><b>Ollama {m.ollama} läuft</b><span className="klein">– Modelle laufen lokal auf deiner Grafikkarte. Nichts verlässt deinen PC.</span></>
            : <><b>Ollama läuft nicht</b><span className="klein">– AIRIS-KID funktioniert auch ohne (nur eigenes Gehirn). Ollama starten und diese Seite neu öffnen.</span></>}
        </div>
        <div className="karte">
          <h2 className="font-semibold mb-2">Aktive Modelle</h2>
          <div className="grid md:grid-cols-3 gap-3 text-sm">
            <label>Chat-Modell (Helfer &amp; Volle KI){auswahl('chat_modell')}</label>
            <label>Agenten-Modell (Sub-Agenten){auswahl('agent_modell')}</label>
            <label>Seh-Modell („Was siehst du?“){auswahl('seh_modell', (x) => x.sehen !== false)}</label>
          </div>
          {inst.some((x) => x.name.startsWith('lc-qwen3.5-9b')) && !String(e.chat_modell ?? '').startsWith('lc-qwen3.5-9b') && (
            <div className="mt-3 flex items-center gap-3 text-sm bg-accent/10 border border-accent/40 rounded-lg px-3 py-2">
              <span className="flex-1">⚡ <b>Schneller antworten:</b> AIRIS hat <code>lc-qwen3.5-9b</code> meist schon geladen (kann auch sehen). Nutzt KID dasselbe Modell, entfällt der ~40-Sekunden-Modellwechsel.</span>
              <button className="btn-primary shrink-0" onClick={() => void (async () => { await nutze('chat_modell', 'lc-qwen3.5-9b:latest'); await nutze('seh_modell', 'lc-qwen3.5-9b:latest'); })()}>Übernehmen</button>
            </div>
          )}
          <p className="klein mt-2">12 GB VRAM: Chat- und Seh-Modell zusammen sollten darunter bleiben – z. B. <code>qwen3.5:9b</code> + <code>qwen3-vl:4b</code> oder <code>gemma3:12b</code> für beides.</p>
        </div>
        <div className="karte">
          <h2 className="font-semibold mb-2">Katalog</h2>
          <div className="grid md:grid-cols-2 gap-2">
            {(m?.katalog ?? []).map((k) => {
              const dl = z?.downloads.find((d) => d.name === k.name && d.status !== 'fertig');
              return (
                <div key={k.name} className={`bg-bg border rounded-lg p-3 ${k.ab18 ? 'border-err/40' : 'border-line'}`}>
                  <div className="flex items-center gap-2"><span className="font-medium">{k.titel}</span>
                    {k.sehen && <span className="pille text-accent border-accent/40">👀 sieht</span>}
                    {k.ab18 && <span className="pille text-err border-err/50">18+</span>}</div>
                  <div className="font-mono text-[11px] text-muted">{k.name}</div>
                  <div className="klein mt-1">{k.groesse} · {k.info}</div>
                  {dl && (
                    <div className="mt-2">
                      <div className="h-1.5 bg-panel rounded-full overflow-hidden"><div className="h-full bg-accent anim-streifen transition-[width] duration-500" style={{ width: dl.gesamt ? `${Math.round((dl.erledigt / dl.gesamt) * 100)}%` : '3%' }} /></div>
                      <div className="klein mt-1">{dl.status === 'fehler' ? `⚠️ ${dl.text}` : `${dl.text}${dl.gesamt ? ` – ${gb(dl.erledigt)} / ${gb(dl.gesamt)}` : ''}`}
                        {dl.status === 'läuft' && <button className="underline ml-2" onClick={() => kidApi('/api/modell/abbrechen', { name: k.name })}>abbrechen</button>}</div>
                    </div>
                  )}
                  <div className="flex gap-1.5 mt-2">
                    {k.installiert ? <>
                      <span className="text-xs text-ok self-center">✓ installiert</span>
                      <button className="btn !py-0.5 !text-xs" onClick={() => void nutze('chat_modell', k.name)}>💬 Chat</button>
                      <button className="btn !py-0.5 !text-xs" onClick={() => void nutze('agent_modell', k.name)}>🤖 Agenten</button>
                      {k.sehen && <button className="btn !py-0.5 !text-xs" onClick={() => void nutze('seh_modell', k.name)}>👀 Sehen</button>}
                    </> : <button className="btn-primary !py-0.5 !text-xs" disabled={dl?.status === 'läuft'} onClick={() => void laden(k.name)}>⬇️ Laden</button>}
                  </div>
                </div>
              );
            })}
            {m?.ab18_versteckt && <div className="bg-bg border border-line rounded-lg p-3"><div className="font-medium">🔞 Uncensored-Modelle</div><div className="klein">Erscheinen nach Aktivierung des 18+ Modus.</div></div>}
          </div>
          <h2 className="font-semibold mt-4 mb-2">Eigenes Modell laden</h2>
          <div className="flex gap-2">
            <input className="feld" value={eigenes} onChange={(ev) => setEigenes(ev.target.value)} placeholder="z. B. qwen3.5:9b oder hf.co/BENUTZER/REPO-GGUF:Q4_K_M" />
            <button className="btn-primary shrink-0" onClick={() => { if (eigenes.trim()) { void laden(eigenes.trim()); setEigenes(''); } }}>⬇️ Laden</button>
          </div>
        </div>
        <div className="karte">
          <h2 className="font-semibold mb-2">Installiert</h2>
          {!inst.length && <p className="klein">Noch keine Modelle installiert.</p>}
          <div className="divide-y divide-line">
            {inst.map((x) => (
              <div key={x.name} className="flex items-center gap-2 py-1.5 text-sm">
                <b className="truncate">{x.name}</b>{x.ab18 && <span className="pille text-err border-err/50">18+</span>}{x.sehen && <span className="pille">👀</span>}
                <span className="klein">{gb(x.groesse_bytes)}</span>
                <span className="ml-auto flex gap-1">
                  <button className="btn !py-0.5 !text-xs" onClick={() => void nutze('chat_modell', x.name)}>💬 Chat</button>
                  <button className="btn !py-0.5 !text-xs" onClick={() => void nutze('agent_modell', x.name)}>🤖 Agenten</button>
                  <button className="btn-gefahr !py-0.5 !text-xs" onClick={async () => {
                    const ok = await dialog<boolean>('Modell löschen?', <p>{x.name} wird von der Festplatte entfernt.</p>, [{ text: 'Abbrechen', wert: false }, { text: 'Löschen', wert: true, art: 'gefahr' }]);
                    if (!ok) return;
                    await kidApi('/api/modell/loeschen', { name: x.name }).catch((err) => toast(err.message, true));
                    void lade(); void aktualisieren();
                  }}>🗑️</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
