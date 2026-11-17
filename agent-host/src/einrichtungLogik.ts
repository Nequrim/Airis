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

/**
 * Karten aus sysfs zusammensetzen. Ohne Vulkan-Liste: Index = Reihenfolge der Karten.
 * Mit Vulkan-Liste: je Hersteller der Reihe nach zuordnen (beide folgen der PCI-Reihenfolge) → Vulkan-Index und Treiber.
 */
export function gpusAusSysfs(karten: SysfsKarte[], namen: Map<string, string>, vulkan?: VulkanGeraet[]): Gpu[] {
  const sortiert = karten.filter((k) => istKarte(k.karte)).sort((a, b) => kartenNr(a.karte) - kartenNr(b.karte));
  const proHersteller = new Map<string, VulkanGeraet[]>();
  for (const v of vulkan ?? []) proHersteller.set(v.hersteller, [...(proHersteller.get(v.hersteller) ?? []), v]);
  return sortiert.map((k, i) => {
    const hersteller = VENDOR[k.vendor.trim().toLowerCase()] ?? 'andere';
    const v = proHersteller.get(hersteller)?.shift();
    const name = (k.slot && namen.get(k.slot)) || v?.name || `${hersteller.toUpperCase()} GPU (${k.karte})`;
    return { index: v ? v.index : i, name, vramMiB: k.vramBytes ? Math.round(k.vramBytes / 1048576) : 0, hersteller, ...(v?.treiber ? { treiber: v.treiber } : {}) };
  });
}
