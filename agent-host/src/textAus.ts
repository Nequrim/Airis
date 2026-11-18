// Text aus Dokumenten (PDF, Word, Excel, PowerPoint) für den Chat – z. B. wenn eine Datei auf die Desktop-Figur gezogen
// wird (Idee nach Capri). Nutzt das eingebettete Python (python-docx, openpyxl, python-pptx, pypdf).
import { execFile } from 'node:child_process';
import { extname } from 'node:path';
import { PYTHON_EXE } from './env.js';

export const DOKUMENT_ENDUNGEN = new Set(['.pdf', '.docx', '.xlsx', '.xlsm', '.pptx']);

const SKRIPT = `
import sys
p = sys.argv[1]; e = p.lower().rsplit('.', 1)[-1]
aus = []
if e == 'pdf':
    try:
        from pypdf import PdfReader
    except ImportError:
        print('FEHLT:pypdf'); sys.exit(0)
    for s in PdfReader(p).pages[:60]: aus.append(s.extract_text() or '')
elif e == 'docx':
    import docx
    d = docx.Document(p)
    aus += [x.text for x in d.paragraphs]
    for t in d.tables:
        for r in t.rows: aus.append(' | '.join(c.text for c in r.cells))
elif e in ('xlsx', 'xlsm'):
    import openpyxl
    wb = openpyxl.load_workbook(p, read_only=True, data_only=True)
    for ws in wb.worksheets[:10]:
        aus.append('## ' + ws.title)
        for i, r in enumerate(ws.iter_rows(values_only=True)):
            if i > 400: break
            aus.append(' | '.join('' if v is None else str(v) for v in r))
elif e == 'pptx':
    import pptx
    for i, f in enumerate(pptx.Presentation(p).slides, 1):
        aus.append('## Folie %d' % i)
        for s in f.shapes:
            if s.has_text_frame: aus.append(s.text_frame.text)
sys.stdout.reconfigure(encoding='utf-8')
print('\\n'.join(aus))
`;

/** Text eines Dokuments (gekürzt auf `max` Zeichen). Wirft mit verständlicher Meldung, wenn es nicht geht. */
export function textAusDokument(pfad: string, max = 40_000): Promise<string> {
  if (!DOKUMENT_ENDUNGEN.has(extname(pfad).toLowerCase())) return Promise.reject(new Error('Kein unterstütztes Dokument.'));
  return new Promise((ok, fehler) => {
    execFile(PYTHON_EXE, ['-I', '-c', SKRIPT, pfad], { timeout: 60_000, maxBuffer: 32 << 20, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, (e, out, err) => {
      if (e) return fehler(new Error(`Dokument konnte nicht gelesen werden: ${String(err || e.message).split('\n').filter(Boolean).pop()}`));
      if (out.startsWith('FEHLT:pypdf')) return fehler(new Error('Zum Lesen von PDFs fehlt das Python-Paket pypdf (kommt mit dem nächsten AIRIS-Update).'));
      const t = out.trim();
      ok(t.length > max ? `${t.slice(0, max)}\n… (gekürzt)` : t || '(kein Text gefunden – evtl. ein gescanntes PDF)');
    });
  });
}
