// Übersicht: welches Modell jedes Fenster auf welcher Aufwand-Stufe benutzt (katalog.ts), mit Ladeknopf für fehlende.
import { KATALOG, BILD_KATALOG, BILD_NAMEN, ohneLatest, type Sprachmodell } from '../../../agent-host/src/katalog';
import type { Aufwand } from '../../../agent-host/src/protocol';
import { useApp } from '../shell/app';
import { socket } from '../lib/socket';
import { IDownload, IHaken } from '../ui/icons';

const STUFEN: { id: Aufwand; name: string }[] = [{ id: 'niedrig', name: 'Niedrig' }, { id: 'mittel', name: 'Mittel' }, { id: 'hoch', name: 'Hoch' }, { id: 'max', name: 'Max' }];

function ModellZelle({ m }: { m: Sprachmodell }) {
  const app = useApp();
  const da = app.models.some((x) => [m.variante, m.quelle].includes(ohneLatest(x.name)));
  const pull = app.pulls.find((p) => p.tag === m.quelle);
  return (
    <div>
      <div className="font-medium">{m.name}</div>
      {da ? <span className="text-ok text-xs flex items-center gap-1"><IHaken />da</span>
        : pull?.laeuft ? <span className="klein">{pull.gesamt ? `${Math.round((pull.geladen / pull.gesamt) * 100)} %` : pull.text}</span>
        : <button className="text-xs text-accent flex items-center gap-1" onClick={() => socket.send({ type: 'sprachmodellLaden', quelle: m.quelle })}><IDownload groesse={12} />laden ({m.gb} GB)</button>}
    </div>
  );
}

export function KatalogBereich() {
  return (
    <div className="space-y-3 text-sm">
      <p className="klein">Pro Fenster und Aufwand-Stufe arbeitet genau <b>ein</b> Hauptmodell. Chat darf alles (auch Bilder, Videos, Anime), Code nur Code-Modelle, Bilder nur Bildmodelle. Ab „Mittel“ dürfen Chat und Code selbstständig Unteragenten starten (mit demselben Modell; bei mehreren GPUs gleichzeitig). Fehlt ein Modell, lädt AIRIS es beim ersten Benutzen automatisch.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-separate border-spacing-y-1">
          <thead><tr className="klein"><th className="pr-3">Fenster</th>{STUFEN.map((s) => <th key={s.id} className="pr-3">{s.name}</th>)}</tr></thead>
          <tbody>
            {(['chat', 'code'] as const).map((f) => (
              <tr key={f} className="align-top">
                <td className="pr-3 font-medium">{f === 'chat' ? 'Chat' : 'Code'}</td>
                {STUFEN.map((s) => {
                  const st = KATALOG[f][s.id];
                  return <td key={s.id} className="pr-3 py-1"><ModellZelle m={st.modell} /><div className="klein">{st.denken === 'aus' ? 'ohne Denken' : st.denken === 'auto' ? 'denkt bei Bedarf' : `denkt (${Math.round(st.denkBudget / 1024)}K)`}{st.unteragenten ? ` · ${st.unteragenten} Unteragent${st.unteragenten > 1 ? 'en' : ''}` : ''}</div></td>;
                })}
              </tr>
            ))}
            <tr className="align-top">
              <td className="pr-3 font-medium">Bilder</td>
              {STUFEN.map((s) => {
                const b = BILD_KATALOG[s.id];
                return <td key={s.id} className="pr-3 py-1"><div className="font-medium">{BILD_NAMEN[b.bild]}{b.hochskalieren ? ' + SeedVR2' : ''}</div><div className="klein">Anime: {BILD_NAMEN[b.animeBild]} · Video: {BILD_NAMEN[b.video]}</div></td>;
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
