// Reine Logik für dokument_erstellen (testbar ohne Node-Abhängigkeiten).
export const DOKUMENT_TYPEN = ['docx', 'pdf', 'xlsx', 'pptx', 'md', 'txt', 'csv', 'html'] as const;
export type DokumentTyp = (typeof DOKUMENT_TYPEN)[number];

const ALIAS: Record<string, DokumentTyp> = { word: 'docx', doc: 'docx', excel: 'xlsx', xls: 'xlsx', tabelle: 'xlsx', powerpoint: 'pptx', ppt: 'pptx', praesentation: 'pptx', präsentation: 'pptx', markdown: 'md', text: 'txt', webseite: 'html', htm: 'html' };

/** Typ aus Modell-Angabe („Word“, „.docx“, „excel“ …); unbekannt → undefined. */
export function dokumentTyp(t: string): DokumentTyp | undefined {
  const s = t.trim().toLowerCase().replace(/^\./, '');
  return (DOKUMENT_TYPEN as readonly string[]).includes(s) ? (s as DokumentTyp) : ALIAS[s];
}

/** Sicherer Dateiname ohne Pfad und mit passender Endung. */
export function dokumentDateiname(name: string, typ: DokumentTyp): string {
  const basis = (name.split(/[\\/]/).pop() ?? '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${basis || 'Dokument'}.${typ}`;
}
