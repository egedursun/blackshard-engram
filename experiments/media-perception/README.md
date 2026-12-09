# Media perception experiment: YoloMT, MiDashengLM-0.6B, Lighthouse

Hand-off for the temporal audio and video perception work: what each model is, whether we may redistribute it, how it ran on this machine, and what must change before integration. Every number is labeled **measured** (run here), **documented** (from the model card, paper or code) or **estimate**.

Date: 2026-12-09. Machine: Apple M5 Pro, 48 GB unified memory, macOS 27.2.1. Windows and Linux were not run.

---

## 1. Components and redistribution rights

| Component | Asset | Size | License | Status |
|---|---|---|---|---|
| Visual captioning | `Nessim/YoloMT` @ `1fcce7a9cf0d2b42a1167281e5b335fe7aa55699` (449.8M params, bf16) | 0.90 GB | LFM Open License v1.0 (commercial use only under USD 10M annual revenue); code Apache-2.0 | documented. Loading also needs the config and tokenizer of `LiquidAI/LFM2.5-VL-450M` @ `fc6221ca597f3315e4f82fc2df606783267b34ba` (4.5 MB, same license) |
| Audio captioning | `mispeech/midashenglm-0.6b-fp32` @ `3969e451d1c62618089c1135fe4c58ed33af2457` (Qwen3-0.6B + dasheng-base, custom code) | 2.6 GB fp32 | Apache-2.0 | documented. The model code (`modeling_midashenglm.py`, `processing_midashenglm.py`, `configuration_midashenglm.py`) is loaded with `trust_remote_code` and must be mirrored with the weights |
| Visual moment retrieval | Lighthouse `clip_cg_detr_qvhighlight.ckpt` (Zenodo record 13960580) | 143 MB | CC BY 4.0, published by the Lighthouse author (LY Corporation) | documented. Trained on QVHighlights, whose annotations are CC BY-NC-SA 4.0; whether that term reaches trained weights is not settled (estimate) |
| Audio moment retrieval | Lighthouse `clap_qd_detr_finetuned.ckpt` (Zenodo record 17422909, trained on CASTELLA) | 86 MB | CC BY 4.0 | documented |
| Visual encoder | OpenAI CLIP ViT-B/32 | 352 MB | MIT | documented |
| Audio encoder | Microsoft CLAP 2023 (`microsoft/msclap`, `CLAP_weights_2023.pth`) | 690 MB | weights MS-PL, code MIT | documented. MS-PL allows redistribution with the license text |
| CLAP text model | GPT-2 (used by CLAP 2023) | ~0.5 GB | MIT | documented |
| Retrieval code | `line/lighthouse` @ `9b04316efe436d0cd4082e565e22b75f5f8bdb98` | — | Apache-2.0 | documented |

The visual retrieval weights in the earlier plan pointed at a Google Drive archive with no license; the Zenodo record above is the same family of weights under an explicit CC BY 4.0 grant.

Total model download: about 5.3 GB (measured on disk). All four components run in one Python 3.12 environment of 1.2 GB (measured, section 3).

---

## 2. Measurements

Test media (the developer's own files, not committed): an 88 s 1080×1920 60 fps interview video, an 8 s 1280×720 clip, a 203 s music track, a 1309 s spoken podcast. A 264 s video was made by repeating the interview three times. Memory is the process's peak footprint and maximum RSS from `/usr/bin/time -l`; on Apple Silicon the footprint includes GPU (unified) memory and excludes memory-mapped model files, so both are reported. Raw numbers: `results/measurements.json`.

### YoloMT (PyTorch reference, bf16, lookback 16)

| Device | Stride | Per caption | Peak footprint / max RSS |
|---|---|---|---|
| CPU | 1 s (20 captions) | 14.0 s | 1.38 GB / 2.30 GB |
| CPU | 16 s (5 captions over 88 s) | 16.6 s; 88 s of video took 82 s | 1.39 GB / 2.25 GB |
| MPS | 1 s (20 captions) | 0.40 s | 2.37 GB |

Model load 6–29 s (the first run included the download). CPU and MPS gave the same caption for 15 of 20 seconds; the rest differ in wording (bf16 rounding) (measured). CPU timings carry noise from other programs on the machine: the same 16 s run took 16.6 s and later 19–20 s per caption at a load average of 7 (measured). The reference code re-encodes the 16 past frames for every caption; the cached-frame path that makes it real time on a T4 exists only for TensorRT. On CPU, one caption per second is about 14× slower than real time; one caption per 16 s window is about real time (measured).

### MiDashengLM-0.6B (fp32, 10 s windows, 2 s overlap, greedy)

| Device | Per 10 s window | Peak footprint / max RSS |
|---|---|---|
| CPU | 1.5 s (music), 0.9 s (speech) | 0.37 GB / 3.32 GB |
| MPS | 0.84 s | 4.08 GB / 0.69 GB |

The first window is slower (2–5 s, warm-up). On the podcast it described the voice, language and music ("A female voice speaks in Turkish, accompanied by a guitar…"), not the words, so it complements Whisper rather than duplicating it.

### Lighthouse

| Run | Media | Encode | First / repeat query | Features on disk | Peak footprint / max RSS |
|---|---|---|---|---|---|
| Video, CPU | 88 s | 8.6 s | 0.038 / 0.031 s | 92 KB | 2.29 GB / 2.75 GB |
| Video, MPS | 88 s | 8.8 s | 1.44 / 0.013 s | 92 KB | 3.24 GB |
| Video, CPU, 2 windows | 264 s | 24.9 s | 0.068 / 0.062 s | 273 KB | 2.76 GB / 3.26 GB |
| Audio, CPU | 203 s | 7.9 s | 0.069 / 0.059 s | 623 KB | 3.01 GB / 3.35 GB |
| Audio, CPU, 6 windows | 1309 s | 50.4 s | 0.38 / 0.36 s | 4.0 MB | 3.42 GB / 3.76 GB |

Native configurations, read from the checkpoints (documented): video one CLIP feature per 2 s, at most 75 clips (150 s); audio one CLAP feature per 1 s, at most 300 (300 s).

Scores are not probabilities (measured): on the interview, "a woman talking to the camera" scored 0.97 over the whole video, but the unrelated "a city street at night" still scored 0.82.

---

## 3. Problems found and their fixes

1. **CLAP encodes all windows in one batch.** Upstream `CLAPAudio.forward` passes every 1 s window through the encoder at once, so memory grows with duration: 203 s of audio peaked at 8.3 GB and 1309 s at 44.5 GB footprint / 28.5 GB RSS (measured). Encoding in batches of 32 windows brought these to 3.0 GB and 3.4 GB with identical results and a faster encode (76 s → 50 s) (measured). `scripts/lighthouse_search.py` does this.
2. **Video longer than 150 s is rejected.** `encode_video` raises for more than 75 clips (measured). Encoding the whole video once and predicting over 150 s windows with 30 s overlap, each with its own normalized timestamps, works; results on short media are identical to the unwindowed path (measured). Audio uses 300 s windows with 60 s overlap. Timestamps are shifted to the media timeline and clamped.
3. **The bundled ffmpeg cannot feed Lighthouse.** Our minimal FFmpeg build has no `rawvideo` or `f32le` muxer and cannot write MP4 (measured). Lighthouse's frame loader asks ffmpeg for raw frames. The experiment replaces it with PyAV (same 2 s sampling, resize and centre crop); the audio paths read WAV exactly as `listen_audio` does. Integration should either use PyAV (it ships its own FFmpeg libraries) or add `rawvideo` to `scripts/build-ffmpeg.sh`.
4. **CLAP on MPS.** `msclap` only knows CUDA or CPU and leaves its weights on CPU, so an MPS run failed with a device mismatch (measured). Moving both CLAP copies (audio and text) to the device and resampling on CPU fixes it; results are identical to CPU and 1309 s of audio encodes in 10 s instead of 51 s (measured). The batch size trades speed for memory on MPS: 32 windows 10.2 s / 5.7 GB footprint, 16 windows 18.8 s / 4.6 GB, 8 windows 22.7 s / 3.5 GB (measured).
7. **CLIP runs in fp16 on MPS.** `clip.load` keeps fp16 weights on any device but CPU, so the same video gave different features on a Mac GPU and a CPU (measured). Loading CLIP in fp32 everywhere makes MPS and CPU features agree to 2e-5 with identical results (measured).
8. **Media edge cases** (all measured on MPS):
   - HEVC in MOV decodes and captions like the H.264 original.
   - A video with a rotation tag (stored 1280×720, shown portrait, as phones record) was read sideways; frames are now turned by the stream's rotation, and the result matches what AVFoundation shows.
   - An MP3 with cover art has an `mjpeg` video stream marked `attached_pic`; it is ignored, so the file is audio only.
   - A video without audio gets no audio captions or audio search, without an error.
   - The 16 s cadence left the end of a video uncaptioned (the last 8 s of 88 s); a last caption now covers the tail.
   - A 0.5 s video gets one frame and one caption; a 0.5 s audio track crashed CLAP (shorter than its 1 s window) and is now padded to one window.
   - Search spans were clamped to whole 2 s clips (a 5 s video reported 6 s); they are clamped to the real duration. Clamping leaves some zero-length spans (5.0–5.0), which are dropped in the integration.
   - Frames are read straight from the file, not from the whole file in memory as YoloMT's reference does.
5. **One environment for all four.** Lighthouse pins `numpy<=1.23.5` and `transformers<=4.51.3`, msclap needs transformers 4, MiDashengLM's code was written for 4.57.6, and YoloMT requires `transformers>=5.16` (documented). One Python 3.12 environment with torch 2.15, transformers 5.27 and numpy 2.5 works: Lighthouse, msclap and CLIP are installed without their pins, YoloMT normally. Three small shims in the scripts make it work, and every output is identical to the separate environments: all YoloMT captions, all MiDashengLM captions on CPU and MPS, and every Lighthouse window and score (measured).
   - transformers 5 removed `encode_plus`, which msclap calls; it is mapped to the tokenizer call.
   - MiDashengLM's processor declares its defaults in the transformers 4 style, which transformers 5 rejects; the merge uses the base kwargs and applies those defaults.
   - transformers 5 builds the model on the meta device, so MiDashengLM's computed audio buffers (Hann window, mel filter banks) came out as zeros and NaN, and every caption was "!!!!" with no error raised. The audio front ends are rebuilt after loading. Without the tokenizer's `trust_remote_code` it also waited about 15 s at an interactive prompt.
6. **Separate environments are not needed.** The single environment is 1.2 GB against 3.0 GB for the three (measured).

---

## 4. Implications for the integration plan

- **Indexing cadence:** one YoloMT caption per 16 s window keeps CPU indexing near real time; per-second captions only when the agent asks for a range with `describe_video` (measured cost above).
- **Memory:** no component needed more than about 4.3 GB on its own once CLAP is batched. All four loaded in one process and each run once (`scripts/all_loaded.py`): CPU 8.7 GB max RSS / 5.3 GB footprint, MPS (CLAP on CPU) 8.8 GB footprint / 4.0 GB RSS (measured).
- **Storage per media:** Lighthouse features are small: about 1 KB per second of video and 3 KB per second of audio (measured).
- **Device order:** CUDA, then MPS, then CPU, as in the music engine. On Apple Silicon every model uses MPS. The CPU path is for machines without a supported GPU, and there YoloMT is the slow part (about real time at a 16 s cadence).

## 5. Integration rules (agreed 2026-12-09)

1. Device order: CUDA, then MPS, then CPU, for every model including CLAP. CLIP always in fp32, so features agree across devices.
2. One Python 3.12 environment with the three shims from section 3.
3. Indexing: one YoloMT caption per 16 s window on every machine, so the same media gives the same index everywhere. Per-second captions only through `describe_video`, for the range asked.
4. Audio captions: 10 s windows, 2 s overlap.
5. Moment search: windows of the model's maximum (150 s video, 300 s audio), overlapping by half (75 s, 150 s). Media is encoded once; the same moment found in two windows is returned once.
6. `search_video` and `search_audio` search inside given media; the agent finds the media first with the BM25 caption search. No `sampling_interval_ms`.
7. Models load stage by stage over the whole queue (video captions, audio captions, search features) and unload after each stage, so about one model is resident at a time.
8. Recommended memory 16 GB: below it, warn and allow.
9. Background work: threads = half the physical cores, never more than the performance cores on hybrid CPUs; low OS priority (`nice`, below-normal on Windows), not macOS background QoS.
10. Indexing pauses while music or image generation runs; a `describe_video` request goes ahead of the background work, which then resumes where it stopped.
11. Progress is always visible; the switch and download sit in the Media tab of the chat settings, next to read aloud.
12. THIRD_PARTY_NOTICES states each license and attribution, including the QVHighlights annotation terms and the LFM 1.0 revenue threshold, which the model download also shows.
13. CLAP encodes 32 windows per batch.
14. `describe_video` returns 16 s of per-second captions per call, with `next_offset` for the rest.
15. Captions and queries stay in English; the tool descriptions say so, and the agent translates when it needs to.
16. Search scores are relative; no threshold, and the tool descriptions say so.
17. Search results come 10 per page, with `next_offset`.
18. Two spans from different windows are the same moment when their intersection is at least half their union; the higher score stays. Spans within one window are left as the model gave them; zero-length spans are dropped.

## 6. Not done

- Windows and Linux; NVIDIA and AMD GPUs.
- YoloMT's cached-frame path on CPU or MPS.
- MiDashengLM in bf16.
- Caption quality was judged by reading a few outputs, not scored.

## 7. Reproduce

Single environment (Python 3.12): `torch==2.15.0 torchvision torchaudio transformers==5.27.0 "numpy>=2" peft safetensors huggingface_hub pillow av soundfile easydict pandas tqdm pyyaml scikit-learn ftfy regex einops fvcore torchlibrosa librosa ffmpeg-python`, then with `--no-deps`: `NessimBenA/YoloMT` @ `87ddcb6aa51f5b48dca2a6e8c4225b1912b6a48f`, `line/lighthouse` @ `9b04316efe436d0cd4082e565e22b75f5f8bdb98`, `msclap`, `openai/CLIP`. The earlier separate environments (YoloMT on Python 3.12; MiDashengLM with `transformers==4.57.6`; Lighthouse on Python 3.11) gave the same outputs. Weights were downloaded from the upstream sources for the experiment only; the product must use `egedursun/blackshard-models`.

```bash
python scripts/yolomt_caption.py --video clip.mp4 --device cpu --stride 16 --out clip.jsonl
python scripts/mdl_caption.py --audio track.mp3 --ffmpeg /path/to/ffmpeg --device cpu --out track.jsonl
python scripts/lighthouse_search.py --mode video --media clip.mp4 --ckpt clip_cg_detr_qvhighlight.ckpt --device cpu --query "a dog runs on a beach" --out video.json
python scripts/lighthouse_search.py --mode audio --media track.mp3 --ffmpeg /path/to/ffmpeg --ckpt clap_qd_detr_finetuned.ckpt --device cpu --query "a quiet piano passage" --out audio.json
```

Run them one at a time: concurrent runs distort each other's memory and timing.
