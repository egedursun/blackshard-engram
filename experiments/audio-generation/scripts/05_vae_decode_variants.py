import os
import sys
import time
import ctypes
import threading
import torch
from acestep.handler import AceStepHandler

root, mode, lat_path, out_mp3 = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
_lib = ctypes.CDLL("/usr/lib/libproc.dylib")
GB = 1e9


def footprint():
    buf = (ctypes.c_uint64 * 64)()
    _lib.proc_pid_rusage(os.getpid(), 4, ctypes.byref(buf))
    return buf[2 + 7]


dit = AceStepHandler()
dit.initialize_service(project_root=root, config_path="acestep-v15-turbo", device="mps", use_mlx_dit=False)
import gc
dit.model = None
dit.text_encoder = None
gc.collect()
torch.mps.empty_cache()

latents = torch.load(lat_path).to("mps")
channels, frames = latents.shape[1], latents.shape[2]

if mode == "torch":
    dit.use_mlx_vae = False
else:
    dit.mlx_vae_chunk_size = int(mode)
    dit.disable_tqdm = True

peak = {"fp": 0}
stop = threading.Event()


def watch():
    while not stop.is_set():
        peak["fp"] = max(peak["fp"], footprint())
        time.sleep(0.05)


base = footprint()
threading.Thread(target=watch, daemon=True).start()
mlx_peak = None
if mode != "torch":
    import mlx.core as mx
    mx.reset_peak_memory()
t = time.time()
with torch.inference_mode():
    wav = dit.tiled_decode(latents)
el = time.time() - t
stop.set()
if mode != "torch":
    mlx_peak = mx.get_peak_memory() / GB
print(f"RESULT mode={mode} latent=[1,{channels},{frames}] out={tuple(wav.shape)} secs={el:.1f} base_fp={base / GB:.2f} peak_fp={peak['fp'] / GB:.2f} delta={(peak['fp'] - base) / GB:.2f} mlx_peak={mlx_peak}", flush=True)
import soundfile as sf
sf.write(out_mp3, wav[0].float().cpu().numpy().T, 48000, format="MP3", subtype="MPEG_LAYER_III")
print("WROTE", out_mp3, flush=True)
