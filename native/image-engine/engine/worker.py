import json
import os
import sys
import time
import traceback

os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
ROOT = os.environ["BS_IMAGE_ROOT"]
os.environ["HF_HOME"] = os.path.join(ROOT, "hf")
MODEL = os.path.join(ROOT, "models", "z-image-turbo-bnb4")
STEPS = 9
MIN_SIDE = 256
MAX_SIDE = 2048

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr

_state = {"pipe": None, "device": None}


def emit(message):
    _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
    _protocol.flush()


class ImageError(Exception):
    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


def pick_device():
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def pipeline(progress):
    if _state["pipe"] is not None:
        return _state["pipe"], _state["device"]
    import torch
    from diffusers import ZImagePipeline

    progress("load", 0.02)
    threads = int(os.environ.get("BS_IMAGE_THREADS", "0"))
    if threads > 0:
        torch.set_num_threads(threads)
    device = pick_device()
    pipe = ZImagePipeline.from_pretrained(MODEL, dtype=torch.bfloat16, local_files_only=True)
    pipe.to(device)
    _state["pipe"], _state["device"] = pipe, device
    return pipe, device


def side(request, key):
    value = request.get(key)
    if not isinstance(value, int) or value % 16 or not MIN_SIDE <= value <= MAX_SIDE:
        raise ImageError("bad_request", f"{key} must be a multiple of 16 between {MIN_SIDE} and {MAX_SIDE}")
    return value


def draw(request, progress):
    import torch

    prompt = str(request.get("prompt") or "").strip()
    if not prompt:
        raise ImageError("bad_request", "prompt is empty")
    width, height = side(request, "width"), side(request, "height")
    seed = request.get("seed")
    if not isinstance(seed, int) or seed < 0:
        raise ImageError("bad_request", "seed must be a non-negative integer")
    output = request.get("output")
    if not output:
        raise ImageError("bad_request", "output is required")
    started = time.time()
    pipe, device = pipeline(progress)
    progress("draw", 0.1)
    generator = torch.Generator(device="cpu").manual_seed(seed)

    def on_step(_pipe, step, _timestep, kwargs):
        progress("draw", 0.1 + 0.85 * min(1.0, (step + 1) / STEPS))
        return kwargs

    options = dict(prompt=prompt, height=height, width=width, num_inference_steps=STEPS, guidance_scale=0.0, generator=generator)
    try:
        try:
            image = pipe(**options, callback_on_step_end=on_step).images[0]
        except TypeError:
            image = pipe(**options).images[0]
    except RuntimeError as error:
        if "out of memory" in str(error).lower():
            raise ImageError("memory", str(error)) from error
        raise
    progress("save", 0.97)
    os.makedirs(os.path.dirname(output), exist_ok=True)
    partial = output + ".partial"
    image.save(partial, format="PNG")
    os.replace(partial, output)
    progress("done", 1.0)
    return {"path": output, "width": image.width, "height": image.height, "steps": STEPS, "device": device, "seconds": round(time.time() - started, 1)}


def main():
    emit({"event": "ready"})
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request_id = ""
        try:
            request = json.loads(line)
            request_id = request.get("id", "")
            op = request.get("op")
            if op == "shutdown":
                break
            if op == "ping":
                emit({"event": "pong", "id": request_id})
                continue

            def progress(stage, value, _id=request_id):
                emit({"event": "progress", "id": _id, "stage": stage, "progress": round(float(value), 4)})

            if op == "draw":
                result = draw(request, progress)
            else:
                raise ImageError("bad_request", f"unknown op {op}")
            emit({"event": "done", "id": request_id, **result})
        except ImageError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except Exception as error:
            emit({"event": "error", "id": request_id, "kind": "runtime", "message": f"{error}", "trace": traceback.format_exc()[-2000:]})
    return 0


if __name__ == "__main__":
    sys.exit(main())
