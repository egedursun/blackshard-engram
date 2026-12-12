import json
import os
import sys
import time
import traceback

ROOT = os.environ["BS_TALK_ROOT"]
ENGINE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(ROOT, "models")
os.environ["AMPIXA_TH_WEIGHTS"] = os.path.join(MODELS, "talkinghead")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
EMOTIONS = ("anger", "disgust", "fear", "joy", "neutral", "sadness", "surprise")
DITTO_EMOTION = {"anger": 0, "disgust": 1, "fear": 2, "joy": 3, "neutral": 4, "sadness": 5, "surprise": 6}

sys.path[:0] = [os.path.dirname(ENGINE_DIR)]
os.environ["PYTHONPATH"] = os.pathsep.join(p for p in (os.path.dirname(ENGINE_DIR), os.environ.get("PYTHONPATH", "")) if p)

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr


def emit(message):
    _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
    _protocol.flush()


class TalkError(Exception):
    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


class Emotion:
    def __init__(self):
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer

        base = os.path.join(MODELS, "emotion")
        self.np = np
        self.tokenizer = Tokenizer.from_file(os.path.join(base, "tokenizer.json"))
        from ampixa_talkinghead.onnx_runtime import _ensure_global_pool, _session_options

        _ensure_global_pool()
        path = os.path.join(base, "onnx", "model_quantized.onnx")
        self.session = ort.InferenceSession(path, sess_options=_session_options(), providers=["CPUExecutionProvider"])

    def classify(self, text):
        np = self.np
        encoded = self.tokenizer.encode(text)
        feeds = {"input_ids": np.array([encoded.ids], np.int64), "attention_mask": np.array([encoded.attention_mask], np.int64)}
        logits = self.session.run(None, feeds)[0][0]
        probs = np.exp(logits - logits.max())
        probs /= probs.sum()
        best = int(probs.argmax())
        return EMOTIONS[best], float(probs[best])


def unicode_paths():
    import cv2
    import numpy as np
    from ampixa_talkinghead import detector

    def imread(path, flags=cv2.IMREAD_COLOR):
        try:
            data = np.fromfile(str(path), np.uint8)
        except OSError:
            return None
        return cv2.imdecode(data, flags) if data.size else None

    cv2.imread = imread
    options = detector.BaseOptions

    def base_options(model_asset_path=None, **kwargs):
        if model_asset_path is not None:
            with open(model_asset_path, "rb") as handle:
                kwargs["model_asset_buffer"] = handle.read()
        return options(**kwargs)

    detector.BaseOptions = base_options


def patch_ampixa():
    from ampixa_talkinghead import renderers

    unicode_paths()
    if not renderers.apple_silicon():
        return
    os.environ.setdefault("AMPIXA_TH_ORT_FALLBACK", "cpu")
    import numpy as np

    original = renderers.CoreMLRenderer.__init__

    def init(self):
        original(self)
        path = renderers.weights.path("coreml/warp.mlpackage")
        rng = np.random.default_rng(0)
        kp_s = rng.uniform(-0.6, 0.6, (1, 21, 3)).astype(np.float32)
        feed = {"f_s": rng.standard_normal((1, 32, 16, 64, 64)).astype(np.float32), "kp_s": kp_s, "kp_d": kp_s}
        best = None
        timings = {}
        for units in ("ALL", "CPU_AND_GPU"):
            try:
                model = self.warp if units == "ALL" else renderers._CoreMLModel(path, units)
                model.predict([feed])
                started = time.perf_counter()
                for _ in range(3):
                    model.predict([feed])
                elapsed = time.perf_counter() - started
            except Exception as error:
                timings[units] = str(error)
                continue
            timings[units] = round(elapsed * 1000 / 3, 1)
            if best is None or elapsed < best[0]:
                best = (elapsed, model, units)
        if best is not None:
            self.warp = best[1]
        print(f"warp compute units: {timings} -> {best[2] if best else 'ALL'}", file=sys.stderr, flush=True)

    renderers.CoreMLRenderer.__init__ = init


class Engine:
    def __init__(self, threads):
        os.environ.setdefault("OMP_NUM_THREADS", str(threads))
        import onnxruntime as ort

        if sys.platform.startswith("linux") and "CUDAExecutionProvider" in ort.get_available_providers() and hasattr(ort, "preload_dlls"):
            try:
                ort.preload_dlls()
            except Exception:
                pass
        patch_ampixa()
        from ampixa_talkinghead import Avatar, renderers

        self.Avatar = Avatar
        self.renderers = renderers
        self.renderer = "auto" if renderers.apple_silicon() else "onnx"
        self.avatars = {}
        self.emotion = None

    def avatar(self, photo):
        try:
            stamp = os.stat(photo).st_mtime_ns
        except OSError as error:
            raise TalkError("photo", str(error))
        key = (photo, stamp)
        avatar = self.avatars.get(key)
        if avatar is None:
            import cv2

            if cv2.imread(photo, cv2.IMREAD_COLOR) is None:
                raise TalkError("photo", f"cannot read {photo} as an image")
            try:
                avatar = self.Avatar(photo, renderer=self.renderer, network_backend="onnx")
            except ValueError as error:
                text = str(error)
                if "no usable frontal face" in text or "no face found" in text:
                    raise TalkError("no_face", text)
                if "cannot read" in text or "no video frames" in text:
                    raise TalkError("photo", text)
                raise
            self.avatars = {key: avatar}
        return avatar

    def classify(self, text):
        text = " ".join(str(text or "").split())
        if not text:
            return "neutral", 1.0
        if self.emotion is None:
            self.emotion = Emotion()
        return self.emotion.classify(text)

    def benchmark(self, request):
        report = self.renderers.device_report(seconds=float(request.get("seconds", 2.0)), renderer=self.renderer)
        return {"ms_per_frame": report["ms_per_frame"], "backend": report["backend"]}

    def speak(self, request):
        started = time.time()
        avatar = self.avatar(request["photo"])
        label, confidence = self.classify(request.get("text"))
        audio = request["audio"]
        if not os.path.isfile(audio) or os.path.getsize(audio) == 0:
            raise TalkError("audio", f"{audio} is missing or empty")
        output = request["output"]
        tmp = output + ".tmp.mp4"
        try:
            avatar.speak(audio, tmp, emotion=DITTO_EMOTION[label], head_motion=1.0)
            os.replace(tmp, output)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
        stats = getattr(avatar, "last_stats", {}) or {}
        return {
            "emotion": label,
            "confidence": round(confidence, 3),
            "backend": avatar.backend,
            "frames": stats.get("frames"),
            "seconds": round(time.time() - started, 2),
        }


def main():
    threads = int(os.environ.get("BS_TALK_THREADS", "4"))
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
            if op == "speak":
                result = engine.speak(request)
            elif op == "benchmark":
                result = engine.benchmark(request)
            else:
                raise TalkError("bad_request", f"unknown op {op}")
            emit({"event": "done", "id": request_id, **result})
        except TalkError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except MemoryError as error:
            emit({"event": "error", "id": request_id, "kind": "memory", "message": str(error)})
        except Exception as error:
            emit({"event": "error", "id": request_id, "kind": "runtime", "message": f"{error}", "trace": traceback.format_exc()})
    return 0


if __name__ == "__main__":
    sys.exit(main())
