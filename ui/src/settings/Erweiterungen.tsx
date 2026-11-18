// Einstellungen → Agenten & Erweiterungen (wie Claudes /agents und /mcp): eigene Agenten anlegen/bearbeiten/löschen,
// eigene Skills ansehen/löschen, MCP-Server eintragen, Plugins sehen.
import { useEffect, useState } from 'react';
import { socket } from '../lib/socket';

interface Agent { name: string; description: string; prompt: string; tools?: string[]; quelle?: string }
interface Stand {
  agenten: Agent[]; eingebaut: string[]; skills: { name: string; beschreibung: string }[];
  mcp: string; mcpAktiv: string[]; plugins: string[]; pfade: { agenten: string; skills: string; mcp: string; plugins: string }; meldung?: string;
}
const LEER = { name: '', description: '', prompt: '', nurLesen: false };

export function ErweiterungenBereich() {
  const [s, setS] = useState<Stand | null>(null);
  const [neu, setNeu] = useState<typeof LEER | null>(null);
  const [mcp, setMcp] = useState('');
  useEffect(() => {
    const aus = socket.on((m) => { if (m.type === 'erweiterungen') { setS(m as Stand); setMcp(m.mcp); if (m.meldung && /gespeichert/i.test(m.meldung) && !/Nicht/.test(m.meldung)) setNeu(null); } });
    socket.send({ type: 'erweiterungen' });
    return aus;
  }, []);
  if (!s) return <div className="klein">Lade …</div>;
  const speichern = () => neu && socket.send({ type: 'agentSpeichern', agent: { name: neu.name, description: neu.description, prompt: neu.prompt, ...(neu.nurLesen ? { tools: ['Read', 'Grep', 'Glob', 'WebFetch', 'mcp__airis__web_suche', 'mcp__airis__webseite_lesen'] } : {}) } });
  return (
    <div className="space-y-5 text-sm">
      {s.meldung && <div className="px-2.5 py-1.5 rounded-lg bg-accent/10 border border-accent/40">{s.meldung}</div>}

      <section className="space-y-2">
        <h3 className="font-semibold">🤖 Eigene Agenten</h3>
        <p className="klein">Spezialisten mit eigener Anweisung – wie Claudes <code>/agents</code>. Im Code-Fenster nutzt die KI sie über das Agent-Werkzeug, im Chat als Unteragent (Rolle = Name). Du kannst die KI auch einfach bitten: „Erstelle einen Agenten, der …“. Eingebaut: {s.eingebaut.join(', ')}.</p>
        {s.agenten.length ? (
          <ul className="space-y-1">
            {s.agenten.map((a) => (
              <li key={a.name} className="group flex items-start gap-2 px-2.5 py-1.5 rounded-lg bg-bg/60">
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{a.name} {a.quelle === 'projekt' && <span className="chip !cursor-default">Projekt</span>} {a.tools && <span className="klein">· {a.tools.length} Werkzeuge</span>}</div>
                  <div className="klein truncate">{a.description}</div>
                </div>
                <button className="text-muted hover:text-accent text-xs" onClick={() => setNeu({ name: a.name, description: a.description, prompt: a.prompt, nurLesen: !!a.tools })}>bearbeiten</button>
                <button className="text-muted hover:text-err text-xs" onClick={() => socket.send({ type: 'agentLoeschen', name: a.name })}>löschen</button>
              </li>
            ))}
          </ul>
        ) : <div className="klein">Noch keine eigenen Agenten.</div>}
        {neu ? (
          <div className="space-y-1.5 p-2.5 rounded-lg border border-line">
            <input value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} placeholder="Name, z. B. uebersetzer" className="w-full bg-bg border border-line rounded px-2 py-1 outline-none focus:border-accent" />
            <input value={neu.description} onChange={(e) => setNeu({ ...neu, description: e.target.value })} placeholder="Wann soll er benutzt werden? (ein Satz)" className="w-full bg-bg border border-line rounded px-2 py-1 outline-none focus:border-accent" />
            <textarea value={neu.prompt} onChange={(e) => setNeu({ ...neu, prompt: e.target.value })} placeholder="Anweisung: Rolle, Vorgehen in Schritten, Grenzen, Antwortformat" className="w-full h-28 bg-bg border border-line rounded px-2 py-1 outline-none focus:border-accent resize-y" />
            <label className="flex items-center gap-2 klein"><input type="checkbox" checked={neu.nurLesen} onChange={(e) => setNeu({ ...neu, nurLesen: e.target.checked })} /> nur lesen und suchen (für Prüfer, Rechercheure)</label>
            <div className="flex gap-2"><button className="btn-primary" onClick={speichern}>Speichern</button><button className="btn" onClick={() => setNeu(null)}>Abbrechen</button></div>
          </div>
        ) : <button className="btn" onClick={() => setNeu({ ...LEER })}>+ Agent anlegen</button>}
        <div className="klein">Ordner: <code>{s.pfade.agenten}</code> · nur für ein Projekt: <code>.claude/agents/</code> im Projektordner</div>
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold">🧩 Eigene Skills</h3>
        <p className="klein">Fähigkeiten, die AIRIS dauerhaft gelernt hat – wie Claudes skill-creator. Sag im Chat z. B. „Merk dir, wie man …“ oder „Mach daraus einen Skill“. Die mitgelieferten Skills sind immer aktiv.</p>
        {s.skills.length ? (
          <ul className="space-y-1">
            {s.skills.map((k) => (
              <li key={k.name} className="group flex items-start gap-2 px-2.5 py-1.5 rounded-lg bg-bg/60">
                <div className="flex-1 min-w-0"><div className="font-medium">{k.name}</div><div className="klein truncate">{k.beschreibung}</div></div>
                <button className="text-muted hover:text-err text-xs" onClick={() => socket.send({ type: 'eigenenSkillLoeschen', name: k.name })}>löschen</button>
              </li>
            ))}
          </ul>
        ) : <div className="klein">Noch keine eigenen Skills.</div>}
        <div className="klein">Ordner: <code>{s.pfade.skills}</code> · nur für ein Projekt: <code>.claude/skills/</code></div>
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold">🔌 MCP-Server</h3>
        <p className="klein">Zusätzliche Werkzeuge für den Code-Agenten (Format wie Claudes <code>.mcp.json</code>). Aktiv: {s.mcpAktiv.length ? s.mcpAktiv.join(', ') : 'keine'}. Nur Server eintragen, denen du vertraust – sie laufen mit deinen Rechten.</p>
        <textarea value={mcp} onChange={(e) => setMcp(e.target.value)} spellCheck={false} className="w-full h-36 font-mono text-[12px] bg-bg border border-line rounded px-2 py-1 outline-none focus:border-accent resize-y"
          placeholder='{"mcpServers": {"dateien": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:/Projekte"]}}}' />
        <button className="btn" onClick={() => socket.send({ type: 'mcpSpeichern', text: mcp })}>MCP-Server speichern</button>
      </section>

      <section className="space-y-1">
        <h3 className="font-semibold">📦 Plugins</h3>
        <p className="klein">Claude-Code-Plugins (Ordner mit <code>.claude-plugin/plugin.json</code>) in <code>{s.pfade.plugins}</code> werden automatisch geladen.</p>
        {s.plugins.length ? <ul className="klein">{s.plugins.map((p) => <li key={p}><code>{p}</code></li>)}</ul> : <div className="klein">Keine Plugins installiert.</div>}
      </section>
    </div>
  );
}
