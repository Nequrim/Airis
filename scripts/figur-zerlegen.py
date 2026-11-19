"""Zerlegt das Avatar-Bild „AIRIS Cyber“ (links vollständig, rechts in Teile zerlegt, weißer Hintergrund).

Aufruf (eingebettetes Python von AIRIS, braucht PIL + numpy):
    python scripts/figur-zerlegen.py ui/public/figur/cyber/quelle.webp ui/public/figur/cyber

Ergebnis:
    voll.png            linke, vollständige Figur – freigestellt und zugeschnitten
    teile/NN.png        jedes Einzelteil der rechten Seite (Körperteile, Splitter, Funken)
    teile.json          Position (im Quellbild), Größe, Art jedes Teils + Rahmen der beiden Hälften
"""
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

quelle, ziel = Path(sys.argv[1]), Path(sys.argv[2])
bild = Image.open(quelle).convert("RGBA")
a = np.array(bild)
H, W = a.shape[:2]
rgb = a[:, :, :3].astype(int)

# --- Hintergrund: fast weiß UND vom Rand aus erreichbar (weißes Fell innerhalb der Umrisse bleibt) ---
hell = (rgb.min(axis=2) > 222) & ((rgb.max(axis=2) - rgb.min(axis=2)) < 28)
weg = np.zeros((H, W), bool)
q = deque()
for x in range(W):
    for y in (0, H - 1):
        if hell[y, x] and not weg[y, x]:
            weg[y, x] = True; q.append((y, x))
for y in range(H):
    for x in (0, W - 1):
        if hell[y, x] and not weg[y, x]:
            weg[y, x] = True; q.append((y, x))
while q:
    y, x = q.popleft()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < H and 0 <= nx < W and hell[ny, nx] and not weg[ny, nx]:
            weg[ny, nx] = True; q.append((ny, nx))

# Helle Säume (WebP-Kompression) direkt am Hintergrund entfernen – zwei Durchgänge
for _ in range(2):
    nachbar = np.zeros_like(weg)
    nachbar[1:, :] |= weg[:-1, :]; nachbar[:-1, :] |= weg[1:, :]; nachbar[:, 1:] |= weg[:, :-1]; nachbar[:, :-1] |= weg[:, 1:]
    saum = nachbar & ~weg & (rgb.min(axis=2) > 200) & ((rgb.max(axis=2) - rgb.min(axis=2)) < 40)
    weg |= saum
a[weg, 3] = 0

# --- Zusammenhängende Teile finden ---
fg = a[:, :, 3] > 0
lab = np.zeros((H, W), int)
teile = []
n = 0
for y in range(H):
    for x in range(W):
        if fg[y, x] and not lab[y, x]:
            n += 1
            q = deque([(y, x)]); lab[y, x] = n; ys = []; xs = []
            while q:
                cy, cx = q.popleft(); ys.append(cy); xs.append(cx)
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H and 0 <= nx < W and fg[ny, nx] and not lab[ny, nx]:
                            lab[ny, nx] = n; q.append((ny, nx))
            teile.append({"nr": n, "x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "flaeche": len(xs),
                          "mx": float(np.mean(xs)), "my": float(np.mean(ys))})

MITTE = 640  # linke Hälfte: vollständige Figur, rechte Hälfte: Einzelteile
links = [t for t in teile if t["mx"] < MITTE and t["flaeche"] >= 20]
rechts = [t for t in teile if t["mx"] >= MITTE and t["flaeche"] >= 60]

ziel.mkdir(parents=True, exist_ok=True)
(ziel / "teile").mkdir(exist_ok=True)

# vollständige Figur: alle linken Teile zusammen, zugeschnitten
x0 = min(t["x0"] for t in links) - 2; y0 = min(t["y0"] for t in links) - 2
x1 = max(t["x1"] for t in links) + 3; y1 = max(t["y1"] for t in links) + 3
maske = np.isin(lab, [t["nr"] for t in links])
voll = a.copy(); voll[~maske, 3] = 0
Image.fromarray(voll[y0:y1, x0:x1]).save(ziel / "voll.png", optimize=True)

liste = []
for i, t in enumerate(sorted(rechts, key=lambda t: (t["y0"], t["x0"]))):
    m = lab == t["nr"]
    stueck = a.copy(); stueck[~m, 3] = 0
    stueck = stueck[t["y0"]:t["y1"] + 1, t["x0"]:t["x1"] + 1]
    datei = f"{i:02d}.png"
    Image.fromarray(stueck).save(ziel / "teile" / datei, optimize=True)
    art = "funke" if t["flaeche"] < 320 else "teil"
    liste.append({"datei": datei, "x": t["x0"], "y": t["y0"], "b": t["x1"] - t["x0"] + 1, "h": t["y1"] - t["y0"] + 1,
                  "mx": round(t["mx"], 1), "my": round(t["my"], 1), "flaeche": t["flaeche"], "art": art})

rx0 = min(t["x"] for t in liste); ry0 = min(t["y"] for t in liste)
rx1 = max(t["x"] + t["b"] for t in liste); ry1 = max(t["y"] + t["h"] for t in liste)
json.dump({
    "quelle": {"b": W, "h": H},
    "voll": {"x": int(x0), "y": int(y0), "b": int(x1 - x0), "h": int(y1 - y0)},
    "zerlegt": {"x": int(rx0), "y": int(ry0), "b": int(rx1 - rx0), "h": int(ry1 - ry0)},
    "teile": liste,
}, open(ziel / "teile.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"voll: {x1 - x0}x{y1 - y0} aus {len(links)} Stücken; Teile: {len(liste)} ({sum(1 for t in liste if t['art'] == 'teil')} Teile, {sum(1 for t in liste if t['art'] == 'funke')} Funken)")
