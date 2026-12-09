import gc
import json
import os
import sys
import time
import traceback

os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
ROOT = os.environ["BS_PERCEPTION_ROOT"]
os.environ["HF_HOME"] = os.path.join(ROOT, "hf")
ENGINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ENGINE, "vendor"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(ROOT, "models", "perception")
LOOKBACK = 16
AUDIO_RATE = 16000
AUDIO_PROMPT = "Write the detailed caption about this audio within 1-2 sentences."

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr

import media

_state = {"key": None, "value": None, "device": None}
_audio = {}


def emit(message):
    _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
    _protocol.flush()


class EngineError(Exception):
    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


def device():
    if _state["device"] is None:
        import torch

        threads = int(os.environ.get("BS_PERCEPTION_THREADS", "0"))
        if threads > 0:
            torch.set_num_threads(threads)
        if torch.cuda.is_available():
            _state["device"] = "cuda"
        elif torch.backends.mps.is_available():
            _state["device"] = "mps"
        else:
            _state["device"] = "cpu"
    return _state["device"]


def release():
    import torch

    _state["key"], _state["value"] = None, None
    if "lighthouse_local" in sys.modules:
        sys.modules["lighthouse_local"].release()
    gc.collect()
    if _state["device"] == "mps":
        torch.mps.empty_cache()
    elif _state["device"] == "cuda":
        torch.cuda.empty_cache()


def load_yolomt():
    import torch
    from safetensors.torch import load_file
    from yolomt import model as yolo

    folder = os.path.join(MODELS, "yolomt")
    upstream = getattr(yolo, "UPSTREAM_BASE", yolo.BASE)
    yolo.UPSTREAM_BASE = upstream
    yolo.BASE = upstream
    config = yolo.read_config(__import__("pathlib").Path(folder))
    yolo.BASE = os.path.join(MODELS, "lfm2.5-vl-450m")
    student = yolo.Student(tuning=config.tuning, dtype=torch.bfloat16, weights=False, attention="sdpa")
    yolo.load_state(student, load_file(os.path.join(folder, yolo.WEIGHTS)))
    return {"student": student.to(device()).eval(), "max_new": config.max_new, "write": yolo.write}


def load_midashenglm():
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer, GenerationConfig

    folder = os.path.join(MODELS, "midashenglm-0.6b")
    model = AutoModelForCausalLM.from_pretrained(folder, trust_remote_code=True, dtype=torch.float32)
    for module in model.audio_encoder.modules():
        kind = type(module).__name__
        if kind == "DashengFrontend":
            fresh = type(module)(module.config)
        elif kind == "AcousticFrontend":
            fresh = type(module)(module.sample_rate, module.n_fft, module.hop_length, module.n_mels)
        else:
            continue
        for name, buffer in fresh.named_buffers(recurse=False):
            module.register_buffer(name, buffer, persistent=False)
    if getattr(model, "generation_config", None) is None:
        model.generation_config = GenerationConfig.from_pretrained(folder)
    tokenizer = AutoTokenizer.from_pretrained(folder, trust_remote_code=True)
    return {"model": model.to(device()).eval(), "tokenizer": tokenizer, "processor": audio_processor()}


def audio_processor():
    if "processor" not in _audio:
        import transformers
        from transformers import AutoProcessor
        from transformers.processing_utils import ProcessingKwargs

        processor = AutoProcessor.from_pretrained(os.path.join(MODELS, "midashenglm-0.6b"), trust_remote_code=True)
        if int(transformers.__version__.split(".")[0]) >= 5 and not getattr(type(processor), "_bs_merge", False):
            merge = type(processor)._merge_kwargs

            def merge_v5(self, kinds, tokenizer_init_kwargs=None, **kwargs):
                merged = merge(self, ProcessingKwargs, tokenizer_init_kwargs=tokenizer_init_kwargs, **kwargs)
                for modality, values in getattr(kinds, "_defaults", {}).items():
                    for key, value in values.items():
                        merged[modality].setdefault(key, value)
                merged["audio_kwargs"].pop("sampling_rate", None)
                return merged

            type(processor)._merge_kwargs = merge_v5
            type(processor)._bs_merge = True
        _audio["processor"] = processor
    return _audio["processor"]


def audio_messages(samples):
    return [{"role": "user", "content": [{"type": "text", "text": AUDIO_PROMPT}, {"type": "audio", "audio": samples}]}]


def limits(request, progress):
    import numpy as np
    from transformers import GenerationConfig

    if "limits" not in _audio:
        processor = audio_processor()
        frames = sys.modules[type(processor).__module__].calculate_mel_frames_dasheng
        audio_tokens = lambda samples: frames(samples, model_subsampling=processor.model_subsampling)
        rate = processor.feature_extractor.sampling_rate
        probe = np.zeros(rate, dtype=np.float32)
        total = processor.apply_chat_template(audio_messages(probe), tokenize=True, add_generation_prompt=True, add_special_tokens=True, return_dict=True)["input_ids"].shape[-1]
        text_tokens = total - audio_tokens(len(probe))
        max_length = GenerationConfig.from_pretrained(os.path.join(MODELS, "midashenglm-0.6b")).max_length
        budget = max_length - text_tokens - 1
        low, high = 1, rate
        while audio_tokens(high) <= budget:
            high *= 2
        while low < high:
            middle = (low + high + 1) // 2
            if audio_tokens(middle) <= budget:
                low = middle
            else:
                high = middle - 1
        _audio["limits"] = {"audio_window_max_ms": low * 1000 // rate, "audio_max_length": max_length, "audio_prompt_tokens": text_tokens}
    return dict(_audio["limits"])


def load_retriever(mode):
    import lighthouse_local

    lighthouse_local.Paths.clip = os.path.join(MODELS, "clip", "ViT-B-32.pt")
    lighthouse_local.Paths.clap = os.path.join(MODELS, "msclap", "CLAP_weights_2023.pth")
    lighthouse_local.Paths.gpt2 = os.path.join(MODELS, "gpt2")
    name = "clip_cg_detr_qvhighlight.ckpt" if mode == "video" else "clap_qd_detr_finetuned.ckpt"
    return lighthouse_local.Retriever(mode, os.path.join(MODELS, "lighthouse", name), device())


LOADERS = {
    "yolomt": load_yolomt,
    "midashenglm": load_midashenglm,
    "video": lambda: load_retriever("video"),
    "audio": lambda: load_retriever("audio"),
}


def model(key, progress):
    if _state["key"] != key:
        release()
        progress("load", 0.0)
        _state["value"] = LOADERS[key]()
        _state["key"] = key
    return _state["value"]


def need_path(request):
    path = request.get("path")
    if not isinstance(path, str) or not os.path.isfile(path):
        raise EngineError("bad_request", "the file is missing")
    return path


def caption_video(request, progress):
    import numpy as np
    import torch

    path = need_path(request)
    seconds = [int(s) for s in request.get("seconds") or [] if isinstance(s, (int, float)) and s >= 0]
    if not seconds:
        raise EngineError("bad_request", "seconds are empty")
    loaded = model("yolomt", progress)
    student, write = loaded["student"], loaded["write"]
    duration_ms = media.probe(path)["duration_ms"]
    kind = torch.device(device()).type
    segments = []
    for target, window in media.rolling(path, seconds, LOOKBACK, 256):
        frames = torch.from_numpy(np.stack(window)).permute(0, 3, 1, 2).contiguous()
        current = frames[-1:].to(device())
        pasts = frames[:-1].flip(0).unsqueeze(0).to(device())
        loops = pasts.shape[1]
        with torch.no_grad(), torch.autocast(kind, dtype=torch.bfloat16):
            text = write(student, current, pasts, loops=loops, max_new=loaded["max_new"])[0]
        segments.append({"window_start_ms": (target - loops) * 1000, "window_end_ms": min(duration_ms, (target + 1) * 1000), "caption": text.strip()})
        progress("caption", len(segments) / len(seconds))
    return {"duration_ms": duration_ms, "segments": segments}


def caption_audio(request, progress):
    import torch

    path = need_path(request)
    windows = [(int(a), int(b)) for a, b in request.get("windows") or [] if b > a >= 0]
    if not windows:
        raise EngineError("bad_request", "windows are empty")
    loaded = model("midashenglm", progress)
    net, tokenizer, processor = loaded["model"], loaded["tokenizer"], loaded["processor"]
    duration_ms = media.probe(path)["duration_ms"]
    segments = []
    for start, end in windows:
        samples = media.audio_range(path, AUDIO_RATE, start / 1000, end / 1000)
        if len(samples) == 0:
            continue
        messages = audio_messages(samples)
        with torch.no_grad():
            inputs = processor.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, add_special_tokens=True, return_dict=True).to(device=net.device, dtype=net.dtype)
            out = net.generate(**inputs, do_sample=False)
        text = tokenizer.batch_decode(out, skip_special_tokens=True)[0].strip()
        segments.append({"window_start_ms": start, "window_end_ms": end, "caption": text})
        progress("caption", len(segments) / len(windows))
    return {"duration_ms": duration_ms, "segments": segments}


def mode_of(request):
    mode = request.get("mode")
    if mode not in ("video", "audio"):
        raise EngineError("bad_request", "mode must be video or audio")
    return mode


def encode(request, progress):
    from safetensors.torch import save_file

    import lighthouse_local

    path = need_path(request)
    mode = mode_of(request)
    output = request.get("output")
    if not output:
        raise EngineError("bad_request", "output is required")
    retriever = model(mode, progress)
    feats = retriever.encode(path, lambda value: progress("encode", value))
    duration_ms = media.probe(path)["duration_ms"]
    fingerprint = lighthouse_local.fingerprint(mode)
    os.makedirs(os.path.dirname(output), exist_ok=True)
    partial = output + ".partial"
    save_file({"feats": feats.contiguous()}, partial, metadata={"mode": mode, "clip_ms": str(retriever.clip_ms), "fingerprint": fingerprint, "duration_ms": str(duration_ms)})
    os.replace(partial, output)
    return {"clips": int(feats.shape[0]), "clip_ms": retriever.clip_ms, "duration_ms": duration_ms, "fingerprint": fingerprint}


def search(request, progress):
    import math

    from safetensors import safe_open

    import lighthouse_local

    mode = mode_of(request)
    features = request.get("features")
    query = request.get("query")
    if not isinstance(features, str) or not os.path.isfile(features):
        raise EngineError("bad_request", "the features are missing")
    if not isinstance(query, str) or not query.strip():
        raise EngineError("bad_request", "query is empty")
    with safe_open(features, framework="pt") as handle:
        meta = handle.metadata() or {}
        feats = handle.get_tensor("feats")
    if meta.get("fingerprint") != lighthouse_local.fingerprint(mode):
        return {"stale": True}
    retriever = model(mode, progress)
    clip_ms = retriever.clip_ms
    n = int(feats.shape[0])
    start_ms = max(0, int(request.get("start_ms") or 0))
    end_ms = request.get("end_ms")
    first = min(n, start_ms // clip_ms)
    last = n if end_ms is None else max(first, min(n, math.ceil(int(end_ms) / clip_ms)))
    if last <= first:
        return {"matches": [], "windows": 0, "clip_ms": clip_ms}
    matches, windows = retriever.search(feats, query.strip(), first, last, retriever.limit // 2)
    return {"matches": matches, "windows": windows, "clip_ms": clip_ms}


OPS = {
    "probe": lambda request, progress: media.probe(need_path(request)),
    "caption_video": caption_video,
    "caption_audio": caption_audio,
    "encode": encode,
    "search": search,
    "limits": limits,
}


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
            if op == "release":
                release()
                emit({"event": "done", "id": request_id})
                continue

            def progress(stage, value, _id=request_id):
                emit({"event": "progress", "id": _id, "stage": stage, "progress": round(float(value), 4)})

            if op not in OPS:
                raise EngineError("bad_request", f"unknown op {op}")
            started = time.time()
            result = OPS[op](request, progress)
            emit({"event": "done", "id": request_id, "device": _state["device"], "took": round(time.time() - started, 2), **result})
        except EngineError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except media.MediaError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except Exception as error:
            text = str(error)
            kind = "memory" if "out of memory" in text.lower() else "runtime"
            emit({"event": "error", "id": request_id, "kind": kind, "message": text, "trace": traceback.format_exc()})
    return 0


if __name__ == "__main__":
    sys.exit(main())
