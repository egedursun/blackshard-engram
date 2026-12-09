import hashlib
import math

import numpy as np
import torch
from transformers import PreTrainedTokenizerBase

import clip
from msclap.CLAPWrapper import CLAPWrapper
from lighthouse.feature_extractor.audio_encoders.clap_a import CLAPAudio
from lighthouse.feature_extractor.text_encoders.clap_t import CLAPText
from lighthouse.models import CGDETRPredictor, QDDETRPredictor

import media

CLAP_BATCH = 32
FRAME_BATCH = 60
CHUNK_SECONDS = 300
VIDEO_FEATURES = "clip-vit-b32@40d365715913c9da98579312b702a82c18be219cc2a73407c4526f58eba950af|cg-detr-qvhighlight@8cf9f1f0640a346d54b0c4678a4ce8738b4de9724a3f7c0ba576191d98aedbb5|clip=2000ms|224px|center-crop|bicubic|fp32|frames=pyav-upright"
AUDIO_FEATURES = "clap-2023@msclap-c47d441165daa21986ead0850660917636a81775|gpt2@607a30d783dfa663caf39e06633721c8d4cfcd7e|qd-detr-castella@a47b5de4cfb0c3050affffd7cdec8347bb1e135b343bfc202077c781a065be9c|clip=1000ms|channel-mean|torchaudio-resample-44100|300s-chunks|pad-to-window|pad-tail-to-second|fp32"


def fingerprint(mode):
    return hashlib.sha256((VIDEO_FEATURES if mode == "video" else AUDIO_FEATURES).encode()).hexdigest()


class Paths:
    clip = None
    clap = None
    gpt2 = None


if not hasattr(PreTrainedTokenizerBase, "encode_plus"):
    PreTrainedTokenizerBase.encode_plus = lambda self, text=None, **kwargs: self(text, **kwargs)

_clip_load = clip.load


_clips = {}


def _clip_local(name, device="cpu", jit=False, download_root=None):
    key = (Paths.clip if name == "ViT-B/32" else name, str(device))
    if key not in _clips:
        _clips.clear()
        model, preprocess = _clip_load(key[0], device=device, jit=False)
        _clips[key] = (model.float().eval(), preprocess)
    return _clips[key]


def release():
    _clips.clear()
    _shared.clear()


clip.load = _clip_local


class _LocalCLAP(CLAPWrapper):
    def read_config_as_args(self, config_path, args=None, is_config_str=False):
        parsed = super().read_config_as_args(config_path, args, is_config_str)
        if getattr(parsed, "text_model", None) == "gpt2":
            parsed.text_model = Paths.gpt2
        return parsed


_shared = {}


def _clap(device):
    wrapper = _shared.get(device)
    if wrapper is None:
        wrapper = _LocalCLAP(model_fp=Paths.clap, version="2023", use_cuda=False)
        wrapper.clap.to(device)
        wrapper.clap.eval()
        _shared.clear()
        _shared[device] = wrapper
    return wrapper


def _audio_init(self, device, cfg):
    torch.nn.Module.__init__(self)
    self.clap = _clap(device)
    self.sample_rate = cfg.sample_rate
    self.window_sec = cfg.window_sec
    self.feature_time = cfg.feature_time
    self._device = device


def _audio_forward(self, audio, sr):
    device, self._device = self._device, "cpu"
    shortest = int(round(self.window_sec * sr)) + 1
    if len(audio) < shortest:
        audio = np.pad(audio, (0, shortest - len(audio)))
    step = int(round(self.feature_time * sr))
    if len(audio) > shortest and len(audio) % step:
        audio = np.pad(audio, (0, step - len(audio) % step))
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
    return x.unsqueeze(0), torch.ones(1, len(x)).to(device)


def _text_init(self, device, model_path):
    self._model_path = model_path
    self._device = device
    self._clap_extractor = _clap(device)
    self._preprocessor = self._clap_extractor.preprocess_text
    self._text_encoder = self._clap_extractor.clap.caption_encoder


def _text_call(self, query):
    prepared = {k: v.to(self._device) for k, v in self._preprocessor([query]).items()}
    return self._text_encoder.base(**prepared)[0], prepared["attention_mask"]


CLAPAudio.__init__ = _audio_init
CLAPAudio.forward = _audio_forward
CLAPText.__init__ = _text_init
CLAPText.__call__ = _text_call


def tef(n, device):
    start = torch.arange(0, n, 1.0) / n
    return torch.stack([start, start + 1.0 / n], dim=1).to(device)


class Retriever:
    def __init__(self, mode, checkpoint, device):
        self.mode = mode
        self.device = device
        if mode == "video":
            self.model = CGDETRPredictor(checkpoint, device=device, feature_name="clip")
        else:
            self.model = QDDETRPredictor(checkpoint, device=device, feature_name="clap")
        opt = torch.load(checkpoint, map_location="cpu", weights_only=False)["opt"]
        self.clip_ms = int(round(float(opt.clip_length) * 1000))
        self.limit = int(opt.max_v_l if mode == "video" else opt.max_a_l)

    @torch.no_grad()
    def encode(self, path, progress):
        if self.mode == "video":
            return self._encode_frames(path, progress)
        encoder = self.model._audio_encoder._audio_encoders[0]
        total = max(1, media.probe(path)["duration_ms"] / 1000)
        parts, done = [], 0.0
        for rate, chunk in media.audio_chunks(path, CHUNK_SECONDS):
            feats, _ = encoder(chunk, rate)
            parts.append(feats.squeeze(0).float().cpu())
            done += len(chunk) / rate
            progress(min(1.0, done / total))
        if not parts:
            raise media.MediaError("no_stream", "the file has no audio")
        return torch.cat(parts, dim=0)

    def _encode_frames(self, path, progress):
        loader = self.model._vision_encoder._frame_loaders[0]
        encoder = self.model._vision_encoder._visual_encoders[0]
        total = max(1, math.ceil(media.video_seconds(path) * 1000 / self.clip_ms))
        parts, batch, shape = [], [], None
        for index, image in media.frames(path, self.clip_ms / 1000):
            if shape is None:
                shape = loader._output_dim(image.height, image.width)
            height, width = shape
            x, y = int((width - loader._size) / 2.0), int((height - loader._size) / 2.0)
            batch.append(np.asarray(image.convert("RGB").resize((width, height), media.Image.BICUBIC).crop((x, y, x + loader._size, y + loader._size))))
            if len(batch) == FRAME_BATCH:
                parts.append(self._encode_batch(encoder, batch))
                batch = []
                progress(min(1.0, (index + 1) / total))
        if batch:
            parts.append(self._encode_batch(encoder, batch))
        if not parts:
            raise media.MediaError("no_stream", "the file has no video frames")
        progress(1.0)
        return torch.cat(parts, dim=0)

    def _encode_batch(self, encoder, batch):
        frames = torch.from_numpy(np.stack(batch).astype("float32")).permute(0, 3, 1, 2)
        feats = encoder(frames, bsz=FRAME_BATCH).float().cpu()
        if self.device == "mps":
            torch.mps.empty_cache()
        return feats

    @torch.no_grad()
    def search(self, feats, query, first, last, overlap):
        feats = feats.to(self.device)
        n = last - first
        windows, start = [], first
        if n <= self.limit:
            windows.append((first, last))
        else:
            while True:
                end = min(last, start + self.limit)
                windows.append((start, end))
                if end == last:
                    break
                start += self.limit - overlap
        found = []
        for index, (a, b) in enumerate(windows):
            mask = torch.ones(1, b - a, device=self.device)
            if self.mode == "video":
                inputs = {"video_feats": self.model._normalize_and_concat_with_timestamps(feats[a:b]).unsqueeze(0), "video_mask": mask, "audio_feats": None}
            else:
                inputs = {"video_feats": tef(b - a, self.device).unsqueeze(0), "video_mask": mask, "audio_feats": feats[a:b].unsqueeze(0)}
            prediction = self.model.predict(query, inputs) or {}
            for st, en, score in prediction.get("pred_relevant_windows", []):
                found.append({"window": index, "start_ms": int(round((a * self.clip_ms) + st * 1000)), "end_ms": int(round((a * self.clip_ms) + en * 1000)), "score": float(score)})
        return found, len(windows)
