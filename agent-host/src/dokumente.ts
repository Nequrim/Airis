// Dokumente aus dem Chat: Markdown → Word, PDF, Excel, PowerPoint (mitgelieferte Python-Pakete) oder Text/CSV/HTML.
// Feste Umwandlung statt freiem Code – sicher und für kleine Modelle zuverlässig.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DATA_DIR, PYTHON_EXE } from './env.js';
import { dokumentDateiname, type DokumentTyp } from './dokumenteLogik.js';

/**
 * Zielordner: ~/AIRIS/Dokumente. Bewusst NICHT „Dokumente“/„Documents“: Windows' „Überwachter Ordnerzugriff“
 * blockiert dort Schreibzugriffe von node.exe/python.exe und zeigt jedes Mal eine Sicherheitsmeldung.
 */
export function dokumentOrdner(): string {
  // Prüfstand-Kopie: Dokumente bleiben in ihrem eigenen Datenordner (nie im echten Dokumente-Ordner des Nutzers)
  if (process.env.AIRIS_KLON === '1') { const k = join(DATA_DIR, 'dokumente'); mkdirSync(k, { recursive: true }); return k; }
  // ~/AIRIS/Dokumente statt Documents: der überwachte Ordnerzugriff von Windows blockiert sonst node.exe (Sicherheitsmeldung)
  const ordner = join(homedir(), 'AIRIS', 'Dokumente');
  try { mkdirSync(ordner, { recursive: true }); return ordner; } catch {
    // z. B. Windows-„Überwachter Ordnerzugriff“ sperrt Dokumente → eigener AIRIS-Ordner
    const ersatz = join(DATA_DIR, 'dokumente');
    mkdirSync(ersatz, { recursive: true });
    return ersatz;
  }
}

const SKRIPT = String.raw`
import sys, json, re
auftrag = json.load(open(sys.argv[1], encoding='utf-8'))
typ, ziel, titel, md = auftrag['typ'], auftrag['ziel'], auftrag.get('titel') or '', auftrag['inhalt']
zeilen = md.replace('\r\n', '\n').split('\n')

def tabellen(zeilen):
    """Markdown-Tabellen (| a | b |) oder CSV-Zeilen → Liste von Zeilen."""
    rows = []
    for z in zeilen:
        z = z.strip()
        if not z or re.match(r'^\|?\s*:?-{2,}', z): continue
        if z.startswith('|'): rows.append([c.strip() for c in z.strip('|').split('|')])
        elif ';' in z: rows.append([c.strip() for c in z.split(';')])
        elif ',' in z: rows.append([c.strip() for c in z.split(',')])
    return rows

def zahl(t):
    try: return float(t.replace('.', '').replace(',', '.')) if re.match(r'^-?[\d.]+(,\d+)?$', t) else (float(t) if re.match(r'^-?\d+(\.\d+)?$', t) else t)
    except ValueError: return t

def fett(text):
    return re.split(r'(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)', text.strip())

if typ == 'docx':
    from docx import Document
    d = Document()
    if titel: d.add_heading(titel, 0)
    tab = []
    def tab_ende():
        global tab
        if tab:
            rows = tabellen(tab); tab = []
            if rows:
                t = d.add_table(rows=len(rows), cols=max(len(r) for r in rows)); t.style = 'Table Grid'
                for i, r in enumerate(rows):
                    for j, c in enumerate(r): t.cell(i, j).text = c
    for z in zeilen:
        if z.strip().startswith('|'): tab.append(z); continue
        tab_ende()
        m = re.match(r'^(#{1,4})\s+(.*)', z)
        if m: d.add_heading(m.group(2), len(m.group(1))); continue
        if re.match(r'^\s*[-*]\s+', z): p = d.add_paragraph(style='List Bullet'); text = re.sub(r'^\s*[-*]\s+', '', z)
        elif re.match(r'^\s*\d+[.)]\s+', z): p = d.add_paragraph(style='List Number'); text = re.sub(r'^\s*\d+[.)]\s+', '', z)
        elif not z.strip(): continue
        else: p = d.add_paragraph(); text = z
        for teil in fett(text):
            if teil.startswith('**') and teil.endswith('**') and len(teil) > 4: p.add_run(teil[2:-2]).bold = True
            elif teil.startswith('*') and teil.endswith('*') and len(teil) > 2: p.add_run(teil[1:-1]).italic = True
            else: p.add_run(teil)
    tab_ende()
    d.save(ziel)
elif typ == 'pdf':
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, ListFlowable, ListItem
    from reportlab.lib import colors
    st = getSampleStyleSheet(); teile = []
    if titel: teile.append(Paragraph(titel, st['Title']))
    esc = lambda s: re.sub(r'\*([^*\s][^*]*)\*', r'<i>\1</i>', re.sub(r'\*\*([^*]+)\*\*', r'<b>\1</b>', s.strip().replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')))
    tab, liste = [], []
    def flush():
        global tab, liste
        if tab:
            rows = tabellen(tab); tab = []
            if rows:
                t = Table(rows); t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.grey), ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#eeeeee'))])); teile.append(t); teile.append(Spacer(1, 8))
        if liste:
            teile.append(ListFlowable([ListItem(Paragraph(esc(x), st['BodyText'])) for x in liste], bulletType='bullet')); liste = []
    for z in zeilen:
        if z.strip().startswith('|'): tab.append(z); continue
        if re.match(r'^\s*([-*]|\d+[.)])\s+', z): liste.append(re.sub(r'^\s*([-*]|\d+[.)])\s+', '', z)); continue
        flush()
        m = re.match(r'^(#{1,4})\s+(.*)', z)
        if m: teile.append(Paragraph(esc(m.group(2)), st['Heading%d' % min(len(m.group(1)) + 1, 4)]))
        elif z.strip(): teile.append(Paragraph(esc(z), st['BodyText']))
    flush()
    SimpleDocTemplate(ziel, pagesize=A4, title=titel or 'AIRIS').build(teile)
elif typ == 'xlsx':
    from openpyxl import Workbook
    from openpyxl.styles import Font
    wb = Workbook(); ws = wb.active; ws.title = (titel or 'Tabelle')[:31]
    md_tab = [z for z in zeilen if z.strip().startswith('|')]
    for r in tabellen(md_tab or zeilen): ws.append([zahl(c) for c in r])
    for c in ws[1]: c.font = Font(bold=True)
    for spalte in ws.columns:
        ws.column_dimensions[spalte[0].column_letter].width = min(60, max(10, max(len(str(c.value or '')) for c in spalte) + 2))
    wb.save(ziel)
elif typ == 'pptx':
    from pptx import Presentation
    from pptx.util import Pt
    prs = Presentation()
    folien, aktuell = [], None
    for z in zeilen:
        m = re.match(r'^#{1,3}\s+(.*)', z)
        if m: aktuell = [m.group(1), []]; folien.append(aktuell)
        elif z.strip():
            if aktuell is None: aktuell = [titel or 'AIRIS', []]; folien.append(aktuell)
            aktuell[1].append(re.sub(r'^\s*([-*]|\d+[.)])\s+', '', z).replace('*', '').strip())
    if titel:
        s = prs.slides.add_slide(prs.slide_layouts[0]); s.shapes.title.text = titel
    for kopf, punkte in folien:
        s = prs.slides.add_slide(prs.slide_layouts[1]); s.shapes.title.text = kopf
        tf = s.placeholders[1].text_frame
        for i, p in enumerate(punkte):
            para = tf.paragraphs[0] if i == 0 else tf.add_paragraph(); para.text = p; para.font.size = Pt(20)
    prs.save(ziel)
print('OK')
`;

/** Erstellt das Dokument und liefert den Pfad. */
export async function dokumentErstellen(typ: DokumentTyp, name: string, inhalt: string, titel = ''): Promise<string> {
  const ziel = join(dokumentOrdner(), dokumentDateiname(name, typ));
  if (typ === 'md' || typ === 'txt' || typ === 'csv' || typ === 'html') {
    const text = typ === 'html' && !/<html/i.test(inhalt) ? `<!doctype html><meta charset="utf-8"><title>${titel || name}</title><body style="font-family:sans-serif;max-width:50rem;margin:2rem auto">${inhalt}</body>` : inhalt;
    writeFileSync(ziel, text, 'utf8');
    return ziel;
  }
  const skript = join(DATA_DIR, 'dokument_bauen.py');
  writeFileSync(skript, SKRIPT, 'utf8');
  const auftrag = join(DATA_DIR, `dokument-${Date.now()}.json`);
  writeFileSync(auftrag, JSON.stringify({ typ, ziel, titel, inhalt }), 'utf8');
  await new Promise<void>((ok, fehler) => execFile(PYTHON_EXE, ['-I', skript, auftrag], { timeout: 60_000, windowsHide: true },
    (e, _out, err) => (e ? fehler(new Error(String(err || e.message).trim().split('\n').slice(-3).join(' '))) : ok())))
    .finally(() => rmSync(auftrag, { force: true }));
  return ziel;
}
