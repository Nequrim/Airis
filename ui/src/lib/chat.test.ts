import { describe, expect, it } from 'vitest';
import { emptyChat, reduceSdk, type ChatState } from './chat';

const ev = (event: unknown) => ({ type: 'stream_event', event });

describe('Streaming-Text im Chat', () => {
  it('Streaming + fertige Nachricht ergeben genau EIN Text-Element, das ab dem ersten Token existiert', () => {
    let s: ChatState = emptyChat();
    s = reduceSdk(s, ev({ type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: 100 } } }));
    s = reduceSdk(s, ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }));
    s = reduceSdk(s, ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hallo ' } }));
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ kind: 'text', text: 'Hallo ', stream: true });
    s = reduceSdk(s, ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Welt' } }));
    s = reduceSdk(s, { type: 'assistant', message: { id: 'msg_1', content: [{ type: 'text', text: 'Hallo Welt' }] } });
    const texte = s.items.filter((i) => i.kind === 'text');
    expect(texte).toHaveLength(1);
    expect(texte[0]).toMatchObject({ text: 'Hallo Welt', fertig: true, id: 'msg_1:0' });
  });

  it('Text + Tool + zweiter Text in einer Nachricht bleiben in der richtigen Reihenfolge', () => {
    let s: ChatState = emptyChat();
    s = reduceSdk(s, ev({ type: 'message_start', message: { id: 'm2' } }));
    s = reduceSdk(s, ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }));
    s = reduceSdk(s, ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Ich lese.' } }));
    s = reduceSdk(s, { type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'Ich lese.' }] } });
    s = reduceSdk(s, { type: 'assistant', message: { id: 'm2', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] } });
    s = reduceSdk(s, ev({ type: 'message_start', message: { id: 'm3' } }));
    s = reduceSdk(s, ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Fertig.' } }));
    s = reduceSdk(s, { type: 'assistant', message: { id: 'm3', content: [{ type: 'text', text: 'Fertig.' }] } });
    expect(s.items.map((i) => i.kind)).toEqual(['text', 'tool', 'text']);
  });

  it('Verlauf ohne Streaming erzeugt weiterhin Text-Elemente', () => {
    const s = reduceSdk(emptyChat(), { type: 'assistant', message: { content: [{ type: 'text', text: 'Alt' }] } });
    expect(s.items).toHaveLength(1);
  });
});
