// Reine Logik der Update-Suche (testbar): aus den letzten Releases das neueste wählen, das für DIESES System
// wirklich installierbar ist (Paket + Signatur). Neuere Releases ohne Paket (z. B. Build läuft noch) werden gemeldet, blockieren aber nicht.

export interface ReleaseDaten { tag_name: string; body?: string | null; draft?: boolean; prerelease?: boolean; assets: { name: string }[] }
export interface UpdateWahl { neueste: string | null; verfuegbar: boolean; notizen: string; installer: string | null; inArbeit?: string }

/** Stabile Version x.y.z (optional mit v); Vorab-Versionen wie 0.12.0-rc1 → null. */
export function stabileVersion(tag: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function vergleiche(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}

export function waehleUpdate(releases: ReleaseDaten[], aktuell: string, muster: RegExp): UpdateWahl {
  // eigene Version auch mit Zusatz lesen (0.13.2-test, 0.14.0-rc1) – sonst galt sie als 0.0.0 und ein ÄLTERES Release als Update
  const ist = stabileVersion(aktuell) ?? (/^v?(\d+)\.(\d+)\.(\d+)/.exec(aktuell.trim())?.slice(1).map(Number) ?? [0, 0, 0]);
  const kandidaten = releases
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => ({ r, v: stabileVersion(r.tag_name) }))
    .filter((x): x is { r: ReleaseDaten; v: number[] } => !!x.v)
    .sort((a, b) => vergleiche(b.v, a.v));
  const namen = (r: ReleaseDaten) => new Set(r.assets.map((a) => a.name));
  const installerVon = (r: ReleaseDaten) => {
    const n = namen(r);
    return r.assets.map((a) => a.name).find((x) => muster.test(x) && n.has(`${x}.sig`)) ?? null;
  };
  const passend = kandidaten.find((k) => installerVon(k.r));
  const neuesteGesamt = kandidaten[0];
  // neuere Version ohne Paket für dieses System (Build läuft noch oder ist gescheitert)
  const inArbeit = neuesteGesamt && neuesteGesamt !== passend && vergleiche(neuesteGesamt.v, ist) > 0 ? neuesteGesamt.v.join('.') : undefined;
  if (!passend) return { neueste: null, verfuegbar: false, notizen: '', installer: null, inArbeit };
  return {
    neueste: passend.v.join('.'),
    verfuegbar: vergleiche(passend.v, ist) > 0,
    notizen: passend.r.body ?? '',
    installer: installerVon(passend.r),
    inArbeit,
  };
}
