import os
import sys
import json
import time
import ctypes
import threading
import functools
import torch
import soundfile as sf
from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music

root, mode, dtype_name, codes_path, out_dir, tag = sys.argv[1:7]
GB = 1e9
_lib = ctypes.CDLL("/usr/lib/libproc.dylib")


def footprint():
    buf = (ctypes.c_uint64 * 64)()
    _lib.proc_pid_rusage(os.getpid(), 4, ctypes.byref(buf))
    return buf[2 + 7]


state = {"phase": "load", "peaks": {}}
order = []
lock = threading.Lock()


def sample():
    v = (torch.mps.current_allocated_memory(), torch.mps.driver_allocated_memory(), footprint())
    with lock:
        ph = state["phase"]
        if ph not in state["peaks"]:
            state["peaks"][ph] = [0, 0, 0]
            order.append(ph)
        p = state["peaks"][ph]
        for i in range(3):
            p[i] = max(p[i], v[i])


stop = threading.Event()


def watch():
    while not stop.is_set():
        try:
            sample()
        except Exception:
            pass
        time.sleep(0.1)


threading.Thread(target=watch, daemon=True).start()


def set_phase(name):
    sample()
    with lock:
        state["phase"] = name


def phase(name, fn):
    @functools.wraps(fn)
    def inner(*a, **k):
        prev = state["phase"]
        set_phase(name)
        t = time.time()
        try:
            return fn(*a, **k)
        finally:
            sample()
            print(f"PHASE {name} {time.time() - t:.1f}s", flush=True)
            with lock:
                state["phase"] = prev
    return inner


def apply_mac_overrides(dit, dtype):
    dit.use_mlx_vae = False
    dit.mlx_vae = None
    torch.mps.empty_cache()


def force_load_dtype(dit, dtype):
    orig = dit._load_main_model_from_checkpoint

    def wrapped(*a, **k):
        dit.dtype = dtype
        return orig(*a, **k)

    dit._load_main_model_from_checkpoint = wrapped


dtype = {"fp32": torch.float32, "bf16": torch.bfloat16}[dtype_name]
dit = AceStepHandler()
if dtype != torch.float32:
    force_load_dtype(dit, dtype)
dit.initialize_service(project_root=root, config_path="acestep-v15-turbo", device="mps", use_mlx_dit=False)
apply_mac_overrides(dit, dtype)
if os.environ.get("ROUND_NOISE") == "1":
    _pn = dit.model.prepare_noise

    def _rounded(*a, **k):
        n = _pn(*a, **k)
        print("ROUNDED_NOISE", n.dtype, flush=True)
        return n.to(torch.bfloat16).to(n.dtype)

    dit.model.prepare_noise = _rounded
for k in ("model", "text_encoder", "vae"):
    m = getattr(dit, k)
    ps = [p for p in m.parameters()]
    print(f"MODULE dit.{k} bytes={sum(p.numel() * p.element_size() for p in ps) / GB:.2f}GB dtype={sorted({str(p.dtype) for p in ps})}", flush=True)

llm = None
if mode == "full":
    set_phase("load_lm")
    llm = LLMHandler()
    llm.initialize(checkpoint_dir=os.path.join(root, "checkpoints"), lm_model_path="acestep-5Hz-lm-1.7B", backend="pt", device="mps")
    _orig = llm.generate_with_stop_condition

    def _capture(*a, **k):
        r = _orig(*a, **k)
        json.dump({"metadata": r.get("metadata"), "audio_codes": r.get("audio_codes")}, open(codes_path, "w"), default=str)
        return r

    llm.generate_with_stop_condition = phase("lm_generate", _capture)

set_phase("idle_after_load")
print(f"AFTER_LOAD cur={torch.mps.current_allocated_memory() / GB:.2f} fp={footprint() / GB:.2f}", flush=True)

latents_box = {}
_orig_td = dit.tiled_decode


def _td(latents, *a, **k):
    latents_box["z"] = latents.detach().float().cpu()
    print(f"LATENTS nan={torch.isnan(latents).any().item()} inf={torch.isinf(latents).any().item()} std={latents.float().std().item():.4f}", flush=True)
    return _orig_td(latents, *a, **k)


dit.tiled_decode = _td
dit._run_generate_music_service_with_progress = phase("dit_diffusion", dit._run_generate_music_service_with_progress)
dit._decode_generate_music_pred_latents = phase("vae_decode", dit._decode_generate_music_pred_latents)

lyrics = open(os.path.join(os.path.dirname(__file__), "lyrics.txt")).read()
caption = "driving hard rock anthem, distorted electric guitars, punchy live drums, driving bass, gritty powerful male vocals, big shout-along chorus, guitar solo"
kw = dict(task_type="text2music", caption=caption, lyrics=lyrics, vocal_language="en", duration=150, shift=3.0, seed=42)
if mode == "dit":
    saved = json.load(open(codes_path))
    md = saved["metadata"] or {}
    kw.update(audio_codes=saved["audio_codes"], thinking=False)
    if md.get("caption"):
        kw["caption"] = md["caption"]
    if md.get("bpm"):
        kw["bpm"] = int(float(md["bpm"]))
    if md.get("keyscale"):
        kw["keyscale"] = str(md["keyscale"])
    if md.get("timesignature"):
        kw["timesignature"] = str(md["timesignature"])
    if md.get("duration"):
        kw["duration"] = float(md["duration"])
params = GenerationParams(**kw)
config = GenerationConfig(batch_size=1, audio_format="wav", use_random_seed=False, seeds=[42])
set_phase("other")
t = time.time()
result = generate_music(dit, llm, params, config, save_dir=out_dir)
print(f"TOTAL_GEN {time.time() - t:.1f}s", flush=True)
stop.set()
sample()
for ph in order:
    c, d, f = state["peaks"][ph]
    print(f"PEAK {ph:16s} cur={c / GB:6.2f} drv={d / GB:6.2f} fp={f / GB:6.2f}", flush=True)
if "z" in latents_box:
    torch.save(latents_box["z"], os.path.join(out_dir, f"latents-{tag}.pt"))
if result.success:
    p = result.audios[0]["path"]
    os.replace(p, os.path.join(out_dir, f"{tag}.wav"))
    print("OUT", os.path.join(out_dir, f"{tag}.wav"), flush=True)
else:
    print("ERROR", result.error, flush=True)
