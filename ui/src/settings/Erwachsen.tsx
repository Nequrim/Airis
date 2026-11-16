// 18+-Modus: Schalter mit Altersbestätigung + Download-Karte für die ungefilterten Modelle.
import { useApp } from '../shell/app';
import { useUi } from '../lib/ui';
import { socket } from '../lib/socket';
import { MODELLE_18 } from '../../../agent-host/src/modelle18';
import { IDownload, IHaken } from '../ui/icons';

const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;

export const REGELN = [
  'Nur für volljährige Nutzer (18+).',
  'Alle dargestellten Personen sind erwachsen und fiktiv – Inhalte mit Minderjährigen werden immer blockiert.',
  'Keine Deepfakes oder sexualisierten Inhalte echter Personen.',
  'Alles läuft lokal; erzeugte 18+-Bilder/Videos werden ausgeblendet, sobald der Modus aus ist.',
];

/** Knopf für die Titelzeile. */
export function ErwachsenKnopf() {
  const app = useApp();
  const ui = useUi();
  const umschalten = async () => {
    if (app.erwachsen) return app.setzeErwachsen(false);
    if (!app.bestaetigt) {
      const ok = await ui.dialog<boolean>('18+-Modus einschalten?', (
        <div className="space-y-2 text-sm">
          <p>Im 18+-Modus nutzt AIRIS ungefilterte („abliterated“) Sprachmodelle sowie einen ungefilterten Bild-Encoder und erlaubt Inhalte für Erwachsene.</p>
          <ul className="list-disc pl-5 space-y-0.5">{REGELN.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      ), [{ text: 'Abbrechen', wert: false }, { text: 'Ich bin volljährig – einschalten', wert: true, art: 'gefahr' }]);
      if (!ok) return;
    }
    app.setzeErwachsen(true);
  };
  return (
    <button onClick={() => void umschalten()} title={app.erwachsen ? '18+-Modus ausschalten' : '18+-Modus: ungefilterte Modelle für Chat, Code, Bilder und Videos'}
      className={`px-2.5 h-7 rounded-lg text-xs font-semibold border transition ${app.erwachsen ? 'border-err bg-err/20 text-err' : 'border-line text-muted hover:text-fg'}`}>
      18+
    </button>
  );
}

/** Karte in den Anpassungen. */
export function ErwachsenBereich() {
  const app = useApp();
  const st = app.bildStatus;
  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center gap-3">
        <ErwachsenKnopf />
        <span className={app.erwachsen ? 'text-err' : 'text-muted'}>{app.erwachsen ? 'An – Chat, Code, Bilder und Videos nutzen die ungefilterten Modelle.' : 'Aus'}</span>
      </div>
      <ul className="klein list-disc pl-5 space-y-0.5">{REGELN.map((r) => <li key={r}>{r}</li>)}</ul>

      <div>
        <div className="font-medium mb-1.5">Sprachmodelle (Chat & Code) – je nach Aufwand</div>
        <div className="grid gap-2">
          {(Object.entries(MODELLE_18) as [keyof typeof MODELLE_18, (typeof MODELLE_18)[keyof typeof MODELLE_18]][]).map(([k, m]) => {
            const pull = app.pulls.find((p) => p.tag === m.tag);
            const da = app.modelle18[k];
            return (
              <div key={k} className="flex items-center gap-3 bg-bg/60 border border-line rounded-lg px-3 py-2">
                <div className="flex-1 min-w-0">
                  <div>{m.name} <span className="klein">· {k === 'klein' ? 'Aufwand Niedrig' : k === 'mittel' ? 'Aufwand Mittel' : 'Aufwand Hoch/Max'} · ~{m.gb} GB</span></div>
                  {pull?.laeuft && <>
                    <div className="klein">{pull.text}{pull.gesamt ? ` – ${gb(pull.geladen)} / ${gb(pull.gesamt)}` : ''}</div>
                    <div className="h-1 bg-line rounded overflow-hidden mt-1"><div className="h-full bg-err" style={{ width: pull.gesamt ? `${(pull.geladen / pull.gesamt) * 100}%` : '3%' }} /></div>
                  </>}
                  {pull?.fehler && <div className="text-err text-xs">⚠ {pull.fehler}</div>}
                </div>
                {da ? <span className="text-ok flex items-center gap-1 text-xs"><IHaken groesse={14} />geladen</span>
                  : <button className="btn" disabled={pull?.laeuft} onClick={() => socket.send({ type: 'modell18Laden', groesse: k })}><IDownload />Laden</button>}
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <div className="font-medium mb-1.5">Bilder & Videos</div>
        <div className="grid gap-2">
          <PaketZeile titel="Ungefilterter Bild-Encoder (Z-Image, ~2,5 GB)" da={!!st?.erwachsenBereit} paket="bild18" />
          <PaketZeile titel={`Video-KI Wan 2.2 TI2V 5B (~${st?.video?.groesseGB ?? 11} GB)`} da={!!st?.video?.installiert} paket="video" />
        </div>
        {!st?.installiert && <p className="klein mt-1.5">Für den Bild-Encoder zuerst die normale Bild-KI im Bilder-Tab installieren. Die Video-KI geht auch ohne.</p>}
      </div>
    </div>
  );
}

function PaketZeile({ titel, da, paket }: { titel: string; da: boolean; paket: 'bild18' | 'video' }) {
  const st = useApp().bildStatus;
  const inst = st?.installation;
  const laeuft = !!inst?.laeuft && st?.paket === paket;
  return (
    <div className="flex items-center gap-3 bg-bg/60 border border-line rounded-lg px-3 py-2">
      <div className="flex-1 min-w-0">
        <div>{titel}</div>
        {laeuft && <>
          <div className="klein">{inst!.datei} – {gb(inst!.geladen)}{inst!.gesamt ? ` / ${gb(inst!.gesamt)}` : ''}</div>
          <div className="h-1 bg-line rounded overflow-hidden mt-1"><div className="h-full bg-err" style={{ width: inst!.gesamt ? `${(inst!.geladen / inst!.gesamt) * 100}%` : '3%' }} /></div>
        </>}
        {!inst?.laeuft && inst?.fehler && st?.paket === undefined && <div className="text-err text-xs">⚠ {inst.fehler}</div>}
      </div>
      {da ? <span className="text-ok flex items-center gap-1 text-xs"><IHaken groesse={14} />bereit</span>
        : laeuft ? <button className="btn-gefahr" onClick={() => socket.send({ type: 'bildAbbrechen' })}>Abbrechen</button>
          : <button className="btn" disabled={!!inst?.laeuft || (paket === 'bild18' && !st?.installiert)} onClick={() => socket.send({ type: 'paketInstallieren', paket })}><IDownload />Laden</button>}
    </div>
  );
}
