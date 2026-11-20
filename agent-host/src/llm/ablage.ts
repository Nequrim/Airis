// AIRIS-LLM: Modellablage im Ollama-Format (Manifeste + Blobs) – damit AIRIS-LLM und der Ollama-Rückfall dieselben Modelle sehen.
// Liest manifests-v2/ollama.com/… (Ollama ≥ 0.30) und manifests/registry.ollama.ai/…, schreibt neue Modelle nach manifests-v2.
// Dazu: /api/create (SYSTEM, MESSAGE, PARAMETER, ADAPTER), /api/copy, /api/delete, /api/blobs, /api/pull aus der Ollama-Registry.
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { ggufKopf } from './gguf.js';
import {
  anzeigeName, digestSicher, MEDIEN, modellDefAus, nameSicher, zerlegeName, type CreateAnfrage, type Manifest, type ModellDef, type Schicht,
} from './llmLogik.js';

export class Ablage {
  constructor(public wurzel: string) {}

  blobPfad = (digest: string) => { if (!digestSicher(digest)) throw Object.assign(new Error('Ungültiger Digest'), { status: 400 }); return join(this.wurzel, 'blobs', digest.replace(':', '-')); };
  blobDa = (digest: string) => digestSicher(digest) && existsSync(this.blobPfad(digest));
  text = (digest: string): string | null => { try { const p = this.blobPfad(digest); return statSync(p).size > 4_000_000 ? null : readFileSync(p, 'utf8'); } catch { return null; } };

  private pfade(name: string): string[] {
    if (!nameSicher(name)) throw Object.assign(new Error(`Ungültiger Modellname: ${String(name).slice(0, 80)}`), { status: 400 });
    const z = zerlegeName(name);
    const host2 = z.host === 'registry.ollama.ai' ? 'ollama.com' : z.host;
    return [join(this.wurzel, 'manifests-v2', host2, z.ns, z.name, z.tag), join(this.wurzel, 'manifests', z.host, z.ns, z.name, z.tag)];
  }

  manifest(name: string): { m: Manifest; pfad: string; zeit: Date } | null {
    if (!nameSicher(name)) return null;
    for (const p of this.pfade(name)) {
      try { return { m: JSON.parse(readFileSync(p, 'utf8')), pfad: p, zeit: statSync(p).mtime }; } catch { /* nächster Ort */ }
    }
    return null;
  }

  def(name: string): ModellDef | null {
    const e = this.manifest(name);
    return e ? modellDefAus(e.m, this.text) : null;
  }

  /** Alle Modelle (Name, Manifest, Zeit) aus beiden Ablagen; v2 gewinnt bei Dopplung. */
  liste(): { name: string; m: Manifest; zeit: Date; digest: string }[] {
    const r = new Map<string, { name: string; m: Manifest; zeit: Date; digest: string }>();
    const lauf = (basis: string, host: string) => {
      if (!existsSync(basis)) return;
      for (const ns of readdirSync(basis)) for (const n of safeDir(join(basis, ns))) for (const tag of safeDir(join(basis, ns, n))) {
        const p = join(basis, ns, n, tag);
        try {
          const roh = readFileSync(p);
          const m = JSON.parse(roh.toString('utf8')) as Manifest;
          if (!m.layers?.some((l) => l.mediaType === MEDIEN.modell)) continue;
          const name = anzeigeName(`${host === 'registry.ollama.ai' || host === 'ollama.com' ? '' : `${host}/`}${ns}/${n}:${tag}`);
          if (!r.has(name)) r.set(name, { name, m, zeit: statSync(p).mtime, digest: createHash('sha256').update(roh).digest('hex') });
        } catch { /* kaputtes Manifest überspringen */ }
      }
    };
    for (const h of safeDir(join(this.wurzel, 'manifests-v2'))) lauf(join(this.wurzel, 'manifests-v2', h), h);
    for (const h of safeDir(join(this.wurzel, 'manifests'))) lauf(join(this.wurzel, 'manifests', h), h);
    return [...r.values()];
  }

  /** GGUF-Kopfdaten: zuerst Ollamas metadata/*.json (schon gelesen), sonst die Datei selbst. */
  kv(digest: string): Record<string, unknown> {
    const meta = join(this.wurzel, 'metadata', `${digest.replace(':', '-')}.json`);
    try { const j = JSON.parse(readFileSync(meta, 'utf8')); if (j?.kv) return j.kv; } catch { /* selbst lesen */ }
    const fd = openSync(this.blobPfad(digest), 'r');
    try {
      return ggufKopf((pos, n) => { const b = Buffer.alloc(n); const g = readSync(fd, b, 0, n, pos); return b.subarray(0, g); });
    } finally { closeSync(fd); }
  }

  config(m: Manifest): Record<string, unknown> | null {
    try { return JSON.parse(this.text(m.config.digest) ?? 'null'); } catch { return null; }
  }

  groesse = (m: Manifest) => m.layers.reduce((s, l) => s + (l.size || 0), 0);

  // ---------- schreiben ----------

  /** Kleine Schicht (Text/JSON) inhaltsadressiert ablegen. */
  schichtAus(mediaType: string, inhalt: string): Schicht {
    const b = Buffer.from(inhalt, 'utf8');
    const digest = `sha256:${createHash('sha256').update(b).digest('hex')}`;
    if (!this.blobDa(digest)) { mkdirSync(join(this.wurzel, 'blobs'), { recursive: true }); writeFileSync(this.blobPfad(digest), b); }
    return { mediaType, digest, size: b.length };
  }

  schreibeManifest(name: string, m: Manifest) {
    const [ziel] = this.pfade(name);
    mkdirSync(dirname(ziel), { recursive: true });
    writeFileSync(`${ziel}.tmp`, JSON.stringify(m));
    renameSync(`${ziel}.tmp`, ziel);
  }

  /** Blob hochladen (POST /api/blobs/sha256:…) mit Prüfsumme. */
  async blobSchreiben(digest: string, quelle: Readable): Promise<void> {
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error('Ungültiger Digest');
    mkdirSync(join(this.wurzel, 'blobs'), { recursive: true });
    const tmp = `${this.blobPfad(digest)}-partial-${process.pid}`;
    const h = createHash('sha256');
    await pipeline(quelle, new Transform({ transform(c, _e, cb) { h.update(c); cb(null, c); } }), createWriteStream(tmp));
    if (`sha256:${h.digest('hex')}` !== digest) { rmSync(tmp, { force: true }); throw new Error('Prüfsumme stimmt nicht'); }
    renameSync(tmp, this.blobPfad(digest));
  }

  /** /api/create: aus einem vorhandenen Modell (from) oder hochgeladenen Dateien (files) ein neues Manifest bauen. */
  erstelle(a: CreateAnfrage & { adapterDatei?: string }): Manifest {
    let schichten: Schicht[] = [];
    let config: Schicht | null = null;
    if (a.from) {
      const basis = this.manifest(a.from);
      if (basis) {
        const herkunft = anzeigeName(a.from).replace(/:latest$/, '');
        schichten = basis.m.layers.filter((l) => l.mediaType !== MEDIEN.liste && l.mediaType !== MEDIEN.manifest).map((l) => ({ ...l, from: l.from ?? herkunft }));
        config = basis.m.config;
      } else if (/^sha256:/.test(a.from) && this.blobDa(a.from)) {
        schichten = [{ mediaType: MEDIEN.modell, digest: a.from, size: statSync(this.blobPfad(a.from)).size }];
      } else throw new Error(`Modell „${a.from}“ nicht gefunden (Dateipfade bitte zuerst als Blob hochladen: /api/blobs)`);
    }
    // files: { "model.gguf": "sha256:…", "mmproj.gguf": "sha256:…" }
    for (const [datei, digest] of Object.entries(a.files ?? {})) {
      if (!digestSicher(digest) || !this.blobDa(digest)) throw new Error(`Blob ${String(digest).slice(0, 80)} fehlt – zuerst hochladen`);
      const typ = /mmproj|projector/i.test(datei) ? MEDIEN.projektor : MEDIEN.modell;
      schichten = schichten.filter((l) => l.mediaType !== typ);
      schichten.push({ mediaType: typ, digest, size: statSync(this.blobPfad(digest)).size });
    }
    const adapter = [...Object.values(a.adapters ?? {}), ...(a.adapterDatei && /^sha256:/.test(a.adapterDatei) ? [a.adapterDatei] : [])];
    if (adapter.length) {
      schichten = schichten.filter((l) => l.mediaType !== MEDIEN.adapter);
      for (const d of adapter) { if (!digestSicher(d) || !this.blobDa(d)) throw new Error(`Adapter ${String(d).slice(0, 80)} fehlt`); schichten.push({ mediaType: MEDIEN.adapter, digest: d, size: statSync(this.blobPfad(d)).size }); }
    }
    if (!schichten.some((l) => l.mediaType === MEDIEN.modell)) throw new Error('Kein Modell angegeben (from oder files)');
    const ersetze = (typ: string, s: Schicht | null) => { schichten = schichten.filter((l) => l.mediaType !== typ); if (s) schichten.push(s); };
    if (a.template !== undefined) ersetze(MEDIEN.vorlage, this.schichtAus(MEDIEN.vorlage, a.template));
    if (a.system !== undefined) ersetze(MEDIEN.system, this.schichtAus(MEDIEN.system, a.system));
    if (a.license !== undefined) ersetze(MEDIEN.lizenz, this.schichtAus(MEDIEN.lizenz, Array.isArray(a.license) ? a.license.join('\n') : a.license));
    if (a.parameters && Object.keys(a.parameters).length) {
      // wie Ollama: neue Parameter überschreiben die der Basis
      const alt = schichten.find((l) => l.mediaType === MEDIEN.parameter);
      let basis: Record<string, unknown> = {};
      try { basis = alt ? JSON.parse(this.text(alt.digest) ?? '{}') : {}; } catch { /* leer */ }
      ersetze(MEDIEN.parameter, this.schichtAus(MEDIEN.parameter, JSON.stringify({ ...basis, ...a.parameters })));
    }
    if (a.messages) ersetze(MEDIEN.nachrichten, a.messages.length ? this.schichtAus(MEDIEN.nachrichten, JSON.stringify(a.messages)) : null);
    if (!config) {
      const gew = schichten.find((l) => l.mediaType === MEDIEN.modell)!;
      let kv: Record<string, unknown> = {};
      try { kv = this.kv(gew.digest); } catch { /* ohne Kopfdaten */ }
      const arch = String(kv['general.architecture'] ?? '');
      config = this.schichtAus(MEDIEN.config, JSON.stringify({ model_format: 'gguf', model_family: arch, model_families: [arch], model_type: String(kv['general.size_label'] ?? ''), file_type: '' }));
    }
    const m: Manifest = { schemaVersion: 2, mediaType: MEDIEN.manifest, config, layers: schichten, runner: 'llamacpp', format: 'gguf' };
    this.schreibeManifest(a.model, m);
    return m;
  }

  kopiere(von: string, nach: string) {
    const e = this.manifest(von);
    if (!e) throw new Error(`Modell „${von}“ nicht gefunden`);
    this.schreibeManifest(nach, e.m);
  }

  /** Manifest löschen; Blobs, die kein Modell mehr nutzt, werden mit aufgeräumt (wie Ollama). */
  loesche(name: string): boolean {
    let weg = false;
    for (const p of this.pfade(name)) if (existsSync(p)) { rmSync(p); weg = true; }
    if (weg) this.aufraeumen();
    return weg;
  }

  private aufraeumen() {
    const genutzt = new Set<string>();
    for (const { m } of this.liste()) { genutzt.add(m.config.digest); for (const l of m.layers) genutzt.add(l.digest); }
    // auch Manifeste ohne Gewicht (Listen) und Teil-Downloads nicht anfassen
    for (const f of safeDir(join(this.wurzel, 'blobs'))) {
      if (!/^sha256-[0-9a-f]{64}$/.test(f)) continue;
      const p = join(this.wurzel, 'blobs', f);
      // frisch hochgeladene Blobs (gleich folgt /api/create) nicht wegräumen
      if (!genutzt.has(f.replace('-', ':'))) { try { if (Date.now() - statSync(p).mtimeMs > 3600_000) rmSync(p); } catch { /* egal */ } }
    }
  }

  // ---------- /api/pull aus der Ollama-Registry ----------

  async pull(name: string, melde: (z: Record<string, unknown>) => void, signal?: AbortSignal): Promise<void> {
    const z = zerlegeName(name);
    const basis = `https://${z.host}/v2/${z.ns}/${z.name}`;
    melde({ status: 'pulling manifest' });
    const hole = async (ref: string, accept: string) => {
      const r = await fetch(`${basis}/manifests/${ref}`, { headers: { accept }, signal });
      if (!r.ok) throw new Error(r.status === 404 ? `file does not exist (${anzeigeName(name)})` : `Registry antwortet ${r.status}`);
      return { text: await r.text(), typ: r.headers.get('content-type') ?? '' };
    };
    let roh = await hole(z.tag, `${MEDIEN.manifest}, ${MEDIEN.liste}`);
    let m = JSON.parse(roh.text);
    if (m.mediaType === MEDIEN.liste || Array.isArray(m.manifests)) {
      // Liste mit Varianten (llama.cpp/GGUF, MLX …) → GGUF-Variante nehmen
      const v = (m.manifests as any[]).find((x) => x.format === 'gguf' || x.runner === 'llamacpp') ?? m.manifests[0];
      roh = await hole(v.digest, MEDIEN.manifest);
      m = JSON.parse(roh.text);
    }
    const manifest = m as Manifest;
    if (![manifest.config, ...(manifest.layers ?? [])].every((l) => l && digestSicher(l.digest))) throw new Error('Registry lieferte ein ungültiges Manifest');
    for (const l of [manifest.config, ...manifest.layers]) {
      if (this.blobDa(l.digest)) { melde({ status: `pulling ${l.digest.slice(7, 19)}`, digest: l.digest, total: l.size, completed: l.size }); continue; }
      const r = await fetch(`${basis}/blobs/${l.digest}`, { signal, redirect: 'follow' });
      if (!r.ok || !r.body) throw new Error(`Download ${l.digest.slice(7, 19)}: ${r.status}`);
      let fertig = 0; let zuletzt = 0;
      const zaehler = new Transform({ transform(c, _e, cb) { fertig += c.length; if (Date.now() - zuletzt > 500) { zuletzt = Date.now(); melde({ status: `pulling ${l.digest.slice(7, 19)}`, digest: l.digest, total: l.size, completed: fertig }); } cb(null, c); } });
      await this.blobSchreiben(l.digest, Readable.fromWeb(r.body as any).pipe(zaehler));
      melde({ status: `pulling ${l.digest.slice(7, 19)}`, digest: l.digest, total: l.size, completed: l.size });
    }
    melde({ status: 'verifying sha256 digest' });
    melde({ status: 'writing manifest' });
    this.schreibeManifest(name, manifest);
    melde({ status: 'success' });
  }
}

function safeDir(p: string): string[] { try { return readdirSync(p); } catch { return []; } }

/** Blob-Datei streamen (für Modelltransfer o. Ä. nicht nötig – nur der Vollständigkeit halber). */
export const blobLesen = (a: Ablage, digest: string) => createReadStream(a.blobPfad(digest));
