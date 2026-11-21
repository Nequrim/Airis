// Sicherungspunkte (Etappe 3): bei jeder bestandenen Prüfung den Projektstand festhalten, ohne den Git-Verlauf des Nutzers
// zu berühren (eigener Ref unter refs/airis/punkte/). Recherche: 60–69 % der Fehlschläge hatten die richtige Stelle schon
// getroffen und den Fix danach wieder zerstört – zurück zum letzten grünen Stand rettet das. Reine Logik (testbar).

export const PUNKT_REF = 'refs/airis/punkte';
/** Ref-Name für den n-ten Punkt einer Sitzung (nur sichere Zeichen). */
export const punktRef = (sitzung: string, n: number) => `${PUNKT_REF}/${sitzung.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}/${String(n).padStart(4, '0')}`;

/** Git-Befehle für einen vollständigen Schnappschuss inkl. neuer Dateien über einen eigenen Index (der echte Index bleibt unberührt). */
export function schnappschussSchritte(ref: string, nachricht: string): string[][] {
  return [
    ['add', '-A'],                         // mit GIT_INDEX_FILE=<temp>
    ['write-tree'],                        // → Baum
    ['commit-tree', '<baum>', '-m', nachricht],   // Eltern (HEAD) werden ergänzt, wenn vorhanden
    ['update-ref', ref, '<commit>'],
  ];
}

/** Neuester Punkt aus einer Ref-Liste („git for-each-ref“-Ausgabe: refname). */
export function letzterPunkt(refs: string[], sitzung?: string): string | null {
  const liste = refs.map((r) => r.trim()).filter((r) => r.startsWith(`${PUNKT_REF}/`) && (!sitzung || r.startsWith(`${PUNKT_REF}/${sitzung.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}/`)));
  return liste.sort().at(-1) ?? null;
}
