// Schalter für die Sprachsteuerung („AIRIS, …“) in der Statusleiste. Pulsiert, solange das Mikrofon zuhört.
import { setzeHoerTon } from '../lib/hoerTon';
import { useEffect, useState } from 'react';
import { useApp } from '../shell/app';
import { useUi } from '../lib/ui';
import { IMikro } from '../ui/icons';
import { socket } from '../lib/socket';
import { abonniereHoeren, hoertZu, merkeSprachsteuerung, setzeUnterbrechen, sprachsteuerungGemerkt, starteZuhoeren, stoppeZuhoeren, type HoerStand, type Rueckmeldung } from '../lib/sprachsteuerung';

const TEXT: Record<HoerStand['zustand'], string> = {
  aus: 'Sprachsteuerung aus',
  hoert: 'Hört zu – sag „AIRIS, …“',
  nimmt: 'Nimmt auf …',
  erkennt: 'Erkennt …',
  spricht: 'AIRIS spricht – Mikrofon pausiert',
  wartetAufBefehl: 'Ja? Sag deinen Befehl',
};

export function SprachsteuerungKnopf() {
  const app = useApp();
  const ui = useUi();
  const [st, setSt] = useState<HoerStand>({ zustand: 'aus' });
  useEffect(() => abonniereHoeren(setSt), []);
  // Hört die Desktop-Figur schon zu, schweigt das Hauptfenster (sonst würde jeder Befehl doppelt ausgeführt)
  const [figurHoert, setFigurHoert] = useState(false);
  useEffect(() => socket.on((m) => {
    if (m.type !== 'einstellungen') return;
    const b = m.einstellungen.begleiter;
    const hoert = !!b?.an && b.hoeren !== false;
    setzeHoerTon(b?.hoerTon !== false);
    setzeUnterbrechen(b?.unterbrechen !== false);
    setFigurHoert(hoert);
    if (hoert) stoppeZuhoeren();
  }), []);

  const rueck: Rueckmeldung = {
    befehl: (text, angenommen) => {
      if (angenommen) app.setModus('chat');
      // Ohne Empfänger im Chat: Text wenigstens ins Eingabefeld legen
      else app.schickeAn('chat', { text });
    },
    meldung: (text, fehler) => ui.toast(text, fehler),
  };

  const an = async () => {
    try { await starteZuhoeren(rueck); merkeSprachsteuerung(true); }
    catch { ui.toast('Kein Zugriff aufs Mikrofon', true); merkeSprachsteuerung(false); }
  };
  const aus = () => { stoppeZuhoeren(); merkeSprachsteuerung(false); };

  // War sie beim letzten Mal an, still wieder einschalten.
  useEffect(() => {
    if (sprachsteuerungGemerkt() && !hoertZu()) void starteZuhoeren(rueck).catch(() => merkeSprachsteuerung(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (figurHoert) {
    return (
      <button type="button" disabled aria-label="Sprachsteuerung (Desktop-Figur)" title="Die Desktop-Figur hört zu – sag „Hey AIRIS, …“. Einstellungen → Desktop-Figur."
        className="rundknopf relative text-accent opacity-70"><IMikro groesse={17} /></button>
    );
  }
  const aktiv = st.zustand !== 'aus';
  const tipp = `${TEXT[st.zustand]}\n${aktiv ? 'Klick: ausschalten' : 'Klick: einschalten – „AIRIS, …“ oder „Hey AIRIS, …“ steuert den Chat, „Ja, bestätigen“ bestätigt'}\n`
    + 'Alles bleibt lokal: Mikrofon und Spracherkennung laufen nur auf diesem PC.'
    + (st.letzterText ? `\nZuletzt gehört: „${st.letzterText}“` : '')
    + (st.fehler ? `\nFehler: ${st.fehler}` : '');

  return (
    <button type="button" title={tipp} aria-pressed={aktiv} aria-label="Sprachsteuerung"
      onClick={() => (aktiv ? aus() : void an())}
      className={`rundknopf relative ${aktiv ? 'text-accent' : 'hover:bg-hover text-muted hover:text-fg'}`}>
      {aktiv && <span className={`absolute inset-0 rounded-full bg-accent/20 ${st.zustand === 'spricht' ? '' : 'animate-ping'} ${st.zustand === 'nimmt' ? '!bg-err/30' : ''}`} />}
      {st.zustand === 'erkennt'
        ? <span className="w-3.5 h-3.5 rounded-full border-2 border-accent border-t-transparent animate-spin" />
        : <IMikro groesse={17} />}
    </button>
  );
}
