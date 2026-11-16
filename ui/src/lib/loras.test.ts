import { describe, expect, it } from 'vitest';
import { loraDownloadUrl, loraName, loraPrompt, type LoraInfo } from '../../../agent-host/src/lorasLogik';

describe('LoRA-Links', () => {
  it('wandelt blob- in resolve-Links um', () => {
    expect(loraDownloadUrl('https://huggingface.co/user/repo/blob/main/my%20lora.safetensors'))
      .toEqual({ url: 'https://huggingface.co/user/repo/resolve/main/my%20lora.safetensors', name: 'my_lora' });
  });
  it('lässt resolve-Links unverändert', () => {
    expect(loraDownloadUrl('https://huggingface.co/a/b/resolve/main/x.safetensors').url).toBe('https://huggingface.co/a/b/resolve/main/x.safetensors');
  });
  it.each([
    ['https://huggingface.co/a/b/resolve/main/x.ckpt', 'safetensors'],
    ['https://huggingface.co/a/b/resolve/main/x.pt', 'safetensors'],
    ['https://example.com/x.safetensors', 'Hugging-Face'],
    ['http://huggingface.co/a/b/resolve/main/x.safetensors', 'Hugging-Face'],
    ['https://huggingface.co/a/b', 'Link zur Datei'],
    ['kein link', 'gültiger Link'],
  ])('lehnt ab: %s', (u, grund) => { expect(() => loraDownloadUrl(u)).toThrow(grund); });
  it('macht sichere Namen', () => { expect(loraName('../böse name!.safetensors')).toBe('b_se_name_'); });
});

describe('LoRA-Prompt', () => {
  const l = (x: Partial<LoraInfo>): LoraInfo => ({ name: 'a', ziel: 'bild', staerke: 0.8, aktiv: true, erwachsen: false, quelle: '', groesse: 100, ...x });
  it('hängt aktive LoRAs passend zum Ziel an', () => {
    const r = loraPrompt('cat', [l({ name: 'a' }), l({ name: 'v', ziel: 'video' }), l({ name: 'aus', aktiv: false })], 'bild', false);
    expect(r.prompt).toBe('cat<lora:a:0.8>');
    expect(r.benutzt).toEqual(['a']);
  });
  it('18+-LoRAs nur im 18+-Modus, unfertige nie', () => {
    const liste = [l({ name: 'x', erwachsen: true }), l({ name: 'y', laedt: true }), l({ name: 'z', groesse: undefined })];
    expect(loraPrompt('p', liste, 'bild', false).benutzt).toEqual([]);
    expect(loraPrompt('p', liste, 'bild', true).benutzt).toEqual(['x']);
  });
});
