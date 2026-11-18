// Rückfragen des Code-Agenten (AskUserQuestion) und Plan-Freigabe (ExitPlanMode) – wie in Claude Code.
import { useState } from 'react';
import type { PermissionMode } from '../../../agent-host/src/protocol';
import { Md } from '../code/Md';
import type { PermissionReq } from './PermissionPrompt';

interface Frage { question: string; header?: string; multiSelect?: boolean; options: { label: string; description?: string }[] }

export interface RueckfrageAntwort { antworten?: Record<string, string>; modus?: PermissionMode }
type Antwort = (d: 'allow' | 'deny', msg?: string, extra?: RueckfrageAntwort) => void;

/** Fragen mit Auswahlknöpfen; „Andere …“ erlaubt eine freie Antwort. Ergebnis: Frage → Antwort (Mehrfachwahl mit Komma). */
export function Rueckfrage({ req, onAnswer }: { req: PermissionReq; onAnswer: Antwort }) {
  const fragen: Frage[] = Array.isArray(req.input.questions) ? req.input.questions : [];
  const [wahl, setWahl] = useState<Record<string, string[]>>({});
  const [frei, setFrei] = useState<Record<string, string>>({});
  const fertig = fragen.every((f) => (wahl[f.question]?.length ?? 0) > 0 || (frei[f.question] ?? '').trim());
  const klick = (f: Frage, label: string) => setWahl((w) => {
    const alt = w[f.question] ?? [];
    return { ...w, [f.question]: f.multiSelect ? (alt.includes(label) ? alt.filter((x) => x !== label) : [...alt, label]) : [label] };
  });
  const senden = () => onAnswer('allow', undefined, {
    antworten: Object.fromEntries(fragen.map((f) => [f.question, [...(wahl[f.question] ?? []), ...((frei[f.question] ?? '').trim() ? [frei[f.question].trim()] : [])].join(', ')])),
  });
  return (
    <div className="border border-accent/60 rounded-lg bg-panel overflow-hidden">
      <div className="px-3 py-2 border-b border-line text-sm font-semibold">❓ Der Agent hat {fragen.length > 1 ? 'Fragen' : 'eine Frage'}</div>
      <div className="px-3 py-2 space-y-3">
        {fragen.map((f) => (
          <div key={f.question}>
            <div className="text-sm mb-1.5">{f.header && <span className="chip !cursor-default mr-1.5">{f.header}</span>}{f.question}</div>
            <div className="flex flex-wrap gap-1.5">
              {f.options.map((o) => (
                <button key={o.label} title={o.description} onClick={() => klick(f, o.label)}
                  className={`chip ${(wahl[f.question] ?? []).includes(o.label) ? '!text-accent !border-accent' : ''}`}>{o.label}</button>
              ))}
            </div>
            <input value={frei[f.question] ?? ''} onChange={(e) => setFrei((x) => ({ ...x, [f.question]: e.target.value }))}
              placeholder="Andere Antwort …" className="mt-1.5 w-full bg-bg border border-line rounded px-2 py-1 text-sm outline-none focus:border-accent" />
          </div>
        ))}
      </div>
      <div className="px-3 py-2 border-t border-line flex gap-2 text-sm">
        <button className="btn-primary" disabled={!fertig} onClick={senden}>Antworten</button>
        <button className="btn" onClick={() => onAnswer('deny', 'Der Nutzer möchte die Frage nicht beantworten – entscheide selbst sinnvoll und sag kurz, wofür du dich entschieden hast.')}>Selbst entscheiden lassen</button>
      </div>
    </div>
  );
}

/** Plan aus dem Plan-Modus freigeben: umsetzen (Edits automatisch / jede Änderung fragen) oder weiter planen. */
export function PlanFreigabe({ req, onAnswer }: { req: PermissionReq; onAnswer: Antwort }) {
  const [weiter, setWeiter] = useState(false);
  const [text, setText] = useState('');
  const plan = typeof req.input.plan === 'string' ? req.input.plan : '';
  return (
    <div className="border border-plan/60 rounded-lg bg-panel overflow-hidden">
      <div className="px-3 py-2 border-b border-line text-sm font-semibold">📋 Plan zur Freigabe</div>
      <div className="px-3 py-2 max-h-[45vh] overflow-auto text-sm">{plan ? <Md text={plan} /> : <span className="text-muted">Der Agent ist mit dem Planen fertig.</span>}</div>
      <div className="px-3 py-2 border-t border-line">
        {!weiter ? (
          <div className="flex flex-wrap gap-2 text-sm">
            <button className="btn-primary" onClick={() => onAnswer('allow', undefined, { modus: 'acceptEdits' })}>Umsetzen – Änderungen automatisch</button>
            <button className="btn" onClick={() => onAnswer('allow', undefined, { modus: 'default' })}>Umsetzen – jede Änderung fragen</button>
            <button className="btn" onClick={() => setWeiter(true)}>Weiter planen …</button>
          </div>
        ) : (
          <div className="flex gap-2">
            <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Was soll am Plan anders sein?"
              className="flex-1 bg-bg border border-line rounded px-2 py-1 text-sm resize-none h-16 outline-none focus:border-accent" />
            <button className="btn" onClick={() => onAnswer('deny', text || 'Bitte den Plan noch einmal überarbeiten.')}>Zurück an den Agenten</button>
          </div>
        )}
      </div>
    </div>
  );
}
