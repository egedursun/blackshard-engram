# Image generation experiment: Z-Image-Turbo (unsloth bnb-4bit)

Local image generation for BlackShard, so the digital twin can draw. This folder is the hand-off for whoever integrates it: what was chosen, what was measured, how the twin should use it, and the details that must survive integration.

Date: 2026-12-08. Machine: Apple M5 Pro, 48 GB unified memory, macOS 27.2.1. Numbers are labeled **measured** (run on this machine), **documented** (model card, library docs or code), or **estimate**.

---

## 0. Model hosting (mandatory, project default)

The app never downloads model files from the original publisher at runtime. Every file is mirrored, unchanged and with its license text, to the BlackShard Hugging Face repo **`egedursun/blackshard-models`** and downloaded only from there. This protects us if a supplier removes or changes the model.

- Follow the existing pattern in `src-tauri/src/model.rs` and `src-tauri/src/vision/mod.rs`: a pinned-commit URL `https://huggingface.co/egedursun/blackshard-models/resolve/<commit>/<folder>/<file>`, plus the exact byte size and SHA-256 for every file. The download is verified, and can be paused, resumed and cancelled.
- Mirror **every** file the pipeline reads from `unsloth/Z-Image-Turbo-unsloth-bnb-4bit`, under its own folder (e.g. `z-image-turbo-bnb4/`): `model_index.json`, `transformer/`, `text_encoder/`, `vae/`, `tokenizer/`, `scheduler/` (configs and weights). Skip `assets/`, which holds only model-card images. Include the Apache-2.0 license text.
- Do not call `from_pretrained("unsloth/...")` or `hf download` against the original repo at runtime. Assemble the local model folder from the mirror and load it from disk.
- Add a row to `THIRD_PARTY_NOTICES.md` (model, use, original source `Tongyi-MAI/Z-Image-Turbo` via `unsloth/Z-Image-Turbo-unsloth-bnb-4bit`, Apache-2.0) and make the model appear in the Overview's Models card.

The same rule applies to music generation (`experiments/audio-generation/README.md`, section 0).

---

## 1. What this is for (product intent, from the user)

The twin draws. When the user asks for a picture, or when the twin sends something on its own (proactive messages), the result must feel like **the twin made it by hand**: a drawing or painting, not a photograph of reality. Memories are reconstructions, and a drawing says "this is how I see it", where a photo would claim "this happened". It also keeps generated images from passing as real photos of real people.

**How to achieve it: instruct the model. Nothing more.** The twin is an LLM, and it writes the image prompt. Its drawing tool description, and its instructions for proactive drawings, tell it to write the prompt as a hand-made artwork:
- name a medium and surface and describe the visible marks of the hand (strokes, paper or canvas texture);
- choose the medium freely to suit the subject and mood, or use the one the user asks for;
- write the prompt in English;
- describe people's appearance explicitly (see 4.3).

**Do not** add regex filters, keyword strippers, fixed prompt prefixes, negative prompts or a verification pass. If an occasional image comes out photo-like, that is acceptable (user decision).

**The medium is not one style.** Restricting it to "charcoal" or "pencil" would lose most of what the twin can do. The model handled all of these well (section 4.1): charcoal, graphite pencil portraits, pen and ink, oil on canvas, realistic oil painting, watercolor, soft pastel, realistic colored pencil, and hand-drafted technical perspective drawing. Acrylic, gouache, realistic colored painting and other hand media are equally valid; they were not individually tested. Name examples in the instruction, as examples, not as a closed list.

### Decisions already made (user)
1. **If the user explicitly asks for a "photo"**, the twin still draws it, in a realistic medium (realistic oil painting, hyperrealistic pencil, and so on).
2. **How often the twin draws on its own** needs no separate limit. It is governed by the existing proactive-thinking frequency (`src-tauri/src/agent/proactive.rs`).

---

## 2. Visual memory (where drawings live)

The twin's drawings are post-snapshot, agent-made content. They belong to **agent memory**, never to the engram (the engram is a read-only snapshot; see the project's memory-layer rule).

- Keep them in their **own store and search index**, separate from:
  - engram photos (`bs-photos`, read-only);
  - images the user sent in chat (already agent memory, indexed by `src-tauri/src/agent/images.rs`).

  A drawing must never be searchable as if it were a photo. Otherwise the twin could later treat its own drawing as evidence that something happened.
- Store with each drawing:
  - the final prompt, seed, model id and revision, size and steps;
  - why it was made (user request or proactive);
  - the conversation it belongs to, and any memory or person it depicts.

  This lets the twin refer back to it ("I drew your grandmother for you last week") and re-render it exactly, given the same seed and settings.
- Like other agent memory, it is readable through in-app chat, MCP and the API, and can be switched on and off in the tools registry (`src-tauri/src/tools/registry.rs`).

---

## 3. Decision

| | |
|---|---|
| Model | **Z-Image-Turbo** (Tongyi-MAI), 6B-parameter single-stream DiT, distilled for 8 steps |
| Checkpoint | **`unsloth/Z-Image-Turbo-unsloth-bnb-4bit`** (bitsandbytes NF4 with double quantization, compute dtype bf16; "Unsloth Dynamic 2.0" keeps important layers in higher precision) |
| License | Apache-2.0 (model card metadata, checked) |
| Text encoder | Qwen3 (`Qwen3ForCausalLM`), also 4-bit in this checkpoint |
| Runtime | `diffusers` `ZImagePipeline` + `bitsandbytes` |
| Tested stack | torch 2.15.0, diffusers 0.43.0, transformers 5.27.0, bitsandbytes 0.50.2, Python 3.12 |

### Why this checkpoint (multi-platform requirement)
The app must run on Windows, Linux and macOS without depending on NVIDIA. Platform-specific acceleration is fine as long as the other platforms keep working.

| Candidate | Size (measured on HF) | Runs on | Verdict |
|---|---|---|---|
| `mflux-community/z-image-turbo-mflux-q4` | 5.9 GB | **macOS only** (MLX) | Rejected: Windows/Linux would need a second checkpoint and code path, and images would differ per platform |
| **`unsloth/Z-Image-Turbo-unsloth-bnb-4bit`** | 6.8 GB (6.3 GB without `assets/`) | PyTorch everywhere | **Chosen** |
| `Tongyi-MAI/Z-Image-Turbo` (original) | 32.9 GB on HF (fp32) | PyTorch | Too large |

bitsandbytes 0.50.2 officially lists 4-bit (QLoRA column) on Linux and Windows for NVIDIA CUDA, AMD ROCm, Intel XPU and CPU, and on **macOS 14+ for Apple Silicon (`mps`) and CPU** (documented, bitsandbytes README). Some CPU/MPS features are marked "may lack performance optimizations". Wheels exist for macOS arm64, manylinux x86_64/aarch64, and Windows amd64/arm64. **Only macOS/MPS was run.**

Both checkpoints derive from the same base model but use different 4-bit methods, so the same prompt and seed give different images on each.

---

## 4. Findings

### 4.1 Measurements (Apple M5 Pro, MPS, 1280×720, 8 steps)

| | |
|---|---|
| Disk | model 6.3 GB + venv 0.9 GB (measured) |
| Weights in memory | transformer 3.19 GB, text encoder 3.27 GB (both `Linear4bit` + bf16), VAE 0.17 GB bf16 (measured) |
| Process memory after load | 8.0 GB (measured, `phys_footprint`) |
| **Peak process memory while generating** | **15.2 GB** (measured, stable across 14 images) |
| **Time per image** | **31–33 s** in a quiet run; 42–50 s when the machine was busy (measured) |
| Load time | 3.1 s with a warm OS file cache (measured; a cold start will be slower) |

Unknown: whether bitsandbytes' 4-bit matmuls run on the Apple GPU or partly fall back to CPU. The speed suggests room for improvement. Speed on NVIDIA/AMD/Intel was not measured.

### 4.2 Medium coverage and "hand-made" look (results/samples, my visual judgment)

| Test | Medium | Result |
|---|---|---|
| first-1 | charcoal portrait | Very convincing: paper grain, smudges, unfinished edges |
| first-2 | oil on canvas portrait | Painterly, but some strokes look like repeated synthetic patches; the most "AI-looking" of the set |
| first-3 | graphite pencil portrait | Convincing; the face is slightly photo-smooth |
| first-4 | realistic pen/pencil street | Good composition; linework too clean, the cat is simplistic |
| cov-01 | watercolor landscape | Convincing (blooms, paper texture) |
| cov-02 | technical perspective drawing | Hand-drafted look with construction lines and color wash; no handwritten annotations appeared |
| cov-03 | realistic colored pencil | Convincing pencil texture |
| cov-04 | realistic oil painting | Clearly painted, realistic |
| cov-05 | pen and ink market | Convincing hatching |
| cov-06 | soft pastel beach | Convincing chalky strokes on toned paper |

Exact prompts and seeds: `results/02_coverage_cases.json`. Thumbnails: `results/samples/`. Full-size originals were not committed.

### 4.3 Things the twin's instructions must cover (observed)

1. **Without a medium, the model draws a photograph.** A user-style request ("a photo of my grandmother cooking stuffed grape leaves in her small kitchen, warm morning light, 35mm, bokeh") came out as a photograph (`cov-07`). The same subject written as a realistic oil painting came out as a painting (`cov-08`). Asking the twin to write the prompt as an artwork is enough; no filtering is needed.
2. **Negative phrasing does nothing measurable.** Adding "not a photograph" changed nothing visible (`cov-09` vs `cov-08`, one sample). Negative prompts are **ignored** at the recommended `guidance_scale=0.0`: `ZImagePipeline` applies classifier-free guidance only when `guidance_scale > 0` (diffusers code, `do_classifier_free_guidance`). Turning guidance on would double the compute per step (estimate), and the turbo model is distilled for 0.
3. **Write prompts in English.** A Turkish prompt ("Kara kalem çizim, dokulu kâğıt: anneannem küçük mutfağında yaprak sarması sarıyor…") lost its content. It produced a *photograph of a hand drawing a cartoon girl* on a table (`cov-10`): only "drawing" came through, and the grandmother and the stuffed grape leaves were lost. One sample.
4. **Describe people's appearance and cultural details explicitly.** When people were not described, the model defaulted to East Asian faces and settings (`cov-03`, `cov-04`, `cov-05`). It also turned "tea glasses" into tumblers and added wine bottles (`cov-04`). The twin knows the people (People section, identity card) and should state age, skin tone, hair, clothing and setting, and name culture-specific objects precisely (e.g. "small tulip-shaped Turkish tea glasses").
5. **"Photo of an artwork" failure mode.** Some outputs show the paper's edge or a table, i.e. a photograph *of* a drawing (`cov-10`, faintly `cov-01`, `cov-05`). If it matters, the twin can say the artwork fills the whole frame. Untested.

### 4.4 Pipeline parameters (documented: official model card and diffusers code)
- `num_inference_steps=9`. The official card says "This actually results in 8 DiT forwards"; this is the "8 steps" setting.
- `guidance_scale=0.0`. The unsloth card's example uses `1.0` plus a negative prompt, which turns CFG on; don't copy it.
- Width and height must be multiples of 16; 1280×720 works.
- The text encoder reads at most **512 tokens** (`max_sequence_length=512`); longer prompts are truncated.
- Load with `dtype=torch.bfloat16`. `torch_dtype=` still works but is deprecated in diffusers 0.43.
- Pass a seeded `torch.Generator` and store the seed (section 2). On MPS, the seed reproducibility of this pipeline was not verified.

---

## 5. Integration notes

- **Separate Python environment / engine.** ACE-Step pins its own torch per platform (`torch==2.7.1+cu128` on Windows, `2.10.0+cu128` on Linux x86_64), while this test used torch 2.15.0 with diffusers 0.43.0. Run image generation as its own engine instead of sharing ACE-Step's environment. Existing pattern: `native/<name>-engine/` (`prepare.py`, `requirements.txt`, `engine/`), built by `scripts/build-<name>-engine.sh` with pinned versions, driven from Rust via `src-tauri/src/pyengine.rs` (stdin/stdout JSON, idle unload). Not analyzed in depth; this is a pointer.
- **Memory.** ~15 GB peak on Apple Silicon. Unload when idle, like the existing engines. Do not keep it resident next to the music engine (~23 GB peak) on smaller machines; this needs a decision on scheduling and unloading.
- **Output.** PIL image; PNG at 1280×720 is 1.2–1.8 MB (measured, 14 images). Storage format and size are open.
- **Where it plugs in:** the twin's tools (`src-tauri/src/agent/artifact_tools.rs`, `src-tauri/src/tools/registry.rs`), proactive messages (`src-tauri/src/agent/proactive.rs`), the visual memory in section 2, and the usual project touchpoints for a new capability (Guide/FAQ, tool card, MCP profile, Overview).

---

## 6. Open questions

- Windows, Linux, NVIDIA, AMD and Intel were not run. CPU-only speed is likely very slow (estimate).
- Whether bitsandbytes 4-bit runs fully on the Apple GPU, and whether a faster Mac path is worth it. MLX/mflux would mean a second checkpoint.
- Seed reproducibility on MPS.
- Turkish and other non-English prompt understanding beyond one sample.
- How consistently the same person can be drawn across images. Only text descriptions are available; no reference-image conditioning was tested.

---

## 7. Reproduce

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python torch diffusers transformers accelerate bitsandbytes huggingface_hub safetensors pillow
.venv/bin/hf download unsloth/Z-Image-Turbo-unsloth-bnb-4bit --local-dir ./model --exclude "assets/*"
.venv/bin/python scripts/01_first_images.py ./model ./out-first
.venv/bin/python scripts/02_coverage_test.py ./model ./out-coverage
```

The download line is for experiments only; the product downloads from `egedursun/blackshard-models` (section 0). The scripts measure memory with macOS `libproc`, so the memory numbers are macOS-only. They pick `cuda`, `mps` or `cpu` automatically and generate the exact prompts listed in them.

| Script | Purpose | Result |
|---|---|---|
| `01_first_images.py` | 4 images (charcoal, oil on canvas, pencil portrait, realistic drawing), module dtypes, memory, time | `results/01_first_images.txt`, `samples/first-*` |
| `02_coverage_test.py` | 6 media, the photo request with and without a medium, "not a photograph", Turkish prompt | `results/02_coverage_cases.json`, `samples/cov-*` |
