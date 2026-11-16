// Skill-Tree: Äste mit Skills, Stufen/XP, Freischalten, An/Aus, Werkzeuge installieren, Anleitung lesen.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SkillAnsicht, Werkzeug } from '../../../agent-host/src/protocol';
import { socket } from '../lib/socket';
import { useApp } from '../shell/app';
import { Md } from '../code/Md';
import { Maskottchen } from '../ui/Maskottchen';
import { IDownload, IHaken, ISchloss, IX } from '../ui/icons';

const STUFEN = [0, 50, 150, 400, 1000];
const fortschritt = (xp: number, s: number) => (s >= 5 ? 1 : (xp - STUFEN[s - 1]) / (STUFEN[s] - STUFEN[s - 1]));
const WERKZEUG_NAME: Record<string, string> = { blender: 'Blender 5.3', ffmpeg: 'ffmpeg', whisper: 'Spracherkennung (faster-whisper)', godot: 'Godot 4.7 (Spiel-Engine)', internet: 'Internet' };
const gb = (b: number) => `${(b / 1e9).toFixed(2)} GB`;

function Sterne({ n }: { n: number }) {
  return <span className="tracking-[-2px] text-[11px]">{Array.from({ length: 5 }, (_, i) => <span key={i} className={i < n ? 'text-gold' : 'text-line'}>★</span>)}</span>;
}

function Knoten({ s, gewaehlt, onClick }: { s: SkillAnsicht; gewaehlt: boolean; onClick: () => void }) {
  const zustand = !s.frei ? 'gesperrt' : !s.bereit ? 'fehlt' : s.aktiv ? 'aktiv' : 'aus';
  // Stufenaufstieg (oder frisch freigeschaltet): Lichtring um das Symbol
  const vorher = useRef({ stufe: s.stufe, frei: s.frei });
  const [aufstieg, setAufstieg] = useState(0);
  useEffect(() => {
    if (s.stufe > vorher.current.stufe || (s.frei && !vorher.current.frei)) setAufstieg(Date.now());
    vorher.current = { stufe: s.stufe, frei: s.frei };
  }, [s.stufe, s.frei]);
  return (
    <button onClick={onClick} title={s.beschreibung}
      className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-xl border transition ${gewaehlt ? 'border-accent bg-accent/10' : 'border-line bg-panel/70 hover:border-accent/50'} ${zustand === 'gesperrt' ? 'opacity-55' : ''}`}>
      <span className={`relative w-9 h-9 shrink-0 rounded-full grid place-items-center text-lg border-2 ${zustand === 'aktiv' ? 'border-accent bg-accent/15' : zustand === 'fehlt' ? 'border-warn/60' : 'border-line'}`}>
        {zustand === 'gesperrt' ? <ISchloss groesse={15} className="text-muted" /> : <span key={aufstieg} className={aufstieg ? 'anim-plopp' : ''}>{s.icon}</span>}
        {aufstieg > 0 && <span key={`r${aufstieg}`} className="anim-ring" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5"><span className="truncate text-[13px] font-medium">{s.name}</span>{s.frei && <Sterne n={s.stufe} />}</span>
        <span className="block h-1 bg-line rounded overflow-hidden mt-1"><span className="block h-full bg-gradient-to-r from-accent to-gold transition-[width] duration-700 ease-out" style={{ width: `${s.frei ? fortschritt(s.xp, s.stufe) * 100 : 0}%` }} /></span>
        <span className="block text-[10.5px] text-muted mt-0.5">
          {zustand === 'gesperrt' ? (s.manuell ? 'manuell freischalten' : 'gesperrt') : zustand === 'fehlt' ? `braucht ${(s.braucht ?? []).map((b) => WERKZEUG_NAME[b] ?? b).join(', ')}` : zustand === 'aus' ? 'ausgeschaltet' : `${s.xp} XP`}
        </span>
      </span>
    </button>
  );
}

/** Skills eines Astes als Baum (Kinder eingerückt unter ihrem Eltern-Skill). */
function AstBaum({ liste, wahl, setWahl }: { liste: SkillAnsicht[]; wahl: string | null; setWahl: (id: string) => void }) {
  const ids = new Set(liste.map((s) => s.id));
  const wurzeln = liste.filter((s) => !s.eltern || !ids.has(s.eltern));
  const zweig = (s: SkillAnsicht, tiefe: number): React.ReactNode => (
    <div key={s.id} className={!tiefe ? '' : tiefe <= 2 ? 'ml-4 pl-3 border-l-2 border-line/70 relative' : 'ml-1 pl-2 border-l-2 border-line/70 relative'}>
      {tiefe > 0 && <span className="absolute -left-[2px] top-6 w-3 border-t-2 border-line/70" />}
      <div className="py-1"><Knoten s={s} gewaehlt={wahl === s.id} onClick={() => setWahl(s.id)} /></div>
      {liste.filter((k) => k.eltern === s.id).map((k) => zweig(k, tiefe + 1))}
    </div>
  );
  return <>{wurzeln.map((w) => zweig(w, 0))}</>;
}

function WerkzeugKarte({ id }: { id: Werkzeug }) {
  const w = useApp().werkzeuge?.[id];
  if (!w) return null;
  return (
    <div className="flex items-center gap-3 bg-panel/70 border border-line rounded-xl px-3 py-2 min-w-0">
      <div className="flex-1 min-w-0">
        <div className="text-[13px]">{WERKZEUG_NAME[id]} <span className="klein">~{w.gb} GB</span></div>
        {w.laeuft && <>
          <div className="klein truncate">{w.text}{w.gesamt ? ` – ${gb(w.geladen)} / ${gb(w.gesamt)}` : ''}</div>
          <div className="h-1 bg-line rounded overflow-hidden mt-1"><div className="h-full bg-accent anim-streifen transition-[width] duration-500" style={{ width: w.gesamt ? `${(w.geladen / w.gesamt) * 100}%` : '6%' }} /></div>
        </>}
        {w.fehler && !w.laeuft && <div className="text-err text-xs truncate" title={w.fehler}>⚠ {w.fehler}</div>}
      </div>
      {w.installiert ? <span className="text-ok text-xs flex items-center gap-1"><IHaken groesse={14} />bereit</span>
        : <button className="btn" disabled={w.laeuft} onClick={() => socket.send({ type: 'werkzeugInstallieren', werkzeug: id })}><IDownload />{w.laeuft ? 'Lädt …' : 'Installieren'}</button>}
    </div>
  );
}

export function SkillTree() {
  const app = useApp();
  const [wahl, setWahl] = useState<string | null>(null);
  const [anleitung, setAnleitung] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => { socket.send({ type: 'skillBaum' }); }, []);
  useEffect(() => socket.on((m) => { if (m.type === 'skillAnleitung') setAnleitung({ id: m.id, text: m.text }); }), []);
  const s = app.skills.find((x) => x.id === wahl) ?? null;
  useEffect(() => { setAnleitung(null); if (wahl) socket.send({ type: 'skillAnleitung', id: wahl }); }, [wahl]);

  const gesamt = useMemo(() => ({
    stufen: app.skills.filter((x) => x.frei).reduce((a, x) => a + x.stufe, 0),
    xp: app.skills.reduce((a, x) => a + x.xp, 0),
    aktiv: app.skills.filter((x) => x.frei && x.aktiv && x.bereit).length,
    frei: app.skills.filter((x) => x.frei).length,
  }), [app.skills]);

  return (
    <div className="h-full flex min-h-0">
      <div className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-7xl mx-auto px-5 py-5 space-y-5">
          <div className="flex items-center gap-4 flex-wrap">
            <Maskottchen groesse={44} />
            <div>
              <div className="text-xl font-medium">Skill-Tree</div>
              <div className="text-sm text-muted">Skills sammeln XP, wenn die KI sie benutzt. Ab Stufe 2 werden die nächsten frei.</div>
            </div>
            <div className="ml-auto flex gap-5 text-center">
              <div><div className="text-lg font-semibold text-accent">{gesamt.stufen}</div><div className="klein">Gesamtstufe</div></div>
              <div><div className="text-lg font-semibold">{gesamt.xp}</div><div className="klein">XP</div></div>
              <div><div className="text-lg font-semibold">{gesamt.aktiv}<span className="text-muted text-sm">/{app.skills.length}</span></div><div className="klein">aktiv</div></div>
            </div>
          </div>

          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            {(['blender', 'ffmpeg', 'whisper', 'godot'] as const).map((w) => <WerkzeugKarte key={w} id={w} />)}
          </div>

          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))' }}>
            {app.aeste.map((a) => {
              const liste = app.skills.filter((x) => x.ast === a.id);
              return (
                <section key={a.id} className="karte !p-3">
                  <div className="flex items-center gap-2 mb-2 px-1">
                    <span className="text-lg">{a.icon}</span><span className="font-medium">{a.name}</span>
                    <span className="ml-auto klein">{liste.filter((x) => x.frei).length}/{liste.length}</span>
                  </div>
                  <AstBaum liste={liste} wahl={wahl} setWahl={setWahl} />
                </section>
              );
            })}
          </div>
          {app.eigeneSkills.length > 0 && (
            <section className="karte !p-3">
              <div className="font-medium mb-1">Eigene Skills</div>
              <div className="klein">Immer aktiv: {app.eigeneSkills.join(', ')} (Ordner ~/.airis/claude/skills)</div>
            </section>
          )}
        </div>
      </div>

      {s && (
        <aside className="w-[400px] shrink-0 border-l border-line bg-side flex flex-col min-h-0">
          <div className="p-4 border-b border-line space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-2xl">{s.icon}</span>
              <div className="min-w-0"><div className="font-medium truncate">{s.name}</div><div className="klein">{app.aeste.find((a) => a.id === s.ast)?.name}</div></div>
              <button className="ml-auto chip !px-1.5" onClick={() => setWahl(null)}><IX /></button>
            </div>
            <p className="text-sm text-fg/85">{s.beschreibung}</p>
            {s.frei && <div className="flex items-center gap-2 text-sm"><Sterne n={s.stufe} /><span className="klein">Stufe {s.stufe} · {s.xp} XP{s.stufe < 5 ? ` · nächste Stufe bei ${STUFEN[s.stufe]} XP` : ' · Maximum'}</span></div>}
            {!s.frei && s.eltern && !s.manuell && <div className="klein">Wird frei, wenn „{app.skills.find((x) => x.id === s.eltern)?.name}“ Stufe {s.stufeNoetig ?? 2} erreicht.</div>}
            {(s.braucht ?? []).length > 0 && <div className="klein">Braucht: {(s.braucht ?? []).map((b) => WERKZEUG_NAME[b] ?? b).join(', ')}{!s.bereit ? ' – oben installieren' : ''}</div>}
            {(s.werkzeuge ?? []).length > 0 && <div className="klein">Werkzeuge: {(s.werkzeuge ?? []).map((w) => w.replace('mcp__airis__', '')).join(', ')}</div>}
            <div className="flex gap-2 pt-1">
              {!s.frei
                ? <button className="btn-primary" onClick={() => socket.send({ type: 'skillSetzen', id: s.id, freischalten: true })}>🔓 Jetzt freischalten</button>
                : <button className={s.aktiv ? 'btn' : 'btn-primary'} onClick={() => socket.send({ type: 'skillSetzen', id: s.id, aktiv: !s.aktiv })}>{s.aktiv ? 'Ausschalten' : 'Einschalten'}</button>}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <div className="klein mb-2">Anleitung, die die KI bekommt (SKILL.md):</div>
            <div className="md text-[13px]">{anleitung?.id === s.id ? <Md text={anleitung.text.replace(/^---[\s\S]*?---\s*/, '')} /> : '…'}</div>
          </div>
        </aside>
      )}
    </div>
  );
}
