# Audio generation experiment: ACE-Step 1.5

Local song generation (instrumentals and sung lyrics) for BlackShard. This folder is the hand-off for whoever integrates it: what was chosen, what was measured, what broke, and the non-obvious details that must survive integration.

Date: 2026-12-07/08. Machine: Apple M5 Pro, 48 GB unified memory, macOS 27.2.1. Every number below is labeled **measured** (run on this machine), **documented** (from ACE-Step docs/code), or **estimate**.

---

## 0. Model hosting (mandatory, project default)

The app never downloads model files from the original publisher at runtime. Every file is mirrored, unchanged and with its license text, to the BlackShard Hugging Face repo **`egedursun/blackshard-models`** and downloaded only from there. This protects us if a supplier removes or changes the model.

- Follow the existing pattern in `src-tauri/src/model.rs` and `src-tauri/src/vision/mod.rs`: a pinned-commit URL `https://huggingface.co/egedursun/blackshard-models/resolve/<commit>/<folder>/<file>`, plus the exact byte size and SHA-256 for every file. The download is verified, and can be paused, resumed and cancelled.
- Mirror **every** file the runtime reads, under its own folder (e.g. `ace-step-1.5/`): `acestep-v15-turbo/`, `acestep-5Hz-lm-1.7B/`, `Qwen3-Embedding-0.6B/`, `vae/`, the root `config.json`, and the **Python model code** that `acestep-download` syncs into the checkpoint dir (`modeling_acestep_v15_turbo.py`, `configuration_acestep_v15.py`, loaded through `auto_map`). Include the MIT license text.
- **Do not use `acestep-download` or `huggingface_hub` downloads at runtime.** `acestep-download` falls back between Hugging Face and **ModelScope** and would bypass the mirror. Build `checkpoints/` from the mirrored files instead.
- Pin the ACE-Step code too: the existing engines pin upstream git commits in `scripts/build-<name>-engine.sh`.
- Add a row to `THIRD_PARTY_NOTICES.md` (model, use, original source, license) and make the model appear in the Overview's Models card.

---

## 1. Decision

| | |
|---|---|
| Model | **ACE-Step 1.5, standard package** (`ACE-Step/Ace-Step1.5` on Hugging Face) |
| Components | DiT `acestep-v15-turbo` (2.39B params), LM planner `acestep-5Hz-lm-1.7B` (1.85B incl. embeddings), text encoder `Qwen3-Embedding-0.6B`, VAE (0.17B) |
| License | MIT (Hugging Face model card metadata, checked) |
| Code | `github.com/ace-step/ACE-Step-1.5`, tested at commit `ca1e85fe9430179831e6bc6be790c332190a3866` (package version 1.5.0) |
| Python | **3.11 or 3.12 only** (`requires-python = ">=3.11,<3.13"`). The existing body/face engines accept 3.9+; this one does not. |
| Tested stack | torch 2.10.0, mlx 0.30.6, soundfile 0.13.1 (libsndfile 1.2.2), Python 3.12.15 |

### User requirements that drove the choice
- **Must work on Windows, Linux and macOS without an NVIDIA dependency.** Platform-specific acceleration (e.g. MLX on Mac) is fine as long as the same app does not fail on the other platforms. ACE-Step selects backends per device: CUDA, ROCm, Intel XPU, MPS and CPU are all supported paths (documented, `docs/en/INSTALL.md`).
- **The standard package.** Not XL, not the 0.6B/4B planners. The user explicitly does not want "pick a smaller/bigger variant" options.
- **MP3 output is required** (small, universal).
- 90–150 s generation time per song is acceptable (user).

### Alternatives considered (not tested)
MiniMax Music 3 (~11B, ~57 GB repo, license unclear), YuE2-3B (reported CC BY-NC), LeVo 2 (academic-only license), DiffRhythm 2 (Apache 2.0, platform support unverified), HeartMuLa. ACE-Step 1.5 was the only candidate with an MIT license, official non-NVIDIA paths, and a published SongEval score above other open models (8.09 vs HeartMuLa 7.89, LeVo 7.78; authors' own numbers).

---

## 2. Headline numbers (measured, 150 s song, batch 1)

| Configuration | Peak process memory (phys_footprint) | Notes |
|---|---|---|
| ACE-Step defaults on Mac with MLX DiT off, PyTorch LM | **64.1 GB** | swap grew 35 → 58 GB |
| + PyTorch VAE instead of MLX VAE | ~28 GB | phase peaks 28.3–28.4 GB |
| **+ DiT and text encoder loaded directly in bf16 (recommended)** | **22.8 GB** | end-to-end run |
| DiT + VAE only (no LM), bf16 | 11.3 GB | fp32: 16.8 GB |

| | |
|---|---|
| Disk | 9.4 GB checkpoints + 1.2 GB venv = **10.6 GB** (measured) |
| Model load | 17 s (measured) |
| LM planning | 92–134 s (measured; the 134 s run was on a loaded machine) |
| DiT diffusion (8 turbo steps) | fp32 15–21 s, bf16 8–16 s (measured) |
| VAE decode | PyTorch 12–23 s, MLX 11–27 s depending on chunk (measured) |
| Total | ~125–175 s for a 150 s song (measured) |

The LM planner is the dominant cost in both time and memory once the two fixes below are in.

---

## 3. Root causes of the memory blow-up

### 3.1 MLX VAE on Mac (the +36 GB spike)
- On `device in ("mps", "cpu")`, ACE-Step **always** initializes and uses the MLX VAE, independent of `use_mlx_dit` (`acestep/core/generation/handler/init_service_setup.py:139`). There is no constructor flag for it.
- MLX decode chunk size is auto-tuned **upward** with unified memory: ≤16 GB → 256, ≤36 → 512, ≤64 → 1024, else 2048 latent frames (`acestep/gpu_config.py:779`). Bigger Macs get bigger chunks and more memory.
- MLX keeps freed buffers in its cache; it only calls `mx.clear_cache()` every 4 chunks (`mlx_vae_decode_native.py`). MLX reports its own peak as 12.5 GB while the process footprint grows by 35 GB.
- Isolated VAE decode of a 150 s latent (`results/03`, `results/05`):

| VAE path | Extra memory | Time |
|---|---|---|
| MLX chunk 1024 (auto on 48 GB) | +35.2 GB | 25.9 s |
| MLX chunk 512 | +31.8 GB | 14.5 s |
| MLX chunk 256 | +13.8 GB | 10.9–18.5 s |
| MLX chunk 192 (minimum allowed) | +16.6 GB | 31.8 s |
| **PyTorch (MPS)** | **~0 GB** (fits in already-reserved pool) | **11.6–12.8 s** |

- Output: MLX 192 and 256 are bit-identical (chunk size does not change MLX output). PyTorch vs MLX: 26.1 dB SNR, no click signature at chunk seams, and the user heard no difference.
- **Fix:** after `initialize_service`, set `handler.use_mlx_vae = False` and `handler.mlx_vae = None` on MPS. This also makes VAE decode use the same code path as Linux/Windows.

### 3.2 fp32 weights on MPS (~6 GB extra)
- `init_service_orchestrator.py:101`: CUDA → bf16 (fp16 on pre-Ampere), XPU → bf16, **MPS and CPU → fp32**. The checkpoint itself is stored as bf16 (`config.json: "dtype": "bfloat16"`, safetensors BF16), so on MPS it is upcast at load and doubles in memory: DiT 9.58 GB, text encoder 2.38 GB.
- A comment in `llm_inference.py:570` says "DiT and VAE use float16 on MPS". That comment is stale: measured DiT dtype on MPS is fp32.
- The LM is deliberately kept fp32 on MPS (`llm_inference.py:578`, "for stability"): 7.42 GB.

### 3.3 Converting after load does not free memory on MPS (trap)
- `handler.model.to(torch.bfloat16)` after load leaves ~6 GB of old fp32 storage permanently held by the MPS allocator: `current_allocated_memory` drops only 0.5 GB, no fp32 tensors are visible to Python, and new allocations stack on top. `gc.collect()`, `torch.mps.synchronize()` and `torch.mps.empty_cache()` do not release it (`scripts/08_dtype_conversion_leak.py`, `results/09`).
- **Fix:** set the dtype **before** weights are loaded. Wrap `_load_main_model_from_checkpoint` on the handler instance so `handler.dtype = torch.bfloat16` is set right before it runs. `AutoModel.from_pretrained(..., dtype=self.dtype)` then loads bf16 directly, and the text encoder (loaded later with `self.dtype`) follows. Verified: DiT 4.79 GB bf16, text encoder 1.19 GB bf16 (`results/06`).

---

## 4. bf16 on MPS: quality

- Correctness: no NaN/Inf in latents; all relevant ops run in bf16 on MPS (`results/09`).
- Same LM output, same seed: fp32 vs bf16 latents correlate 0.758 (SNR 3.0 dB). Control: fp32 with only the initial noise rounded to bf16 gives corr 1.000 (34.3 dB). So the difference comes from bf16 compute through the 8 turbo steps, not from noise sensitivity.
- Listening (user): "quality similar, instruments sound different." Treat bf16 as a different take, not a degradation. On NVIDIA, ACE-Step runs bf16 by default anyway.
- Not done: objective quality scoring (SongEval) or a blind multi-seed comparison.

---

## 5. Recommended configuration per platform

| | CUDA (NVIDIA) | ROCm / XPU | MPS (Apple Silicon) | CPU |
|---|---|---|---|---|
| DiT + text encoder dtype | ACE-Step default (bf16) | ACE-Step default | **force bf16 at load (3.2/3.3)** | default fp32 (not tested) |
| VAE | default PyTorch | default | **PyTorch: `use_mlx_vae=False`** | ACE-Step enables MLX VAE on CPU too; not tested |
| `use_mlx_dit` | n/a | n/a | `False` (tested). `True` is the official Mac default; **not measured** | n/a |
| LM backend | `vllm` or `pt` (ACE-Step picks per VRAM tier) | `pt` | `pt` fp32 (tested). `mlx` is the official Mac default; **not measured** | `pt` |
| INT8 quantization | allowed (torchao) | — | **unavailable**: torchao does not support MPS; ACE-Step disables it (`gpu_config.py:876`) | — |
| Output | MP3 via soundfile | same | same | same |

Only the MPS column was verified on hardware. Everything else is documented behavior or untested.

Reference wiring (MPS), as used in `scripts/06_precision_run.py`:

```python
dit = AceStepHandler()
orig = dit._load_main_model_from_checkpoint

def load_bf16(*a, **k):
    dit.dtype = torch.bfloat16
    return orig(*a, **k)

dit._load_main_model_from_checkpoint = load_bf16
dit.initialize_service(project_root=ROOT, config_path="acestep-v15-turbo", device="mps", use_mlx_dit=False)
dit.use_mlx_vae = False
dit.mlx_vae = None
torch.mps.empty_cache()

llm = LLMHandler()
llm.initialize(checkpoint_dir=ROOT / "checkpoints", lm_model_path="acestep-5Hz-lm-1.7B", backend="pt", device="mps")
```

`_load_main_model_from_checkpoint`, `use_mlx_vae` and `mlx_vae` are private internals. Pin the ACE-Step commit and add a startup assertion that the DiT parameters really are bf16 and `use_mlx_vae` is False, so an upstream refactor fails loudly instead of silently returning to 64 GB.

---

## 6. Integration nuances (do not lose these)

1. **ffmpeg is needed for MP3 only through ACE-Step's own saver.** `audio_format="mp3"` shells out to `ffmpeg` (`acestep/audio_utils.py`). Without it, generation succeeds and then saving fails: the first run lost a finished song this way. AAC/Opus also need ffmpeg; WAV/FLAC use soundfile.
2. **MP3 does not need ffmpeg.** The soundfile wheel bundles libsndfile 1.2.2 with LAME/mpg123: `sf.write(path, audio, 48000, format="MP3", subtype="MPEG_LAYER_III")` works (measured on macOS; the 150 s song is 2.9 MB). Generate WAV (or take the tensor) and encode MP3 ourselves. **Not verified on Windows/Linux wheels**; check that `"MP3" in soundfile.available_formats()` on each platform in CI. Bundling ffmpeg would add size and LGPL/GPL obligations depending on the build.
3. **Seeds are not reproducible end to end on MPS.** Same seed, two full runs: completely different songs (−2.7 dB). The DiT alone is bit-stable given fixed LM codes. If the product needs "regenerate the same song", store the LM output (`audio_codes` + metadata; example in `results/lm-output-seed42.json`) and re-run with `thinking=False` and `audio_codes=...`.
4. **Turbo model parameters:** `inference_steps=8` (default). `guidance_scale` is auto-forced to 1.0 for turbo. **`shift=3.0` must be set manually**; it is not auto-corrected (documented, `docs/en/INFERENCE.md`).
5. **Lyrics format:** section tags `[Verse 1]`, `[Pre-Chorus]`, `[Chorus]`, `[Bridge]`, `[Outro]`; max 4096 chars; `[Instrumental]` or `instrumental=True` for no vocals; `vocal_language` ISO 639-1 (`"en"`). Caption max 512 chars. Lyrics used: `scripts/lyrics.txt`.
6. **The LM (`thinking=True`) fills in BPM, key, time signature, duration and a refined caption** when they are not given. `duration` 10–600 s; ≤0 lets the model choose from lyrics length.
7. **Output is 48 kHz stereo.** VAE upsampling is 1920 samples per latent frame, so **25 latent frames per second** (measured: 3750 frames → 7,200,000 samples).
8. **VAE chunking:** PyTorch on MPS is hard-capped at 32 frames with overlap 8 (`vae_decode.py:13`, an MPS Conv1d output-size limit), regardless of the auto value (1536 on ≥48 GB, `memory_utils.py:97`). CUDA uses 512+ with overlap 64. `ACESTEP_VAE_DECODE_CHUNK_SIZE` overrides the PyTorch path; `ACESTEP_MLX_VAE_CHUNK` overrides MLX (minimum 192 because overlap is 64 per side).
9. **Raw decoder output can exceed ±1** (peak 1.23 measured on direct `tiled_decode`). The pipeline's own save path was not checked for normalization; normalize or limit before MP3 encoding.
10. **Memory metrics on Apple Silicon:** `torch.mps.current_allocated_memory()` misses MLX allocations and allocator caching; `driver_allocated_memory()` includes cache and can exceed physical RAM (60 GB on a 48 GB machine). Use the process `phys_footprint` (`proc_pid_rusage`, RUSAGE_INFO_V4, index 9 after the 16-byte UUID) for real numbers. The scripts do this.
11. **Model download:** `acestep-download` fetches the main model (incl. LM 1.7B) into `./checkpoints`, with automatic HuggingFace ↔ ModelScope fallback. It also **syncs model code `.py` files into the checkpoint folder** (`modeling_acestep_v15_turbo.py`, `configuration_acestep_v15.py`). The checkpoint dir therefore carries executable code that `AutoModel` loads via `auto_map`. Used here for the experiment only; the product must download from `egedursun/blackshard-models` (section 0).
12. **Upstream VRAM tiers (CUDA, documented):** ≥20 GB runs with no offload/quantization; 12–16 GB needs INT8 + CPU offload; 6–8 GB only with the 0.6B LM; ≤6 GB without LM. On Apple Silicon offload does not save memory (unified memory) and INT8 is unavailable, so the bf16 + PyTorch-VAE fix is the only lever measured so far.
13. **Existing app pattern to follow:** Python engines live in `native/<name>-engine/` (`prepare.py`, `requirements.txt`, `engine/`), are built by `scripts/build-<name>-engine.sh` with pinned upstream commits, and are driven from Rust through `src-tauri/src/pyengine.rs` (stdin/stdout JSON, ready/job/idle timeouts). Not analyzed in depth; this is a pointer.

---

## 7. Open questions

- **Windows / Linux / NVIDIA / AMD not run.** The CUDA defaults are already bf16 + PyTorch VAE, so the Mac fixes should match upstream behavior there. Unverified.
- **MLX LM and MLX DiT (official Mac default) not measured.** The LM is now the largest memory item (7.4 GB fp32) and the slowest phase. MLX LM is the most promising next step.
- **LM in bf16 on MPS** not tried (ACE-Step keeps it fp32 on purpose).
- **CPU-only path** not tried; ACE-Step also enables the MLX VAE there.
- **soundfile MP3 on Windows/Linux wheels** not verified.
- **No objective quality evaluation.**
- **Peak memory after repeated generations** in one long-lived process (allocator growth over time) not measured.

---

## 8. Reproduce

```bash
git clone https://github.com/ace-step/ACE-Step-1.5 ace && cd ace
git checkout ca1e85fe9430179831e6bc6be790c332190a3866
uv sync
uv run acestep-download
EXP=<repo>/experiments/audio-generation/scripts
uv run python $EXP/02_profile_phases.py "$PWD" ./out 150
ACESTEP_MLX_VAE_CHUNK=256 uv run python $EXP/04_capture_latents.py "$PWD" ./out 150
uv run python $EXP/05_vae_decode_variants.py "$PWD" torch ./out/latents.pt ./out/pytorch-32.mp3
uv run python $EXP/06_precision_run.py "$PWD" full bf16 ./out/codes.json ./out full-bf16
uv run python $EXP/06_precision_run.py "$PWD" dit fp32 ./out/codes.json ./out dit-fp32
uv run python $EXP/06_precision_run.py "$PWD" dit bf16 ./out/codes.json ./out dit-bf16
ROUND_NOISE=1 uv run python $EXP/07_precision_noise_control.py "$PWD" dit fp32 ./out/codes.json ./out dit-fp32-roundnoise
uv run python $EXP/08_dtype_conversion_leak.py "$PWD"
```

The scripts measure memory with macOS `libproc` and MPS APIs, so they are **macOS-only measurement harnesses**, not integration code. Run them one at a time: concurrent runs distort each other's memory and timing.

| Script | Purpose | Result file |
|---|---|---|
| `01_generate_song.py` | first end-to-end song, footprint + swap | `results/01a`, `01b` |
| `02_profile_phases.py` | per-phase peaks (load / LM / DiT / VAE), module dtypes | `results/02` |
| `03_vae_decode_synthetic.py` | VAE-only memory on random latents (MLX chunk N or `torch`) | `results/03` |
| `04_capture_latents.py` | full run that saves DiT latents for VAE comparisons | `results/05` |
| `05_vae_decode_variants.py` | decode saved latents per VAE setting, write MP3 | `results/05` |
| `06_precision_run.py` | fp32/bf16 runs; `full` saves LM output, `dit` reuses it | `results/06` |
| `07_precision_noise_control.py` | fp32 with bf16-rounded noise (control) | `results/09` |
| `08_dtype_conversion_leak.py` | shows memory kept after post-load `.to(bf16)` | `results/09` |

Audio from the runs is not committed (~3 MB per take).
