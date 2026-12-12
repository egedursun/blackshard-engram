import json
import os
import sys
import time
import traceback
import wave

os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
ROOT = os.environ["BS_VOICE_ROOT"]
ENGINE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_DIR = os.path.join(ROOT, "models", "voxcpm2")
CFG_VALUE = 2.0
TIMESTEPS = 10
MAX_TOKENS = 4096
WARM_TEXT = "Merhaba."

sys.path[:0] = [os.path.dirname(ENGINE_DIR)]

_protocol = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr


def emit(message):
    _protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
    _protocol.flush()


class VoiceError(Exception):
    def __init__(self, kind, message):
        super().__init__(message)
        self.kind = kind


def pick_device(torch):
    if torch.cuda.is_available() and torch.cuda.is_bf16_supported():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def write_wav(path, samples, rate):
    import numpy as np

    pcm = (np.clip(samples, -1.0, 1.0) * 32767.0).astype("<i2")
    tmp = path + ".tmp"
    with wave.open(tmp, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(pcm.tobytes())
    os.replace(tmp, path)


class Engine:
    def __init__(self, threads):
        import torch

        torch.set_num_threads(threads)
        self.torch = torch
        self.model = None
        self.device = None
        self.prompts = {}

    def load(self):
        if self.model is None:
            from voxcpm.model.voxcpm2 import VoxCPM2Model

            self.device = pick_device(self.torch)
            self.model = VoxCPM2Model.from_local(MODEL_DIR, optimize=False, device=self.device)
            self.model.eval()
        return self.model

    def prompt(self, model, reference, reference_text):
        try:
            stamp = os.stat(reference).st_mtime_ns
        except OSError as error:
            raise VoiceError("reference", str(error))
        for known in list(self.prompts):
            try:
                current = os.stat(known[0]).st_mtime_ns
            except OSError:
                current = None
            if current != known[1]:
                del self.prompts[known]
        key = (reference, stamp, reference_text)
        if key not in self.prompts:
            try:
                with self.torch.inference_mode():
                    self.prompts[key] = model.build_prompt_cache(
                        prompt_text=reference_text,
                        prompt_wav_path=reference,
                        reference_wav_path=reference,
                    )
            except Exception as error:
                raise VoiceError("reference", str(error))
        return self.prompts[key]

    def prepare(self, request):
        started = time.time()
        warm = dict(request, text=WARM_TEXT, seed=0)
        self.generate(warm)
        return {"seconds": round(time.time() - started, 2)}

    def synthesize(self, request):
        samples, rate, seconds = self.generate(request)
        write_wav(request["output"], samples, rate)
        return {"stop_reason": "eos", "seconds": seconds, "device": self.device, "sample_rate": rate}

    def generate(self, request):
        from voxcpm.model.utils import next_and_close

        text = " ".join(str(request.get("text", "")).split())
        if not text:
            raise VoiceError("bad_request", "empty text")
        model = self.load()
        cache = self.prompt(model, request["reference_audio"], " ".join(str(request.get("reference_text", "")).split()))
        seed = int(request.get("seed", 0))
        self.torch.manual_seed(seed)
        started = time.time()
        with self.torch.inference_mode():
            result = model._generate_with_prompt_cache(
                target_text=text,
                prompt_cache=cache,
                min_len=2,
                max_len=MAX_TOKENS,
                inference_timesteps=TIMESTEPS,
                cfg_value=CFG_VALUE,
                retry_badcase=True,
                retry_badcase_max_times=3,
                retry_badcase_ratio_threshold=6.0,
                streaming=False,
            )
            wav, _, _ = next_and_close(result)
        samples = wav.squeeze(0).float().cpu().numpy()
        return samples, int(model.sample_rate), round(time.time() - started, 2)


def main():
    threads = int(os.environ.get("BS_VOICE_THREADS", "4"))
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
            if op == "synthesize":
                result = engine.synthesize(request)
            elif op == "prepare":
                result = engine.prepare(request)
            else:
                raise VoiceError("bad_request", f"unknown op {op}")
            emit({"event": "done", "id": request_id, **result})
        except VoiceError as error:
            emit({"event": "error", "id": request_id, "kind": error.kind, "message": str(error)})
        except MemoryError as error:
            emit({"event": "error", "id": request_id, "kind": "memory", "message": str(error)})
        except Exception as error:
            kind = "memory" if "out of memory" in str(error).lower() else "runtime"
            emit({"event": "error", "id": request_id, "kind": kind, "message": f"{error}", "trace": traceback.format_exc()})
    return 0


if __name__ == "__main__":
    sys.exit(main())
