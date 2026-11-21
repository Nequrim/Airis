# AIRIS: Bild → 3D mit TRELLIS.2 4B (Microsoft, MIT). Wird von agent-host/src/trellis2.ts in der eigenen uv-Umgebung gestartet.
#
#   python trellis2_laeufer.py --pruefen                 Importe + CUDA prüfen
#   python trellis2_laeufer.py --laden                   alle Modelle laden (lädt sie beim ersten Mal herunter)
#   python trellis2_laeufer.py --bild in.png --ziel out.glb [--typ 512] [--textur 2048] [--dreiecke 300000] [--seed 42]
#
# Meldungen an AIRIS: Zeilen „AIRIS3D {json}“ auf stdout (phase/text/fehler/datei/info). tqdm-Fortschritt kommt auf stderr.
# Sparmodus für 12 GB: low_vram (jede Stufe nur solange auf der Grafikkarte, wie sie rechnet), Stufe 512, Textur ≤ 2K.
import argparse
import json
import os
import sys
import time
import traceback

os.environ.setdefault('OPENCV_IO_ENABLE_OPENEXR', '1')
os.environ.setdefault('PYTORCH_CUDA_ALLOC_CONF', 'expandable_segments:True')
# Kein flash-attn unter Windows → xformers (laut TRELLIS.2-README die Alternative)
os.environ.setdefault('ATTN_BACKEND', 'xformers')
os.environ.setdefault('SPARSE_ATTN_BACKEND', 'xformers')

MODELL = os.environ.get('AIRIS_TRELLIS_MODELL', 'microsoft/TRELLIS.2-4B')
FREISTELLEN = os.environ.get('AIRIS_FREISTELLEN', 'ZhengPeng7/BiRefNet')


def melde(**k):
    print('AIRIS3D ' + json.dumps(k, ensure_ascii=False), flush=True)


def code_pfad():
    """Der TRELLIS.2-Programmcode liegt entpackt neben der Umgebung (AIRIS_TRELLIS_CODE)."""
    code = os.environ.get('AIRIS_TRELLIS_CODE')
    if code and code not in sys.path:
        sys.path.insert(0, code)


def freistellen_ersetzen():
    """pipeline.json nennt briaai/RMBG-2.0 (zugangsbeschränkt, nicht frei) – stattdessen BiRefNet (MIT) nehmen."""
    import trellis2.pipelines.trellis2_image_to_3d as tmod
    rembg = getattr(tmod, 'rembg', None)
    if rembg is None:
        return
    for name in dir(rembg):
        klasse = getattr(rembg, name)
        if not isinstance(klasse, type) or getattr(klasse, '_airis', False):
            continue

        def mache(basis):
            class Ersatz(basis):
                _airis = True

                def __init__(self, *a, **k):
                    if str(k.get('model_name', '')).startswith('briaai/'):
                        k['model_name'] = FREISTELLEN
                    super().__init__(*a, **k)
            Ersatz.__name__ = basis.__name__
            return Ersatz
        try:
            setattr(rembg, name, mache(klasse))
        except TypeError:
            pass


def pipeline_laden():
    code_pfad()
    from trellis2.pipelines import Trellis2ImageTo3DPipeline
    freistellen_ersetzen()
    p = Trellis2ImageTo3DPipeline.from_pretrained(MODELL)
    p.low_vram = True
    return p


def phasen_melden(pipeline):
    """Interne Stufen umwickeln, damit AIRIS die Phase anzeigen kann (Namen fehlen in anderen Versionen → still überspringen)."""
    for name, phase, text in [
        ('sample_sparse_structure', 'struktur', 'Grobe Form (Struktur)'),
        ('sample_shape_slat', 'form', 'Feine Form'),
        ('sample_shape_slat_cascade', 'form', 'Feine Form (Kaskade)'),
        ('sample_tex_slat', 'textur', 'Textur'),
        ('decode_latent', 'glb', 'Modell wird zusammengesetzt'),
    ]:
        f = getattr(pipeline, name, None)
        if not callable(f):
            continue

        def huelle(f=f, phase=phase, text=text):
            def innen(*a, **k):
                melde(phase=phase, text=text)
                return f(*a, **k)
            return innen
        setattr(pipeline, name, huelle())


def pruefen():
    import torch
    code_pfad()
    import o_voxel  # noqa: F401
    import trellis2  # noqa: F401
    if not torch.cuda.is_available():
        raise RuntimeError('CUDA not available (Torch not compiled with CUDA enabled?)')
    frei, gesamt = torch.cuda.mem_get_info()
    melde(info={'torch': torch.__version__, 'cuda': torch.version.cuda, 'gpu': torch.cuda.get_device_name(0),
                'freiGB': round(frei / 2**30, 1), 'gesamtGB': round(gesamt / 2**30, 1)})


def erzeugen(a):
    import torch
    from PIL import Image
    start = time.time()
    melde(phase='laden', text='TRELLIS.2 wird geladen …')
    pipeline = pipeline_laden()
    pipeline.cuda()
    phasen_melden(pipeline)
    bild = Image.open(a.bild)
    bild.load()
    melde(phase='struktur', text='Grobe Form (Struktur)')
    kw = dict(seed=a.seed, pipeline_type=a.typ)
    if a.tokens:
        kw['max_num_tokens'] = a.tokens
    with torch.inference_mode():
        mesh = pipeline.run(bild, **kw)[0]
    mesh.simplify(16777216)  # Grenze von nvdiffrast
    melde(phase='glb', text='GLB wird gebaut (Vereinfachen, Textur backen) …')
    # Modelle runter von der Grafikkarte, bevor CuMesh/Textur-Backen Speicher brauchen
    try:
        pipeline.cpu()
    except Exception:
        pass
    torch.cuda.empty_cache()
    import o_voxel
    glb = o_voxel.postprocess.to_glb(
        vertices=mesh.vertices, faces=mesh.faces, attr_volume=mesh.attrs, coords=mesh.coords,
        attr_layout=mesh.layout, voxel_size=mesh.voxel_size, aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
        decimation_target=a.dreiecke, texture_size=a.textur, remesh=True, remesh_band=1, remesh_project=0, verbose=False)
    os.makedirs(os.path.dirname(os.path.abspath(a.ziel)), exist_ok=True)
    # PNG-Texturen statt WebP: Blender, Godot und Roblox lesen das ohne Erweiterung
    glb.export(a.ziel, extension_webp=False)
    dreiecke = 0
    try:
        dreiecke = int(len(glb.faces))
    except Exception:
        try:
            dreiecke = int(sum(len(g.faces) for g in glb.geometry.values()))
        except Exception:
            pass
    melde(phase='fertig', datei=os.path.abspath(a.ziel), info={'sekunden': round(time.time() - start, 1), 'dreiecke': dreiecke,
                                                                 'vramSpitzeGB': round(torch.cuda.max_memory_allocated() / 2**30, 1)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pruefen', action='store_true')
    ap.add_argument('--laden', action='store_true')
    ap.add_argument('--bild')
    ap.add_argument('--ziel')
    ap.add_argument('--typ', default='512')
    ap.add_argument('--textur', type=int, default=2048)
    ap.add_argument('--dreiecke', type=int, default=300000)
    ap.add_argument('--seed', type=int, default=42)
    ap.add_argument('--tokens', type=int, default=0)
    a = ap.parse_args()
    try:
        if a.pruefen:
            pruefen()
        elif a.laden:
            melde(text='Modelle werden geladen (beim ersten Mal ≈ 18 GB Download) …')
            pipeline_laden()
            pruefen()
            melde(phase='fertig', text='Alle Modelle da.')
        else:
            if not a.bild or not a.ziel:
                raise SystemExit('--bild und --ziel fehlen')
            erzeugen(a)
    except SystemExit:
        raise
    except BaseException:
        melde(fehler=traceback.format_exc()[-3000:])
        sys.exit(1)


if __name__ == '__main__':
    main()
