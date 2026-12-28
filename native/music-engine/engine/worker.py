import json
import os
import sys
import time
import traceback

os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
ROOT = os.environ["BS_MUSIC_ROOT"]
os.environ["HF_HOME"] = os.path.join(ROOT, "hf")
CHECKPOINTS = os.path.join(ROOT, "models", "ace-step-1.5")
ENGINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ENGINE, "ace-step"))
os.environ["ACESTEP_CHECKPOINTS_DIR"] = CHECKPOINTS
DIT = "acestep-v15-turbo"
LM = "acestep-5Hz-lm-1.7B"
MIN_SECONDS = 10
MAX_SECONDS = 600
REFERENCE_CHUNK = 48000 * 10
REFERENCE_OVERLAP = 48000 * 2

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr

_state = {"dit": None, "lm": None, "device": None}


def emit(message):
    _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
    _protocol.flush()


class MusicError(Exception):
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


def handlers(progress):
    if _state["dit"] is not None:
        return _state["dit"], _state["lm"]
    import torch
    from acestep.handler import AceStepHandler
    from acestep.llm_inference import LLMHandler

    progress("load", 0.01)
    threads = int(os.environ.get("BS_MUSIC_THREADS", "0"))
    if threads > 0:
        torch.set_num_threads(threads)
    device = pick_device()
    dit = AceStepHandler()
    dit._ensure_models_present = lambda **_: None
    dit._sync_model_code_if_needed = lambda *_a, **_k: None
    if device == "mps":
        load = dit._load_main_model_from_checkpoint

        def load_bf16(*args, **kwargs):
            dit.dtype = torch.bfloat16
            return load(*args, **kwargs)

        dit._load_main_model_from_checkpoint = load_bf16
    status, ok = dit.initialize_service(project_root=ENGINE, config_path=DIT, device=device, use_mlx_dit=False)
    if not ok or dit.model is None:
        raise MusicError("runtime", f"music model failed to load: {status}")
    dit.use_mlx_vae = False
    dit.mlx_vae = None
    if device == "mps":
        encode = dit.tiled_encode

        def encode_in_pieces(audio, chunk_size=None, overlap=None, offload_latent_to_cpu=True):
            return encode(audio, chunk_size=chunk_size or REFERENCE_CHUNK, overlap=overlap or REFERENCE_OVERLAP, offload_latent_to_cpu=offload_latent_to_cpu)

        dit.tiled_encode = encode_in_pieces
        wrong = {str(p.dtype) for p in dit.model.parameters()} - {"torch.bfloat16"}
        if wrong:
            raise MusicError("runtime", f"music model loaded as {sorted(wrong)} instead of bfloat16")
        torch.mps.empty_cache()
    progress("load", 0.04)
    lm = LLMHandler()
    status, ok = lm.initialize(checkpoint_dir=CHECKPOINTS, lm_model_path=LM, backend="pt", device=device)
    if not ok:
        raise MusicError("runtime", f"music planner failed to load: {status}")
    _state["dit"], _state["lm"], _state["device"] = dit, lm, device
    return dit, lm


def text(request, key):
    value = request.get(key)
    return value.strip() if isinstance(value, str) else ""


def sung_lines(dit, extra, seconds, language, steps):
    names = ("pred_latents", "encoder_hidden_states", "encoder_attention_mask", "context_latents", "lyric_token_idss")
    parts = [extra.get(name) for name in names]
    if any(part is None for part in parts):
        return []
    latents, hidden, mask, context, tokens = (part[0:1] for part in parts)
    try:
        stamps = dit.get_lyric_timestamp(
            pred_latent=latents,
            encoder_hidden_states=hidden,
            encoder_attention_mask=mask,
            context_latents=context,
            lyric_token_ids=tokens,
            total_duration_seconds=float(seconds),
            vocal_language=language or "en",
            inference_steps=int(steps or 8),
            seed=42,
        )
    except Exception:
        traceback.print_exc()
        return []
    if not stamps or not stamps.get("success"):
        return []
    lines = []
    for sentence in stamps.get("sentence_timestamps") or []:
        words = str(getattr(sentence, "text", "") or "").strip()
        if not words or (words.startswith("[") and words.endswith("]")):
            continue
        start = max(0, int(round(float(sentence.start) * 1000)))
        end = max(start, int(round(float(sentence.end) * 1000)))
        if lines and start < lines[-1]["start_ms"]:
            return []
        lines.append({"start_ms": start, "end_ms": end, "text": words})
    return lines


def compose(request, progress):
    import numpy as np
    import soundfile as sf
    import torch
    from acestep.inference import GenerationConfig, GenerationParams, generate_music

    caption = text(request, "caption")
    if not caption:
        raise MusicError("bad_request", "caption is empty")
    instrumental = bool(request.get("instrumental"))
    lyrics = "[Instrumental]" if instrumental else text(request, "lyrics")
    if not lyrics:
        raise MusicError("bad_request", "lyrics are empty")
    seed = request.get("seed")
    if not isinstance(seed, int) or seed < 0:
        raise MusicError("bad_request", "seed must be a non-negative integer")
    output = request.get("output")
    if not output:
        raise MusicError("bad_request", "output is required")
    options = dict(task_type="text2music", caption=caption, lyrics=lyrics, instrumental=instrumental, shift=3.0, seed=seed, thinking=True)
    language = text(request, "language")
    if language and not instrumental:
        options["vocal_language"] = language
    seconds = request.get("duration")
    if isinstance(seconds, (int, float)) and seconds > 0:
        if not MIN_SECONDS <= seconds <= MAX_SECONDS:
            raise MusicError("bad_request", f"duration must be between {MIN_SECONDS} and {MAX_SECONDS} seconds")
        options["duration"] = float(seconds)
    bpm = request.get("bpm")
    if isinstance(bpm, int) and bpm > 0:
        options["bpm"] = bpm
    for key in ("keyscale", "timesignature"):
        if text(request, key):
            options[key] = text(request, key)
    reference = text(request, "reference")
    if reference:
        if not os.path.isfile(reference):
            raise MusicError("bad_request", "reference voice file is missing")
        options["reference_audio"] = reference
    started = time.time()
    dit, lm = handlers(progress)
    progress("plan", 0.05)

    def report(value, desc=None, **_):
        try:
            value = float(value)
        except (TypeError, ValueError):
            return
        stage = "plan" if value < 0.5 else "sing" if value < 0.8 else "mix"
        progress(stage, 0.05 + 0.9 * min(1.0, max(0.0, value)))

    params = GenerationParams(**options)
    try:
        result = generate_music(dit, lm, params, GenerationConfig(batch_size=1, use_random_seed=False, seeds=[seed]), save_dir=None, progress=report)
    except RuntimeError as error:
        if "out of memory" in str(error).lower():
            raise MusicError("memory", str(error)) from error
        raise
    if not result.success or not result.audios:
        message = result.error or result.status_message or "no audio"
        if "out of memory" in message.lower():
            raise MusicError("memory", message)
        raise MusicError("runtime", message)
    audio = result.audios[0]
    tensor = audio.get("tensor")
    if tensor is None:
        raise MusicError("runtime", "no audio")
    rate = int(audio.get("sample_rate") or 48000)
    samples = tensor.detach().float().cpu().numpy().T
    peak = float(np.max(np.abs(samples))) if samples.size else 0.0
    if peak > 0.999:
        samples = samples * (0.999 / peak)
    progress("save", 0.97)
    os.makedirs(os.path.dirname(output), exist_ok=True)
    partial = output + ".partial"
    sf.write(partial, samples, rate, format="MP3", subtype="MPEG_LAYER_III")
    os.replace(partial, output)
    seconds = round(len(samples) / rate, 2)
    lines = [] if instrumental else sung_lines(dit, result.extra_outputs or {}, seconds, language, getattr(params, "inference_steps", 8))
    if _state["device"] == "mps":
        torch.mps.empty_cache()
    params = audio.get("params") or {}
    meta = (result.extra_outputs or {}).get("lm_metadata") or {}

    def pick(key):
        value = meta.get(key) if isinstance(meta, dict) else None
        return value if value not in (None, "", "N/A") else params.get(key)

    bpm_value = pick("bpm")
    try:
        bpm_value = int(float(bpm_value)) if bpm_value not in (None, "") else None
    except (TypeError, ValueError):
        bpm_value = None
    progress("done", 1.0)
    return {
        "path": output,
        "seconds": seconds,
        "lines": lines,
        "bpm": bpm_value,
        "keyscale": str(pick("keyscale") or ""),
        "timesignature": str(pick("timesignature") or ""),
        "language": str(pick("vocal_language") or pick("language") or ""),
        "device": _state["device"],
        "took": round(time.time() - started, 1),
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

            def progress(stage, value, _id=request_id):
                emit({"event": "progress", "id": _id, "stage": stage, "progress": round(float(value), 4)})

            if op == "compose":
                result = compose(request, progress)
            else:
                raise MusicError("bad_request", f"unknown op {op}")
            emit({"event": "done", "id": request_id, **result})
        except MusicError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except Exception as error:
            emit({"event": "error", "id": request_id, "kind": "runtime", "message": f"{error}", "trace": traceback.format_exc()})
    return 0


if __name__ == "__main__":
    sys.exit(main())
