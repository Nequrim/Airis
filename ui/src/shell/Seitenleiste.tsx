// Linke Seitenleiste: Neu, Suchen, Artefakte, AIRIS-KID, Vorschau, Einstellungen + Verlauf (nach Datum gruppiert).
import { useState } from 'react';
import { socket } from '../lib/socket';
import { useApp, neuerSchluessel, ordnerName } from './app';
import { Maskottchen } from '../ui/Maskottchen';
import { IAnpassen, IArtefakte, IMuell, IPfote, IPlus, IRakete, IRunter, IStift, ISuche, IZahnrad } from '../ui/icons';
import { useUi } from '../lib/ui';
import { SprachsteuerungKnopf } from '../components/SprachsteuerungKnopf';

/** Gruppe für den Verlauf: Heute, Gestern, Letzte 7 Tage, Letzte 30 Tage, Älter */
function gruppe(zeit: number): string {
  const heute = new Date(); heute.setHours(0, 0, 0, 0);
  const t = heute.getTime(), tag = 86_400_000;
  if (zeit >= t) return 'Heute';
  if (zeit >= t - tag) return 'Gestern';
  if (zeit >= t - 7 * tag) return 'Letzte 7 Tage';
  if (zeit >= t - 30 * tag) return 'Letzte 30 Tage';
  return 'Älter';
}

/** Doppelte Einträge (gleicher Titel) – alle bis auf den neuesten. */
function doppelte(zeilen: Zeile[]): Zeile[] {
  const gesehen = new Set<string>();
  return [...zeilen].sort((a, b) => b.zeit - a.zeit).filter((z) => {
    const k = z.titel.trim().toLowerCase();
    if (gesehen.has(k)) return true;
    gesehen.add(k); return false;
  });
}

interface Zeile { id: string; titel: string; zeit: number; aktiv: boolean; waehlen: () => void; umbenennen?: (t: string) => void; loeschen?: () => void }

function Sitzung({ z }: { z: Zeile }) {
  const [edit, setEdit] = useState(false);
  const ui = useUi();
  return (
    <div onClick={z.waehlen} title={z.titel}
      className={`group flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[13.5px] cursor-pointer ${z.aktiv ? 'bg-hover text-fg' : 'text-fg/85 hover:bg-hover/70'}`}>
      {edit ? (
        <input autoFocus defaultValue={z.titel} className="feld !py-0 !px-1.5 text-[13px] flex-1" onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => { if (e.key === 'Enter') { z.umbenennen?.(e.currentTarget.value); setEdit(false); } if (e.key === 'Escape') setEdit(false); }}
          onBlur={() => setEdit(false)} />
      ) : <span className="truncate flex-1">{z.titel}</span>}
      {!edit && (z.umbenennen || z.loeschen) && (
        <span className="hidden group-hover:flex gap-0.5 text-muted shrink-0">
          {z.umbenennen && <button title="Umbenennen" className="p-0.5 hover:text-fg" onClick={(e) => { e.stopPropagation(); setEdit(true); }}><IStift groesse={13} /></button>}
          {z.loeschen && <button title="Löschen" className="p-0.5 hover:text-err" onClick={async (e) => {
            e.stopPropagation();
            const ok = await ui.dialog<boolean>('Löschen?', `„${z.titel}“ wird gelöscht.`, [{ text: 'Abbrechen', wert: false }, { text: 'Löschen', wert: true, art: 'gefahr' }]);
            if (ok) z.loeschen!();
          }}><IMuell groesse={13} /></button>}
        </span>
      )}
    </div>
  );
}

export function Seitenleiste({ onSuche }: { onSuche: () => void }) {
  const app = useApp();
  const [zu, setZu] = useState(false);
  const ui = useUi();

  let zeilen: Zeile[] = [];
  if (app.modus === 'chat') {
    zeilen = app.chats.map((c) => ({
      id: c.id, titel: c.titel, zeit: c.aktualisiert, aktiv: !app.bereich && c.id === app.chatAktiv,
      waehlen: () => { app.setChatAktiv(c.id); app.setModus('chat'); },
      umbenennen: (t) => socket.send({ type: 'chatUmbenennen', id: c.id, titel: t }),
      loeschen: () => { socket.send({ type: 'chatLoeschen', id: c.id }); if (c.id === app.chatAktiv) app.setChatAktiv(neuerSchluessel('c')); },
    }));
  } else if (app.modus === 'code' && app.projekt) {
    const cwd = app.projekt;
    zeilen = (app.sitzungen[cwd] ?? []).map((s) => ({
      id: s.sessionId, titel: s.title, zeit: s.updatedAt, aktiv: !app.bereich && s.sessionId === app.codeAktiv,
      waehlen: () => { app.setCodeAktiv(s.sessionId); app.setModus('code'); },
      umbenennen: (t) => socket.send({ type: 'renameSession', cwd, sessionId: s.sessionId, title: t }),
      loeschen: () => { socket.send({ type: 'deleteSession', cwd, sessionId: s.sessionId }); if (s.sessionId === app.codeAktiv) app.setCodeAktiv(neuerSchluessel()); },
    }));
  } else if (app.modus === 'bilder') {
    const gesehen = new Set<string>();
    zeilen = app.bilder.filter((b) => !gesehen.has(b.prompt) && gesehen.add(b.prompt)).slice(0, 40).map((b) => ({
      id: b.datei, titel: b.prompt, zeit: b.erstellt, aktiv: false,
      waehlen: () => app.schickeAn('bilder', { text: b.prompt }),
    }));
  }

  zeilen.sort((a, b) => b.zeit - a.zeit);
  const dopp = app.modus === 'bilder' ? [] : doppelte(zeilen);

  const neu = () => {
    if (app.modus === 'chat') app.setChatAktiv(neuerSchluessel('c'));
    if (app.modus === 'code') app.setCodeAktiv(neuerSchluessel());
    app.setModus(app.modus);
  };
  const gpu = app.status?.gpu;
  const gpus = app.status?.gpus ?? [];
  const gb = (mib: number, stellen = 1) => (mib / 1024).toFixed(stellen);
  const gpuText = !gpu ? '' : gpus.length > 1
    ? `${gpus.length} GPUs Ø ${gpu.util} % · ${gb(gpu.usedMiB)}/${gb(gpu.totalMiB, 0)} GB`
    : `GPU ${gpu.util}% · ${gb(gpu.usedMiB)}/${gb(gpu.totalMiB, 0)} GB`;
  const aufCpu = (app.status?.loaded ?? []).filter((m) => (m.cpuProzent ?? 0) >= 1);
  const gpuTipp = [
    ...gpus.map((g) => `GPU ${g.index}: ${g.name} – ${g.util} % · ${gb(g.usedMiB)}/${gb(g.totalMiB, 0)} GB`),
    ...aufCpu.map((m) => `${m.name}: ${m.cpuProzent} % auf CPU – langsamer`),
  ].join('\n');

  return (
    <aside className="w-64 shrink-0 bg-side border-r border-line flex flex-col min-h-0">
      <nav className="p-2 space-y-0.5">
        <button className="navpunkt" onClick={neu}><IPlus />Neu<kbd className="ml-auto !opacity-40">Strg N</kbd></button>
        <button className="navpunkt" onClick={onSuche}><ISuche />Suchen<kbd className="ml-auto !opacity-40">Strg F</kbd></button>
        <button className={`navpunkt ${app.bereich === 'artefakte' ? 'navpunkt-an' : ''}`} onClick={() => app.setBereich('artefakte')}><IArtefakte />Artefakte</button>
        <button className={`navpunkt ${app.bereich === 'kid' ? 'navpunkt-an' : ''}`} onClick={() => app.setBereich(app.bereich === 'kid' ? null : 'kid')}><IPfote />AIRIS-KID<kbd className="ml-auto !opacity-40">Strg 4</kbd></button>
        <button className={`navpunkt ${app.bereich === 'vorschau' ? 'navpunkt-an' : ''}`} onClick={() => app.setBereich(app.bereich === 'vorschau' ? null : 'vorschau')}><IRakete />Vorschau<kbd className="ml-auto !opacity-40">Strg 5</kbd></button>
        <button className={`navpunkt ${app.bereich === 'einstellungen' ? 'navpunkt-an' : ''}`} onClick={() => app.setBereich('einstellungen')}><IAnpassen />Einstellungen</button>
      </nav>

      <div className="px-2 mt-2 flex-1 min-h-0 flex flex-col">
        <div className="flex items-center">
          <button className="px-2.5 py-1 text-[11.5px] text-muted hover:text-fg flex items-center gap-1 w-fit" onClick={() => setZu(!zu)}>
            {app.modus === 'bilder' ? 'Letzte Prompts' : app.modus === 'code' && app.projekt ? ordnerName(app.projekt) : 'Verlauf'}
            <IRunter groesse={12} className={zu ? '-rotate-90' : ''} />
          </button>
          {!zu && dopp.length > 0 && (
            <button className="ml-auto mr-1 text-[11px] text-muted hover:text-fg" title="Doppelte Einträge mit gleichem Titel löschen (der neueste bleibt)"
              onClick={async () => {
                const ok = await ui.dialog<boolean>('Aufräumen?', `${dopp.length} doppelte Einträge werden gelöscht. Der jeweils neueste bleibt erhalten.`,
                  [{ text: 'Abbrechen', wert: false }, { text: 'Aufräumen', wert: true, art: 'gefahr' }]);
                if (ok) for (const z of dopp) z.loeschen?.();
              }}>Aufräumen ({dopp.length})</button>
          )}
        </div>
        {!zu && (
          <div className="overflow-y-auto min-h-0 flex-1 pb-2 space-y-px">
            {zeilen.map((z, i) => {
              const g = app.modus === 'bilder' ? '' : gruppe(z.zeit);
              const neueGruppe = g && (i === 0 || gruppe(zeilen[i - 1].zeit) !== g);
              return (
                <div key={z.id}>
                  {neueGruppe && <div className="px-2.5 pt-3 pb-1 text-[11px] text-muted/70 first:pt-1">{g}</div>}
                  <Sitzung z={z} />
                </div>
              );
            })}
            {!zeilen.length && <div className="px-2.5 py-1 text-xs text-muted">
              {app.modus === 'code' && !app.projekt ? 'Wähle unten im Eingabefeld einen Ordner.' : app.modus === 'bilder' ? 'Noch keine Bilder.' : 'Noch keine Gespräche.'}
            </div>}
          </div>
        )}
      </div>

      <div className="border-t border-line p-2 flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-full bg-panel border border-line grid place-items-center"><Maskottchen groesse={20} /></div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[13px]">AIRIS <span className="text-muted">· lokal</span></div>
          <div className="text-[11px] text-muted truncate flex items-center gap-1.5" title={gpuTipp || undefined}>
            <span className={`w-1.5 h-1.5 rounded-full ${!app.verbunden ? 'bg-err' : app.status?.ollama === false ? 'bg-warn' : 'bg-ok'}`} />
            {!app.verbunden ? 'Backend getrennt' : app.status?.ollama === false ? `${app.status?.dienst ?? 'Ollama'} aus` : gpu ? gpuText : 'bereit'}
          </div>
          {app.verbunden && aufCpu.length > 0 && (
            <div className="text-[11px] text-warn truncate" title={gpuTipp}>{Math.max(...aufCpu.map((m) => m.cpuProzent ?? 0))} % auf CPU – langsamer</div>
          )}
          {app.verbunden && app.freiGB != null && app.freiGB < 5 && (
            <button className="block text-[11px] text-warn truncate hover:underline text-left" title="Einstellungen → Speicherplatz: nicht gebrauchte Modelle löschen"
              onClick={() => app.setBereich('einstellungen')}>⚠ Nur {app.freiGB} GB frei – Platte fast voll</button>
          )}
        </div>
        <SprachsteuerungKnopf />
        <button className="rundknopf hover:bg-hover text-muted hover:text-fg" title="Einstellungen" onClick={() => app.setBereich('einstellungen')}><IZahnrad /></button>
      </div>
    </aside>
  );
}
