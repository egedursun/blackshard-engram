import sys, gc, torch
from collections import Counter
from acestep.handler import AceStepHandler
GB = 1e9
dit = AceStepHandler()
dit.initialize_service(project_root=sys.argv[1], config_path="acestep-v15-turbo", device="mps", use_mlx_dit=False)


def census(tag):
    gc.collect(); torch.mps.synchronize(); torch.mps.empty_cache(); gc.collect(); torch.mps.synchronize(); torch.mps.empty_cache()
    by = Counter(); storages = {}
    for o in gc.get_objects():
        try:
            if torch.is_tensor(o) and o.device.type == "mps":
                st = o.untyped_storage()
                storages[st.data_ptr()] = (st.nbytes(), str(o.dtype))
        except Exception:
            pass
    for n, d in storages.values():
        by[d] += n
    print(f"{tag} cur={torch.mps.current_allocated_memory() / GB:.2f} drv={torch.mps.driver_allocated_memory() / GB:.2f} visible=" + ", ".join(f"{k}:{v / GB:.2f}" for k, v in by.items()), flush=True)


census("FP32")
for name in ("model", "text_encoder"):
    m = getattr(dit, name)
    print(name, "param_count_tensors", sum(1 for _ in m.parameters()), "is_meta_or_mmap?", next(m.parameters()).is_shared(), flush=True)
dit.model = dit.model.to(torch.bfloat16)
dit.text_encoder = dit.text_encoder.to(torch.bfloat16)
census("BF16")
import ctypes, os
_lib = ctypes.CDLL("/usr/lib/libproc.dylib")
buf = (ctypes.c_uint64 * 64)()
_lib.proc_pid_rusage(os.getpid(), 4, ctypes.byref(buf))
print(f"FOOTPRINT {buf[9] / GB:.2f}", flush=True)
x = torch.empty(int(5e9 // 4), dtype=torch.float32, device="mps")
x.fill_(1); torch.mps.synchronize()
print(f"AFTER_5GB_ALLOC cur={torch.mps.current_allocated_memory() / GB:.2f} drv={torch.mps.driver_allocated_memory() / GB:.2f}", flush=True)
_lib.proc_pid_rusage(os.getpid(), 4, ctypes.byref(buf))
print(f"FOOTPRINT {buf[9] / GB:.2f}", flush=True)
