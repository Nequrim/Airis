# Referenz für das 3D-Modell: Turnaround (Front/Seite/Rücken) ausschneiden, freistellen und hochskalieren.
#   python referenz.py <turnaround.png> <ausgabe-ordner>
# – pixelgenau ×6 (Nearest Neighbor, ≈ 1900 px hoch) als Maß-Referenz und Silhouetten-Maske
# – weich ×6 (Lanczos + leichtes Schärfen) als Farb-Referenz
# Die drei Ansichten überlappen im Bild (Haare/Schweif ragen in die Nachbarspalte) – die Kästen sind darum so
# gewählt, dass jede Figur vollständig drin ist; was vom Nachbarn hereinragt, entfernt die Freistellung über die
# größte zusammenhängende Fläche.
import json, os, sys
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

KAESTEN = {'front': (0, 0, 118, 300), 'seite': (100, 0, 222, 300), 'hinten': (205, 0, 320, 300)}
FAKTOR = 6

def maske(rgb: np.ndarray) -> np.ndarray:
    """Hintergrund (fast weiß, auch die grauen Hilfslinien) per Flutfüllung vom Rand; dann nur die größte Fläche."""
    h, w, _ = rgb.shape
    # Hintergrund: fast weiß ODER neutral grau (Hilfslinien, Bodenlinie). Das weiße Fell ist deutlich bläulich
    # (z. B. 224,232,248) und bleibt darum Figur.
    spanne = rgb.max(2) - rgb.min(2)
    hell = ((spanne < 16) & (rgb.min(2) > 120)) | (rgb.min(2) > 240)
    bg = np.zeros((h, w), bool)
    q = deque([(y, x) for y in range(h) for x in (0, w - 1)] + [(y, x) for x in range(w) for y in (0, h - 1)])
    while q:
        y, x = q.popleft()
        if 0 <= y < h and 0 <= x < w and not bg[y, x] and hell[y, x]:
            bg[y, x] = True
            q.extend(((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)))
    fig = ~bg
    # größte zusammenhängende Fläche (8er-Nachbarschaft) – entfernt hereinragende Teile der Nachbarfigur
    lab = np.zeros((h, w), int); groesse = {}; n = 0
    for y in range(h):
        for x in range(w):
            if fig[y, x] and not lab[y, x]:
                n += 1; lab[y, x] = n; q = deque([(y, x)]); c = 0
                while q:
                    a, b = q.popleft(); c += 1
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            yy, xx = a + dy, b + dx
                            if 0 <= yy < h and 0 <= xx < w and fig[yy, xx] and not lab[yy, xx]:
                                lab[yy, xx] = n; q.append((yy, xx))
                groesse[n] = c
    if not groesse: return fig
    gross = max(groesse, key=groesse.get)
    # abgesetzte Teile (Blitz-Strähnen schweben frei!) nur behalten, wenn sie höchstens 8 px neben der Hauptfigur
    # liegen – hereinragende Schweif-/Haarspitzen der Nachbar-Ansicht fallen so weg
    keep = lab == gross
    nah = keep.copy()
    for _ in range(8):
        z = nah.copy()
        z[1:] |= nah[:-1]; z[:-1] |= nah[1:]; z[:, 1:] |= nah[:, :-1]; z[:, :-1] |= nah[:, 1:]
        nah = z
    for k, c in groesse.items():
        if k != gross and c >= 4 and (nah & (lab == k)).any(): keep |= lab == k
    return keep

def main(quelle: str, aus: str):
    os.makedirs(aus, exist_ok=True)
    bild = Image.open(quelle).convert('RGB')
    info = {}
    for name, kasten in KAESTEN.items():
        teil = np.array(bild.crop(kasten))
        m = maske(teil)
        rgba = np.dstack([teil, (m * 255).astype(np.uint8)])
        ys, xs = np.nonzero(m)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        rgba = rgba[y0:y1, x0:x1]
        klein = Image.fromarray(rgba, 'RGBA')
        gross = klein.resize((klein.width * FAKTOR, klein.height * FAKTOR), Image.NEAREST)
        gross.save(os.path.join(aus, f'{name}.png'))
        weich = klein.resize((klein.width * FAKTOR, klein.height * FAKTOR), Image.LANCZOS).filter(ImageFilter.UnsharpMask(2, 80, 2))
        weich.save(os.path.join(aus, f'{name}_weich.png'))
        Image.fromarray((m[y0:y1, x0:x1] * 255).astype(np.uint8)).resize(gross.size, Image.NEAREST).save(os.path.join(aus, f'{name}_maske.png'))
        info[name] = {'kasten': [int(kasten[0] + x0), int(y0), int(kasten[0] + x1), int(y1)], 'groesse': list(gross.size)}
        print(name, gross.size, flush=True)
    json.dump(info, open(os.path.join(aus, 'referenz.json'), 'w'), indent=2)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
