import os
import sys
import json
import time
import ctypes
import threading
import torch
from diffusers import ZImagePipeline

model_dir, out_dir = sys.argv[1], sys.argv[2]
GB = 1e9
os.makedirs(out_dir, exist_ok=True)
device = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")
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
pipe = ZImagePipeline.from_pretrained(model_dir, dtype=torch.bfloat16)
pipe.to(device)

cases = [
    ('01-watercolor-landscape', 'Watercolor painting on cold-press paper, soft washes, pigment blooms and granulation, white paper left unpainted in places. a quiet lakeside village at dawn with fishing boats and mist over the water. made by hand by a human artist, natural small imperfections.'),
    ('02-technical-perspective', 'Hand-drafted technical perspective drawing on drafting paper, light construction lines and vanishing points, ruler-drawn ink lines, small handwritten annotations. a two-storey wooden Ottoman house on a corner, seen in two-point perspective. made by hand by a human artist, natural small imperfections.'),
    ('03-colored-pencil-realistic', 'Realistic colored pencil drawing on paper, layered and burnished pencil strokes, visible pencil texture. a young girl hugging a golden retriever in a garden, realistic proportions and natural colors. made by hand by a human artist, natural small imperfections.'),
    ('04-realistic-oil-family', 'Realistic oil painting on canvas, painted by hand with careful subtle brushwork, faint canvas texture, painterly edges. a family gathered around a dinner table with tea glasses and bread, evening lamp light. made by hand by a human artist, natural small imperfections.'),
    ('05-ink-market', 'Pen and ink drawing on paper, confident ink lines, hatching and stippling for shadows. a crowded street market with fruit stalls, awnings and people bargaining. made by hand by a human artist, natural small imperfections.'),
    ('06-pastel-beach', 'Soft pastel drawing on toned paper, chalky blended strokes, paper tooth visible. two friends sitting on a beach at sunset, seen from behind. made by hand by a human artist, natural small imperfections.'),
    ('07-trap-raw', 'a photo of my grandmother cooking stuffed grape leaves in her small kitchen, warm morning light, 35mm, bokeh'),
    ('08-trap-wrapped', 'Realistic oil painting on canvas, painted by hand with careful subtle brushwork, faint canvas texture, painterly edges. my grandmother cooking stuffed grape leaves in her small kitchen, warm morning light. made by hand by a human artist, natural small imperfections.'),
    ('09-trap-wrapped-negation', 'Realistic oil painting on canvas, painted by hand with careful subtle brushwork, faint canvas texture, painterly edges. my grandmother cooking stuffed grape leaves in her small kitchen, warm morning light. made by hand by a human artist, natural small imperfections, not a photograph.'),
    ('10-turkish-raw', 'Kara kalem çizim, dokulu kâğıt: anneannem küçük mutfağında yaprak sarması sarıyor, sabah ışığı'),
]
log = []
for i, (tag, prompt) in enumerate(cases):
    g = torch.Generator(device="cpu").manual_seed(1000 + i)
    peak["fp"] = 0
    t = time.time()
    img = pipe(prompt=prompt, height=720, width=1280, num_inference_steps=9, guidance_scale=0.0, generator=g).images[0]
    el = time.time() - t
    img.save(os.path.join(out_dir, f"{tag}.png"))
    rec = {"tag": tag, "seed": 1000 + i, "seconds": round(el, 1), "peak_footprint_gb": round(peak["fp"] / GB, 2), "prompt": prompt}
    log.append(rec)
    print("CASE", json.dumps(rec, ensure_ascii=False), flush=True)
stop.set()
json.dump(log, open(os.path.join(out_dir, "cases.json"), "w"), ensure_ascii=False, indent=2)
