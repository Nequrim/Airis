// GGUF-Kopfdaten lesen (für /api/show → model_info, capabilities) – nur die Schlüssel/Werte, keine Tensoren.
// Große Listen (Tokenizer mit >100k Einträgen) werden übersprungen und nur als Länge gemerkt.
// `lies(pos, n)` liefert Bytes ab Position → funktioniert mit Datei-Handles, ohne die (GB-großen) Dateien zu laden.

const TYP_BYTES: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

export function ggufKopf(lies: (pos: number, n: number) => Uint8Array, maxListe = 64): Record<string, unknown> {
  let pos = 0;
  const bytes = (n: number) => { const b = lies(pos, n); if (b.length < n) throw new Error('GGUF zu kurz'); pos += n; return b; };
  const dv = (n: number) => { const b = bytes(n); return new DataView(b.buffer, b.byteOffset, b.byteLength); };
  const u32 = () => dv(4).getUint32(0, true);
  const u64 = () => Number(dv(8).getBigUint64(0, true));
  const text = () => { const n = u64(); return new TextDecoder().decode(bytes(n)); };
  const skalar = (t: number): unknown => {
    switch (t) {
      case 0: return dv(1).getUint8(0);
      case 1: return dv(1).getInt8(0);
      case 2: return dv(2).getUint16(0, true);
      case 3: return dv(2).getInt16(0, true);
      case 4: return dv(4).getUint32(0, true);
      case 5: return dv(4).getInt32(0, true);
      case 6: return Math.round(dv(4).getFloat32(0, true) * 1e7) / 1e7;
      case 7: return dv(1).getUint8(0) !== 0;
      case 8: return text();
      case 10: return Number(dv(8).getBigUint64(0, true));
      case 11: return Number(dv(8).getBigInt64(0, true));
      case 12: return dv(8).getFloat64(0, true);
      default: throw new Error(`GGUF-Typ ${t} unbekannt`);
    }
  };
  const magie = new TextDecoder().decode(bytes(4));
  if (magie !== 'GGUF') throw new Error('Keine GGUF-Datei');
  const version = u32();
  if (version < 2) throw new Error(`GGUF-Version ${version} zu alt`);
  u64();                       // Anzahl Tensoren
  const anzahl = u64();
  const kv: Record<string, unknown> = {};
  for (let i = 0; i < anzahl; i++) {
    const k = text();
    const t = u32();
    if (t !== 9) { kv[k] = skalar(t); continue; }
    const et = u32(); const n = u64();
    if (n > maxListe) {
      // überspringen: feste Größe direkt, Zeichenketten einzeln
      if (et === 8) for (let j = 0; j < n; j++) { const l = u64(); pos += l; }
      else pos += n * (TYP_BYTES[et] ?? 0);
      kv[k] = { laenge: n };
    } else {
      const liste: unknown[] = [];
      for (let j = 0; j < n; j++) liste.push(skalar(et));
      kv[k] = liste;
    }
  }
  return kv;
}
