import gc
from contextlib import contextmanager

import cv2
import numpy as np
import torch


def pick_device():
    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def release(device):
    gc.collect()
    if device == "mps":
        torch.mps.empty_cache()
    elif device == "cuda":
        torch.cuda.empty_cache()


@contextmanager
def _parameters_on_meta():
    original = torch.nn.Module.register_parameter

    def register(module, name, param):
        original(module, name, param)
        if param is not None and not param.is_meta:
            module._parameters[name] = torch.nn.Parameter(param.to("meta"), requires_grad=False)

    torch.nn.Module.register_parameter = register
    try:
        yield
    finally:
        torch.nn.Module.register_parameter = original


def load_model(config_path, checkpoint_path, mhr_path, device):
    from sam_3d_body.models.meta_arch import SAM3DBody
    from sam_3d_body.utils.config import get_config

    cfg = get_config(config_path)
    cfg.defrost()
    cfg.MODEL.MHR_HEAD.MHR_MODEL_PATH = mhr_path
    cfg.freeze()
    with _parameters_on_meta():
        model = SAM3DBody(cfg)
    mhr = model.head_pose._modules.pop("mhr")
    hand = getattr(model, "head_pose_hand", None)
    if hand is not None:
        hand._modules.pop("mhr", None)
    gc.collect()
    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=False, mmap=True)
    state = checkpoint.get("state_dict", checkpoint)
    for module_name, module in model.named_modules():
        for name, param in list(module._parameters.items()):
            if param is None:
                continue
            key = f"{module_name}.{name}" if module_name else name
            source = state.get(key)
            tensor = source.to(device) if source is not None else torch.zeros(param.shape, dtype=param.dtype, device=device)
            module._parameters[name] = torch.nn.Parameter(tensor, requires_grad=False)
        for name, buffer in list(module._buffers.items()):
            if buffer is None:
                continue
            key = f"{module_name}.{name}" if module_name else name
            source = state.get(key, buffer)
            module._buffers[name] = source if source.dtype == torch.float64 else source.to(device)
    del checkpoint, state
    gc.collect()
    model.head_pose._modules["mhr"] = mhr
    if hand is not None:
        hand._modules["mhr"] = mhr
    if hasattr(model, "_device"):
        model._device = torch.device(device)
    model.eval()
    return model, cfg, mhr


class BodyEstimator:
    def __init__(self, model, cfg, device):
        from sam_3d_body.sam_3d_body_estimator import SAM3DBodyEstimator

        self.device = device
        self.estimator = SAM3DBodyEstimator(model, cfg)
        self.faces = np.asarray(self.estimator.faces)

    def _run(self, image, box):
        with torch.no_grad():
            results = self.estimator.process_one_image(image[:, :, ::-1].copy(), bboxes=np.asarray([box], np.float32))
        release(self.device)
        if not results:
            return None
        result = results[0]
        return {
            "vertices": np.asarray(result["pred_vertices"], np.float64),
            "cam_t": np.asarray(result["pred_cam_t"], np.float64),
            "focal": float(np.asarray(result["focal_length"]).reshape(-1)[0]),
            "shape": np.asarray(result["shape_params"], np.float64).reshape(-1),
            "params": np.asarray(result["mhr_model_params"], np.float64).reshape(-1),
        }

    def _project(self, result, width, height):
        p = result["vertices"] + result["cam_t"]
        if (p[:, 2] <= 1e-3).any():
            return None
        f = result["focal"]
        return np.stack([f * p[:, 0] / p[:, 2] + width / 2, f * p[:, 1] / p[:, 2] + height / 2], 1)

    def estimate(self, image):
        height, width = image.shape[:2]
        first = self._run(image, [0, 0, width - 1, height - 1])
        if first is None:
            return None
        uv = self._project(first, width, height)
        if uv is None:
            return None
        left, top = uv.min(0)
        right, bottom = uv.max(0)
        bw, bh = right - left, bottom - top
        if bw < 8 or bh < 8 or right < 0 or bottom < 0 or left > width or top > height:
            return None
        box = [max(0.0, left - 0.05 * bw), max(0.0, top - 0.05 * bh), min(width - 1.0, right + 0.05 * bw), min(height - 1.0, bottom + 0.05 * bh)]
        result = self._run(image, box)
        if result is None:
            return None
        uv = self._project(result, width, height)
        if uv is None:
            return None
        silhouette = np.zeros((height, width), np.uint8)
        for triangle in np.round(uv[self.faces]).astype(np.int32):
            cv2.fillConvexPoly(silhouette, triangle, 255)
        result["mask"] = cv2.erode(silhouette, np.ones((4, 4), np.uint8))
        result["coverage"] = float((silhouette > 0).mean())
        return result
