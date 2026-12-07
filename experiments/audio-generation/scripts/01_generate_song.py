import os
import sys
import time
import threading
import torch
import ctypes
import subprocess

_lib = ctypes.CDLL("/usr/lib/libproc.dylib")


def footprint():
    buf = (ctypes.c_uint64 * 64)()
    _lib.proc_pid_rusage(os.getpid(), 4, ctypes.byref(buf))
    return buf[2 + 7], buf[2 + 28]


def swap_used_mb():
    o = subprocess.run(["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True).stdout
    return float(o.split("used = ")[1].split("M")[0])
from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music

root = sys.argv[1]
out = sys.argv[2]
peak = {"mps": 0, "fp": 0, "swap": 0.0}
swap0 = swap_used_mb()
stop = threading.Event()


def watch():
    while not stop.is_set():
        try:
            peak["mps"] = max(peak["mps"], torch.mps.driver_allocated_memory())
            peak["fp"] = max(peak["fp"], footprint()[0])
            peak["swap"] = max(peak["swap"], swap_used_mb())
        except Exception:
            pass
        time.sleep(0.2)


threading.Thread(target=watch, daemon=True).start()

lyrics = """[Verse 1]
No green-badge gatekeeper standing at my door
No rented cloud machine I'm begging anymore
Ten gigs of weights pulled down onto the drive
A silicon heart and it's finally alive

[Pre-Chorus]
Windows, Linux, Mac, it plays on every one
No single vendor owns the place it's run

[Chorus]
We are the blackshard, burning in the dark
Every note is ours, every single spark
No keys to borrow, no master in the cloud
Our machine is singing and it's singing loud

[Verse 2]
They said you need a card that costs a year of rent
We read the source and found the road they never went
Unified memory, one pool for every thread
The planner writes the blueprint, the diffusion sings it dead

[Pre-Chorus]
Windows, Linux, Mac, it plays on every one
No single vendor owns the place it's run

[Chorus]
We are the blackshard, burning in the dark
Every note is ours, every single spark
No keys to borrow, no master in the cloud
Our machine is singing and it's singing loud

[Bridge]
Local, local, all the way down
Local, local, nobody's crown

[Outro]
We are the blackshard
Singing loud
"""

t0 = time.time()
dit = AceStepHandler()
llm = LLMHandler()
print(dit.initialize_service(project_root=root, config_path="acestep-v15-turbo", device="mps", use_mlx_dit=False), flush=True)
print(llm.initialize(checkpoint_dir=os.path.join(root, "checkpoints"), lm_model_path="acestep-5Hz-lm-1.7B", backend="pt", device="mps"), flush=True)
t1 = time.time()
print(f"LOAD_SECONDS {t1 - t0:.1f}  MPS_AFTER_LOAD_GB {torch.mps.driver_allocated_memory() / 1e9:.2f}", flush=True)

params = GenerationParams(
    task_type="text2music",
    caption="driving hard rock anthem, distorted electric guitars, punchy live drums, driving bass, gritty powerful male vocals, big shout-along chorus, guitar solo",
    lyrics=lyrics,
    vocal_language="en",
    duration=150,
    shift=3.0,
)
config = GenerationConfig(batch_size=1, audio_format="wav")
result = generate_music(dit, llm, params, config, save_dir=out)
t2 = time.time()
stop.set()
print(f"GEN_SECONDS {t2 - t1:.1f}", flush=True)
print(f"PEAK_MPS_GB {peak['mps'] / 1e9:.2f}", flush=True)
print(f"PEAK_FOOTPRINT_GB {peak['fp'] / 1e9:.2f}  LIFETIME_MAX_FOOTPRINT_GB {footprint()[1] / 1e9:.2f}", flush=True)
print(f"SWAP_START_MB {swap0:.0f}  SWAP_PEAK_MB {peak['swap']:.0f}", flush=True)
if result.success:
    for a in result.audios:
        print("OUT", a["path"], flush=True)
else:
    print("ERROR", result.error, flush=True)
