// PC-Steuerung: welche Aktionen gibt es, welcher Bereich gehört dazu und was ist riskant? Rein und testbar.
// Regel des Nutzers: nur bei riskanten Aktionen nachfragen (Löschen, Herunterfahren, Drucken, Programme beenden,
// Tastatur/Maus in fremden Fenstern, Befehle auf anderen PCs, Schlösser/Alarm). Passwörter tippt die KI nie ein.

export type PcBereich = 'programme' | 'fenster' | 'system' | 'dateien' | 'smarthome' | 'ssh';
export const PC_BEREICHE: Record<PcBereich, string> = {
  programme: 'Programme starten/beenden', fenster: 'Fenster, Bildschirmfoto, Maus & Tastatur', system: 'Lautstärke, Helligkeit, Drucker, Bluetooth, Energie',
  dateien: 'Dateien suchen, verschieben, Papierkorb', smarthome: 'Smart Home (Home Assistant)', ssh: 'Andere PCs per SSH',
};

export const PC_AKTIONEN = {
  programme_liste: 'programme', programm_starten: 'programme', programm_beenden: 'programme',
  fenster_liste: 'fenster', fenster_fokus: 'fenster', bildschirmfoto: 'fenster', tastatur: 'fenster', maus: 'fenster',
  lautstaerke: 'system', stumm: 'system', helligkeit: 'system', drucken: 'system', bluetooth_geraete: 'system', energie: 'system',
  dateien_suchen: 'dateien', datei_verschieben: 'dateien', in_papierkorb: 'dateien',
  home_assistant: 'smarthome', ssh_befehl: 'ssh',
} as const satisfies Record<string, PcBereich>;
export type PcAktion = keyof typeof PC_AKTIONEN;
export const istPcAktion = (a: string): a is PcAktion => a in PC_AKTIONEN;

export interface PcArgs {
  name?: string; pfad?: string; ziel?: string; argumente?: string; text?: string; tasten?: string; x?: number; y?: number; klick?: string;
  wert?: number; modus?: string; muster?: string; ordner?: string; host?: string; befehl?: string; entity?: string; dienst?: string; daten?: Record<string, unknown>;
}

/** Reine Lesebefehle, die per SSH ohne Rückfrage laufen dürfen. */
const SSH_LESEN = [
  /^(uptime|hostname|whoami|date|free( -[hmg])?|df( -h)?|nproc|uname( -[a-z]+)?|lsblk|lspci|lsusb|sensors|nvidia-smi\b[^;&|`$>]*|rocm-smi\b[^;&|`$>]*|ollama (ps|list|--version)|systemctl (status|is-active) [\w.@-]+|journalctl -u [\w.@-]+ -n \d+( --no-pager)?)$/,
  /^cat \/(proc|sys)\/[\w/.-]+$/,
  /^ls( -[a-z]+)? [\w/.~-]+$/,
];
export const sshNurLesen = (befehl: string) => SSH_LESEN.some((r) => r.test(befehl.trim()));

/** Gefährliche Home-Assistant-Bereiche (immer nachfragen). */
const HA_HEIKEL = /^(lock|alarm_control_panel|cover\.(open|close)_garage|climate)\b/;

/**
 * frei = sofort ausführen; fragen = Bestätigungskarte; nie = gar nicht (Passwörter, Bereich aus).
 * `erlaubt` = in dieser Unterhaltung schon einmal bestätigte Aktionen (Tastatur/Maus nur einmal je Sitzung fragen).
 */
export function pcRisiko(aktion: PcAktion, a: PcArgs, erlaubt: Set<string> = new Set()): 'frei' | 'fragen' | 'nie' {
  if (aktion === 'tastatur' && /pass(wort|word)|kennwort|pin\b|tan\b|iban|kreditkarte/i.test(`${a.text ?? ''} ${a.name ?? ''}`)) return 'nie';
  switch (aktion) {
    case 'programme_liste': case 'programm_starten': case 'fenster_liste': case 'fenster_fokus': case 'bildschirmfoto':
    case 'lautstaerke': case 'stumm': case 'helligkeit': case 'bluetooth_geraete': case 'dateien_suchen':
      return 'frei';
    case 'tastatur': case 'maus':
      return erlaubt.has(aktion) ? 'frei' : 'fragen';
    case 'energie':
      return a.modus === 'sperren' ? 'frei' : 'fragen';
    case 'home_assistant': {
      if (!a.dienst) return 'frei';                                    // nur lesen
      return HA_HEIKEL.test(a.dienst) || HA_HEIKEL.test(a.entity ?? '') ? 'fragen' : 'frei';
    }
    case 'ssh_befehl':
      return sshNurLesen(a.befehl ?? '') ? 'frei' : 'fragen';
    default:                                                           // beenden, drucken, verschieben, Papierkorb
      return 'fragen';
  }
}

/** Kurzbeschreibung für die Bestätigungskarte. */
export function pcBeschreibung(aktion: PcAktion, a: PcArgs): string {
  switch (aktion) {
    case 'programm_beenden': return `Programm „${a.name}“ beenden`;
    case 'tastatur': return a.tasten ? `Tasten „${a.tasten}“ drücken` : `Text eintippen: „${(a.text ?? '').slice(0, 80)}“`;
    case 'maus': return `Maus ${a.klick ?? 'links'}klick bei ${a.x}, ${a.y}`;
    case 'energie': return { standby: 'PC in den Standby schicken', neustart: 'PC neu starten', herunterfahren: 'PC herunterfahren', abmelden: 'Abmelden' }[a.modus ?? ''] ?? `Energie: ${a.modus}`;
    case 'drucken': return `„${a.pfad}“ drucken`;
    case 'datei_verschieben': return `„${a.pfad}“ verschieben nach „${a.ziel}“`;
    case 'in_papierkorb': return `„${a.pfad}“ in den Papierkorb legen`;
    case 'home_assistant': return `Smart Home: ${a.dienst} für ${a.entity ?? 'alle'}`;
    case 'ssh_befehl': return `Auf ${a.host} ausführen: ${a.befehl}`;
    default: return `${aktion} ${JSON.stringify(a)}`;
  }
}

/** Klingt die Nachricht nach einer Aktion am PC? (Damit der Chat nicht behauptet, ohne pc_steuern aufzurufen.) */
export function willPcAktion(text: string): boolean {
  const t = text.toLowerCase();
  if (/\b(was ist|erklär|erklaer|wie funktioniert|warum)\b/.test(t)) return false;
  return /(?<!\p{L})(öffne|oeffne|starte|schließ|schliess|beende|lauter|leiser|stumm|lautstärke|lautstaerke|herunterfahren|fahr\w* .*(herunter|runter)|neu starten|neustart|sperr|standby|ruhezustand|helligkeit|bildschirmfoto|screenshot|drucke|bluetooth|licht|lampe|tippe|klicke)/u.test(t);
}
