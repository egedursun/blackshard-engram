import argparse
import json
import time
from pathlib import Path

import subprocess
import sys
import tempfile

import torch
from transformers import PreTrainedTokenizerBase

sys.path.insert(0, str(Path(sys.argv[0]).resolve().parent))
from media_probe import frames_every, streams_of

if not hasattr(PreTrainedTokenizerBase, "encode_plus"):
    PreTrainedTokenizerBase.encode_plus = lambda self, text=None, **kwargs: self(text, **kwargs)
import clip
from lighthouse.feature_extractor.audio_encoders.clap_a import CLAPAudio
from lighthouse.feature_extractor.text_encoders.clap_t import CLAPText
from lighthouse.frame_loaders.clip_loader import CLIPLoader
from lighthouse.models import CGDETRPredictor, QDDETRPredictor


def frames_with_pyav(self, video_path):
    import numpy as np
    from PIL import Image

    images, _ = frames_every(video_path, self._clip_len)
    if not images:
        return None
    height, width = self._output_dim(images[0].height, images[0].width)
    x, y = int((width - self._size) / 2.0), int((height - self._size) / 2.0)
    arrays = [np.asarray(img.convert("RGB").resize((width, height), Image.BICUBIC).crop((x, y, x + self._size, y + self._size))) for img in images]
    return torch.from_numpy(np.stack(arrays).astype("float32")).permute(0, 3, 1, 2)


CLIPLoader.__call__ = frames_with_pyav
clip_load = clip.load


def clip_in_float32(*args, **kwargs):
    model, preprocess = clip_load(*args, **kwargs)
    return model.float(), preprocess


clip.load = clip_in_float32


def clap_in_batches(self, audio, sr):
    import numpy as np

    device, self._device = self._device, "cpu"
    shortest = int(round(self.window_sec * sr)) + 1
    if len(audio) < shortest:
        audio = np.pad(audio, (0, shortest - len(audio)))
    try:
        clips = self._preprocess(audio, sr)
    finally:
        self._device = device
    parts = []
    for i in range(0, len(clips), CLAP_BATCH):
        parts.append(self.clap.clap.audio_encoder.base(clips[i:i + CLAP_BATCH].to(device))["embedding"])
        if device == "mps":
            torch.mps.empty_cache()
    x = torch.cat(parts, dim=0)
    return x.unsqueeze(0), torch.ones(1, len(x)).to(self._device)


CLAP_BATCH = 32
CLAPAudio.forward = clap_in_batches
audio_init = CLAPAudio.__init__


def audio_on_device(self, device, cfg):
    audio_init(self, device, cfg)
    self.clap.clap.to(device)


CLAPAudio.__init__ = audio_on_device
text_init = CLAPText.__init__


def text_on_device(self, device, model_path):
    text_init(self, device, model_path)
    self._clap_extractor.clap.to(device)


def text_call(self, query):
    preprocessed = {k: v.to(self._device) for k, v in self._preprocessor([query]).items()}
    return self._text_encoder.base(**preprocessed)[0], preprocessed["attention_mask"]


CLAPText.__init__ = text_on_device
CLAPText.__call__ = text_call


def spans(n, size, overlap):
    if n <= size:
        return [(0, n)]
    out, start = [], 0
    while True:
        end = min(n, start + size)
        out.append((start, end))
        if end == n:
            return out
        start += size - overlap


def tef(n, device):
    st = torch.arange(0, n, 1.0) / n
    return torch.stack([st, st + 1.0 / n], dim=1).to(device).unsqueeze(0)

parser = argparse.ArgumentParser()
parser.add_argument("--mode", choices=["video", "audio"], required=True)
parser.add_argument("--media", type=Path, required=True)
parser.add_argument("--ckpt", type=Path, required=True)
parser.add_argument("--device", default="cpu")
parser.add_argument("--query", action="append", required=True)
parser.add_argument("--out", type=Path, required=True)
parser.add_argument("--ffmpeg", default="ffmpeg")
args = parser.parse_args()
kinds = streams_of(args.media)
if not kinds[args.mode]:
    args.out.write_text("[]")
    print(json.dumps({"mode": args.mode, "windows": 0, "reason": f"no {args.mode} stream"}))
    raise SystemExit(0)
OVERLAP_S = {"video": 30.0, "audio": 60.0}

opt = torch.load(str(args.ckpt), map_location="cpu", weights_only=False)["opt"]
clip_len = float(opt.clip_length)
limit = int(opt.max_v_l if args.mode == "video" else opt.max_a_l)
overlap = int(round(OVERLAP_S[args.mode] / clip_len))
t0 = time.time()
if args.mode == "video":
    model = CGDETRPredictor(str(args.ckpt), device=args.device, feature_name="clip")
else:
    model = QDDETRPredictor(str(args.ckpt), device=args.device, feature_name="clap")
t_load = time.time() - t0
t1 = time.time()
with torch.no_grad():
    if args.mode == "video":
        feats, mask = model._vision_encoder.encode(str(args.media))
        feats = feats.squeeze(0) if feats.dim() == 3 else feats
        mask = mask if mask.dim() == 2 else mask.unsqueeze(0)
    else:
        with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
            subprocess.run([args.ffmpeg, "-v", "error", "-nostdin", "-y", "-i", str(args.media), "-vn", "-ac", "1", "-c:a", "pcm_s16le", "-f", "wav", wav.name], check=True)
            enc = model.encode_audio(wav.name)
        feats, mask = enc["audio_feats"], enc["video_mask"]
t_encode = time.time() - t1
n = feats.shape[0] if args.mode == "video" else feats.shape[1]
duration = min(n * clip_len, kinds["seconds"]) if kinds["seconds"] else n * clip_len
windows = spans(n, limit, overlap)
results, lat = [], []
for q in args.query + args.query[:1]:
    s0 = time.time()
    found = []
    for a, b in windows:
        if args.mode == "video":
            inputs = {"video_feats": model._normalize_and_concat_with_timestamps(feats[a:b]).unsqueeze(0), "video_mask": mask[:, a:b], "audio_feats": None}
        else:
            inputs = {"video_feats": tef(b - a, args.device), "video_mask": mask[:, a:b], "audio_feats": feats[:, a:b]}
        pred = model.predict(q, inputs) or {}
        for st, en, score in pred.get("pred_relevant_windows", []):
            found.append([round(max(0.0, min(duration, st + a * clip_len)), 2), round(max(0.0, min(duration, en + a * clip_len)), 2), round(score, 4)])
    lat.append(time.time() - s0)
    results.append({"query": q, "windows": sorted(found, key=lambda w: -w[2])[:10]})
torch.save({"feats": feats.cpu(), "mask": mask.cpu(), "clip_len": clip_len}, str(args.out.with_suffix(".features.pt")))
args.out.write_text(json.dumps(results, ensure_ascii=False, indent=1))
feat = Path(str(args.out.with_suffix(".features.pt"))).stat().st_size
print(json.dumps({"mode": args.mode, "device": args.device, "media_seconds": duration, "windows": len(windows), "window_s": limit * clip_len, "overlap_s": overlap * clip_len,
                  "load_s": round(t_load, 1), "encode_s": round(t_encode, 1), "first_query_s": round(lat[0], 3), "repeat_query_s": round(lat[-1], 3), "feature_bytes": feat}))
