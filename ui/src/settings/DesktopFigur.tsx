// Einstellungen → Desktop-Figur: AIRIS als animierter Eiswolf auf dem Desktop (Idee nach Capri, eigene Figur).
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';
import type { BegleiterAktion, BegleiterEinstellung, DesktopFaehigkeiten } from '../../../agent-host/src/protocol';
import { WOLF_CSS, WolfFigur } from '../begleiter/WolfFigur';
import { AirisModell, MODELL_CSS } from '../begleiter/AirisModell';
import type { Clip } from '../begleiter/rig/rigLogik';

/** Selbst erfundene Bewegungen: vorführen, löschen, neue ausdenken lassen. */
function EigeneBewegungen({ an }: { an: boolean }) {
  const [clips, setClips] = useState<Record<string, Clip>>({});
  const [wunsch, setWunsch] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    const aus = socket.on((m) => { if (m.type === 'figurAnimationen') { setClips(m.clips); setLaeuft(false); } });
    socket.send({ type: 'figurAnimationen' });
    return aus;
  }, []);
  const namen = Object.keys(clips);
  return (
    <div className="ml-6 space-y-1.5">
      <div className="klein">
        Eigene Bewegungen ({namen.length}): Die Figur denkt sich bei Langeweile selbst welche aus (höchstens eine pro Stunde) – oder du wünschst dir eine.
        Jede wird gegen die Grenzen der Figur geprüft, bevor sie gespeichert wird.
      </div>
      {namen.map((n) => (
        <div key={n} className="flex items-center gap-2 klein">
          <span className="text-fg">{n}</span><span className="flex-1 truncate">{clips[n].beschreibung ?? ''} · {clips[n].dauer} s</span>
          <button className="text-muted hover:text-fg" disabled={!an} onClick={() => socket.send({ type: 'begleiterAktion', aktion: 'animation', text: n })}>vorführen</button>
          <button className="text-muted hover:text-err" onClick={() => socket.send({ type: 'figurAnimationLoeschen', name: n })}>löschen</button>
        </div>
      ))}
      <div className="flex gap-2">
        <input className="feld flex-1" value={wunsch} placeholder="z. B. ein kleiner Siegestanz" onChange={(e) => setWunsch(e.target.value)} />
        <button className="btn" disabled={laeuft} onClick={() => { setLaeuft(true); socket.send({ type: 'figurErfinden', ...(wunsch.trim() ? { wunsch: wunsch.trim() } : {}) }); setWunsch(''); }}>{laeuft ? 'Denkt nach …' : 'Neue Bewegung ausdenken'}</button>
      </div>
    </div>
  );
}

export function DesktopFigurBereich() {
  const [c, setC] = useState<BegleiterEinstellung>({ an: false });
  // Was geht auf diesem System? (Linux/Wayland: keine Fenster-Funktionen – Hinweis statt stiller Wirkungslosigkeit)
  const [faehig, setFaehig] = useState<DesktopFaehigkeiten | null>(null);
  useEffect(() => {
    const aus = socket.on((m) => {
      if (m.type === 'einstellungen') setC(m.einstellungen.begleiter ?? { an: false });
      else if (m.type === 'desktopFaehigkeiten') setFaehig(m.faehig);
    });
    socket.send({ type: 'einstellungen' }); socket.send({ type: 'desktopFaehigkeiten' });
    return aus;
  }, []);
  const stufeMoeglich = (w: 'aus' | 'fenster' | 'sehen') => !faehig || w === 'aus' || (w === 'fenster' ? faehig.aktivesFenster : faehig.sehen);
  const setze = (e: Partial<BegleiterEinstellung>) => { setC((x) => ({ ...x, ...e })); socket.send({ type: 'begleiterSetzen', einstellung: e }); };
  const aktion = (aktion: BegleiterAktion, text?: string) => socket.send({ type: 'begleiterAktion', aktion, text });
  return (
    <div className="space-y-3 text-sm">
      <style>{WOLF_CSS}{MODELL_CSS}</style>
      <div className="flex items-start gap-4">
        <div className="shrink-0 rounded-xl bg-bg/60 p-2">{(c.modell ?? 'cyber') === 'cyber' ? <img src="/figur/cyber/voll.png" alt="AIRIS Cyber" style={{ height: 150, imageRendering: 'pixelated' }} /> : c.modell === 'airis' ? <AirisModell stimmung="ruhe" hoehe={150} themeFarben={c.themeFarben === true} /> : <WolfFigur stimmung="ruhe" pixel={5} />}</div>
        <p className="klein">AIRIS als animierte Figur auf deinem Desktop – in den Farben deines Designs. Sie sitzt unten am Bildschirm oder auf dem aktiven Fenster (Windows), lässt sich ziehen und fallen, antwortet in einer Sprechblase (💬 beim Darüberfahren), sagt Bescheid, wenn der Code-Agent dich braucht oder fertig ist, und schläft ein, wenn lange nichts passiert. Du kannst auch im Chat sagen: „Zeig dich auf meinem Desktop“.</p>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={c.an} onChange={(e) => setze({ an: e.target.checked })} /> Figur auf dem Desktop zeigen</label>
      <div className="flex gap-1.5">
        <button className={`chip ${(c.modell ?? 'cyber') === 'cyber' ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ modell: 'cyber' })}>AIRIS Cyber (Haupt-Avatar)</button>
        <button className={`chip ${c.modell === 'airis' ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ modell: 'airis' })}>AIRIS klassisch</button>
        <button className={`chip ${c.modell === 'eiswolf' ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ modell: 'eiswolf' })}>Pixel-Eiswolf</button>
      </div>
      {(c.modell ?? 'cyber') === 'cyber' && (
        <div className="flex items-center gap-1.5">
          <span className="klein">Darstellung:</span>
          <button className={`chip ${c.darstellung !== '2d' ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ darstellung: '3d' })}>3D-Modell</button>
          <button className={`chip ${c.darstellung === '2d' ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ darstellung: '2d' })}>2D-Figur</button>
        </div>
      )}
      <label className="flex items-center gap-2"><input type="checkbox" checked={c.themeFarben === true} onChange={(e) => setze({ themeFarben: e.target.checked })} /> Farben meines Designs übernehmen (sonst Original-Blau wie im Bild)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!c.laut} onChange={(e) => setze({ laut: e.target.checked })} /> Antworten laut sprechen (lokale Stimme)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={c.lebendig !== false} onChange={(e) => setze({ lebendig: e.target.checked })} /> Lebendige Figur (bewegt Arme, Kopf und Beine, schaut zur Maus, Lippen zur Stimme, tut von selbst Dinge)</label>
      {c.themeFarben === true && c.lebendig !== false && <p className="klein -mt-2 ml-6">Mit „Farben meines Designs“ wird die einfache Figur gezeigt.</p>}
      <EigeneBewegungen an={c.an} />
      <label className="flex items-center gap-2"><input type="checkbox" checked={c.hoeren !== false} onChange={(e) => setze({ hoeren: e.target.checked })} /> Immer auf „Hey AIRIS“ hören, solange die Figur da ist</label>
      <label className="flex items-center gap-2 ml-6"><input type="checkbox" checked={c.hoerTon !== false} onChange={(e) => setze({ hoerTon: e.target.checked })} /> Kurzer Ton, wenn sie zuhört</label>
      <label className="flex items-center gap-2 ml-6"><input type="checkbox" checked={c.unterbrechen !== false} onChange={(e) => setze({ unterbrechen: e.target.checked })} /> Ich darf sie unterbrechen, während sie spricht (mit Lautsprechern evtl. aus, falls sie sich selbst hört)</label>
      <div className="flex flex-wrap items-center gap-1.5 ml-6">
        <span className="klein" title="Ein eigener Weckwort-Detektor (openWakeWord) prüft jede Äußerung, bevor sie erkannt wird – „Hey Iris“ und normales Reden lösen dann nichts aus. Einrichten: Einstellungen → Modelle & Downloads.">Weckwort-Erkennung:</span>
        {([['niedrig', 'Streng'], ['mittel', 'Normal'], ['hoch', 'Empfindlich'], ['aus', 'Aus (nur Text)']] as const).map(([w, t]) => (
          <button key={w} className={`chip ${(c.weckwort ?? 'mittel') === w ? '!text-accent !border-accent' : ''}`} onClick={() => setze({ weckwort: w })}>{t}</button>
        ))}
      </div>
      <p className="klein -mt-2 ml-6">Reagiert sie nicht auf dein „Hey AIRIS“, stell „Empfindlich“ ein; springt sie zu oft an, „Streng“. Gilt auch für den Mikrofon-Knopf im Hauptfenster.</p>
      <p className="klein -mt-2 ml-6">Sag z. B. „Hey AIRIS, öffne den Rechner“ oder „Hey AIRIS, installiere VLC“. Sie erledigt das mit Werkzeugen, prüft das Ergebnis und versucht es bei einem Fehler auf anderem Weg (mit Websuche). Lesen, Suchen und Öffnen darf sie frei; Installieren, Löschen und Änderungen fragt sie vorher („Ja, bestätigen“ oder Knopf). „Hey AIRIS, stopp“ bricht ab. Mikrofon und Spracherkennung bleiben auf diesem PC.</p>
      <div className="space-y-1">
        <div className="text-sm">Bildschirm-Wahrnehmung <span className="klein">(freiwillig, Standard aus)</span></div>
        {([['aus', 'Aus – sie weiß nichts von deinem Bildschirm'], ['fenster', 'Nur das aktive Fenster: Programm und Titel (kein Bild)'], ['sehen', 'Auch hinschauen, wenn ich sie darum bitte („Schau mal“, „Was ist das für ein Fehler?“)']] as const).map(([w, t]) => (
          <label key={w} className={`flex items-center gap-2 ml-2 ${stufeMoeglich(w) ? '' : 'opacity-50'}`}><input type="radio" name="bildschirm" disabled={!stufeMoeglich(w)} checked={(c.bildschirm ?? 'aus') === w} onChange={() => setze({ bildschirm: w })} /> {t}</label>
        ))}
        {faehig?.grund && <p className="klein ml-2 text-warn">{faehig.grund}</p>}
        <p className="klein ml-2">Sie schaut nur, wenn du sie ansprichst – nie dauernd. Ein Bild zeigt nur das aktive Fenster, wird von ihrem eigenen Modell auf diesem PC ausgewertet und sofort gelöscht (ein Auge an der Figur zeigt, dass sie hingeschaut hat). Private Fenster (Passwort-Manager, Banking, Inkognito/InPrivate) schaut sie nie an.</p>
      </div>
      <label className={`flex items-center gap-2 ${faehig && !faehig.vollbild ? 'opacity-50' : ''}`} title={faehig && !faehig.vollbild ? 'Gibt es nur unter Windows' : undefined}><input type="checkbox" disabled={!!faehig && !faehig.vollbild} checked={c.vollbildAusblenden !== false} onChange={(e) => setze({ vollbildAusblenden: e.target.checked })} /> Bei Vollbild (Video, Spiel) Platz machen: ausblenden und danach wieder auftauchen{faehig && !faehig.vollbild ? ' (nur Windows)' : ''}</label>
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
