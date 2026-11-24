// Direkte Brücke zum Unity-Editor (MCP for Unity 10.3.0, Port 6400): Rahmenformat, wann AIRIS selbst einliest/hinschaut.
import { describe, expect, it } from 'vitest';
import { bauMenue, konsolenFehler, unityAbnahme, betrifftAssets, rahmen, rahmenLesen, rahmenZiel, refreshFaellig, REFRESH_ABSTAND_MS, UNITY_GRUSS } from '../../../agent-host/src/unityBrueckeLogik';

describe('Rahmenformat', () => {
  it('8 Byte Länge (Big-Endian) + JSON, hin und zurück', () => {
    const b = rahmen({ type: 'refresh_unity', params: { mode: 'if_dirty', scope: 'all' } });
    expect(Number(new DataView(b.buffer).getBigUint64(0))).toBe(b.length - 8);
    const mit = new Uint8Array(b.length + 2); mit.set(b); mit.set([120, 121], b.length);
    const r = rahmenLesen(mit);
    expect(JSON.parse(r![0])).toEqual({ type: 'refresh_unity', params: { mode: 'if_dirty', scope: 'all' } });
    expect(new TextDecoder().decode(r![1])).toBe('xy');
    expect(rahmenLesen(b.subarray(0, 10))).toBeNull();
  });
  it('erkennt den Gruß der Brücke', () => {
    expect(UNITY_GRUSS.test('WELCOME UNITY-MCP 1 FRAMING=1')).toBe(true);
    expect(UNITY_GRUSS.test('HTTP/1.1 200 OK')).toBe(false);
  });
});

describe('Wann AIRIS den Editor anstößt', () => {
  it('Refresh nach Änderungen unter Assets/', () => {
    expect(betrifftAssets('Write', { file_path: '/p/Assets/Scripts/Spieler.cs' })).toBe(true);
    expect(betrifftAssets('Edit', { file_path: 'README.md' })).toBe(false);
    expect(betrifftAssets('Bash', { command: 'mkdir -p Assets/Scripts Assets/Scenes' })).toBe(true);
    expect(betrifftAssets('Bash', { command: 'ls Assets/' })).toBe(false);
    expect(betrifftAssets('Read', { file_path: 'Assets/x.cs' })).toBe(false);
  });
  it('Kamera zum angelegten Objekt', () => {
    expect(rahmenZiel('mcp__unity__manage_gameobject', { action: 'create', name: 'Insel' })).toBe('Insel');
    expect(rahmenZiel('mcp__unity__manage_gameobject', { action: 'delete', name: 'Insel' })).toBeNull();
    expect(rahmenZiel('mcp__unity__read_console', {})).toBeNull();
  });
  it('entprellt', () => {
    expect(refreshFaellig(0, REFRESH_ABSTAND_MS)).toBe(true);
    expect(refreshFaellig(1000, 2000)).toBe(false);
  });
});

describe('Bau-Skripte und Host-Abnahme', () => {
  it('Menüpfad aus dem Bau-Skript', () => {
    expect(bauMenue('[MenuItem("AIRIS/Bau/Insel")] public static void Bauen() {}')).toBe('AIRIS/Bau/Insel');
    expect(bauMenue('[MenuItem("Tools/X")]')).toBeNull();
  });
  it('Konsolenfehler aus verschiedenen Antwortformen', () => {
    expect(konsolenFehler({ status: 'success', result: { data: [{ message: 'Assets/X.cs(3,1): error CS1002' }] } })).toEqual(['Assets/X.cs(3,1): error CS1002']);
    expect(konsolenFehler({ data: { items: ['NullReferenceException'] } })).toEqual(['NullReferenceException']);
    expect(konsolenFehler(null)).toEqual([]);
  });
  it('abgenommen nur ohne Fehler und wenn wirklich gebaut wurde', () => {
    expect(unityAbnahme([], ['Assets/Editor/Bau/InselBauer.cs']).abgenommen).toBe(true);
    expect(unityAbnahme(['error CS0103'], ['Assets/Scripts/A.cs']).abgenommen).toBe(false);
    expect(unityAbnahme([], []).befunde[0]).toMatch(/nichts gebaut/);
  });
});
