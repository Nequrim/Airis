// LoRA-Logik ohne Node-Abhängigkeiten (testbar): Link prüfen/umwandeln, Prompt-Zusatz bauen.

export interface LoraInfo {
  name: string; ziel: 'bild' | 'video'; staerke: number; aktiv: boolean; erwachsen: boolean; quelle: string;
  /** Größe in Bytes, wenn geladen */ groesse?: number;
  /** Download-Stand */ laedt?: boolean; geladen?: number; gesamt?: number; fehler?: string;
}

/** Hugging-Face-Link → direkter Download-Link. Nur .safetensors (keine ausführbaren Pickle-Formate). */
export function loraDownloadUrl(eingabe: string): { url: string; name: string } {
  let u: URL;
  try { u = new URL(eingabe.trim()); } catch { throw new Error('Das ist kein gültiger Link.'); }
  if (u.protocol !== 'https:' || !/(^|\.)huggingface\.co$/.test(u.hostname)) throw new Error('Bitte einen Hugging-Face-Link (https://huggingface.co/…) verwenden.');
  const pfad = u.pathname.replace('/blob/', '/resolve/');
  if (!/\/resolve\//.test(pfad)) throw new Error('Bitte den Link zur Datei selbst einfügen (…/blob/main/datei.safetensors oder …/resolve/main/datei.safetensors).');
  const datei = decodeURIComponent(pfad.split('/').pop() ?? '');
  if (!/\.safetensors$/i.test(datei)) throw new Error('Nur .safetensors-Dateien sind erlaubt (sicheres Format).');
  return { url: `https://huggingface.co${pfad}`, name: loraName(datei) };
}

/** Dateiname → sicherer LoRA-Name (für <lora:name:…> und den Dateinamen im Ordner). */
export function loraName(datei: string): string {
  return datei.replace(/\.safetensors$/i, '').replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^[._-]+/, '').slice(0, 80) || 'lora';
}

/** Hängt die aktiven LoRAs für das Ziel an den Prompt (18+-LoRAs nur im 18+-Modus). */
export function loraPrompt(prompt: string, loras: LoraInfo[], ziel: 'bild' | 'video', erwachsen: boolean): { prompt: string; benutzt: string[] } {
  const aktiv = loras.filter((l) => l.ziel === ziel && l.aktiv && !l.laedt && !l.fehler && l.groesse && (erwachsen || !l.erwachsen));
  const st = (x: number) => Math.max(0.05, Math.min(2, Math.round(x * 100) / 100));
  return { prompt: prompt + aktiv.map((l) => `<lora:${l.name}:${st(l.staerke)}>`).join(''), benutzt: aktiv.map((l) => l.name) };
}
