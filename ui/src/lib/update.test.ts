import { describe, expect, it } from 'vitest';
import { waehleUpdate, stabileVersion, type ReleaseDaten } from '../../../agent-host/src/updateLogik';

const WIN = /-setup\.exe$/i, DEB = /\.deb$/i, APPIMAGE = /\.AppImage$/i;
const rel = (tag: string, dateien: string[], extra: Partial<ReleaseDaten> = {}): ReleaseDaten => ({ tag_name: tag, body: `Neu in ${tag}`, assets: dateien.map((name) => ({ name })), ...extra });
const voll = (v: string) => [`AIRIS_${v}_x64-setup.exe`, `AIRIS_${v}_x64-setup.exe.sig`, `AIRIS_${v}_amd64.deb`, `AIRIS_${v}_amd64.deb.sig`, `AIRIS_${v}_amd64.AppImage`, `AIRIS_${v}_amd64.AppImage.sig`];

describe('Update-Suche', () => {
  it('neuestes Release mit Paket wird angeboten', () => {
    const r = waehleUpdate([rel('v0.12.0', voll('0.12.0')), rel('v0.11.1', voll('0.11.1'))], '0.11.1', WIN);
    expect(r).toMatchObject({ neueste: '0.12.0', verfuegbar: true, installer: 'AIRIS_0.12.0_x64-setup.exe', notizen: 'Neu in v0.12.0' });
    expect(r.inArbeit).toBeUndefined();
  });
  it('neuestes Release noch ohne Paket (Build läuft): blockiert nicht, wird als in Arbeit gemeldet', () => {
    const r = waehleUpdate([rel('v0.12.1', ['AIRIS-0.12-Changelog.pdf']), rel('v0.12.0', voll('0.12.0')), rel('v0.11.1', voll('0.11.1'))], '0.11.1', WIN);
    expect(r).toMatchObject({ neueste: '0.12.0', verfuegbar: true, inArbeit: '0.12.1' });
  });
  it('schon auf der neuesten installierbaren Version: kein Update, aber Hinweis auf die Version in Arbeit', () => {
    const r = waehleUpdate([rel('v0.12.0', []), rel('v0.11.1', voll('0.11.1'))], '0.11.1', DEB);
    expect(r).toMatchObject({ neueste: '0.11.1', verfuegbar: false, inArbeit: '0.12.0' });
  });
  it('Paket ohne Signatur gilt nicht als installierbar', () => {
    const r = waehleUpdate([rel('v0.12.0', ['AIRIS_0.12.0_x64-setup.exe']), rel('v0.11.1', voll('0.11.1'))], '0.11.0', WIN);
    expect(r).toMatchObject({ neueste: '0.11.1', verfuegbar: true, inArbeit: '0.12.0' });
  });
  it('Linux: .deb und AppImage getrennt', () => {
    const nurDeb = rel('v0.12.0', ['AIRIS_0.12.0_amd64.deb', 'AIRIS_0.12.0_amd64.deb.sig']);
    expect(waehleUpdate([nurDeb], '0.11.1', DEB)).toMatchObject({ verfuegbar: true, installer: 'AIRIS_0.12.0_amd64.deb' });
    expect(waehleUpdate([nurDeb], '0.11.1', APPIMAGE)).toMatchObject({ verfuegbar: false, neueste: null, inArbeit: '0.12.0' });
  });
  it('Entwürfe und Vorab-Versionen werden übersprungen', () => {
    const r = waehleUpdate([rel('v0.13.0', voll('0.13.0'), { draft: true }), rel('v0.12.5', voll('0.12.5'), { prerelease: true }), rel('v0.12.2-rc1', voll('0.12.2')), rel('v0.12.0', voll('0.12.0'))], '0.11.1', WIN);
    expect(r).toMatchObject({ neueste: '0.12.0', verfuegbar: true });
    expect(r.inArbeit).toBeUndefined();
  });
  it('sortiert nach Version, nicht nach Reihenfolge der API; ältere Releases lösen nichts aus', () => {
    const r = waehleUpdate([rel('v0.9.1', voll('0.9.1')), rel('v0.12.0', voll('0.12.0')), rel('v0.10.0', voll('0.10.0'))], '0.12.0', WIN);
    expect(r).toMatchObject({ neueste: '0.12.0', verfuegbar: false });
    expect(r.inArbeit).toBeUndefined();
  });
  it('erkennt stabile Versionen', () => {
    expect(stabileVersion('v0.12.0')).toEqual([0, 12, 0]);
    expect(stabileVersion('0.10.11')).toEqual([0, 10, 11]);
    expect(stabileVersion('v0.12.0-rc1')).toBeNull();
    expect(stabileVersion('dev')).toBeNull();
  });
});

describe('eigene Version mit Zusatz (0.13.2)', () => {
  it('Test-/Vorab-Version bekommt kein älteres Release als Update angeboten', () => {
    expect(waehleUpdate([rel('v0.13.1', voll('0.13.1'))], '0.13.2-test', WIN).verfuegbar).toBe(false);
    expect(waehleUpdate([rel('v0.13.1', voll('0.13.1'))], '0.14.0-rc1', WIN).verfuegbar).toBe(false);
  });
  it('ein wirklich neueres Release wird weiter angeboten', () => {
    expect(waehleUpdate([rel('v0.14.0', voll('0.14.0'))], '0.13.2-test', WIN).verfuegbar).toBe(true);
  });
});
