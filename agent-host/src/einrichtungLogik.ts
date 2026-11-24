// Reine Entscheidungslogik des Einrichtungs-Assistenten (Linux) – ohne Dateizugriffe, damit sie testbar bleibt.
// Die Aufrufer (einrichtung.ts, hardware.ts) lesen Dateien/Befehle und reichen nur die Inhalte herein.
import type { Gpu } from './hardwareLogik.js';

// ---------- Vulkan ----------
/** Vulkan gilt als vorhanden, sobald ein ICD-Manifest (*.json) in /usr/share/vulkan/icd.d oder /etc/vulkan/icd.d liegt. */
export function vulkanOk(icdDateien: string[]): boolean {
  return icdDateien.some((d) => /\.json$/i.test(d));
}

// ---------- AMD-Mehrkarten-Stabilität (amdgpu.runpm=0) ----------
export type RunpmZustand = 'ok' | 'noetig' | 'neustart';
/**
 * Leerlaufende AMD-Karten ohne Bildschirm stürzen beim Runtime-Suspend ab, sobald ein Scan sie geweckt hat.
 * Nötig ab 2 AMD-Karten, solange /sys/module/amdgpu/parameters/runpm nicht 0 ist.
 * Steht amdgpu.runpm=0 schon in der Kernel-Kommandozeile der nächsten Sitzung (bzw. wurde gerade gesetzt), fehlt nur der Neustart.
 */
export function runpmZustand(gpus: Pick<Gpu, 'hersteller'>[], runpmWert: string | null, gesetzt = false): RunpmZustand {
  if (gpus.filter((g) => g.hersteller === 'amd').length < 2) return 'ok';
  if (runpmWert == null || runpmWert.trim() === '0') return 'ok';     // Modul nicht geladen oder schon aus
  return gesetzt ? 'neustart' : 'noetig';
}
/** Ob amdgpu.runpm=0 bereits in einer Kernel-Kommandozeile/Konfiguration steht. */
export const runpmEingetragen = (text: string) => /(^|\s|")amdgpu\.runpm=0(\s|"|$)/m.test(text);

export const GRUB_DATEI = '/etc/default/grub.d/airis-amdgpu.cfg';
/** Root-Skript: kernelstub (Pop!_OS), sonst eigene GRUB-Datei + update-grub. */
export function runpmSkript(hatKernelstub: boolean): string {
  if (hatKernelstub) return 'kernelstub -a amdgpu.runpm=0';
  return `mkdir -p /etc/default/grub.d && printf '%s\\n' 'GRUB_CMDLINE_LINUX_DEFAULT="$GRUB_CMDLINE_LINUX_DEFAULT amdgpu.runpm=0"' > ${GRUB_DATEI} && update-grub`;
}

// ---------- apt ----------
/** Ein Paket ist apt unbekannt, wenn `apt-cache policy` keinen Kandidaten nennt (leer oder „(none)“/„(keine)“). */
export function aptUnbekannt(policyAusgabe: string): boolean {
  const k = /^\s*(Candidate|Installationskandidat):\s*(\S+)/m.exec(policyAusgabe);
  return !k || /^\((none|keine)\)$/i.test(k[2]);
}
/** apt-Befehl: nie Upgrades (--no-upgrade), `apt-get update` nur, wenn ein Paket noch unbekannt ist. */
export function aptBefehl(pakete: string[], unbekannt: string[]): string {
  const ok = pakete.filter((p) => /^[a-z0-9][a-z0-9+.-]*$/.test(p));
  if (!ok.length) throw new Error('Keine gültigen Paketnamen');
  const install = `DEBIAN_FRONTEND=noninteractive apt-get install -y --no-upgrade ${ok.join(' ')}`;
  return unbekannt.some((u) => ok.includes(u)) ? `apt-get update && ${install}` : install;
}

// ---------- pkexec nur mit grafischem Passwortdialog ----------
export interface PkexecUmgebung { display?: string; wayland?: string; ssh?: string; polkitAgent: boolean }
/** Grund, warum pkexec hier keinen grafischen Dialog zeigen könnte (sonst null) – dann lieber klar im UI melden statt im Terminal fragen. */
export function pkexecHindernis(u: PkexecUmgebung): string | null {
  if (!u.display && !u.wayland) return 'Kein Desktop gefunden (DISPLAY/WAYLAND_DISPLAY fehlt). Bitte AIRIS direkt am PC starten, nicht über SSH – dann erscheint der Passwortdialog.';
  if (u.ssh && !u.polkitAgent) return 'AIRIS läuft in einer SSH-Sitzung ohne Passwort-Agent (polkit). Bitte AIRIS direkt am PC starten, dann erscheint der Passwortdialog.';
  return null;
}
/** Bekannte polkit-Agenten (GNOME Shell und COSMIC bringen ihren eigenen mit). */
export const POLKIT_AGENT_MUSTER = /polkit-gnome-authentication-agent|polkit-kde-authentication-agent|polkit-mate-authentication-agent|lxpolkit|lxqt-policykit-agent|xfce-polkit|polkit-1-auth-agent|hyprpolkitagent|cosmic-osd|gnome-shell/;

// ---------- Alte selbstgebaute AIRIS-Version ----------
/** Verweist ein Starter/Menüeintrag auf den alten Ordner ~/Airis? */
export function verweistAufAlt(inhalt: string, home: string): boolean {
  const h = home.replace(/\/+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(${h}|~|\\$HOME|\\$\\{HOME\\})/Airis(?![\\w.-])`).test(inhalt);
}
export interface AltDateien { launcher?: string | null; desktop?: string | null }
export const altGefunden = (d: AltDateien, home: string) => [d.launcher, d.desktop].some((x) => !!x && verweistAufAlt(x, home));

/** Verschiebe-Plan nach ~/airis-alt (vorhandene Zielordner werden nie überschrieben: dann mit Zeitstempel). Löscht nichts. */
export function aufraeumPlan(home: string, vorhanden: (pfad: string) => boolean, zeit = new Date()): { ziel: string; schritte: { von: string; nach: string }[] } {
  const h = home.replace(/\/+$/, '');
  let ziel = `${h}/airis-alt`;
  if (vorhanden(ziel)) ziel = `${ziel}-${zeit.toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
  const quellen: [string, string][] = [[`${h}/.local/bin/airis`, 'airis'], [`${h}/.local/share/applications/airis.desktop`, 'airis.desktop'], [`${h}/Airis`, 'Airis']];
  return { ziel, schritte: quellen.filter(([v]) => vorhanden(v)).map(([von, n]) => ({ von, nach: `${ziel}/${n}` })) };
}

// ---------- GPU-Erkennung über sysfs (weckt die Karten nicht) ----------
const VENDOR: Record<string, Gpu['hersteller']> = { '0x1002': 'amd', '0x10de': 'nvidia', '0x8086': 'intel' };
export interface SysfsKarte { karte: string; vendor: string; slot?: string; vramBytes?: number }
export interface VulkanGeraet { index: number; name: string; hersteller: Gpu['hersteller']; treiber?: string }

/** Nur echte Karten (card0, card1 …, keine Anschlüsse wie card0-DP-1), sortiert nach Kartennummer. */
export const istKarte = (eintrag: string) => /^card\d+$/.test(eintrag);
export const kartenNr = (k: string) => Number(k.replace(/^card/, ''));

/** `lspci -mm -D` → Slot → lesbarer Name (bevorzugt der Teil in eckigen Klammern, z. B. „Radeon RX 470/480/570/570X/580/580X/590“). */
export function lspciNamen(ausgabe: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const z of ausgabe.split(/\r?\n/)) {
    const slot = /^(\S+)\s/.exec(z)?.[1];
    const felder = [...z.matchAll(/"([^"]*)"/g)].map((x) => x[1]);
    if (!slot || felder.length < 3 || !/VGA|3D|Display/i.test(felder[0])) continue;
    const geraet = felder[2];
    const klammer = /\[([^\]]+)\]\s*$/.exec(geraet)?.[1];
    const firma = /\[(AMD|NVIDIA|Intel)/i.exec(felder[1])?.[1] ?? felder[1].split(/[ ,]/)[0];
    m.set(slot, `${firma} ${klammer ?? geraet}`.trim());
  }
  return m;
}

/** `vulkaninfo --summary` → Geräte (ohne Software-Renderer wie llvmpipe); Reihenfolge = GGML_VK_VISIBLE_DEVICES-Index. */
export function vulkanGeraete(out: string, hersteller: (name: string) => Gpu['hersteller']): VulkanGeraet[] {
  const g: VulkanGeraet[] = [];
  for (const [, idx, text = ''] of out.matchAll(/^GPU(\d+):\s*$([\s\S]*?)(?=^GPU\d+:|(?![\s\S]))/gm)) {
    const name = /deviceName\s*=\s*(.+)/.exec(text)?.[1]?.trim() ?? `GPU ${idx}`;
    if (/CPU/i.test(/deviceType\s*=\s*(\S+)/.exec(text)?.[1] ?? '')) continue;
    g.push({ index: Number(idx), name, hersteller: hersteller(name), treiber: /driverInfo\s*=\s*(.+)/.exec(text)?.[1]?.trim() });
  }
  return g;
}

/** PCI-Reihenfolge: nach Slot (0000:00:02.0 < 0000:01:00.0 …), ohne Slot nach Kartennummer. */
function pciVergleich(a: SysfsKarte, b: SysfsKarte): number {
  if (a.slot && b.slot) { const x = a.slot.toLowerCase(), y = b.slot.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  return kartenNr(a.karte) - kartenNr(b.karte);
}
/** Echte Karten in PCI-Reihenfolge – dieselbe Reihenfolge, in der gpusAusSysfs die GPUs liefert. */
export const kartenInPciReihenfolge = (karten: SysfsKarte[]) => karten.filter((k) => istKarte(k.karte)).sort(pciVergleich);

/**
 * Karten aus sysfs zusammensetzen, in PCI-Reihenfolge – so zählen auch Vulkan/Mesa die Geräte. Die sysfs-Nummer cardN
 * folgt dagegen der Treiber-Ladereihenfolge (z. B. card0 = AMD 01:00.0, card1 = Intel 00:02.0) und taugt nicht als Index.
 * Ohne Vulkan-Liste: Index = Position in der PCI-Reihenfolge.
 * Mit Vulkan-Liste: je Hersteller der Reihe nach zuordnen (beide folgen der PCI-Reihenfolge) → Vulkan-Index und Treiber.
 */
export function gpusAusSysfs(karten: SysfsKarte[], namen: Map<string, string>, vulkan?: VulkanGeraet[]): Gpu[] {
  const sortiert = kartenInPciReihenfolge(karten);
  const proHersteller = new Map<string, VulkanGeraet[]>();
  for (const v of vulkan ?? []) proHersteller.set(v.hersteller, [...(proHersteller.get(v.hersteller) ?? []), v]);
  return sortiert.map((k, i) => {
    const hersteller = VENDOR[k.vendor.trim().toLowerCase()] ?? 'andere';
    const v = proHersteller.get(hersteller)?.shift();
    const name = (k.slot && namen.get(k.slot)) || v?.name || `${hersteller.toUpperCase()} GPU (${k.karte})`;
    return { index: v ? v.index : i, name, vramMiB: k.vramBytes ? Math.round(k.vramBytes / 1048576) : 0, hersteller, ...(v?.treiber ? { treiber: v.treiber } : {}) };
  });
}

/**
 * Onboard-Grafik (im Prozessor): Intel-iGPU (außer Arc) oder AMD-APU mit kleinem reserviertem Speicher (< 2 GB).
 * Teilt sich den Arbeitsspeicher und bremst „Zusammen“ aus – wird neben einer eigenen Karte nicht vorausgewählt.
 */
export function istOnboard(g: Pick<Gpu, 'hersteller' | 'name' | 'vramMiB'>): boolean {
  if (g.hersteller === 'intel') return !/\barc\b/i.test(g.name);
  if (g.hersteller === 'amd') return g.vramMiB > 0 && g.vramMiB < 2048;
  return false;
}

// ---------- Ollama-Dienst: systemd-Drop-in ----------
export const OLLAMA_DROPIN_ORDNER = '/etc/systemd/system/ollama.service.d';
/** „zz-“: systemd liest Drop-ins alphabetisch, spätere gewinnen – so schlagen die AIRIS-Werte z. B. eine eigene override.conf. */
export const OLLAMA_DROPIN = 'zz-airis.conf';
/** Frühere AIRIS-Datei (bis 0.11.1) – wird beim Einrichten entfernt. */
export const OLLAMA_DROPIN_ALT = 'airis.conf';

/** Fremde Drop-ins (*.conf, nicht von AIRIS): `ueberstimmt` liest systemd vor der AIRIS-Datei, `gewinnen` danach. */
export function fremdeDropins(dateien: string[]): { ueberstimmt: string[]; gewinnen: string[] } {
  const fremd = dateien.filter((d) => d.endsWith('.conf') && d !== OLLAMA_DROPIN && d !== OLLAMA_DROPIN_ALT).sort();
  return { ueberstimmt: fremd.filter((d) => d < OLLAMA_DROPIN), gewinnen: fremd.filter((d) => d > OLLAMA_DROPIN) };
}
/** Hinweis im Einrichtungspunkt zu fremden Drop-ins (null = keine). */
export function dropinHinweis(dateien: string[]): string | null {
  const { ueberstimmt, gewinnen } = fremdeDropins(dateien);
  const teile: string[] = [];
  if (ueberstimmt.length) teile.push(`Eigene Datei${ueberstimmt.length > 1 ? 'en' : ''} ${ueberstimmt.join(', ')} gefunden – die AIRIS-Werte (${OLLAMA_DROPIN}) haben Vorrang.`);
  if (gewinnen.length) teile.push(`Achtung: ${gewinnen.join(', ')} wird nach ${OLLAMA_DROPIN} gelesen und überschreibt gleichnamige AIRIS-Werte.`);
  return teile.length ? teile.join(' ') : null;
}

/** Root-Skript: AIRIS-Drop-in schreiben, alte airis.conf entfernen, Dienst neu starten. */
export function dropinSkript(inhalt: string): string {
  const q = inhalt.replace(/'/g, `'"'"'`);
  return `mkdir -p ${OLLAMA_DROPIN_ORDNER} && printf '%s' '${q}' > ${OLLAMA_DROPIN_ORDNER}/${OLLAMA_DROPIN} && rm -f ${OLLAMA_DROPIN_ORDNER}/${OLLAMA_DROPIN_ALT} && systemctl daemon-reload && systemctl restart ollama`;
}

// ---------- AIRIS-LLM: llama.cpp statt Ollama (nur Linux) ----------
/** Fest eingetragene llama.cpp-Ausgabe (Vulkan, Linux x64) mit Prüfsumme – Update = neue Zeile hier. */
export const LLAMA_CPP = {
  version: 'b12681',
  url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12681/llama-b12681-bin-ubuntu-vulkan-x64.tar.gz',
  sha256: 'dda5771ed13276ad51fa79555c97b10a4f39f8f47ddbdeba5e300af4a984cb10',
  ordner: '/opt/llama.cpp',
} as const;
export const LLM_EINSTELLUNG = '/etc/airis-llm/einstellungen.json';
export const LLM_UNIT = '/etc/systemd/system/airis-llm.service';

export interface LlmVerbund { parallel: number; maxGeladen: number; kvTyp: 'q8_0' | 'f16' | 'q4_0' }
/** Einstellungsdatei für AIRIS-LLM aus GPU-Plan (sichtbare Karten) und GPU-Verbund (wie zuvor die OLLAMA_*-Variablen). */
export function llmEinstellungAus(karten: number[], v: LlmVerbund): Record<string, unknown> {
  return {
    llamaServer: `${LLAMA_CPP.ordner}/current/llama-server`, modelle: '/usr/share/ollama/.ollama/models', host: '127.0.0.1', port: 11434,
    kvTyp: v.kvTyp, parallel: v.parallel, maxGeladen: v.maxGeladen, karten: karten.join(','), keepAlive: -1,
    cacheRamMiB: 512, fitZielMiB: 256, flashAttention: 'on', standardKontext: 8192,
    // Instanzen nach Bedarf (llm/replikLogik.ts): ab 3 Karten je Agent eine Instanz auf freien Karten; Prompt-Anfang wiederverwenden
    instanzenAuto: karten.length >= 3, maxInstanzen: 2, leerlaufS: 300, instanzKontext: 65536, zusatz: ['--cache-reuse', '256'],
  };
}

/**
 * Windows: llama.cpp mit CUDA (offizielle Pakete, gleicher Build wie unter Linux) – AIRIS startet AIRIS-LLM selbst,
 * ohne Dienst und ohne Administratorrechte; Ollama wird nicht mehr gebraucht (seine Modelle in .ollama bleiben in Gebrauch).
 */
export const LLAMA_CPP_WIN = {
  version: 'b12681',
  dateien: [
    { url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12681/llama-b12681-bin-win-cuda-12.4-x64.zip', sha256: 'c61130ea40b9d82a54a54c1f9d239663118e6c822fc03c613dfea2739c0f4d33', mb: 342 },
    { url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12681/cudart-llama-bin-win-cuda-12.4-x64.zip', sha256: '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6', mb: 373 },
  ],
} as const;

/**
 * Einstellung für AIRIS-LLM unter Windows (eine NVIDIA-Karte): kein -ngl 999 fest, sondern einpassen – große MoE-Modelle
 * (Qwen3-Coder-30B, 17 GB) lagern dann Experten in den Arbeitsspeicher aus statt nicht zu laden (12 GB-Karte).
 */
export function llmWinEinstellung(llamaOrdner: string, modelle: string): Record<string, unknown> {
  return {
    llamaServer: `${llamaOrdner}\\llama-server.exe`, modelle, host: '127.0.0.1', port: 11434,
    kvTyp: 'q8_0', parallel: 1, maxGeladen: 2, karten: '', keepAlive: 1800,
    cacheRamMiB: 2048, fitZielMiB: 512, flashAttention: 'on', standardKontext: 8192, einpassen: true,
    // gemessen 25.11.2026 auf RTX 4070 Ti (PCIe x8), Qwen3-Coder-30B: Blöcke 4096 → Einlesen 1789 statt 138 t/s
    // (ausgelagerte Experten müssen je Block nur einmal über PCIe); 64k statt 131k Kontext → mehr Experten auf der GPU,
    // Schreiben 24,5 statt 19,5 t/s bei langem Kontext. Ollama zum Vergleich: 511 / 10,6 t/s.
    instanzenAuto: false, instanzKontext: 65536, zusatz: ['--cache-reuse', '256', '-ub', '4096', '-b', '4096'],
  };
}
export const llmEinstellungText = (e: Record<string, unknown>) => `${JSON.stringify(e, null, 1)}\n`;

/** systemd-Dienst: läuft als Benutzer „ollama“ (Modellablage gehört ihm), mit dem Node von AIRIS. */
export function llmUnitText(node: string, skript: string): string {
  return [
    '[Unit]', 'Description=AIRIS-LLM – Sprachmodell-Dienst (llama.cpp, Ollama-kompatibel)', 'After=network-online.target gpu-stromlimit.service', 'Conflicts=ollama.service', '',
    '[Service]', 'User=ollama', 'Group=ollama', 'Environment=HOME=/usr/share/ollama', `ExecStart=${node} ${skript} --einstellungen ${LLM_EINSTELLUNG}`,
    'Restart=always', 'RestartSec=3', 'KillMode=mixed', 'TimeoutStopSec=20', '',
    '[Install]', 'WantedBy=multi-user.target', '',
  ].join('\n');
}

const q = (s: string) => `'${s.replace(/'/g, `'"'"'`)}'`;
/**
 * Root-Skript: llama.cpp (geprüft) installieren, falls die Version fehlt; Einstellung + Dienst schreiben; Ollama ABSCHALTEN
 * (nicht deinstallieren – Rückfall), AIRIS-LLM starten; earlyoom schützt llama-server wie zuvor ollama.
 */
export function llmDienstSkript(einstellung: string, unit: string): string {
  const v = `${LLAMA_CPP.ordner}/${LLAMA_CPP.version}`;
  return [
    'set -e',
    `if [ ! -x ${v}/llama-${LLAMA_CPP.version}/llama-server ]; then`,
    `  mkdir -p ${v} && curl -fsSL -o /tmp/llama-${LLAMA_CPP.version}.tgz ${LLAMA_CPP.url}`,
    `  echo "${LLAMA_CPP.sha256}  /tmp/llama-${LLAMA_CPP.version}.tgz" | sha256sum -c -`,
    `  tar -xzf /tmp/llama-${LLAMA_CPP.version}.tgz -C ${v} && rm -f /tmp/llama-${LLAMA_CPP.version}.tgz`,
    'fi',
    `ln -sfn ${v}/llama-${LLAMA_CPP.version} ${LLAMA_CPP.ordner}/current`,
    `mkdir -p /etc/airis-llm && printf '%s' ${q(einstellung)} > ${LLM_EINSTELLUNG}`,
    `printf '%s' ${q(unit)} > ${LLM_UNIT}`,
    `if [ -f /etc/default/earlyoom ] && ! grep -q llama-server /etc/default/earlyoom; then sed -i 's/|ollama)/|ollama|llama-server|airis-llm)/' /etc/default/earlyoom && systemctl restart earlyoom || true; fi`,
    'systemctl daemon-reload',
    'systemctl disable --now ollama 2>/dev/null || true',
    'systemctl enable airis-llm && systemctl restart airis-llm',
  ].join('\n');
}
/** Zurück zu Ollama (Rückfall). */
export const ollamaRueckfallSkript = () => 'systemctl disable --now airis-llm 2>/dev/null || true; systemctl enable --now ollama';
