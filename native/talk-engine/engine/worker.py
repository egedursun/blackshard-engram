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
VIDEO_FPS = 12
os.environ["AMPIXA_TH_FPS"] = str(VIDEO_FPS)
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


CHAIN = {"from": None, "kp": None, "stitch": None}
BLEND_FRAMES = 5
SOURCE_FPS = 25


def chained_parts():
    import copy

    from ampixa_talkinghead.ops import audio2motion, motion_stitch

    setup_motion = audio2motion.Audio2Motion.setup
    convert = audio2motion.Audio2Motion.cvt_fmt
    setup_stitch = motion_stitch.MotionStitch.setup

    def motion_setup(self, *args, **kwargs):
        setup_motion(self, *args, **kwargs)
        previous = CHAIN["from"]
        if previous is not None and previous.get("kp") is not None:
            self.kp_cond = previous["kp"].copy()

    def motion_convert(self, res_kp_seq):
        import numpy as np

        previous = CHAIN["from"]
        if previous is not None and previous.get("kp") is not None:
            res_kp_seq = res_kp_seq.copy()
            start = previous["kp"].reshape(1, -1)
            steps = min(BLEND_FRAMES, res_kp_seq.shape[1])
            for i in range(steps):
                weight = (i + 1) / (steps + 1)
                res_kp_seq[:, i] = start * (1 - weight) + res_kp_seq[:, i] * weight
        CHAIN["kp"] = res_kp_seq[:, -1].copy()
        frames = res_kp_seq.shape[1]
        count = max(1, round(frames * VIDEO_FPS / SOURCE_FPS))
        at = np.minimum(np.arange(count) * (SOURCE_FPS / VIDEO_FPS), frames - 1)
        low = np.floor(at).astype(int)
        high = np.minimum(low + 1, frames - 1)
        weight = (at - low).reshape(1, -1, 1).astype(res_kp_seq.dtype)
        res_kp_seq = res_kp_seq[:, low] * (1 - weight) + res_kp_seq[:, high] * weight
        return convert(self, res_kp_seq)

    def stitch_setup(self, *args, **kwargs):
        previous = CHAIN["from"]
        if previous is not None and previous.get("d0") is not None:
            kwargs["d0"] = copy.deepcopy(previous["d0"])
        CHAIN["stitch"] = self
        return setup_stitch(self, *args, **kwargs)

    audio2motion.Audio2Motion.setup = motion_setup
    audio2motion.Audio2Motion.cvt_fmt = motion_convert
    motion_stitch.MotionStitch.setup = stitch_setup


def share_heavy_parts():
    from ampixa_talkinghead import avatar, renderers

    shared = {}

    def networks(self):
        if "networks" not in shared:
            from ampixa_talkinghead.onnx_runtime import Networks

            shared["networks"] = Networks()
        self._networks = shared["networks"]
        return self._networks

    create = renderers.create

    def create_once(renderer="auto"):
        key = ("renderer", renderer)
        if key not in shared:
            shared[key] = create(renderer)
        return shared[key]

    landmarks = avatar.FaceLandmarks

    class SharedLandmarks:
        def __init__(self):
            if "landmarks" not in shared:
                shared["landmarks"] = landmarks()
            self.inner = shared["landmarks"]

        def __getattr__(self, name):
            return getattr(self.inner, name)

        def close(self):
            pass

    avatar.Avatar._onnx_networks = networks
    renderers.create = create_once
    avatar.FaceLandmarks = SharedLandmarks


def patch_ampixa():
    from ampixa_talkinghead import renderers

    unicode_paths()
    share_heavy_parts()
    chained_parts()
    if not renderers.apple_silicon():
        return
    os.environ.setdefault("AMPIXA_TH_ORT_FALLBACK", "cpu")
    choice_file = os.path.join(ROOT, "warp-units.txt")
    import numpy as np

    original = renderers.CoreMLRenderer.__init__

    def init(self):
        path = renderers.weights.path("coreml/warp.mlpackage")
        try:
            with open(choice_file, encoding="utf-8") as handle:
                remembered = handle.read().strip()
        except OSError:
            remembered = ""
        if remembered in ("ALL", "CPU_AND_GPU"):
            model = renderers._CoreMLModel

            def load(target, units):
                return model(target, remembered if str(target) == str(path) else units)

            renderers._CoreMLModel = load
            try:
                original(self)
            finally:
                renderers._CoreMLModel = model
            return
        original(self)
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
            try:
                with open(choice_file, "w", encoding="utf-8") as handle:
                    handle.write(best[2])
            except OSError:
                pass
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
        self.chains = {}
        self.emotion = None

    def avatar(self, photo):
        try:
            stamp = os.stat(photo).st_mtime_ns
        except OSError as error:
            raise TalkError("photo", str(error))
        for path, known in list(self.avatars):
            try:
                current = os.stat(path).st_mtime_ns
            except OSError:
                current = None
            if current != known:
                del self.avatars[(path, known)]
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
            self.avatars[key] = avatar
        return avatar

    def classify(self, text):
        text = " ".join(str(text or "").split())
        if not text:
            return "neutral", 1.0
        if self.emotion is None:
            self.emotion = Emotion()
        return self.emotion.classify(text)

    def prepare(self, request):
        import numpy as np
        import soundfile

        started = time.time()
        self.classify("Merhaba.")
        silence = os.path.join(ROOT, "warm.wav")
        output = os.path.join(ROOT, "warm.mp4")
        soundfile.write(silence, np.zeros(16000, dtype=np.float32), 16000)
        try:
            self.avatar(request["photo"]).speak(silence, output, emotion=DITTO_EMOTION["neutral"], head_motion=1.0)
        finally:
            for path in (silence, output):
                if os.path.exists(path):
                    os.remove(path)
        return {"seconds": round(time.time() - started, 2)}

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
        key = request.get("chain_key")
        index = int(request.get("chain_index") or 0)
        chain = self.chains.get(key) if key else None
        CHAIN["from"] = chain if chain and chain["photo"] == request["photo"] and chain["next"] == index else None
        CHAIN["kp"] = CHAIN["stitch"] = None
        try:
            avatar.speak(audio, tmp, emotion=DITTO_EMOTION[label], head_motion=1.0)
            os.replace(tmp, output)
        finally:
            CHAIN["from"] = None
            if os.path.exists(tmp):
                os.remove(tmp)
        if key:
            stitch = CHAIN["stitch"]
            self.chains = {key: {"photo": request["photo"], "next": index + 1, "kp": CHAIN["kp"], "d0": getattr(stitch, "d0", None)}}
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
            elif op == "prepare":
                result = engine.prepare(request)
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
