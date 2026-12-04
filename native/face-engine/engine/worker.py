import json
import math
import os
import shutil
import sys
import threading
import time
import traceback
import zipfile

os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
os.environ.setdefault("TORCHINDUCTOR_DISABLE", "1")
ROOT = os.environ["BS_FACE_ROOT"]
ENGINE_DIR = os.path.dirname(os.path.abspath(__file__))
COMPAT_DIR = os.path.join(os.path.dirname(ENGINE_DIR), "compat")
LAM_DIR = os.path.join(ROOT, "lam")
A2E_DIR = os.path.join(ROOT, "a2e")
TEMPLATE_DIR = os.path.join(A2E_DIR, "assets", "sample_lam", "barbara", "arkitWithBSData")
SKIN_OFFSET = (0.0, 1.670141, 0.041142)

sys.path[:0] = [COMPAT_DIR, LAM_DIR]

_out_lock = threading.Lock()
_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr


def emit(message):
    with _out_lock:
        _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
        _protocol.flush()


class FaceError(Exception):
    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


class Engine:
    def __init__(self, threads):
        import torch

        torch.set_num_threads(threads)
        self.torch = torch
        self.tracker = None
        self.lam = None
        self.lam_cfg = None
        self.a2e = None

    def _tracker(self):
        if self.tracker is None:
            os.chdir(LAM_DIR)
            argv = sys.argv
            sys.argv = argv[:1]
            try:
                from tools.flame_tracking_single_image import FlameTrackingSingleImage

                self.tracker = FlameTrackingSingleImage(
                    output_dir=os.path.join(ROOT, "work", "tracking"),
                    alignment_model_path="./model_zoo/flame_tracking_models/68_keypoints_model.pkl",
                    vgghead_model_path="./model_zoo/flame_tracking_models/vgghead/vgg_heads_l.trcd",
                    human_matting_path="./model_zoo/flame_tracking_models/matting/stylematte_synth.pt",
                    facebox_model_path="./model_zoo/flame_tracking_models/FaceBoxesV2.pth",
                    detect_iris_landmarks=False,
                )
            finally:
                sys.argv = argv
        return self.tracker

    def _lam(self):
        if self.lam is None:
            os.chdir(LAM_DIR)
            from omegaconf import OmegaConf
            from safetensors.torch import load_file
            from lam.models import ModelLAM

            cfg = OmegaConf.load("./configs/inference/lam-20k-8gpu.yaml")
            model = ModelLAM(**cfg.model)
            weights = load_file("./model_zoo/lam_models/releases/lam/lam-20k/step_045500/model.safetensors", device="cpu")
            model.load_state_dict(weights, strict=False)
            model.eval()
            self.lam = model
            self.lam_cfg = cfg
        return self.lam

    def create_avatar(self, request, progress):
        import torch
        from einops import rearrange

        image = request["image"]
        output_zip = request["output"]
        name = request.get("name", "avatar")
        work = os.path.join(ROOT, "work", "avatar")
        shutil.rmtree(work, ignore_errors=True)
        os.makedirs(work, exist_ok=True)

        progress("load", 0.02)
        tracker = self._tracker()
        tracker.output_dir = os.path.join(ROOT, "work", "tracking")
        shutil.rmtree(tracker.output_dir, ignore_errors=True)
        os.chdir(LAM_DIR)
        progress("detect", 0.08)
        try:
            code = tracker.preprocess(image)
        except Exception as error:
            raise FaceError("no_face", str(error))
        if code != 0:
            raise FaceError("no_face", f"preprocess failed with code {code}")
        progress("fit", 0.22)
        if tracker.optimize() != 0:
            raise FaceError("fit_failed", "FLAME fitting failed")
        code, export_dir = tracker.export()
        if code != 0:
            raise FaceError("fit_failed", "tracking export failed")

        progress("model", 0.32)
        model = self._lam()
        cfg = self.lam_cfg
        from lam.runners.infer.head_utils import preprocess_image

        image_t, _, _, shape_param = preprocess_image(
            os.path.join(export_dir, "images/00000_00.png"),
            mask_path=os.path.join(export_dir, "fg_masks/00000_00.png"),
            intr=None, pad_ratio=0, bg_color=1.0, max_tgt_size=None, aspect_standard=1.0,
            enlarge_ratio=[1.0, 1.0], render_tgt_size=cfg.dataset.source_image_res, multiply=14,
            need_mask=True, get_shape_param=True,
        )
        flame_params = {
            "betas": shape_param.unsqueeze(0),
            "expr": torch.zeros(1, 1, 100),
            "rotation": torch.zeros(1, 1, 3),
            "neck_pose": torch.zeros(1, 1, 3),
            "jaw_pose": torch.zeros(1, 1, 3),
            "eyes_pose": torch.zeros(1, 1, 6),
            "translation": torch.zeros(1, 1, 3),
        }
        progress("generate", 0.4)
        ticker = _Ticker(progress, "generate", 0.4, 0.92, 45.0)
        ticker.start()
        try:
            with torch.no_grad():
                img = image_t.unsqueeze(0).float()
                query_points, fp = model.renderer.get_query_points(flame_params, device=img.device)
                latent, feats = model.forward_latent_points(img[:, 0], camera=None, query_points=query_points)
                feats_bchw = rearrange(feats, "b (h w) c -> b c h w", h=int(math.sqrt(feats.shape[1])))
                gs_list, _, _, _ = model.renderer.forward_gs(
                    gs_hidden_features=latent, query_points=query_points, flame_data=fp,
                    additional_features={"image_feats": feats, "image": img[:, 0], "image_feats_bchw": feats_bchw},
                )
        finally:
            ticker.stop()

        progress("package", 0.94)
        gs_list[0].save_ply(os.path.join(work, "offset.ply"), rgb2sh=False, offset2xyz=True)
        mesh_path = model.renderer.flame_model.save_shaped_mesh(shape_param.unsqueeze(0), fd=work)
        _package(mesh_path, os.path.join(work, "offset.ply"), output_zip, name)
        preview = request.get("preview")
        if preview:
            shutil.copyfile(os.path.join(export_dir, "images/00000_00.png"), preview)
        progress("done", 1.0)
        return {"output": output_zip}

    def _a2e(self):
        if self.a2e is None:
            sys.path.insert(0, A2E_DIR)
            prev = os.getcwd()
            os.chdir(A2E_DIR)
            try:
                from engines.defaults import default_config_parser
                from models.builder import build_model

                cfg = default_config_parser("configs/lam_audio2exp_config_streaming.py", None)
                model = build_model(cfg.model)
                checkpoint = self.torch.load("pretrained_models/lam_audio2exp_streaming.tar", map_location="cpu", weights_only=False)
                state = {k[7:] if k.startswith("module.") else k: v for k, v in checkpoint["state_dict"].items()}
                model.load_state_dict(state, strict=True)
                model.eval()
                self.a2e = (model, cfg)
            finally:
                os.chdir(prev)
        return self.a2e

    def expressions(self, request, progress):
        import librosa
        import numpy as np
        import torch.nn.functional as F

        model, cfg = self._a2e()
        from models.utils import (
            ARKitBlendShape,
            apply_random_eye_blinks,
            apply_savitzky_golay_smoothing,
            export_blendshape_animation,
            symmetrize_blendshapes,
        )

        progress("analyze", 0.1)
        speech, sr = librosa.load(request["audio"], sr=16000)
        if speech.size == 0:
            raise FaceError("empty_audio", "audio is empty")
        window = 16000 * 20
        outputs = []
        for start in range(0, speech.shape[0], window):
            chunk = speech[start:start + window]
            with self.torch.no_grad():
                pred = model({
                    "id_idx": F.one_hot(self.torch.tensor(cfg.id_idx), cfg.model.backbone.num_identity_classes)[None, ...],
                    "input_audio_array": self.torch.FloatTensor(chunk)[None, ...],
                })["pred_exp"].squeeze(0).cpu().numpy()
            outputs.append(pred)
            progress("analyze", min(0.9, 0.1 + 0.8 * (start + window) / speech.shape[0]))
        exp = np.concatenate(outputs, axis=0)
        frames = math.ceil(speech.shape[0] / sr * 30)
        exp = exp[:frames]
        exp, _ = apply_savitzky_golay_smoothing(exp, window_length=5)
        exp = symmetrize_blendshapes(exp)
        exp = apply_random_eye_blinks(exp)
        export_blendshape_animation(exp, request["output"], ARKitBlendShape, fps=30.0)
        progress("done", 1.0)
        return {"output": request["output"], "frames": int(exp.shape[0])}


class _Ticker:
    def __init__(self, progress, stage, start, end, seconds):
        self.progress, self.stage, self.start_v, self.end_v, self.seconds = progress, stage, start, end, seconds
        self.stopped = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)

    def _run(self):
        began = time.time()
        while not self.stopped.wait(0.5):
            t = min(1.0, (time.time() - began) / self.seconds)
            eased = 1 - (1 - t) ** 2
            self.progress(self.stage, self.start_v + (self.end_v - self.start_v) * min(eased, 0.98))

    def start(self):
        self.thread.start()

    def stop(self):
        self.stopped.set()


def _package(mesh_path, ply_path, output_zip, name):
    import numpy as np
    import trimesh
    from pygltflib import GLTF2

    gltf = GLTF2().load(os.path.join(TEMPLATE_DIR, "skin.glb"))
    blob = bytearray(gltf.binary_blob())
    accessor = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION]
    view = gltf.bufferViews[accessor.bufferView]
    verts = np.asarray(trimesh.load(mesh_path, process=False).vertices, dtype=np.float32) + np.asarray(SKIN_OFFSET, dtype=np.float32)
    if verts.shape[0] != accessor.count:
        raise FaceError("package_failed", f"vertex count {verts.shape[0]} != {accessor.count}")
    offset = (view.byteOffset or 0) + (accessor.byteOffset or 0)
    stride = view.byteStride or 12
    for i in range(verts.shape[0]):
        blob[offset + i * stride: offset + i * stride + 12] = verts[i].tobytes()
    accessor.min = verts.min(0).tolist()
    accessor.max = verts.max(0).tolist()
    gltf.set_binary_blob(bytes(blob))
    staging = output_zip + ".dir"
    shutil.rmtree(staging, ignore_errors=True)
    os.makedirs(staging)
    gltf.save_binary(os.path.join(staging, "skin.glb"))
    order = np.argsort(verts[:, 1], kind="stable").tolist()
    with open(os.path.join(staging, "vertex_order.json"), "w") as handle:
        json.dump(order, handle)
    tmp = output_zip + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as archive:
        archive.writestr(f"{name}/", "")
        archive.write(os.path.join(staging, "skin.glb"), f"{name}/skin.glb")
        archive.write(ply_path, f"{name}/offset.ply")
        archive.write(os.path.join(TEMPLATE_DIR, "animation.glb"), f"{name}/animation.glb")
        archive.write(os.path.join(staging, "vertex_order.json"), f"{name}/vertex_order.json")
    os.replace(tmp, output_zip)
    shutil.rmtree(staging, ignore_errors=True)


def main():
    threads = int(os.environ.get("BS_FACE_THREADS", "4"))
    try:
        engine = Engine(threads)
    except Exception as error:
        emit({"event": "fatal", "message": str(error)})
        return 1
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

            if op == "create_avatar":
                result = engine.create_avatar(request, progress)
            elif op == "expressions":
                result = engine.expressions(request, progress)
            else:
                raise FaceError("bad_request", f"unknown op {op}")
            emit({"event": "done", "id": request_id, **result})
        except FaceError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except Exception as error:
            emit({"event": "error", "id": request_id, "kind": "runtime", "message": f"{error}", "trace": traceback.format_exc()[-2000:]})
    return 0


if __name__ == "__main__":
    sys.exit(main())
