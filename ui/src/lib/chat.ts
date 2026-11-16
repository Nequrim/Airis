// Wandelt SDK-Nachrichten (live oder aus dem Verlauf) in eine flache Liste von Chat-Elementen um.
import { ohneHinweis } from '../../../agent-host/src/hinweis';

export type Item =
  | { kind: 'user'; id: string; text: string }
  /** stream = entstand aus Token-Deltas; fertig = die vollständige Nachricht ist eingetroffen */
  | { kind: 'text'; id: string; text: string; stream?: boolean; fertig?: boolean }
  | { kind: 'thinking'; id: string; text: string }
  | { kind: 'tool'; id: string; name: string; input: Record<string, any>; result?: string; isError?: boolean; done: boolean }
  | { kind: 'result'; id: string; ok: boolean; turns: number; seconds: number; outTokens: number; tps: number | null; message?: string }
  | { kind: 'error'; id: string; text: string };

export interface ChatState {
  items: Item[];
  draft: string;          // gerade gestreamter Text
  draftThinking: string;
  /** Werkzeug, dessen Eingabe gerade gestreamt wird (Name + bisherige Zeichen) */
  schreibtWerkzeug?: { name: string; zeichen: number };
  sessionId?: string;
  busy: boolean;
  contextTokens: number;  // zuletzt gemeldete Kontextgröße
  lastTps: number | null;
  streamMsgId?: string;   // ID der gerade gestreamten Modell-Nachricht
}

export const emptyChat = (): ChatState => ({ items: [], draft: '', draftThinking: '', busy: false, contextTokens: 0, lastTps: null });

let n = 0;
const uid = () => `i${++n}`;

function toText(c: any): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((b) => (b.type === 'text' ? b.text : b.type === 'image' ? '[Bild]' : '')).join('');
  return '';
}

function applyContent(s: ChatState, role: 'user' | 'assistant', content: any, msgId?: string): ChatState {
  let items = s.items;
  if (role === 'user') {
    if (typeof content === 'string') return { ...s, items: [...items, { kind: 'user', id: uid(), text: ohneHinweis(content) }] };
    for (const b of content ?? []) {
      if (b.type === 'tool_result') {
        items = items.map((it) => (it.kind === 'tool' && it.id === b.tool_use_id ? { ...it, result: toText(b.content), isError: !!b.is_error, done: true } : it));
      } else if (b.type === 'text' && /^Output token limit hit/i.test(b.text)) {
        items = [...items, { kind: 'thinking', id: uid(), text: '⏸ Antwort war zu lang – das Modell setzt in kleineren Schritten fort.' }];
      } else if (b.type === 'text' && /^Base directory for this skill/i.test(b.text)) {
        // Vom Skill-Werkzeug eingespielte Anleitung: eingeklappt statt als Nutzerblase
        items = [...items, { kind: 'thinking', id: uid(), text: '📘 Skill geladen\n\n' + b.text }];
      } else if (b.type === 'text' && !b.text.startsWith('<')) {
        items = [...items, { kind: 'user', id: uid(), text: ohneHinweis(b.text) }];
      }
    }
    return { ...s, items };
  }
  for (const b of content ?? []) {
    if (b.type === 'text') {
      // Gibt es schon ein gestreamtes Element für diese Nachricht? Dann dieses vervollständigen (keine Dopplung).
      const offen = msgId ? items.findIndex((it) => it.kind === 'text' && it.stream && !it.fertig && it.id.startsWith(`${msgId}:`)) : -1;
      if (offen >= 0) items = items.map((it, i) => (i === offen ? { ...it, text: b.text, fertig: true } as Item : it));
      else if (b.text.trim()) items = [...items, { kind: 'text', id: uid(), text: b.text, fertig: true }];
    }
    else if (b.type === 'thinking' && b.thinking?.trim()) items = [...items, { kind: 'thinking', id: uid(), text: b.thinking }];
    else if (b.type === 'tool_use') items = [...items, { kind: 'tool', id: b.id, name: b.name, input: b.input ?? {}, done: false }];
  }
  return { ...s, items };
}

export function reduceSdk(s: ChatState, msg: any): ChatState {
  switch (msg.type) {
    case 'system':
      if (msg.subtype === 'init') return { ...s, sessionId: msg.session_id };
      if (msg.subtype === 'compact_boundary') return { ...s, contextTokens: 0, items: [...s.items, { kind: 'thinking', id: uid(), text: '🗜 Verlauf zusammengefasst – die KI arbeitet mit einer Kurzfassung weiter.' }] };
      return s;
    case 'stream_event': {
      const e = msg.event;
      // Text-Blöcke bekommen ab dem ersten Token ein festes Element <message-id>:<block-index>, das danach nur wächst.
      if (e?.type === 'message_start') {
        const u = e.message?.usage;
        return {
          ...s, streamMsgId: e.message?.id ?? `m${uid()}`,
          ...(u ? { contextTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) } : {}),
        };
      }
      const mid = s.streamMsgId ?? 'm0';
      if (e?.type === 'content_block_start' && e.content_block?.type === 'text') {
        const id = `${mid}:${e.index ?? 0}`;
        if (s.items.some((it) => it.id === id)) return s;
        return { ...s, items: [...s.items, { kind: 'text', id, text: e.content_block.text ?? '', stream: true }] };
      }
      if (e?.type === 'content_block_start' && e.content_block?.type === 'tool_use') return { ...s, schreibtWerkzeug: { name: e.content_block.name ?? '', zeichen: 0 } };
      if (e?.type === 'content_block_delta') {
        if (e.delta?.type === 'text_delta') {
          const id = `${mid}:${e.index ?? 0}`;
          const da = s.items.some((it) => it.id === id);
          return {
            ...s,
            items: da
              ? s.items.map((it) => (it.id === id && it.kind === 'text' ? { ...it, text: it.text + e.delta.text } : it))
              : [...s.items, { kind: 'text', id, text: e.delta.text, stream: true }],
          };
        }
        if (e.delta?.type === 'thinking_delta') return { ...s, draftThinking: s.draftThinking + e.delta.thinking };
        if (e.delta?.type === 'input_json_delta' && s.schreibtWerkzeug) return { ...s, schreibtWerkzeug: { ...s.schreibtWerkzeug, zeichen: s.schreibtWerkzeug.zeichen + (e.delta.partial_json?.length ?? 0) } };
      }
      return s;
    }
    case 'assistant': {
      const next = applyContent({ ...s, draft: '', draftThinking: '', schreibtWerkzeug: undefined }, 'assistant', msg.message?.content, msg.message?.id ?? s.streamMsgId);
      const u = msg.message?.usage;
      return u ? { ...next, contextTokens: Math.max(next.contextTokens, (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0)) } : next;
    }
    case 'user':
      return applyContent(s, 'user', msg.message?.content);
    case 'result': {
      const out = msg.usage?.output_tokens ?? 0;
      const tps = msg.duration_api_ms ? +(out / (msg.duration_api_ms / 1000)).toFixed(1) : null;
      return {
        ...s, draft: '', draftThinking: '', schreibtWerkzeug: undefined, sessionId: msg.session_id ?? s.sessionId, lastTps: tps, streamMsgId: undefined,
        items: [...s.items.map((it) => (it.kind === 'text' && it.stream && !it.fertig ? { ...it, fertig: true } : it)), {
          kind: 'result', id: uid(), ok: !msg.is_error && msg.subtype === 'success', turns: msg.num_turns ?? 0,
          seconds: (msg.duration_ms ?? 0) / 1000, outTokens: out, tps,
          message: msg.subtype !== 'success' ? (msg.errors?.join?.('\n') || msg.subtype) : undefined,
        }],
      };
    }
    default:
      return s;
  }
}

/** Verlauf aus getSessionMessages() */
export function fromHistory(sessionId: string, messages: any[]): ChatState {
  let s: ChatState = { ...emptyChat(), sessionId };
  for (const m of messages) {
    if (m.type !== 'user' && m.type !== 'assistant') continue;
    s = applyContent(s, m.type, m.message?.content);
  }
  // Tools ohne Ergebnis aus alten Sitzungen nicht ewig "laufend" anzeigen
  return { ...s, items: s.items.map((it) => (it.kind === 'tool' ? { ...it, done: true } : it)) };
}

export const addUser = (s: ChatState, text: string): ChatState => ({ ...s, busy: true, items: [...s.items, { kind: 'user', id: uid(), text }] });
export const addError = (s: ChatState, text: string): ChatState => ({ ...s, items: [...s.items, { kind: 'error', id: uid(), text }] });
