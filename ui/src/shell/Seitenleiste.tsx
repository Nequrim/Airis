// Linke Seitenleiste im Stil der Claude-App: Neu, Suchen, Artefakte, Anpassungen, Mehr + Sitzungsliste.
import { useState } from 'react';
import { socket } from '../lib/socket';
import { useApp, neuerSchluessel, ordnerName } from './app';
import { Aufklapp } from '../ui/Aufklapp';
import { Maskottchen } from '../ui/Maskottchen';
import { IAnpassen, IArtefakte, IMehr, IMuell, IPfote, IPlus, IRakete, IRunter, IStift, ISuche, IUpdate, IZahnrad } from '../ui/icons';
import { useUi } from '../lib/ui';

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

  const neu = () => {
    if (app.modus === 'chat') app.setChatAktiv(neuerSchluessel('c'));
    if (app.modus === 'code') app.setCodeAktiv(neuerSchluessel());
    app.setModus(app.modus);
  };
  const gpu = app.status?.gpu;

  return (
    <aside className="w-64 shrink-0 bg-side border-r border-line flex flex-col min-h-0">
      <nav className="p-2 space-y-0.5">
        <button className="navpunkt" onClick={neu}><IPlus />Neu<kbd className="ml-auto !opacity-40">Strg N</kbd></button>
        <button className="navpunkt" onClick={onSuche}><ISuche />Suchen<kbd className="ml-auto !opacity-40">Strg F</kbd></button>
        <button className={`navpunkt ${app.bereich === 'artefakte' ? 'navpunkt-an' : ''}`} onClick={() => app.setBereich('artefakte')}><IArtefakte />Artefakte</button>
        <button className={`navpunkt ${app.bereich === 'einstellungen' ? 'navpunkt-an' : ''}`} onClick={() => app.setBereich('einstellungen')}><IAnpassen />Anpassungen</button>
        <Aufklapp richtung="unten" className="navpunkt" knopf={<><IMehr />Mehr</>}>
          {(schliessen) => <>
            <button className="menuepunkt" onClick={() => { app.setBereich('kid'); schliessen(); }}><IPfote groesse={15} />AIRIS-KID</button>
            <button className="menuepunkt" onClick={() => { app.setBereich('vorschau'); schliessen(); }}><IRakete groesse={15} />Vorschau & Prozesse</button>
            <button className="menuepunkt" onClick={() => { app.setBereich('einstellungen'); schliessen(); }}><IUpdate groesse={15} />Updates</button>
          </>}
        </Aufklapp>
      </nav>

      <div className="px-2 mt-2 flex-1 min-h-0 flex flex-col">
        <button className="px-2.5 py-1 text-[11.5px] text-muted hover:text-fg flex items-center gap-1 w-fit" onClick={() => setZu(!zu)}>
          {app.modus === 'bilder' ? 'Letzte Prompts' : app.modus === 'code' && app.projekt ? ordnerName(app.projekt) : 'Dieser Computer'}
          <IRunter groesse={12} className={zu ? '-rotate-90' : ''} />
        </button>
        {!zu && (
          <div className="overflow-y-auto min-h-0 flex-1 pb-2 space-y-px">
            {zeilen.map((z) => <Sitzung key={z.id} z={z} />)}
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
          <div className="text-[11px] text-muted truncate flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full ${!app.verbunden ? 'bg-err' : app.status?.ollama === false ? 'bg-warn' : 'bg-ok'}`} />
            {!app.verbunden ? 'Backend getrennt' : app.status?.ollama === false ? 'Ollama aus' : gpu ? `GPU ${gpu.util}% · ${(gpu.usedMiB / 1024).toFixed(1)}/${(gpu.totalMiB / 1024).toFixed(0)} GB` : 'bereit'}
          </div>
        </div>
        <button className="rundknopf hover:bg-hover text-muted hover:text-fg" title="Anpassungen" onClick={() => app.setBereich('einstellungen')}><IZahnrad /></button>
      </div>
    </aside>
  );
}
