// Einstellungen → Sprachmodell feintunen (0.21): eigene Modelle „airis-ft-<name>“ per LoRA/QLoRA (Unsloth) auf dem
// Windows-PC trainieren, Adapter exportieren und auf dem Linux-PC einbinden. Logik: agent-host/src/feintuningLogik.ts.
import { useEffect, useState } from 'react';
import type { BasisId, DatenUebersicht, FeintuningQuellen, FeintuningStand } from '../../../agent-host/src/protocol';
import { BASIS_MODELLE, adapterName, ausExportDateiname, dauerMinuten } from '../../../agent-host/src/feintuningLogik';
import { socket } from '../lib/socket';

const dateiName = (p?: string) => p?.split(/[\\/]/).pop() ?? '';
const PHASEN: Record<string, string> = {
  vorbereiten: 'Vorbereiten', laden: 'Basismodell laden', daten: 'Daten vorbereiten', training: 'Training', speichern: 'Speichern',
  umwandeln: 'GGUF umwandeln', einbacken: 'Einbacken', registrieren: 'In Ollama anlegen', probe: 'Probelauf', einbinden: 'Einbinden',
  fertig: 'Fertig', fehler: 'Fehler',
};

export function FeintuningBereich() {
  const [stand, setStand] = useState<FeintuningStand | null>(null);
  const [daten, setDaten] = useState<DatenUebersicht | null>(null);
  const [quellen, setQuellen] = useState<FeintuningQuellen>({ gedaechtnis: false });
  const [name, setName] = useState('');
  const [basis, setBasis] = useState<BasisId>('qwen3.5-4b');
  const [epochen, setEpochen] = useState(0);
  const [einbacken, setEinbacken] = useState(false);
  const [system, setSystem] = useState('');
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [adapter, setAdapter] = useState<{ datei: string; basis?: BasisId; name: string } | null>(null);

  useEffect(() => {
    const aus = socket.on((m) => {
      if (m.type === 'feintuningStand') setStand(m.stand);
      else if (m.type === 'feintuningDaten') setDaten(m.uebersicht);
      else if (m.type === 'feintuningMeldung') setMeldung({ text: m.text, fehler: m.fehler });
      else if (m.type === 'dateiGewaehlt') {
        if (m.zweck === 'ft-datei') setQuellen((q) => ({ ...q, datei: m.original }));
        else if (m.zweck === 'ft-baubot') setQuellen((q) => ({ ...q, baubot: m.original }));
        else if (m.zweck === 'ft-adapter') { const a = ausExportDateiname(m.original); setAdapter({ datei: m.original, basis: a.basis, name: a.name }); }
      }
    });
    socket.send({ type: 'feintuningStand' });
    return aus;
  }, []);
  // BauBot-Datei vorschlagen, wenn AIRIS sie gefunden hat
  useEffect(() => { if (stand?.baubot) setQuellen((q) => (q.baubot ? q : { ...q, baubot: stand.baubot })); }, [stand?.baubot]);
  useEffect(() => {
    if (quellen.datei || quellen.baubot || quellen.gedaechtnis) socket.send({ type: 'feintuningDaten', quellen });
    else setDaten(null);
  }, [quellen]);

  if (!stand) return <div className="klein">Lade …</div>;
  const m = stand.moeglichkeit;
  const plan = daten?.plaene[basis];
  const laeuft = stand.laeuft;
  const fertigName = adapterName(name || dateiName(quellen.datei ?? quellen.baubot ?? '').replace(/\.jsonl?$/i, '') || 'modell');
  const kannStarten = m.training && stand.bereit && !laeuft && !!plan?.ok && !!daten && !daten.fehler;
  const quelleZeile = (titel: string, zweck: 'ft-datei' | 'ft-baubot', pfad: string | undefined, feld: 'datei' | 'baubot', info: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-40 shrink-0">{titel}</span>
      <span className="flex-1 min-w-40 truncate font-mono text-[12px]" title={pfad}>{pfad ? dateiName(pfad) : <span className="klein">{info}</span>}</span>
      <button className="btn" disabled={laeuft} onClick={() => socket.send({ type: 'dateiWaehlen', zweck })}>Datei wählen …</button>
      {pfad && <button className="btn" disabled={laeuft} onClick={() => setQuellen((q) => ({ ...q, [feld]: undefined }))}>entfernen</button>}
    </div>
  );

  return (
    <div className="space-y-4 text-sm">
      <p className="klein">
        Bring einem lokalen Sprachmodell deinen Stil, dein Wissen oder BauBot-Befehle bei. AIRIS trainiert einen kleinen Zusatz (LoRA-Adapter)
        auf Qwen3.5 und legt ihn als eigenes Modell <code>airis-ft-…</code> an – es erscheint danach in jeder Modellauswahl. Die Daten verlassen den PC nicht;
        nur das Basismodell wird beim ersten Mal von Hugging Face geladen.
      </p>

      {!m.training && (
        <div className="px-3 py-2 rounded-lg border border-warn/50 bg-warn/10 space-y-1">
          <div className="font-medium">Training auf diesem Rechner nicht möglich</div>
          <div>{m.grund}</div>
          {m.hinweis && <div className="klein">{m.hinweis}</div>}
        </div>
      )}

      {m.training && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip">{stand.gpu ?? 'NVIDIA'} · {stand.vramGB} GB</span>
            {stand.bereit ? <span className="chip !text-ok">Feintuning eingerichtet</span> : (
              <button className="btn-primary" disabled={stand.installation.laeuft} onClick={() => socket.send({ type: 'feintuningInstallieren' })}>
                {stand.installation.laeuft ? 'Wird eingerichtet …' : 'Einrichten (Unsloth + PyTorch, ~6 GB)'}
              </button>
            )}
            {stand.installation.text && stand.installation.laeuft && <span className="klein truncate">{stand.installation.text}</span>}
            {stand.installation.fehler && <span className="text-err text-xs">⚠ {stand.installation.fehler}</span>}
          </div>

          <div className="space-y-1.5">
            <div className="font-medium">1. Trainingsdaten (JSONL im Chat-Format)</div>
            {quelleZeile('Eigene Datei', 'ft-datei', quellen.datei, 'datei', '{"messages":[{"role":"user",…},{"role":"assistant",…}]} – auch ShareGPT/Alpaca')}
            {quelleZeile('BauBot training.jsonl', 'ft-baubot', quellen.baubot, 'baubot', 'nicht gefunden – Datei wählen')}
            <label className="flex items-center gap-2"><input type="checkbox" checked={quellen.gedaechtnis} disabled={laeuft}
              onChange={(e) => setQuellen((q) => ({ ...q, gedaechtnis: e.target.checked }))} /> Gedächtnis und Lektionen von AIRIS (was sie über dich weiß und aus Fehlern gelernt hat)</label>
            {daten && (
              <div className="bg-bg/60 border border-line rounded-lg px-3 py-2 space-y-1">
                {daten.fehler && <div className="text-err">⚠ {daten.fehler}</div>}
                {daten.quellen.map((q) => (
                  <div key={q.name}>
                    <b>{q.name}</b>: {q.beispiele} Beispiele{Object.keys(q.formate).length > 0 && <span className="klein"> ({Object.entries(q.formate).map(([f, n]) => `${f} ${n}`).join(', ')})</span>}
                    {q.doppelt > 0 && <span className="klein"> · {q.doppelt} doppelt</span>}
                    {q.fehlerAnzahl > 0 && (
                      <details className="text-warn"><summary className="cursor-pointer">{q.fehlerAnzahl} Zeilen übersprungen</summary>
                        <ul className="klein font-mono">{q.fehler.map((f) => <li key={f.zeile}>Zeile {f.zeile}: {f.grund}</li>)}</ul>
                      </details>
                    )}
                  </div>
                ))}
                {!daten.fehler && <div className="klein">Zusammen {daten.gesamt} Beispiele (~{Math.round(daten.token / 1000)}k Token){daten.pruefung > 0 && `, davon ${daten.pruefung} zur Prüfung zurückgehalten`}.</div>}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="font-medium">2. Basismodell</div>
            <div className="grid gap-1.5 md:grid-cols-3">
              {BASIS_MODELLE.map((b) => {
                const p = daten?.plaene[b.id];
                return (
                  <button key={b.id} disabled={laeuft} onClick={() => setBasis(b.id)}
                    className={`text-left rounded-lg border px-3 py-2 ${basis === b.id ? 'border-accent bg-accent/10' : 'border-line bg-bg/60'}`}>
                    <div className="font-medium flex items-center gap-1.5">{b.name}
                      {p?.knapp && <span className="chip !py-0 !text-warn">knapp</span>}
                      {p && !p.ok && p.grund?.includes('Grafikspeicher') && <span className="chip !py-0 !text-err">zu groß</span>}
                    </div>
                    <div className="klein">{p ? `${p.art === 'lora' ? 'bf16-LoRA' : 'QLoRA 4 Bit'} · ~${p.vramGB} GB` : `QLoRA ~${b.vramQloraGB} GB`} · Download ~{b.downloadGB} GB{stand.basisDa[b.id] ? '' : ` · ${b.ollama} wird geladen`}</div>
                    <div className="klein mt-0.5">{b.hinweis}</div>
                  </button>
                );
              })}
            </div>
            {plan && plan.warnungen.length > 0 && <ul className="text-warn text-xs space-y-0.5">{plan.warnungen.map((w) => <li key={w}>⚠ {w}</li>)}</ul>}
            {plan && !plan.ok && daten && !daten.fehler && <div className="text-err text-xs">⚠ {plan.grund}</div>}
          </div>

          <div className="space-y-1.5">
            <div className="font-medium">3. Name und Optionen</div>
            <div className="flex flex-wrap items-center gap-2">
              <input className="feld !w-56" placeholder="Name, z. B. baubot" value={name} disabled={laeuft} onChange={(e) => setName(e.target.value)} />
              <span className="klein">→ <code>{fertigName}</code></span>
              <label className="flex items-center gap-1.5">Durchläufe
                <select className="feld !w-auto" value={epochen} disabled={laeuft} onChange={(e) => setEpochen(Number(e.target.value))}>
                  <option value={0}>automatisch{plan ? ` (${plan.epochen})` : ''}</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1.5" title="Erzeugt zusätzlich ein eigenständiges Modell (Q8_0), falls das Basismodell in Ollama keine Adapter laden kann. Braucht mehr Platz und Zeit.">
                <input type="checkbox" checked={einbacken} disabled={laeuft} onChange={(e) => setEinbacken(e.target.checked)} /> Adapter einbacken (eigenständiges Modell)
              </label>
            </div>
            <input className="feld" placeholder="Optional: feste System-Anweisung für das neue Modell" value={system} disabled={laeuft || einbacken} onChange={(e) => setSystem(e.target.value)} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!laeuft
              ? <button className="btn-primary" disabled={!kannStarten}
                  onClick={() => { setMeldung(null); socket.send({ type: 'feintuningStarten', auftrag: { name: fertigName, basis, quellen, epochen: epochen || undefined, einbacken, system } }); }}>
                  Training starten
                </button>
              : <button className="btn !text-err" onClick={() => socket.send({ type: 'feintuningAbbrechen' })}>Abbrechen</button>}
            {plan?.ok && !laeuft && <span className="klein">{plan.schritte} Schritte · Beispiele bis {plan.seqLaenge} Token · etwa {dauerMinuten(plan)} min (ohne Download)</span>}
            {!stand.bereit && <span className="klein">Zuerst „Einrichten“.</span>}
          </div>
        </>
      )}

      {(laeuft || stand.phase === 'fertig' || stand.fehler) && (
        <div className="bg-bg/60 border border-line rounded-lg px-3 py-2 space-y-1">
          <div className="flex items-center gap-2">
            <span className={`font-medium ${stand.fehler ? 'text-err' : laeuft ? 'text-accent' : 'text-ok'}`}>{PHASEN[stand.phase] ?? stand.phase}</span>
            {stand.verlust !== undefined && <span className="klein">Verlust {stand.verlust}{stand.pruefverlust !== undefined && ` · Prüfung ${stand.pruefverlust}`}</span>}
          </div>
          {stand.text && <div className="klein truncate" title={stand.text}>{stand.text}</div>}
          {laeuft && stand.schritte > 0 && (
            <div className="h-1.5 bg-line rounded overflow-hidden"><div className="h-full bg-accent anim-streifen transition-[width] duration-500" style={{ width: `${Math.max(2, (stand.schritt / stand.schritte) * 100)}%` }} /></div>
          )}
          {stand.fehler && <div className="text-err text-xs">⚠ {stand.fehler}</div>}
        </div>
      )}
      {meldung && <div className={`px-3 py-2 rounded-lg border text-xs ${meldung.fehler ? 'border-err/50 text-err' : 'border-accent/40 bg-accent/10'}`}>{meldung.text}</div>}

      <div className="space-y-1.5">
        <div className="font-medium">Eigene Modelle</div>
        {stand.modelle.length ? stand.modelle.map((x) => (
          <div key={x.modell} className="flex flex-wrap items-center gap-2 bg-bg/60 border border-line rounded-lg px-3 py-1.5">
            <span className="font-mono text-[12px] flex-1 min-w-48">{x.modell}</span>
            <span className="klein">{BASIS_MODELLE.find((b) => b.id === x.basis)?.name}{x.beispiele ? ` · ${x.beispiele} Beispiele` : ''} · {x.herkunft}{x.eingebacken ? ' · eingebacken' : ''}{x.vorhanden === false ? ' · fehlt in Ollama' : ''}</span>
            <button className="btn" disabled={!x.adapter} title="Adapter-Datei nach ~/AIRIS/Feintuning kopieren (für den Linux-PC)" onClick={() => socket.send({ type: 'feintuningExport', modell: x.modell })}>Adapter exportieren</button>
          </div>
        )) : <div className="klein">Noch keine eigenen Modelle.</div>}
      </div>

      <div className="space-y-1.5">
        <div className="font-medium">Adapter einbinden</div>
        <p className="klein">Einen exportierten Adapter (<code>airis-ft-….qwen3.5-4b.gguf</code>) auf diesem Rechner nutzen – z. B. auf dem Linux-PC. Er wird auf dasselbe Basismodell gesetzt (Ollama bzw. AIRIS-LLM, fehlt es, wird es geladen).</p>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn" disabled={laeuft} onClick={() => socket.send({ type: 'dateiWaehlen', zweck: 'ft-adapter' })}>Adapter wählen …</button>
          {adapter && <>
            <span className="font-mono text-[12px] truncate max-w-64" title={adapter.datei}>{dateiName(adapter.datei)}</span>
            <select className="feld !w-auto" value={adapter.basis ?? ''} onChange={(e) => setAdapter({ ...adapter, basis: (e.target.value || undefined) as BasisId | undefined })}>
              <option value="">Basismodell?</option>{BASIS_MODELLE.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <input className="feld !w-48" value={adapter.name} onChange={(e) => setAdapter({ ...adapter, name: e.target.value })} />
            <button className="btn-primary" disabled={laeuft || !adapter.basis} onClick={() => { setMeldung(null); socket.send({ type: 'feintuningEinbinden', datei: adapter.datei, basis: adapter.basis, name: adapter.name }); }}>Einbinden</button>
          </>}
        </div>
      </div>
    </div>
  );
}
