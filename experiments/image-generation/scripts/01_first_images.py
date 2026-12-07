import os
import sys
import time
import ctypes
import threading
import torch
from diffusers import ZImagePipeline

model_dir, out_dir = sys.argv[1], sys.argv[2]
GB = 1e9
os.makedirs(out_dir, exist_ok=True)

if torch.cuda.is_available():
    device = "cuda"
elif torch.backends.mps.is_available():
    device = "mps"
else:
    device = "cpu"

_lib = ctypes.CDLL("/usr/lib/libproc.dylib") if sys.platform == "darwin" else None


def footprint():
    if _lib is None:
        return 0
    buf = (ctypes.c_uint64 * 64)()
    _lib.proc_pid_rusage(os.getpid(), 4, ctypes.byref(buf))
    return buf[2 + 7]


peak = {"fp": 0}
stop = threading.Event()


def watch():
    while not stop.is_set():
        peak["fp"] = max(peak["fp"], footprint())
        time.sleep(0.1)


threading.Thread(target=watch, daemon=True).start()

t0 = time.time()
pipe = ZImagePipeline.from_pretrained(model_dir, torch_dtype=torch.bfloat16)
pipe.to(device)
load_s = time.time() - t0
for name in ("transformer", "text_encoder", "vae"):
    m = getattr(pipe, name)
    ps = list(m.parameters())
    print(f"MODULE {name} bytes={sum(p.numel() * p.element_size() for p in ps) / GB:.2f}GB dtypes={sorted({str(p.dtype).replace('torch.', '') for p in ps})} classes={sorted({type(x).__name__ for x in m.modules() if 'Linear' in type(x).__name__})}", flush=True)
print(f"DEVICE {device} LOAD {load_s:.1f}s FOOTPRINT_AFTER_LOAD {footprint() / GB:.2f}GB", flush=True)

prompts = [
    ("charcoal", "Charcoal drawing on textured off-white paper, portrait of an elderly fisherman with a weathered face and a knit cap, expressive hand-drawn strokes, smudged shading, visible paper grain, loose unfinished edges, artist's sketch"),
    ("oil-canvas", "Oil painting on canvas, portrait of a young woman sitting by a window in soft afternoon light, thick visible brushstrokes, impasto texture, canvas weave showing through thin layers, classical painterly style, hand-painted"),
    ("pencil-portrait", "Graphite pencil portrait of a middle-aged man with glasses and a beard, realistic hand drawing in a sketchbook, fine cross-hatching, eraser highlights, slight smudges, visible pencil strokes on paper"),
    ("realistic-drawing", "Highly realistic hand-drawn illustration of a narrow old Istanbul street with wooden houses and a cat on the steps, drawn with pencil and ink on paper, careful linework, hatching for shadows, visible paper texture, drawn by a human artist"),
]
for i, (tag, prompt) in enumerate(prompts):
    g = torch.Generator(device="cpu").manual_seed(42 + i)
    peak["fp"] = 0
    t = time.time()
    image = pipe(prompt=prompt, height=720, width=1280, num_inference_steps=9, guidance_scale=0.0, generator=g).images[0]
    if device == "mps":
        torch.mps.synchronize()
    el = time.time() - t
    path = os.path.join(out_dir, f"{i + 1}-{tag}.png")
    image.save(path)
    print(f"IMAGE {tag} {image.size} {el:.1f}s PEAK_FOOTPRINT {peak['fp'] / GB:.2f}GB -> {path}", flush=True)
stop.set()
