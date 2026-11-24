// AIRIS-KID-Tab: eigene Welt mit Avatar-Bühne, Chat, Wissen, Agenten, Regeln, Modellen und Einstellungen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { kidApi, type Nachricht, type Zustand } from './api';
import { AvatarBild, istEmotion, useAvatar } from './Avatar';
import { KidChat } from './KidChat';
import { KidWissen } from './KidWissen';
import { KidAgenten } from './KidAgenten';
import { KidModelle } from './KidModelle';
import { KidEinstellungen } from './KidEinstellungen';
import { KidRegeln } from './KidRegeln';
import { vorwaermen } from '../lib/vorlesen';
import { KidKamera, type KameraSteuerung } from './KidKamera';

type Sub = 'chat' | 'wissen' | 'agenten' | 'regeln' | 'modelle' | 'einstellungen';
const SUBS: { id: Sub; name: string; icon: string }[] = [
  { id: 'chat', name: 'Chat', icon: '💬' },
  { id: 'wissen', name: 'Wissen', icon: '🧠' },
  { id: 'agenten', name: 'Agenten', icon: '🤖' },
  { id: 'regeln', name: 'Regeln', icon: '✌️' },
  { id: 'modelle', name: 'Modelle', icon: '📦' },
  { id: 'einstellungen', name: 'Einstellungen', icon: '⚙️' },
];
const GROESSE = { S: 0.55, M: 0.8, L: 1 } as const;

let nid = 0;
export const nachrichtId = () => `n${++nid}`;

export function KidTab({ sichtbar }: { sichtbar: boolean }) {
  const [sub, setSub] = useState<Sub>(() => { try { return (localStorage.getItem('kid.sub') as Sub) || 'chat'; } catch { return 'chat'; } });
  const [z, setZ] = useState<Zustand | null>(null);
  const [fehler, setFehler] = useState('');
  const [verlauf, setVerlauf] = useState<Nachricht[]>([]);
  const [panelAuf, setPanelAuf] = useState(true);
  const seit = useRef(0);
  const erster = useRef(true);
  const kamera = useRef<KameraSteuerung | null>(null);
  const [kameraAn, setKameraAn] = useState(false);

  const e = z?.einstellungen ?? {};
  const schlaeft = !!z?.agenten.some((a) => a.rolle === 'schlaf' && (a.status === 'läuft' || a.status === 'wartet'));
  const avatar = useAvatar({ an: e.stimme_an ?? true, name: e.stimme_name, tonhoehe: e.stimme_tonhoehe, tempo: e.stimme_tempo }, schlaeft);
  const groesse = (e.avatar_groesse as keyof typeof GROESSE) ?? 'M';

  const fuegeHinzu = useCallback((neu: Nachricht[], vorlesen = true) => {
    if (!neu.length) return;
    setVerlauf((v) => [...v, ...neu.map((n) => ({ ...n, _id: nachrichtId() }))].slice(-400));
    const letzte = [...neu].reverse().find((n) => n.von !== 'du' && (n.text || n.emotion));
    if (letzte) {
      avatar.zeige(istEmotion(letzte.emotion) ? letzte.emotion : 'neutral');
      if (vorlesen && letzte.text && letzte.art !== 'hilfe') avatar.sprich(letzte.text);
    }
  }, [avatar]);

  const aktualisieren = useCallback(async () => {
    try {
      const neu = await kidApi<Zustand>(`/api/zustand?seit=${seit.current}`);
      setZ(neu);
      setFehler('');
      if (erster.current) {
        erster.current = false;
        const g = neu.gehirn, st = g.stufe;
        fuegeHinzu([{
          von: 'ki', art: 'gelernt', emotion: 'winken',
          text: g.erinnerungen + g.fakten === 0
            ? `Hallo! Ich bin ${g.name}. 👶 Ich weiß noch gar nichts – bring mir etwas bei! Schreib einfach los, oder tippe /hilfe.`
            : `Hallo, ich bin wieder wach! ${st.emoji} Ich bin jetzt ${st.name} und kenne ${g.erinnerungen} Antworten und ${g.fakten} Fakten.`,
        }], false);
      } else {
        const ev = neu.ereignisse.filter((x) => x.id > seit.current);
        fuegeHinzu(ev.map((x) => ({ von: 'ereignis' as const, art: x.art, text: x.text, emotion: x.emotion })), false);
      }
      if (neu.ereignisse.length) seit.current = Math.max(seit.current, neu.ereignisse[neu.ereignisse.length - 1].id);
    } catch (err) {
      setFehler(String((err as Error).message));
    }
  }, [fuegeHinzu]);

  // Nur EIN Abfrage-Takt: useAvatar liefert bei jedem Rendern ein neues Objekt, damit auch eine neue
  // aktualisieren-Funktion – hinge der Effekt daran, liefe die Abfrage in einer Endlosschleife (0.10: hunderte pro Sekunde).
  // AIRIS-Anime-Stimme beim Öffnen von KID vorwärmen (nur wenn sichtbar – KID ist immer im Hintergrund geladen) (sonst ~40–50 s bis zur ersten gesprochenen Antwort)
  useEffect(() => { if (sichtbar && e.stimme_an !== false && !e.stimme_name) vorwaermen(); }, [sichtbar, e.stimme_an, e.stimme_name]);

  const aktualisierenRef = useRef(aktualisieren);
  aktualisierenRef.current = aktualisieren;
  useEffect(() => {
    void aktualisierenRef.current();
    const t = window.setInterval(() => { if (!document.hidden) void aktualisierenRef.current(); }, 2000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => { try { localStorage.setItem('kid.sub', sub); } catch { /* egal */ } }, [sub]);

  const g = z?.gehirn;
  const st = g?.stufe;
  const aktiveAgenten = z?.agenten.filter((a) => a.status === 'läuft' || a.status === 'wartet').length ?? 0;

  return (
    <div className="h-full flex min-h-0">
      {/* Mitte: schlanke Kopfzeile (Profil, Bereiche, Status) + aktiver Bereich – statt einer dritten Seitenleiste */}
      <main className="flex-1 min-w-0 flex flex-col">
        <div className="shrink-0 flex items-center gap-4 px-4 h-14 border-b border-line">
          <div className="flex items-center gap-2.5 min-w-0"
            title={`${g?.erinnerungen ?? '–'} Antworten · ${g?.fakten ?? '–'} Fakten · ${g?.wortschatz ?? '–'} Wörter · ${aktiveAgenten ?? '–'} Agenten`}>
            <div className="w-9 h-9 rounded-xl bg-kid pixelrand overflow-hidden grid place-items-end shrink-0">
              <img src="/kid/avatar/frames/01_neutral.png" alt="" className="pixelig w-9 translate-y-0.5" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-semibold text-sm truncate">{g?.name ?? 'AIRIS-KID'} <span className="text-xs text-gold font-normal">{st ? `${st.emoji} ${st.name}` : ''}</span></div>
              {st && (
                <div className="flex items-center gap-1.5 mt-1" title={st.naechste ? `${st.punkte} / ${st.naechste_ab} Punkte bis ${st.naechste}` : 'Voll ausgewachsen 🌟'}>
                  <div className="w-24 h-1 rounded-full bg-bg overflow-hidden"><div className="h-full bg-gradient-to-r from-accent to-gold" style={{ width: `${Math.round(st.fortschritt * 100)}%` }} /></div>
                </div>
              )}
            </div>
          </div>
          <nav className="flex items-center gap-0.5 bg-bg/70 rounded-xl p-0.5 border border-line/60 overflow-x-auto">
            {SUBS.map((s) => (
              <button key={s.id} onClick={() => setSub(s.id)} className={`segment whitespace-nowrap ${sub === s.id ? 'segment-an' : ''}`}>
                <span className="text-[13px]">{s.icon}</span>{s.name}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-xs shrink-0">
            {kameraAn && <button className="text-err font-semibold" title="Kamera ausschalten" onClick={() => kamera.current?.aus()}>🔴 Kamera aus</button>}
            {e.erwachsen && <span className="text-err">🔞 18+</span>}
            {fehler && <span className="text-warn max-w-[220px] truncate" title={fehler}>⚠ {fehler}</span>}
            <span className="flex items-center gap-1.5 text-muted" title={z?.ollama.version ? 'Sprachmodell-Dienst läuft' : 'Sprachmodell-Dienst nicht gestartet'}>
              <span className={`w-2 h-2 rounded-full ${z?.ollama.version ? 'bg-ok' : 'bg-warn'}`} />
              {z?.ollama.chat_modell ? z.ollama.chat_modell.replace(/:latest$/, '') : fehler ? 'startet …' : 'eigenes Gehirn'}
            </span>
          </div>
        </div>
        {sub === 'chat' && <KidChat z={z} verlauf={verlauf} fuegeHinzu={fuegeHinzu} avatar={avatar} aktualisieren={aktualisieren} kamera={kamera} />}
        {sub === 'wissen' && <KidWissen z={z} aktualisieren={aktualisieren} />}
        {sub === 'agenten' && <KidAgenten z={z} aktualisieren={aktualisieren} />}
        {sub === 'regeln' && <KidRegeln z={z} aktualisieren={aktualisieren} />}
        {sub === 'modelle' && <KidModelle z={z} aktualisieren={aktualisieren} />}
        {sub === 'einstellungen' && <KidEinstellungen z={z} aktualisieren={aktualisieren} />}
      </main>

      {/* Rechts: Avatar-Bühne mit Kamera */}
      {panelAuf ? (
        <aside className="w-[340px] shrink-0 border-l border-line bg-kid schneefall animate-schnee flex flex-col min-h-0 relative">
          <div className="flex items-center gap-1 p-2 text-xs">
            {(['S', 'M', 'L'] as const).map((s) => (
              <button key={s} onClick={() => kidApi('/api/einstellungen', { avatar_groesse: s }).then(aktualisieren)}
                className={`px-1.5 rounded ${groesse === s ? 'bg-accent/25 text-accent' : 'text-muted hover:text-fg'}`}>{s}</button>
            ))}
            <button className="ml-auto text-muted hover:text-fg" title={e.stimme_an === false ? 'Stimme an' : 'Stimme aus'}
              onClick={() => { avatar.stoppe(); void kidApi('/api/einstellungen', { stimme_an: e.stimme_an === false }).then(aktualisieren); }}>
              {e.stimme_an === false ? '🔇' : '🔊'}
            </button>
            <button className="text-muted hover:text-fg" title="Einklappen" onClick={() => setPanelAuf(false)}>⟩</button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center overflow-hidden">
            <AvatarBild a={avatar} faktor={GROESSE[groesse] ?? 0.8} rot={kameraAn} />
          </div>
          <KidKamera aktiv={sichtbar} z={z} avatar={avatar} fuegeHinzu={fuegeHinzu} steuerung={kamera} onAn={setKameraAn} />
        </aside>
      ) : (
        <button className="w-8 shrink-0 border-l border-line bg-kid text-muted hover:text-fg" onClick={() => setPanelAuf(true)} title="Avatar zeigen">⟨</button>
      )}
    </div>
  );
}
