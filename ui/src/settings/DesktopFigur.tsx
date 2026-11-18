// Einstellungen → Desktop-Figur: AIRIS als animierter Eiswolf auf dem Desktop (Idee nach Capri, eigene Figur).
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { BegleiterAktion, BegleiterEinstellung } from '../../../agent-host/src/protocol';
import { WOLF_CSS, WolfFigur } from '../begleiter/WolfFigur';
import { AirisModell, MODELL_CSS } from '../begleiter/AirisModell';

export function DesktopFigurBereich() {
  const [c, setC] = useState<BegleiterEinstellung>({ an: false });
  useEffect(() => {
    const aus = socket.on((m) => { if (m.type === 'einstellungen') setC(m.einstellungen.begleiter ?? { an: false }); });
    socket.send({ type: 'einstellungen' });
    return aus;
  }, []);
  const setze = (e: Partial<BegleiterEinstellung>) => { setC((x) => ({ ...x, ...e })); socket.send({ type: 'begleiterSetzen', einstellung: e }); };
  const aktion = (aktion: BegleiterAktion, text?: string) => socket.send({ type: 'begleiterAktion', aktion, text });
  return (
    <div className="space-y-3 text-sm">
      <style>{WOLF_CSS}{MODELL_CSS}</style>
      <div className="flex items-start gap-4">
        <div className="shrink-0 rounded-xl bg-bg/60 p-2">{(c.modell ?? 'airis') === 'airis' ? <AirisModell stimmung="ruhe" hoehe={150} themeFarben={c.themeFarben === true} /> : <WolfFigur stimmung="ruhe" pixel={5} />}</div>
        <p className="klein">AIRIS als animierte Figur auf deinem Desktop – in den Farben deines Designs. Sie sitzt unten am Bildschirm oder auf dem aktiven Fenster (Windows), lässt sich ziehen und fallen, antwortet in einer Sprechblase (💬 beim Darüberfahren), sagt Bescheid, wenn der Code-Agent dich braucht oder fertig ist, und schläft ein, wenn lange nichts passiert. Du kannst auch im Chat sagen: „Zeig dich auf meinem Desktop“.</p>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={c.an} onChange={(e) => setze({ an: e.target.checked })} /> Figur auf dem Desktop zeigen</label>
      <div className="flex gap-1.5">
        <button className={`chip ${(c.modell ?? 'airis') === 'airis' ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ modell: 'airis' })}>AIRIS (Wolfs-Mädchen)</button>
        <button className={`chip ${c.modell === 'eiswolf' ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ modell: 'eiswolf' })}>Pixel-Eiswolf</button>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={c.themeFarben === true} onChange={(e) => setze({ themeFarben: e.target.checked })} /> Farben meines Designs übernehmen (sonst Original-Blau wie im Bild)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!c.laut} onChange={(e) => setze({ laut: e.target.checked })} /> Antworten laut sprechen (lokale Stimme)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!c.durchklicken} onChange={(e) => setze({ durchklicken: e.target.checked })} /> Durchklicken (Hologramm: Mausklicks gehen durch die Figur hindurch)</label>
      <label className="flex items-center gap-2">Größe <input type="range" min={0.6} max={2} step={0.1} value={c.groesse ?? 1} onChange={(e) => setze({ groesse: Number(e.target.value) })} /> <span className="klein">{Math.round((c.groesse ?? 1) * 100)} %</span></label>
      <div className="flex flex-wrap gap-1.5">
        {(['winken', 'tanzen', 'freuen', 'glitch', 'schlafen', 'aufwachen'] as BegleiterAktion[]).map((a) => <button key={a} className="btn" disabled={!c.an} onClick={() => aktion(a)}>{a}</button>)}
        <button className="btn" disabled={!c.an} onClick={() => aktion('sagen', 'Hallo! Schön, dich zu sehen.')}>Hallo sagen</button>
      </div>
      <p className="klein">Die Figur ist ein eigenes Fenster der Desktop-App. Idee nach <a className="underline" href="https://github.com/lachydotmcg/capri-desktop" target="_blank" rel="noreferrer">Capri</a> von Lachy (PolyForm Noncommercial) – eigene Umsetzung, eigene Figur.</p>
    </div>
  );
}
