# AIRIS 3D aus dem Referenzbild per TRELLIS (lokal, MIT; Windows-Fork „trellis-stable-projectorz“ in
# ~/.airis/werkzeuge/bild3d/trellis). Mehrere Ansichten (Front/Seite/Rücken) → ein texturiertes GLB je Seed.
# Aufruf (mit dem Python der TRELLIS-Umgebung, Arbeitsordner = TRELLIS-Ordner):
#   .venv/Scripts/python.exe <repo>/scripts/figur3d/trellis_erzeugen.py <eingabe-ordner> <ausgabe-ordner> [seeds…] [--einzeln]
# Halbe Genauigkeit (fp16) + nacheinander geladene Modellteile → passt auf 12 GB.
import os, sys, time, json
sys.path.append(os.getcwd())
os.environ.setdefault('ATTN_BACKEND', 'xformers')
os.environ.setdefault('SPCONV_ALGO', 'native')
import torch
from PIL import Image
from trellis.pipelines import TrellisImageTo3DPipeline
from trellis.utils import postprocessing_utils

args = [a for a in sys.argv[1:] if not a.startswith('--')]
EIN, AUS = args[0], args[1]
SEEDS = [int(s) for s in args[2:]] or [1]
EINZELN = '--einzeln' in sys.argv
os.makedirs(AUS, exist_ok=True)

pipe = TrellisImageTo3DPipeline.from_pretrained('jetx/TRELLIS-image-large')
pipe.to(torch.float16)
if 'image_cond_model' in pipe.models: pipe.models['image_cond_model'].half()

ansichten = ['front.png'] if EINZELN else ['front.png', 'seite.png', 'hinten.png']
bilder = [Image.open(os.path.join(EIN, n)).convert('RGB') for n in ansichten]
ergebnis = {}
for seed in SEEDS:
    t = time.time()
    params = dict(seed=seed, sparse_structure_sampler_params={'steps': 25, 'cfg_strength': 7.5}, slat_sampler_params={'steps': 25, 'cfg_strength': 3.0})
    out = pipe.run(bilder[0], formats=['gaussian', 'mesh'], **params) if EINZELN else pipe.run_multi_image(bilder, formats=['gaussian', 'mesh'], **params)
    name = f'seed{seed}{"_einzeln" if EINZELN else ""}'
    # Rohergebnis zuerst sichern (der Textur-Schritt lässt sich so ohne neue Erzeugung wiederholen)
    torch.save({'mesh_v': out['mesh'][0].vertices.cpu(), 'mesh_f': out['mesh'][0].faces.cpu()}, os.path.join(AUS, f'roh_{name}_mesh.pt'))
    out['gaussian'][0].save_ply(os.path.join(AUS, f'roh_{name}_gauss.ply'))
    print('ROH GESICHERT', name, flush=True)
    torch.cuda.empty_cache()
    glb = postprocessing_utils.to_glb(out['gaussian'][0], out['mesh'][0], simplify=0.95, texture_size=1024, verbose=True)
    ziel = os.path.join(AUS, f'ki_roh_{name}.glb')
    glb.export(ziel)
    ergebnis[seed] = {'datei': ziel, 'sekunden': round(time.time() - t, 1), 'vram_gb': round(torch.cuda.max_memory_allocated() / 2**30, 2)}
    print('FERTIG', json.dumps(ergebnis[seed]), flush=True)
    torch.cuda.empty_cache()
json.dump(ergebnis, open(os.path.join(AUS, 'erzeugt.json'), 'w'), indent=2)
