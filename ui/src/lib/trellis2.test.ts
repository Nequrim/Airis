import { describe, expect, it } from 'vitest';
import { wheelAnforderungen,
  bildPromptFuer3D, dateiName, ergebnisText, fehlerText, fortschritt, hfTokenGueltig, installPlan, istGeschuetzterOrdner, nvidiaSpeicher,
  laeuferUmgebung, ordner3D, phaseAusSampler, planen, STUFEN, stufeAusAufwand, stufeWaehlen, TRELLIS2, verfuegbarkeit, wheelUrls, zeileLesen,
} from '../../../agent-host/src/trellis2Logik';

const rtx = { hersteller: 'nvidia', vramMiB: 12282, name: 'NVIDIA GeForce RTX 4070 Ti' };
const rx580 = { hersteller: 'amd', vramMiB: 8192, name: 'Radeon RX 580' };

describe('TRELLIS.2: Verfügbarkeit', () => {
  it('Windows + RTX 4070 Ti (12 GB) → ok', () => {
    expect(verfuegbarkeit('win32', [rtx])).toEqual({ ok: true });
  });
  it('Linux mit 3× RX 580 → klarer AMD-Hinweis, Blender bleibt', () => {
    const v = verfuegbarkeit('linux', [rx580, rx580, rx580]);
    expect(v.ok).toBe(false);
    expect(v.grund).toMatch(/NVIDIA/);
    expect(v.grund).toMatch(/RX 580/);
    expect(v.grund).toMatch(/Blender/);
  });
  it('Linux mit NVIDIA → noch nicht eingerichtet (nur Windows-Wheels)', () => {
    const v = verfuegbarkeit('linux', [rtx]);
    expect(v.ok).toBe(false);
    expect(v.grund).toMatch(/Windows/);
  });
  it('Mac/ohne Karte → nicht verfügbar', () => {
    expect(verfuegbarkeit('darwin', []).ok).toBe(false);
  });
  it('NVIDIA mit 6 GB → zu wenig', () => {
    const v = verfuegbarkeit('win32', [{ hersteller: 'nvidia', vramMiB: 6144, name: 'RTX 2060' }]);
    expect(v.ok).toBe(false);
    expect(v.grund).toMatch(/8 GB/);
  });
  it('nimmt die größte NVIDIA-Karte', () => {
    expect(verfuegbarkeit('win32', [{ hersteller: 'nvidia', vramMiB: 4096 }, rtx]).ok).toBe(true);
  });
});

describe('TRELLIS.2: Stufe nach freiem Grafikspeicher', () => {
  it('12-GB-Karte mit entladenem Ollama (≈ 11 GB frei): normal bleibt normal, fein wird normal', () => {
    expect(stufeWaehlen('normal', 11)).toEqual({ stufe: 'normal' });
    const f = stufeWaehlen('fein', 11);
    expect(f.stufe).toBe('normal');
    expect(f.hinweis).toMatch(/11\.0 GB/);
  });
  it('wenig frei → schnell; zu wenig → Fehler statt Absturz', () => {
    expect(stufeWaehlen('normal', 7).stufe).toBe('schnell');
    const r = stufeWaehlen('schnell', 4);
    expect(r.fehler).toMatch(/Zu wenig Grafikspeicher/);
  });
  it('unbekannt (0) → Wunsch bleibt', () => {
    expect(stufeWaehlen('fein', 0)).toEqual({ stufe: 'fein' });
  });
  it('niedrige Stufen nutzen 512³, fein die Kaskade; alle im 12-GB-Rahmen außer fein', () => {
    expect(STUFEN.schnell.pipelineTyp).toBe('512');
    expect(STUFEN.normal.pipelineTyp).toBe('512');
    expect(STUFEN.fein.pipelineTyp).toBe('1024_cascade');
    expect(STUFEN.normal.abGB).toBeLessThanOrEqual(12);
    expect(STUFEN.fein.abGB).toBeGreaterThan(12);
  });
  it('Aufwand → Stufe', () => {
    expect(stufeAusAufwand('niedrig')).toBe('schnell');
    expect(stufeAusAufwand('mittel')).toBe('normal');
    expect(stufeAusAufwand('max')).toBe('fein');
  });
  it('nvidia-smi lesen (größte Karte)', () => {
    expect(nvidiaSpeicher('10892, 12282\r\n')).toEqual({ freiGB: 10892 / 1024, gesamtGB: 12282 / 1024 });
    expect(nvidiaSpeicher('3000, 4096\n9000, 12282\n').freiGB).toBeCloseTo(9000 / 1024);
    expect(nvidiaSpeicher('Fehler')).toEqual({ freiGB: 0, gesamtGB: 0 });
  });
});

describe('TRELLIS.2: Installation', () => {
  it('Reihenfolge: Umgebung → Torch → Pakete → Wheels → Code → Modelle → Probelauf', () => {
    expect(installPlan().map((s) => s.id)).toEqual(['venv', 'torch', 'basis', 'wheels', 'code', 'modelle', 'pruefen']);
  });
  it('Torch 2.7.0 + cu128 passend zu den Windows-Wheels, xformers dazu', () => {
    const torch = installPlan().find((s) => s.id === 'torch')!.uv!;
    expect(torch).toContain('torch==2.7.0+cu128');
    expect(torch).toContain(TRELLIS2.xformers);
    expect(torch).toContain('https://download.pytorch.org/whl/cu128');
  });
  it('Wheels für cp311/win_amd64, ohne Abhängigkeiten (sonst wird Torch neu aufgelöst)', () => {
    const w = wheelUrls();
    expect(w).toHaveLength(5);
    for (const u of w) expect(u).toMatch(/\/Torch270\/[a-z_]+-[\d.]+-cp311-cp311-win_amd64\.whl$/);
    expect(installPlan().find((s) => s.id === 'wheels')!.text).toMatch(/Prüfsummen/);
    expect(wheelUrls('3.12')[0]).toMatch(/cp312-cp312/);
    // Lieferkette: fester Commit statt main, jede Datei mit SHA-256
    for (const u of w) expect(u).toMatch(/\/raw\/[0-9a-f]{40}\//);
    const req = wheelAnforderungen();
    expect(req.trim().split('\n')).toHaveLength(5);
    for (const z of req.trim().split('\n')) expect(z).toMatch(/^[a-z_]+ @ https:\/\/\S+\.whl --hash=sha256:[0-9a-f]{64}$/);
    expect(() => wheelAnforderungen('3.12')).toThrow();
    expect(TRELLIS2.code).toMatch(/\/zip\/[0-9a-f]{40}$/);
  });
  it('Hugging-Face-Token prüfen', () => {
    expect(hfTokenGueltig('hf_' + 'a'.repeat(34))).toBe(true);
    expect(hfTokenGueltig('abc')).toBe(false);
    expect(hfTokenGueltig('hf_kurz')).toBe(false);
  });
  it('Läufer-Umgebung: eigener HF-Ordner, BiRefNet, Token nur wenn vorhanden', () => {
    const u = laeuferUmgebung({ code: 'C:/w/trellis2/code', hfHome: 'C:/w/hf' });
    expect(u.AIRIS_FREISTELLEN).toBe('ZhengPeng7/BiRefNet');
    expect(u.HF_HOME).toBe('C:/w/hf');
    expect(u.HF_TOKEN).toBeUndefined();
    expect(laeuferUmgebung({ code: 'c', hfHome: 'h', token: 'hf_x' }).HF_TOKEN).toBe('hf_x');
  });
});

describe('TRELLIS.2: Pfade', () => {
  it('Ausgabe immer in ~/AIRIS/3D', () => {
    expect(ordner3D('C:\\Users\\nequrim', '\\')).toBe('C:\\Users\\nequrim\\AIRIS\\3D');
    expect(ordner3D('/home/n/')).toBe('/home/n/AIRIS/3D');
  });
  it('Documents/OneDrive-Dokumente gelten als geschützt, ~/AIRIS nicht', () => {
    const h = 'C:\\Users\\n';
    expect(istGeschuetzterOrdner('C:\\Users\\n\\Documents\\x.glb', h)).toBe(true);
    expect(istGeschuetzterOrdner('C:\\Users\\n\\OneDrive\\Dokumente\\x.glb', h)).toBe(true);
    expect(istGeschuetzterOrdner('C:\\Users\\n\\AIRIS\\3D\\x.glb', h)).toBe(false);
    expect(istGeschuetzterOrdner('C:\\Users\\n\\AIRIS\\Dokumente\\x.glb', h)).toBe(false);
    expect(istGeschuetzterOrdner('D:\\Projekte\\spiel\\x.glb', h)).toBe(false);
  });
  it('Dateiname aus Beschreibung, mit Zeit, immer .glb', () => {
    const t = new Date(2026, 10, 21, 9, 5, 7).getTime();
    expect(dateiName('Ein süßer Drache!', t)).toBe('ein-suesser-drache_20261121-090507.glb');
    expect(dateiName('foto.png', t)).toBe('foto_20261121-090507.glb');
    expect(dateiName('***', t)).toBe('modell_20261121-090507.glb');
    expect(dateiName('x'.repeat(80), t).split('_')[0]).toHaveLength(40);
  });
});

describe('TRELLIS.2: Ablauf Text → Bild → 3D', () => {
  it('nur Text: erst Bild, dann 3D; Anteile summieren sich zu 1', () => {
    const p = planen({ prompt: 'a red robot' });
    expect(p.schritte.map((s) => s.id)).toEqual(['bild', 'speicher', 'laden', 'struktur', 'form', 'textur', 'glb']);
    expect(p.schritte.reduce((n, s) => n + s.anteil, 0)).toBeCloseTo(1);
  });
  it('mit Bild: kein Bild-Schritt; mit Blender: Aufräumen am Ende', () => {
    const p = planen({ bild: 'C:/x.png', blender: true });
    expect(p.schritte[0].id).toBe('speicher');
    expect(p.schritte.at(-1)!.id).toBe('blender');
  });
  it('ohne Bild und Text → Fehler', () => {
    expect(planen({ prompt: '  ' }).fehler).toBeTruthy();
  });
  it('Fortschritt wächst monoton und endet bei 1', () => {
    const s = planen({ prompt: 'x' }).schritte;
    expect(fortschritt(s, 'bild', 0)).toBe(0);
    const a = fortschritt(s, 'form', 0.5), b = fortschritt(s, 'textur', 0);
    expect(b).toBeGreaterThan(a);
    expect(fortschritt(s, 'glb', 1)).toBeCloseTo(1);
    expect(fortschritt(s, '', 0)).toBe(0);
  });
  it('Bildprompt für 3D: ein Objekt, ganz sichtbar, neutraler Hintergrund', () => {
    const p = bildPromptFuer3D('a cute dragon figurine. ');
    expect(p.startsWith('a cute dragon figurine, single object')).toBe(true);
    expect(p).toMatch(/plain light grey background/);
  });
});

describe('TRELLIS.2: Läufer-Ausgabe und Fehler', () => {
  it('eigene Meldungen und tqdm lesen', () => {
    expect(zeileLesen('AIRIS3D {"phase":"form","text":"Feine Form"}')).toEqual({ phase: 'form', text: 'Feine Form' });
    expect(zeileLesen('Sampling: 42%|████      | 5/12 [00:03<00:05,  1.4it/s]')).toEqual({ schritt: 5, schritte: 12 });
    expect(zeileLesen('irgendwas')).toBeNull();
    expect(zeileLesen('AIRIS3D {kaputt')).toBeNull();
  });
  it('Phase aus fertigen Samplern (ohne eigene Meldungen)', () => {
    expect(phaseAusSampler(0, false)).toBe('struktur');
    expect(phaseAusSampler(1, false)).toBe('form');
    expect(phaseAusSampler(2, false)).toBe('textur');
    expect(phaseAusSampler(2, true)).toBe('form');
    expect(phaseAusSampler(3, true)).toBe('textur');
  });
  it('Fehler verständlich machen', () => {
    expect(fehlerText('torch.OutOfMemoryError: CUDA out of memory. Tried to allocate')).toMatch(/Grafikspeicher/);
    expect(fehlerText('huggingface_hub.errors.GatedRepoError: 401 Client Error')).toMatch(/dinov3/);
    expect(fehlerText("ModuleNotFoundError: No module named 'o_voxel'")).toMatch(/o_voxel/);
    expect(fehlerText('AssertionError: Torch not compiled with CUDA enabled')).toMatch(/CUDA/);
    expect(fehlerText('a\nb\nc\nd')).toBe('b c d');
  });
  it('Ergebnistext nennt Stufe, Zeit und Datei', () => {
    expect(ergebnisText('C:/AIRIS/3D/x.glb', { stufe: 'normal', sekunden: 95.4, dreiecke: 300000 })).toMatch(/Normal.*95 s.*300\.000 Dreiecke.*x\.glb/);
  });
});
