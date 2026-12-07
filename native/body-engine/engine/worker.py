import json
import os
import sys
import time
import traceback

os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
ROOT = os.environ["BS_BODY_ROOT"]
ENGINE_DIR = os.path.dirname(os.path.abspath(__file__))
SOURCES = [os.path.join(os.path.dirname(ENGINE_DIR), part) for part in ("sam3d", "dinov3")]
MODELS = os.path.join(ROOT, "models")
MAX_SIDE = 2048

sys.path[:0] = [*SOURCES, ENGINE_DIR]

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr


def emit(message):
    _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
    _protocol.flush()


class BodyError(Exception):
    def __init__(self, kind, message, frame=None):
        super().__init__(message)
        self.kind = kind
        self.frame = frame


def read_photo(path, index):
    import cv2
    import numpy as np

    data = np.fromfile(path, np.uint8)
    image = cv2.imdecode(data, cv2.IMREAD_COLOR) if data.size else None
    if image is None:
        raise BodyError("bad_image", f"photo {index + 1} could not be read", index)
    height, width = image.shape[:2]
    side = max(height, width)
    if side > MAX_SIDE:
        factor = MAX_SIDE / side
        image = cv2.resize(image, (round(width * factor), round(height * factor)), interpolation=cv2.INTER_AREA)
    return image


def create_body(request, progress):
    import cv2
    import numpy as np
    import torch

    from estimate import BodyEstimator, load_model, pick_device, release
    from rig import Character, build_glb
    from texture import UvRaster, blend, fill

    photos = request["photos"]
    output = request["output"]
    height = float(request["height"])
    if len(photos) != 8:
        raise BodyError("bad_request", f"expected 8 photos, got {len(photos)}")
    if not 0.5 <= height <= 2.6:
        raise BodyError("bad_request", f"height {height} m is out of range")
    os.makedirs(output, exist_ok=True)
    started = time.time()
    torch.set_num_threads(int(os.environ.get("BS_BODY_THREADS", "4")))
    images = [read_photo(path, i) for i, path in enumerate(photos)]

    device = pick_device()
    progress("load", 0.02)
    sam = os.path.join(MODELS, "sam-3d-body")
    model, cfg, mhr = load_model(os.path.join(sam, "model_config.yaml"), os.path.join(sam, "model.ckpt"), os.path.join(sam, "assets", "mhr_model.pt"), device)
    estimator = BodyEstimator(model, cfg, device)
    frames = []
    for i, image in enumerate(images):
        progress("estimate", 0.06 + 0.6 * i / len(images))
        frame = estimator.estimate(image)
        if frame is None:
            raise BodyError("no_person", f"no person found in photo {i + 1}", i)
        frames.append(frame)
    del estimator, model
    release(device)

    progress("texture", 0.68)
    character = Character(mhr)
    raster = UvRaster(character.faces, character.uv, character.uv_faces)
    samples = []
    for i, (image, frame) in enumerate(zip(images, frames)):
        samples.append(raster.sample(image, frame))
        progress("texture", 0.68 + 0.18 * (i + 1) / len(images))
    texture, holes, coverage = blend(raster, samples)
    del samples
    progress("fill", 0.88)
    texture = fill(texture, holes, raster.inside, os.path.join(MODELS, "lama", "lama_fp32.onnx"))

    progress("rig", 0.94)
    shape = np.median(np.stack([f["shape"] for f in frames]), 0)
    scales = np.median(np.stack([f["params"][136:] for f in frames]), 0)
    glb_path = os.path.join(output, "body.glb")
    tmp, model_height_cm = build_glb(character, shape, scales, texture, height, glb_path)
    os.replace(tmp, glb_path)
    params = {
        "shape": shape.tolist(),
        "scales": scales.tolist(),
        "frames": [{"params": f["params"].tolist(), "camT": f["cam_t"].tolist(), "focal": f["focal"], "coverage": f["coverage"]} for f in frames],
        "heightM": height,
        "modelHeightCm": float(model_height_cm),
        "textureCoverage": coverage,
    }
    with open(os.path.join(output, "params.json.tmp"), "w", encoding="utf-8") as handle:
        json.dump(params, handle)
    os.replace(os.path.join(output, "params.json.tmp"), os.path.join(output, "params.json"))
    progress("done", 1.0)
    return {"glb": glb_path, "coverage": round(coverage, 4), "device": device, "seconds": round(time.time() - started, 1)}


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

            if op == "create_body":
                result = create_body(request, progress)
            else:
                raise BodyError("bad_request", f"unknown op {op}")
            emit({"event": "done", "id": request_id, **result})
        except BodyError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "frame": error.frame, "message": str(error)})
        except Exception as error:
            emit({"event": "error", "id": request_id, "kind": "runtime", "message": f"{error}", "trace": traceback.format_exc()[-2000:]})
    return 0


if __name__ == "__main__":
    sys.exit(main())
