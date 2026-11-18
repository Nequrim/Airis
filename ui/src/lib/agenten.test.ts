import { describe, expect, it } from 'vitest';
import { agentDateiText, agentenUebersicht, agentenZusammenfuehren, agentFuerRolle, fragenNormalisieren, mcpAusJson, parseAgentDatei, willErstellen } from '../../../agent-host/src/agentenLogik';

const DATEI = `---
name: uebersetzer
description: Übersetzt Texte ins Englische. Benutzen, wenn etwas übersetzt werden soll.
tools: Read, Write
model: inherit
---

Du bist ein Übersetzer. Übersetze genau und behalte die Formatierung.
`;

describe('Agenten-Dateien (Format wie .claude/agents)', () => {
  it('liest Kopf und Prompt', () => {
    expect(parseAgentDatei(DATEI, 'uebersetzer.md')).toEqual({
      name: 'uebersetzer', description: 'Übersetzt Texte ins Englische. Benutzen, wenn etwas übersetzt werden soll.',
      prompt: 'Du bist ein Übersetzer. Übersetze genau und behalte die Formatierung.', tools: ['Read', 'Write'], model: 'inherit',
    });
  });
  it('CRLF, Liste in eckigen Klammern, Name aus Dateiname', () => {
    const a = parseAgentDatei('---\r\ndescription: "Prüft Code"\r\ntools: [Read, "Grep"]\r\n---\r\nDu prüfst.', 'Code Pruefer.md');
    expect(a).toMatchObject({ name: 'code-pruefer', description: 'Prüft Code', tools: ['Read', 'Grep'], prompt: 'Du prüfst.' });
  });
  it('ungültig: kein Kopf, keine Beschreibung oder kein Prompt', () => {
    expect(parseAgentDatei('nur Text', 'x.md')).toBeNull();
    expect(parseAgentDatei('---\nname: x\n---\nPrompt', 'x.md')).toBeNull();
    expect(parseAgentDatei('---\nname: x\ndescription: d\n---\n', 'x.md')).toBeNull();
  });
  it('Schreiben und wieder Lesen ergibt dasselbe', () => {
    const a = parseAgentDatei(DATEI)!;
    expect(parseAgentDatei(agentDateiText(a))).toEqual(a);
  });
  it('Projekt-Agent überschreibt gleichnamigen Nutzer-Agenten', () => {
    const n = parseAgentDatei(DATEI)!;
    const l = agentenZusammenfuehren([n], [{ ...n, prompt: 'Projekt' }]);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ prompt: 'Projekt', quelle: 'projekt' });
  });
  it('Rolle aus dem Chat findet den Agenten (Umlaute, Groß/klein)', () => {
    const l = [parseAgentDatei(DATEI)!];
    expect(agentFuerRolle(l, 'Übersetzer')?.name).toBe('uebersetzer');
    expect(agentFuerRolle(l, 'Rechercheur')).toBeUndefined();
    expect(agentenUebersicht(l)).toMatch(/uebersetzer – Übersetzt/);
    expect(agentenUebersicht([])).toBe('');
  });
});

describe('eigene MCP-Server (~/.airis/mcp.json, Format wie .mcp.json)', () => {
  it('stdio und http werden übernommen, Ungültiges und „airis“ nicht', () => {
    const m = mcpAusJson({ mcpServers: {
      dateien: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:/x'], env: { A: '1', B: 2 } },
      web: { type: 'http', url: 'https://example.com/mcp' },
      airis: { command: 'boese' },
      kaputt: { args: ['x'] },
      ftp: { type: 'http', url: 'ftp://x' },
      'name mit leerzeichen': { command: 'x' },
    } });
    expect(m).toEqual({
      dateien: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:/x'], env: { A: '1' } },
      web: { type: 'http', url: 'https://example.com/mcp' },
    });
  });
  it('flaches Objekt ohne mcpServers und Unsinn', () => {
    expect(mcpAusJson({ x: { command: 'y' } })).toEqual({ x: { command: 'y' } });
    expect(mcpAusJson(null)).toEqual({});
    expect(mcpAusJson('text')).toEqual({});
  });
});

describe('willErstellen (Wächter im Chat)', () => {
  it('Anlege-Wünsche', () => {
    expect(willErstellen('Erstelle einen Agenten, der Texte übersetzt')).toBe('agent_erstellen');
    expect(willErstellen('leg mir einen Reviewer-Agenten an')).toBe('agent_erstellen');
    expect(willErstellen('Mach daraus einen Skill')).toBe('skill_erstellen');
    expect(willErstellen('Merk dir, wie man Rechnungen schreibt')).toBe('skill_erstellen');
  });
  it('Fragen nicht', () => {
    expect(willErstellen('Was ist ein Agent?')).toBeUndefined();
    expect(willErstellen('Wie erstelle ich einen Skill?')).toBeUndefined();
    expect(willErstellen('Erzähl mir einen Witz')).toBeUndefined();
  });
});

describe('YAML-Liste im Kopf (so schreibt es Qwen)', () => {
  it('tools als Liste', () => {
    const a = parseAgentDatei('---\nname: dateizaehler\ndescription: Zählt .py-Dateien\ntools:\n  - Read\n  - Glob\nmetadata:\n  type: user\n---\n\nZähle.');
    expect(a).toMatchObject({ name: 'dateizaehler', tools: ['Read', 'Glob'] });
  });
});

describe('fragenNormalisieren (Rückfrage lokaler Modelle)', () => {
  it('questions als JSON-Text (so schickt es Qwen)', () => {
    const f = fragenNormalisieren('[{"header": "Sprache", "multiSelect": false, "options": [{"label": "Deutsch", "description": "Hallo"}, {"label": "Englisch", "description": "Hello"}], "question": "In welcher Sprache?"}]');
    expect(f).toEqual([{ question: 'In welcher Sprache?', header: 'Sprache', multiSelect: false, options: [{ label: 'Deutsch', description: 'Hallo' }, { label: 'Englisch', description: 'Hello' }] }]);
  });
  it('Objekt mit questions, Optionen als Strings, deutsche Feldnamen, nur Text', () => {
    expect(fragenNormalisieren({ questions: [{ frage: 'Farbe?', optionen: ['Rot', 'Blau'] }] })[0]).toMatchObject({ question: 'Farbe?', options: [{ label: 'Rot' }, { label: 'Blau' }] });
    expect(fragenNormalisieren('Welcher Name?')).toEqual([{ question: 'Welcher Name?', header: '', multiSelect: false, options: [] }]);
  });
  it('höchstens 4 Fragen, Unsinn wird verworfen', () => {
    expect(fragenNormalisieren(Array.from({ length: 6 }, (_, i) => ({ question: `F${i}?` })))).toHaveLength(4);
    expect(fragenNormalisieren([null, 5, { question: '' }])).toEqual([]);
    expect(fragenNormalisieren(undefined)).toEqual([]);
  });
});
