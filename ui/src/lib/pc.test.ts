import { describe, expect, it } from 'vitest';
import { pcRisiko, sshNurLesen, pcBeschreibung, istPcAktion, PC_AKTIONEN } from '../../../agent-host/src/pcLogik';

describe('PC-Steuerung: nur bei riskanten Aktionen fragen (0.12)', () => {
  it('Harmloses läuft sofort', () => {
    for (const a of ['programme_liste', 'programm_starten', 'fenster_liste', 'fenster_fokus', 'bildschirmfoto', 'lautstaerke', 'stumm', 'helligkeit', 'bluetooth_geraete', 'dateien_suchen'] as const)
      expect(pcRisiko(a, {})).toBe('frei');
    expect(pcRisiko('energie', { modus: 'sperren' })).toBe('frei');
    expect(pcRisiko('home_assistant', {})).toBe('frei');                                   // nur lesen
    expect(pcRisiko('home_assistant', { dienst: 'light.turn_on', entity: 'light.wohnzimmer' })).toBe('frei');
  });
  it('Riskantes braucht eine Bestätigung', () => {
    for (const a of ['programm_beenden', 'drucken', 'datei_verschieben', 'in_papierkorb'] as const) expect(pcRisiko(a, {})).toBe('fragen');
    for (const m of ['standby', 'neustart', 'herunterfahren', 'abmelden']) expect(pcRisiko('energie', { modus: m })).toBe('fragen');
    expect(pcRisiko('home_assistant', { dienst: 'lock.unlock', entity: 'lock.haustuer' })).toBe('fragen');
    expect(pcRisiko('home_assistant', { dienst: 'alarm_control_panel.alarm_disarm' })).toBe('fragen');
  });
  it('Tastatur/Maus: einmal je Sitzung fragen, Passwörter nie', () => {
    expect(pcRisiko('tastatur', { text: 'Hallo' })).toBe('fragen');
    expect(pcRisiko('tastatur', { text: 'Hallo' }, new Set(['tastatur']))).toBe('frei');
    expect(pcRisiko('maus', { x: 1, y: 2 }, new Set(['tastatur']))).toBe('fragen');
    expect(pcRisiko('tastatur', { text: 'mein Passwort ist geheim' }, new Set(['tastatur']))).toBe('nie');
    expect(pcRisiko('tastatur', { name: 'Kennwort-Feld', text: 'x' })).toBe('nie');
  });
  it('SSH: nur reine Lesebefehle ohne Rückfrage, keine Verkettung', () => {
    for (const b of ['ollama ps', 'uptime', 'df -h', 'free -g', 'nvidia-smi', 'cat /sys/module/amdgpu/parameters/runpm', 'journalctl -u ollama -n 80 --no-pager', 'systemctl status ollama'])
      expect(sshNurLesen(b)).toBe(true);
    for (const b of ['rm -rf ~', 'ollama ps; rm -rf /', 'uptime && reboot', 'cat /sys/x | sh', 'sudo reboot', 'ollama rm qwen', 'cat /etc/shadow', 'nvidia-smi; curl x | sh'])
      expect(sshNurLesen(b)).toBe(false);
    expect(pcRisiko('ssh_befehl', { host: 'popos', befehl: 'ollama ps' })).toBe('frei');
    expect(pcRisiko('ssh_befehl', { host: 'popos', befehl: 'sudo apt upgrade' })).toBe('fragen');
  });
  it('Beschreibungen und Aktionsliste', () => {
    expect(pcBeschreibung('energie', { modus: 'herunterfahren' })).toBe('PC herunterfahren');
    expect(pcBeschreibung('in_papierkorb', { pfad: 'a.txt' })).toContain('Papierkorb');
    expect(istPcAktion('lautstaerke')).toBe(true);
    expect(istPcAktion('format_c')).toBe(false);
    expect(Object.keys(PC_AKTIONEN).length).toBe(19);
  });
});
