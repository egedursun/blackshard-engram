import argparse
import io
import json
import subprocess
import time
from pathlib import Path

import numpy as np
import soundfile

import sys
sys.path.insert(0, str(Path(sys.argv[0]).resolve().parent))
from media_probe import streams_of
import torch
import transformers
from transformers import AutoModelForCausalLM, AutoProcessor, AutoTokenizer

parser = argparse.ArgumentParser()
parser.add_argument("--audio", type=Path, required=True)
parser.add_argument("--ffmpeg", required=True)
parser.add_argument("--device", default="cpu")
parser.add_argument("--dtype", default="float32")
parser.add_argument("--segment", type=float, default=10.0)
parser.add_argument("--overlap", type=float, default=2.0)
parser.add_argument("--limit", type=int, default=0)
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args()

if not streams_of(args.audio)["audio"]:
    args.out.write_text("")
    print(json.dumps({"device": args.device, "captions": 0, "reason": "no audio stream"}))
    raise SystemExit(0)
MODEL = "mispeech/midashenglm-0.6b-fp32"
dtype = getattr(torch, args.dtype)
t0 = time.time()
model = AutoModelForCausalLM.from_pretrained(MODEL, trust_remote_code=True, dtype=dtype)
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
model = model.to(args.device).eval()
tokenizer = AutoTokenizer.from_pretrained(MODEL, trust_remote_code=True)
processor = AutoProcessor.from_pretrained(MODEL, trust_remote_code=True)
if int(transformers.__version__.split(".")[0]) >= 5:
    from transformers.processing_utils import ProcessingKwargs

    merge = type(processor)._merge_kwargs

    def merge_v5(self, kinds, tokenizer_init_kwargs=None, **kwargs):
        merged = merge(self, ProcessingKwargs, tokenizer_init_kwargs=tokenizer_init_kwargs, **kwargs)
        for modality, values in getattr(kinds, "_defaults", {}).items():
            for key, value in values.items():
                merged[modality].setdefault(key, value)
        merged["audio_kwargs"].pop("sampling_rate", None)
        return merged

    type(processor)._merge_kwargs = merge_v5
t_load = time.time() - t0
rate = processor.feature_extractor.sampling_rate
t1 = time.time()
wav = subprocess.run([args.ffmpeg, "-v", "error", "-i", str(args.audio), "-vn", "-ac", "1", "-ar", str(rate), "-c:a", "pcm_s16le", "-f", "wav", "-"], capture_output=True, check=True).stdout
audio, _ = soundfile.read(io.BytesIO(wav), dtype="float32")
t_decode = time.time() - t1
seg, hop = int(args.segment * rate), int((args.segment - args.overlap) * rate)
starts = list(range(0, max(1, len(audio) - int(args.overlap * rate)), hop))
if args.limit:
    starts = starts[: args.limit]
rows, per = [], []
for s in starts:
    chunk = audio[s:s + seg]
    messages = [{"role": "user", "content": [{"type": "text", "text": "Write the detailed caption about this audio within 1-2 sentences."}, {"type": "audio", "audio": chunk}]}]
    t = time.time()
    with torch.no_grad():
        inputs = processor.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, add_special_tokens=True, return_dict=True).to(device=model.device, dtype=model.dtype)
        out = model.generate(**inputs, do_sample=False, max_new_tokens=96)
    text = tokenizer.batch_decode(out, skip_special_tokens=True)[0].strip()
    per.append(time.time() - t)
    rows.append({"window_start_ms": int(s / rate * 1000), "window_end_ms": int(min(len(audio), s + seg) / rate * 1000), "caption": text})
args.out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
print(json.dumps({"device": args.device, "dtype": args.dtype, "audio_seconds": round(len(audio) / rate, 1), "captions": len(rows), "segment_s": args.segment, "overlap_s": args.overlap,
                  "load_s": round(t_load, 1), "decode_s": round(t_decode, 1), "first_caption_s": round(per[0], 2), "mean_caption_s": round(sum(per[1:]) / max(1, len(per) - 1), 2), "total_caption_s": round(sum(per), 1)}))
