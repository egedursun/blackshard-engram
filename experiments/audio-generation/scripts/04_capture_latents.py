import os
import sys
import time
import threading
import ctypes
import functools
import torch
from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music

root, out, duration = sys.argv[1], sys.argv[2], float(sys.argv[3])
_lib = ctypes.CDLL("/usr/lib/libproc.dylib")
GB = 1e9


def footprint():
    buf = (ctypes.c_uint64 * 64)()
    _lib.proc_pid_rusage(os.getpid(), 4, ctypes.byref(buf))
    return buf[2 + 7]


state = {"phase": "load", "peaks": {}}
order = []
lock = threading.Lock()


def sample():
    cur = torch.mps.current_allocated_memory()
    drv = torch.mps.driver_allocated_memory()
    fp = footprint()
    with lock:
        ph = state["phase"]
        if ph not in state["peaks"]:
            state["peaks"][ph] = [0, 0, 0]
            order.append(ph)
        p = state["peaks"][ph]
        p[0], p[1], p[2] = max(p[0], cur), max(p[1], drv), max(p[2], fp)


stop = threading.Event()


def watch():
    while not stop.is_set():
        try:
            sample()
        except Exception:
            pass
        time.sleep(0.1)


threading.Thread(target=watch, daemon=True).start()


def phase(name):
    def deco(fn):
        @functools.wraps(fn)
        def inner(*a, **k):
            prev = state["phase"]
            sample()
            with lock:
                state["phase"] = name
            t = time.time()
            try:
                return fn(*a, **k)
            finally:
                sample()
                print(f"PHASE {name} {time.time() - t:.1f}s", flush=True)
                with lock:
                    state["phase"] = prev
        return inner
    return deco


def module_report(obj, label):
    for k, v in vars(obj).items():
        if isinstance(v, torch.nn.Module):
            ps = list(v.parameters()) + list(v.buffers())
            n = sum(p.numel() for p in ps)
            b = sum(p.numel() * p.element_size() for p in ps)
            dts = sorted({str(p.dtype).replace("torch.", "") for p in ps})
            devs = sorted({str(p.device) for p in ps})
            if n:
                print(f"MODULE {label}.{k} params={n / 1e9:.2f}B bytes={b / GB:.2f}GB dtype={dts} device={devs}", flush=True)


lyrics = open(os.path.join(os.path.dirname(__file__), "lyrics.txt")).read()

dit = AceStepHandler()
llm = LLMHandler()
dit.initialize_service(project_root=root, config_path="acestep-v15-turbo", device="mps", use_mlx_dit=False)
with lock:
    state["phase"] = "load_lm"
llm.initialize(checkpoint_dir=os.path.join(root, "checkpoints"), lm_model_path="acestep-5Hz-lm-1.7B", backend="pt", device="mps")
with lock:
    state["phase"] = "idle_after_load"
sample()
module_report(dit, "dit")
module_report(llm, "llm")
print(f"AFTER_LOAD cur={torch.mps.current_allocated_memory() / GB:.2f} drv={torch.mps.driver_allocated_memory() / GB:.2f} fp={footprint() / GB:.2f}", flush=True)

llm.generate_with_stop_condition = phase("lm_generate")(llm.generate_with_stop_condition)
dit._run_generate_music_service_with_progress = phase("dit_diffusion")(dit._run_generate_music_service_with_progress)
dit._decode_generate_music_pred_latents = phase("vae_decode")(dit._decode_generate_music_pred_latents)
dit.generate_music = phase("dit_generate_total")(dit.generate_music)
_orig_td = dit.tiled_decode


def _save_td(latents, *a, **k):
    torch.save(latents.detach().cpu(), os.path.join(out, "latents.pt"))
    print("SAVED_LATENTS", tuple(latents.shape), latents.dtype, flush=True)
    return _orig_td(latents, *a, **k)


dit.tiled_decode = _save_td

params = GenerationParams(
    task_type="text2music",
    caption="driving hard rock anthem, distorted electric guitars, punchy live drums, driving bass, gritty powerful male vocals, big shout-along chorus, guitar solo",
    lyrics=lyrics,
    vocal_language="en",
    duration=duration,
    shift=3.0,
    seed=42,
)
config = GenerationConfig(batch_size=1, audio_format="wav", use_random_seed=False, seeds=[42])
with lock:
    state["phase"] = "other"
result = generate_music(dit, llm, params, config, save_dir=out)
stop.set()
sample()
print("PEAKS phase: cur_alloc / driver_alloc / footprint (GB)", flush=True)
for ph in order:
    c, d, f = state["peaks"][ph]
    print(f"PEAK {ph:22s} {c / GB:6.2f} {d / GB:6.2f} {f / GB:6.2f}", flush=True)
print("RESULT", result.success, result.error if not result.success else [a["path"] for a in result.audios], flush=True)
