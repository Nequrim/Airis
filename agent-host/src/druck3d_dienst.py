#!/usr/bin/env python3
"""AIRIS 3D-Druck-Vorbereitung (eigene uv-Umgebung: trimesh, manifold3d, numpy, scipy, rtree, scikit-image).

Aufruf:  python druck3d_dienst.py <auftrag.json>
Ausgabe: Zeilen "AIRISDRUCK {json}" – {"phase", "text"} als Fortschritt, am Ende {"ergebnis": {...}} oder {"fehler": "..."}.

Aktionen
  vorbereiten  laden → reparieren (dicht/manifold) → skalieren (mm) → ausrichten (wenig Überhang) → flacher Boden
               → optional aushöhlen (Harz, mit Ablauflöchern) → prüfen (Wandstärke, Überhänge) → 3MF + STL
  messen       nur prüfen (Maße, Volumen, Dichtheit, Wandstärke, Überhänge) – z. B. für OpenSCAD-Ergebnisse

Die Bewertung (Probleme auf Deutsch, Ampel) macht druck3dLogik.ts – hier nur Geometrie und Zahlen.
"""
import json
import math
import os
import sys
import zipfile

import numpy as np
import trimesh

try:
    import manifold3d as mf
except Exception:  # pragma: no cover – ohne manifold3d geht es mit trimesh allein weiter
    mf = None


def melde(**k):
    print("AIRISDRUCK " + json.dumps(k, ensure_ascii=False), flush=True)


# ---------------------------------------------------------------- Laden

def laden(pfad, faktor):
    """GLB/GLTF/STL/OBJ/3MF/PLY → ein Dreiecksnetz in mm (Texturen/Farben fallen weg, Szene-Transformationen gelten)."""
    m = trimesh.load(pfad, force="mesh", process=False)
    if isinstance(m, trimesh.Scene):  # leere Szene o. Ä.
        m = m.to_geometry() if hasattr(m, "to_geometry") else m.dump(concatenate=True)
    if m is None or len(getattr(m, "faces", [])) == 0:
        raise ValueError("Die Datei enthält kein Dreiecksnetz.")
    v = np.asarray(m.vertices, dtype=np.float64) * float(faktor)
    netz = trimesh.Trimesh(vertices=v, faces=np.asarray(m.faces), process=False)
    return netz


# ---------------------------------------------------------------- Reparatur

def aufraeumen(m):
    """Doppelte Punkte verschweißen (UV-Nähte!), entartete/doppelte Dreiecke weg."""
    m = trimesh.Trimesh(vertices=m.vertices, faces=m.faces, process=False)
    m.merge_vertices(digits_vertex=5)
    m.update_faces(m.nondegenerate_faces())
    m.update_faces(m.unique_faces())
    m.remove_unreferenced_vertices()
    return m


def randschleifen(m):
    """Geordnete Rand-Schleifen (Kanten, die nur zu einem Dreieck gehören), gerichtet wie im Dreieck."""
    kanten = m.edges  # gerichtet, je Dreieck 3
    sortiert = np.sort(kanten, axis=1)
    _, inv, anz = np.unique(sortiert, axis=0, return_inverse=True, return_counts=True)
    rand = kanten[anz[inv.reshape(-1)] == 1]
    if len(rand) == 0:
        return []
    weiter = {}
    for a, b in rand:
        weiter.setdefault(int(a), []).append(int(b))
    schleifen, besucht = [], set()
    for start in list(weiter.keys()):
        if start in besucht:
            continue
        s, p = [start], start
        besucht.add(start)
        while True:
            nachfolger = [q for q in weiter.get(p, []) if q not in besucht or q == start]
            if not nachfolger:
                break
            q = nachfolger[0]
            if q == start:
                break
            s.append(q)
            besucht.add(q)
            p = q
            if len(s) > 200000:
                break
        if len(s) >= 3:
            schleifen.append(s)
    return schleifen


def loecher_fuellen(m, max_kanten=4000):
    """Füllt Löcher mit einem Fächer um den Schwerpunkt (auch große, nicht nur Dreiecke/Vierecke)."""
    schleifen = randschleifen(m)
    if not schleifen:
        return m, 0
    v = list(m.vertices)
    f = list(m.faces)
    n = 0
    for s in schleifen:
        if len(s) > max_kanten:
            continue
        if len(s) == 3:
            # Rand läuft a→b im Nachbardreieck, das Loch-Dreieck muss andersherum laufen
            f.append([s[2], s[1], s[0]])
        else:
            mitte = np.mean(np.asarray([v[i] for i in s]), axis=0)
            c = len(v)
            v.append(mitte)
            for i in range(len(s)):
                a, b = s[i], s[(i + 1) % len(s)]
                f.append([b, a, c])
        n += 1
    neu = trimesh.Trimesh(vertices=np.asarray(v), faces=np.asarray(f), process=False)
    return neu, n


def zu_manifold(m):
    if mf is None:
        return None
    try:
        mesh = mf.Mesh(vert_properties=np.asarray(m.vertices, dtype=np.float32), tri_verts=np.asarray(m.faces, dtype=np.uint32))
        k = mf.Manifold(mesh)
        if k.status() != mf.Error.NoError or k.is_empty():
            return None
        return k
    except Exception:
        return None


def aus_manifold(k):
    mesh = k.to_mesh()
    v = np.asarray(mesh.vert_properties)[:, :3].astype(np.float64)
    return trimesh.Trimesh(vertices=v, faces=np.asarray(mesh.tri_verts, dtype=np.int64), process=False)


def voxel_neu(m, aufloesung=220):
    """Rückfall für kaputte Netze: Voxel füllen und neu triangulieren (verliert feine Details < 1 Voxel)."""
    from skimage import measure  # noqa: WPS433
    from scipy import ndimage

    pitch = float(max(m.extents)) / aufloesung
    vg = m.voxelized(pitch)
    gitter = ndimage.binary_fill_holes(vg.matrix)
    gitter = np.pad(gitter, 1)
    verts, faces, _, _ = measure.marching_cubes(gitter.astype(np.float32), 0.5)
    verts = trimesh.transform_points(verts - 1, vg.transform)  # Index-Raum (ohne Rand) → mm
    neu = trimesh.Trimesh(vertices=verts, faces=faces, process=True)
    trimesh.repair.fix_normals(neu)
    return neu, pitch


def reparieren(m, inseln_anteil=0.01):
    """Dicht + manifold machen. Gibt (Netz, Bericht-Teile) zurück."""
    bericht = {"inseln_entfernt": 0, "loecher_gefuellt": 0, "reparatur": [], "voxel_rueckfall": False}
    m = aufraeumen(m)
    teile = m.split(only_watertight=False)
    if len(teile) == 0:
        teile = [m]
    # schwebende Inseln: winzige Teile (gemessen an der Diagonale UND der Dreieckszahl) entfernen
    diag = float(np.linalg.norm(m.extents)) or 1.0
    gesamt = sum(len(t.faces) for t in teile)
    behalten = []
    for t in teile:
        klein = (float(np.linalg.norm(t.extents)) < 0.1 * diag) and (len(t.faces) < inseln_anteil * gesamt * 5)
        winzig = len(t.faces) < 4
        if (klein or winzig) and len(teile) > 1:
            bericht["inseln_entfernt"] += 1
        else:
            behalten.append(t)
    if bericht["inseln_entfernt"]:
        bericht["reparatur"].append(f"{bericht['inseln_entfernt']} lose Kleinteile entfernt")

    solide, kaputt = [], []
    for t in behalten:
        t = aufraeumen(t)
        if not t.is_watertight:
            t, n = loecher_fuellen(t)
            bericht["loecher_gefuellt"] += n
            t = aufraeumen(t)
        trimesh.repair.fix_normals(t)
        if t.is_watertight and t.volume < 0:
            t.invert()
        k = zu_manifold(t)
        (solide if k is not None else kaputt).append((t, k))
    if bericht["loecher_gefuellt"]:
        bericht["reparatur"].append(f"{bericht['loecher_gefuellt']} Löcher geschlossen")

    if kaputt or mf is None:
        # Teile, die sich nicht schließen lassen → alles zusammen über Voxel neu aufbauen
        alles = trimesh.util.concatenate([t for t, _ in solide + kaputt])
        neu, pitch = voxel_neu(alles)
        bericht["voxel_rueckfall"] = True
        bericht["reparatur"].append(f"Netz war nicht reparierbar – über Voxel neu aufgebaut (Raster {pitch:.2f} mm)")
        k = zu_manifold(neu)
        return (aus_manifold(k) if k is not None else neu), bericht

    # überlappende Teile zu EINEM Körper vereinen (Slicer mögen keine Überschneidungen)
    if len(solide) > 1:
        k = mf.Manifold.batch_boolean([k for _, k in solide], mf.OpType.Add)
        bericht["reparatur"].append(f"{len(solide)} Teile zu einem Körper vereint")
    else:
        k = solide[0][1]
    return aus_manifold(k), bericht


# ---------------------------------------------------------------- Ausrichten

def drehung_auf(normal):
    """Rotationsmatrix 4×4, die `normal` nach -Z dreht (diese Fläche liegt dann auf dem Bett)."""
    return trimesh.geometry.align_vectors(np.asarray(normal, dtype=np.float64), [0.0, 0.0, -1.0])


def ueberhang(m, grad=45.0, bett_toleranz=0.3):
    """Fläche (mm²), die steiler als `grad` (von der Senkrechten) nach unten zeigt – ohne das Bett selbst."""
    n = m.face_normals
    flaechen = m.area_faces
    z_min = m.bounds[0][2]
    grenze = -math.cos(math.radians(grad))  # Normale z < -cos(45°) → überhängend
    unten = m.triangles[:, :, 2].max(axis=1) <= z_min + bett_toleranz
    haengt = (n[:, 2] < grenze) & ~unten
    bett = unten & (n[:, 2] < -0.95)
    return float(flaechen[haengt].sum()), float(flaechen[bett].sum()), haengt


def ausrichten(m, grad=45.0, kandidaten_max=40):
    """Probiert die 6 Achsrichtungen und die größten Flächen der konvexen Hülle; nimmt die mit dem wenigsten Überhang."""
    kandidaten = [(0, 0, -1), (0, 0, 1), (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)]
    try:
        h = m.convex_hull
        facetten = sorted(zip(h.facets_area, h.facets_normal), key=lambda x: -x[0])[:kandidaten_max]
        kandidaten += [tuple(nv) for _, nv in facetten]
    except Exception:
        pass
    gesamt = float(m.area) or 1.0
    beste = None
    for nv in kandidaten:
        T = drehung_auf(nv)
        t = m.copy()
        t.apply_transform(T)
        ueb, bett, _ = ueberhang(t, grad)
        hoehe = float(t.extents[2])
        # Ziel: wenig Überhang, gute Auflage, nicht unnötig hoch (Druckzeit, Kippen)
        note = ueb / gesamt + 0.02 * hoehe / max(float(max(t.extents)), 1e-6) - 0.5 * min(bett / gesamt, 0.1)
        if beste is None or note < beste[0] - 1e-9:
            beste = (note, T, ueb)
    return beste[1]


def auf_bett(m):
    """Unterseite auf z = 0, in x/y mittig."""
    b = m.bounds
    m.apply_translation([-(b[0][0] + b[1][0]) / 2, -(b[0][1] + b[1][1]) / 2, -b[0][2]])
    return m


def boden_abflachen(m, max_mm=1.0, ziel_anteil=0.02):
    """Hat das Teil kaum Auflage (rund/organisch), wird unten eine dünne Scheibe abgeschnitten (max. max_mm)."""
    _, bett, _ = ueberhang(m)
    grund = float(m.extents[0] * m.extents[1]) or 1.0
    if bett / grund >= ziel_anteil or mf is None:
        return m, 0.0
    k = zu_manifold(m)
    if k is None:
        return m, 0.0
    schnitt = 0.0
    for mm in (0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0):
        if mm > max_mm or mm > 0.03 * float(m.extents[2]):
            break
        t = k.trim_by_plane([0.0, 0.0, 1.0], mm)
        if t.is_empty():
            break
        neu = aus_manifold(t)
        neu.apply_translation([0, 0, -mm])
        _, b2, _ = ueberhang(neu)
        schnitt = mm
        m = neu
        if b2 / grund >= ziel_anteil:
            break
    return m, schnitt


# ---------------------------------------------------------------- Aushöhlen (Harz)

def aushoehlen(m, wand_mm=2.0, loch_mm=3.0, loecher=2):
    """Innen hohl mit Wand `wand_mm` (Voxel-Erosion) und Ablauflöchern unten, damit kein Harz eingeschlossen wird."""
    from scipy import ndimage
    from skimage import measure

    if mf is None:
        raise RuntimeError("manifold3d fehlt – Aushöhlen nicht möglich.")
    pitch = max(min(wand_mm / 3.0, float(max(m.extents)) / 160.0), 0.05)
    vg = m.voxelized(pitch)
    voll = ndimage.binary_fill_holes(vg.matrix)
    schritte = max(1, int(round(wand_mm / pitch)))
    innen = ndimage.binary_erosion(voll, iterations=schritte)
    if innen.sum() < 8:
        return m, {"hohl": False, "grund": "Teil ist zu dünn zum Aushöhlen"}
    innen = np.pad(innen, 1)
    verts, faces, _, _ = measure.marching_cubes(innen.astype(np.float32), 0.5)
    verts = trimesh.transform_points(verts - 1, vg.transform)
    kern = trimesh.Trimesh(vertices=verts, faces=faces, process=True)
    trimesh.repair.fix_normals(kern)
    aussen, kk = zu_manifold(m), zu_manifold(kern)
    if aussen is None or kk is None:
        return m, {"hohl": False, "grund": "Hohlraum ließ sich nicht sauber bilden"}
    hohl = aussen - kk
    # Ablauflöcher: an den tiefsten Stellen des Hohlraums senkrecht durch den Boden
    kv = np.asarray(kern.vertices)
    z0 = kv[:, 2].min()
    unten = kv[kv[:, 2] <= z0 + 2 * pitch]
    punkte = [unten[np.argmin(unten[:, 0])], unten[np.argmax(unten[:, 0])]][: max(1, loecher)]
    r = loch_mm / 2.0
    for p in punkte:
        hoehe = (z0 - m.bounds[0][2]) + 2 * pitch + 1.0
        zyl = mf.Manifold.cylinder(hoehe + 2.0, r, r, 32).translate([float(p[0]), float(p[1]), float(m.bounds[0][2]) - 1.0])
        hohl = hohl - zyl
    neu = aus_manifold(hohl)
    if abs(neu.volume) > 0.98 * abs(m.volume):
        return m, {"hohl": False, "grund": "Hohlraum ließ sich nicht abziehen"}
    return neu, {"hohl": True, "wand_mm": wand_mm, "loch_mm": loch_mm, "loecher": len(punkte), "volumen_vorher_mm3": float(m.volume)}


# ---------------------------------------------------------------- Prüfen

def wandstaerke(m, strahlen=1500, grenze_mm=1.0):
    """Strahlen von der Oberfläche nach innen: Abstand bis zur Gegenwand = örtliche Wandstärke."""
    if len(m.faces) == 0:
        return None
    try:
        punkte, idx = trimesh.sample.sample_surface_even(m, strahlen, seed=7)
    except TypeError:
        punkte, idx = trimesh.sample.sample_surface_even(m, strahlen)
    if len(punkte) == 0:
        return None
    richt = -m.face_normals[idx]
    start = punkte + richt * 1e-3
    orte, strahl, _ = m.ray.intersects_location(start, richt, multiple_hits=False)
    if len(strahl) == 0:
        return None
    d = np.linalg.norm(orte - start[strahl], axis=1) + 1e-3
    d = d[d > 0.01]
    if len(d) == 0:
        return None
    return {
        "min_wand_mm": round(float(d.min()), 3),
        "wand_p5_mm": round(float(np.percentile(d, 5)), 3),
        "wand_median_mm": round(float(np.median(d)), 3),
        "duenn_anteil": round(float((d < grenze_mm).mean()), 4),
        "strahlen": int(len(d)),
    }


def pruefen(m, grad=45.0, min_wand_mm=1.0, strahlen=1500):
    ueb, bett, _ = ueberhang(m, grad)
    gesamt = float(m.area) or 1.0
    r = {
        "wasserdicht": bool(m.is_watertight),
        "manifold": zu_manifold(m) is not None,
        "volumen_mm3": round(float(abs(m.volume)) if m.is_watertight else 0.0, 2),
        "flaeche_mm2": round(gesamt, 2),
        "masse_mm": [round(float(x), 3) for x in m.extents],
        "min_ecke_mm": [round(float(x), 3) for x in m.bounds[0]],
        "dreiecke": int(len(m.faces)),
        "ueberhang_anteil": round(ueb / gesamt, 4),
        "ueberhang_flaeche_mm2": round(ueb, 2),
        "boden_flaeche_mm2": round(bett, 2),
        "teile": int(len(m.split(only_watertight=False))) if len(m.faces) < 2_000_000 else 1,
    }
    w = wandstaerke(m, strahlen, min_wand_mm)
    if w:
        r.update(w)
    return r


# ---------------------------------------------------------------- Export

def schreibe_3mf(m, pfad, name="AIRIS"):
    """3MF (Core-Spezifikation, Einheit Millimeter) – ohne lxml."""
    v = "".join(f'<vertex x="{x:.5f}" y="{y:.5f}" z="{z:.5f}"/>' for x, y, z in m.vertices)
    f = "".join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in m.faces)
    name = (name or "AIRIS").replace("&", "+").replace("<", "").replace(">", "").replace('"', "")
    modell = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
        '<metadata name="Application">AIRIS</metadata>'
        f'<resources><object id="1" type="model" name="{name}"><mesh><vertices>{v}</vertices><triangles>{f}</triangles></mesh></object></resources>'
        '<build><item objectid="1"/></build></model>'
    )
    typen = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
    )
    with zipfile.ZipFile(pfad, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", typen)
        z.writestr("_rels/.rels", rels)
        z.writestr("3D/3dmodel.model", modell)


def exportieren(m, ordner, name, formate):
    os.makedirs(ordner, exist_ok=True)
    dateien = {}
    if "stl" in formate:
        p = os.path.join(ordner, name + ".stl")
        m.export(p, file_type="stl")
        dateien["stl"] = p
    if "3mf" in formate:
        p = os.path.join(ordner, name + ".3mf")
        schreibe_3mf(m, p, name)
        dateien["3mf"] = p
    return dateien


# ---------------------------------------------------------------- Ablauf

def skalierung(masse, ziel_mm, achse):
    if not ziel_mm:
        return 1.0
    i = {"x": 0, "y": 1, "z": 2}.get(achse)
    ist = float(masse[i]) if i is not None else float(max(masse))
    return float(ziel_mm) / ist if ist > 0 else 1.0


def vorbereiten(a):
    melde(phase="laden", text="Modell wird geladen …")
    m = laden(a["eingabe"], a.get("faktor", 1.0))
    eingang = {"eingabe_masse_mm": [round(float(x), 3) for x in m.extents], "eingabe_dreiecke": int(len(m.faces)),
               "eingabe_wasserdicht": bool(aufraeumen(m).is_watertight)}
    melde(phase="reparieren", text="Netz wird repariert (dicht, manifold) …")
    m, rep = reparieren(m, a.get("inseln_anteil", 0.01))
    f = skalierung(m.extents, a.get("ziel_mm"), a.get("ziel_achse", "max"))
    if abs(f - 1.0) > 1e-9:
        m.apply_scale(f)
    grad = float(a.get("ueberhang_grad", 45))
    drehung = np.eye(4)
    if a.get("orientieren", True):
        melde(phase="ausrichten", text="Beste Lage wird gesucht (wenig Überhang) …")
        drehung = ausrichten(m, grad)
        m.apply_transform(drehung)
        # nach dem Drehen auf das Zielmaß nachziehen, falls an einer Achse gemessen wird
        if a.get("ziel_mm") and a.get("ziel_achse") in ("x", "y", "z"):
            f2 = skalierung(m.extents, a["ziel_mm"], a["ziel_achse"])
            if abs(f2 - 1.0) > 1e-6:
                m.apply_scale(f2)
                f *= f2
    m = auf_bett(m)
    abgeflacht = 0.0
    if a.get("boden_abflachen", True):
        m, abgeflacht = boden_abflachen(m, float(a.get("abflachen_max_mm", 1.0)))
        m = auf_bett(m)
        if abgeflacht:
            rep["reparatur"].append(f"Unterseite um {abgeflacht:.1f} mm abgeflacht (bessere Haftung)")
    hohl = None
    if a.get("aushoehlen"):
        melde(phase="aushoehlen", text="Wird ausgehöhlt (Harz) …")
        h = a["aushoehlen"]
        m, hohl = aushoehlen(m, float(h.get("wand_mm", 2.0)), float(h.get("loch_mm", 3.0)), int(h.get("loecher", 2)))
        m = auf_bett(m)
    melde(phase="pruefen", text="Wandstärke und Überhänge werden geprüft …")
    r = pruefen(m, grad, float(a.get("min_wand_mm", 1.0)), int(a.get("strahlen", 1500)))
    melde(phase="export", text="3MF und STL werden geschrieben …")
    r["dateien"] = exportieren(m, a["ausgabe"], a.get("name", "modell"), a.get("formate", ["3mf", "stl"]))
    r.update(eingang)
    r.update(rep)
    r["skalierung"] = round(f, 6)
    r["drehung"] = [[round(float(x), 6) for x in zeile[:3]] for zeile in drehung[:3]]
    r["abgeflacht_mm"] = abgeflacht
    if hohl:
        r["hohl"] = hohl
    return r


def messen(a):
    melde(phase="laden", text="Modell wird geladen …")
    m = aufraeumen(laden(a["eingabe"], a.get("faktor", 1.0)))
    melde(phase="pruefen", text="Wird vermessen …")
    return pruefen(m, float(a.get("ueberhang_grad", 45)), float(a.get("min_wand_mm", 1.0)), int(a.get("strahlen", 1500)))


def main():
    if len(sys.argv) < 2:
        print("Aufruf: druck3d_dienst.py <auftrag.json> | --pruefen", file=sys.stderr)
        sys.exit(2)
    if sys.argv[1] == "--pruefen":
        k = trimesh.creation.box((10, 10, 10))
        melde(ergebnis={"ok": True, "trimesh": trimesh.__version__, "manifold3d": mf is not None, "wasserdicht": bool(k.is_watertight)})
        return
    with open(sys.argv[1], encoding="utf-8") as d:
        a = json.load(d)
    try:
        ergebnis = messen(a) if a.get("aktion") == "messen" else vorbereiten(a)
        melde(ergebnis=ergebnis)
    except Exception as e:  # Fehler als JSON an AIRIS, nicht als Stacktrace
        melde(fehler=f"{type(e).__name__}: {e}"[:600])
        sys.exit(1)


if __name__ == "__main__":
    main()
