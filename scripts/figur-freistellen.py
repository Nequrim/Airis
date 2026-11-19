"""Stellt das vom Nutzer geschnittene Bild „AIRIS Cyber“ frei und rechnet weiche Kanten aus.

Die Vorlage ist ein JPG mit eingebranntem Schachbrett (Grautöne ≈200/≈240). Das Skript macht daraus ein echtes
RGBA-PNG mit sauberem Alpha:
  1. Hintergrund = neutrale helle Grautöne, vom Rand aus erreichbar, plus eingeschlossene Schachbrett-Lücken.
  2. Randband (±2 px): Vordergrundfarbe F und Hintergrund B aus der Nachbarschaft schätzen und
     α = ⟨C−B, F−B⟩ / |F−B|² lösen (Matting). Keine Treppen, keine grauen Säume, keine JPG-Ränder.
  3. Krümel entfernen, zuschneiden.

Aufruf (eingebettetes Python von AIRIS, braucht PIL + numpy):
    python scripts/figur-freistellen.py ui/public/figur/cyber/quelle-geschnitten.jpg ui/public/figur/cyber/voll.png
    python scripts/figur-freistellen.py --teile ui/public/figur/cyber/teile   (Fragmente der Erscheinungs-Animation weich)
"""
import sys
from collections import deque

import numpy as np
from PIL import Image



def teile_weich(ordner):
    """Harte 0/255-Kanten der Fragmente: Alpha aus der Weiß-Mischung im Randband schätzen und leicht glätten."""
    from pathlib import Path
    for datei in sorted(Path(ordner).glob("*.png")):
        a = np.array(Image.open(datei).convert("RGBA")).astype(np.float32)
        al = a[..., 3] / 255
        innen = al > 0.5
        h, w = al.shape
        rand = np.zeros_like(innen)
        p = np.pad(innen, 1)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                rand |= p[dy:dy + h, dx:dx + w] != innen
        rand &= innen
        # helle Randpixel waren mit dem weißen Hintergrund gemischt: Deckung = Abstand zu Weiß relativ zur Innenfarbe
        # (zwei Ringe: nach dem ersten liegt der nächste helle Saum außen)
        weiss = 255 - a[..., :3].min(axis=2)
        deckung = np.clip((weiss - 12) / 110, 0, 1)
        al = np.where(rand, al * deckung, al)
        innen2 = al > 0.5
        p2 = np.pad(innen2, 1)
        rand2 = np.zeros_like(innen2)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                rand2 |= p2[dy:dy + h, dx:dx + w] != innen2
        rand2 &= innen2 & ~rand
        al = np.where(rand2, al * np.maximum(deckung, 0.5), al)
        rand |= rand2
        # Treppen glätten: nur die inneren Randpixel zum 3×3-Mittel ziehen (außen liegt keine gültige Farbe)
        summe = np.zeros_like(al)
        q = np.pad(al, 1)
        for dy in (0, 1, 2):
            for dx in (0, 1, 2):
                summe += q[dy:dy + h, dx:dx + w]
        al = np.where(rand, 0.6 * al + 0.4 * summe / 9, al)
        a[..., 3] = np.clip(al * 255, 0, 255)
        Image.fromarray(a.round().astype(np.uint8), "RGBA").save(datei, optimize=True)
    print("Fragmente weich:", ordner)


if sys.argv[1] == "--teile":
    teile_weich(sys.argv[2])
    sys.exit(0)

quelle, ziel = sys.argv[1], sys.argv[2]
C = np.array(Image.open(quelle).convert("RGB")).astype(np.float32)
H, W = C.shape[:2]
grau = C.mean(axis=2)
bunt = C.max(axis=2) - C.min(axis=2)


def nachbarn(m: np.ndarray) -> np.ndarray:
    """8er-Nachbarschaft: True, wenn ein Nachbar True ist."""
    n = np.zeros_like(m)
    n[1:, :] |= m[:-1, :]; n[:-1, :] |= m[1:, :]; n[:, 1:] |= m[:, :-1]; n[:, :-1] |= m[:, 1:]
    n[1:, 1:] |= m[:-1, :-1]; n[:-1, :-1] |= m[1:, 1:]; n[1:, :-1] |= m[:-1, 1:]; n[:-1, 1:] |= m[1:, :-1]
    return n


def dehnen(m: np.ndarray, r: int) -> np.ndarray:
    for _ in range(r):
        m = m | nachbarn(m)
    return m


def komponenten(m: np.ndarray):
    """Zusammenhängende Flächen (4er-Nachbarschaft) als Liste von (ys, xs)."""
    lab = np.zeros(m.shape, np.int32)
    erg = []
    for y0, x0 in zip(*np.nonzero(m)):
        if lab[y0, x0]:
            continue
        n = len(erg) + 1
        q = deque([(y0, x0)]); lab[y0, x0] = n; ys = []; xs = []
        while q:
            y, x = q.popleft(); ys.append(y); xs.append(x)
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = n; q.append((ny, nx))
        erg.append((np.array(ys), np.array(xs)))
    return erg


# --- 1. Hintergrund ---
kandidat = (bunt <= 14) & (grau >= 176)
dunkel = kandidat & (np.abs(grau - 199) < 14)
hell = kandidat & (np.abs(grau - 240) < 13)
bg = np.zeros((H, W), bool)
for ys, xs in komponenten(kandidat):
    am_rand = ys.min() == 0 or xs.min() == 0 or ys.max() == H - 1 or xs.max() == W - 1
    # eingeschlossene Lücke: fast nur Schachbrett-Töne UND beide Töne deutlich vertreten (echtes Schachbrett).
    # Weißes Fell und helle Klingen bestehen nur aus einem hellen Ton und bleiben.
    d, h = dunkel[ys, xs].mean(), hell[ys, xs].mean()
    luecke = len(ys) >= 150 and d + h > 0.9 and min(d, h) > 0.15
    if am_rand or luecke:
        bg[ys, xs] = True
# JPG-Reste am Rand: helle, fast graue Pixel direkt am Hintergrund gehören dazu (die Figur hat überall eine dunkle
# Kontur – helles Fell grenzt nie direkt an den Hintergrund)
for _ in range(3):
    bg |= nachbarn(bg) & (grau > 165) & (bunt < 32)
# einzelne helle Inseln ohne Kontur (Schachbrett-Krümel), die ganz von Hintergrund umgeben sind
for ys, xs in komponenten(~bg):
    if len(ys) < 40 and grau[ys, xs].mean() > 160:
        bg[ys, xs] = True

# --- 2. Matting im Randband ---
band = dehnen(bg, 2) & dehnen(~bg, 2)
fg_sicher = ~bg & ~band
bg_sicher = bg & ~band


def ausbreiten(farbe: np.ndarray, bekannt: np.ndarray, schritte: int) -> np.ndarray:
    """Farben bekannter Pixel nach außen tragen (Mittel der bekannten Nachbarn)."""
    f = np.where(bekannt[..., None], farbe, 0).astype(np.float32)
    k = bekannt.copy()
    for _ in range(schritte):
        summe = np.zeros_like(f); anzahl = np.zeros((H, W), np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == dx == 0:
                    continue
                sk = np.roll(np.roll(k, dy, 0), dx, 1); sf = np.roll(np.roll(f, dy, 0), dx, 1)
                summe += sf * sk[..., None]; anzahl += sk
        neu = ~k & (anzahl > 0)
        f[neu] = summe[neu] / anzahl[neu, None]
        k |= neu
    return f


F = ausbreiten(C, fg_sicher, 6)
B = ausbreiten(C, bg_sicher, 6)
d = F - B
nenner = (d * d).sum(axis=2)
alpha_band = np.clip(((C - B) * d).sum(axis=2) / np.maximum(nenner, 1e-3), 0, 1)
# Vorder- und Hintergrund kaum unterscheidbar (helles Fell am Rand): harte Entscheidung behalten
alpha_band = np.where(nenner < 900, (~bg).astype(np.float32), alpha_band)
alpha = np.where(band, alpha_band, (~bg).astype(np.float32))

# leicht glätten, nur im Band (Treppen der Vorlage weg)
glatt = alpha.copy()
for dy in (-1, 0, 1):
    for dx in (-1, 0, 1):
        if dy or dx:
            glatt += np.roll(np.roll(alpha, dy, 0), dx, 1) * (0.5 if dy and dx else 1.0)
glatt /= 1 + 4 * 1.0 + 4 * 0.5
alpha = np.where(band, 0.5 * alpha + 0.5 * glatt, alpha)

# Farbe im Band: entmischen (wo genug Deckung), sonst geschätzte Vordergrundfarbe
a3 = alpha[..., None]
entmischt = np.clip((C - (1 - a3) * B) / np.maximum(a3, 1e-3), 0, 255)
farbe = np.where(band[..., None], np.where(a3 > 0.6, entmischt, F), C)

# --- 3. Krümel entfernen, zuschneiden ---
for ys, xs in komponenten(alpha > 0.5):
    if len(ys) < 20:
        alpha[ys, xs] = 0
alpha[alpha < 0.03] = 0
ys, xs = np.nonzero(alpha > 0)
y0, y1 = max(0, ys.min() - 3), min(H, ys.max() + 4)
x0, x1 = max(0, xs.min() - 3), min(W, xs.max() + 4)
rgba = np.dstack([farbe, alpha * 255]).round().clip(0, 255).astype(np.uint8)[y0:y1, x0:x1]
rgba[rgba[..., 3] == 0, :3] = 0
Image.fromarray(rgba, "RGBA").save(ziel, optimize=True)
print(f"{ziel}: {x1 - x0}x{y1 - y0} (Versatz {x0},{y0}), Randpixel {int(band.sum())}, halbtransparent {int(((alpha > 0) & (alpha < 1)).sum())}")
