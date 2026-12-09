# Third-party notices

BlackShard is licensed under the [Apache License 2.0](LICENSE). It is built on open-source libraries and, at the user's request, downloads and runs open models and tools on the user's own computer. This file lists those components, where they come from and the terms they are distributed under. Each component remains under its own license; nothing here changes those terms.

## Models downloaded on first use

These files are not part of the BlackShard source code or installers. When the user turns the related feature on, the app downloads them, verifies their SHA-256 checksums and stores them on the user's computer. Unchanged copies of the files, each with its license text, are kept in [egedursun/blackshard-models](https://huggingface.co/egedursun/blackshard-models), and the app downloads from there so it keeps working if an original source goes offline. The LAM assets (`LAM_human_model.tar`, `thirdparty_models.tar`) are the exception: they are still downloaded from [3DAIGC/LAM-assets](https://huggingface.co/3DAIGC/LAM-assets). The Source column below names where each file originally comes from.

| Model | Used for | Source | License |
|---|---|---|---|
| Whisper large-v3-turbo (ggml, q5_0) | Speech recognition | [ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) | MIT |
| Silero VAD | Finding speech in recordings | [onnx-community/silero-vad](https://huggingface.co/onnx-community/silero-vad) | MIT |
| 3D-Speaker CAM++ (ONNX) | Telling speakers apart in experiences | [csukuangfj/speaker-embedding-models](https://huggingface.co/csukuangfj/speaker-embedding-models), from [3D-Speaker](https://github.com/modelscope/3D-Speaker) | Apache-2.0 |
| Audio8-TTS-Realistic-Air | Voice clone | [Edge0/Audio8-TTS-Realistic-Air](https://huggingface.co/Edge0/Audio8-TTS-Realistic-Air) | Apache-2.0 |
| LAM-20K and LAM assets | Face clone (3D head from one photo) | [3DAIGC/LAM-20K](https://huggingface.co/3DAIGC/LAM-20K), [3DAIGC/LAM-assets](https://huggingface.co/3DAIGC/LAM-assets) | **CC BY-NC 4.0** (model weights) |
| LAM Audio2Expression | Face clone (lip and facial motion from audio) | [3DAIGC/LAM_audio2exp](https://huggingface.co/3DAIGC/LAM_audio2exp) | Apache-2.0 |
| SAM 3D Body (DINOv3 ViT-H+ variant) | Body clone (3D body from photos) | [facebook/sam-3d-body-dinov3](https://huggingface.co/facebook/sam-3d-body-dinov3) | SAM License (weights); the license text is downloaded with them |
| Momentum Human Rig (MHR) | Body clone (body model and skeleton) | [facebook/sam-3d-body-dinov3](https://huggingface.co/facebook/sam-3d-body-dinov3), from [facebookresearch/MHR](https://github.com/facebookresearch/MHR) | Apache-2.0 |
| LaMa (ONNX) | Body clone (completing the texture no photo shows) | [Carve/LaMa-ONNX](https://huggingface.co/Carve/LaMa-ONNX), from [advimman/lama](https://github.com/advimman/lama) | Apache-2.0 |
| Qwen3-VL-2B-Instruct (GGUF) | Describing photos | [Qwen/Qwen3-VL-2B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF) | Apache-2.0 |
| SigLIP 2 base patch16-256 (ONNX) | Searching photos by meaning | [onnx-community/siglip2-base-patch16-256-ONNX](https://huggingface.co/onnx-community/siglip2-base-patch16-256-ONNX), from [google/siglip2-base-patch16-256](https://huggingface.co/google/siglip2-base-patch16-256) | Apache-2.0 |
| Z-Image-Turbo (4-bit bitsandbytes quantization) | Image generation: the drawings the digital clone makes | [unsloth/Z-Image-Turbo-unsloth-bnb-4bit](https://huggingface.co/unsloth/Z-Image-Turbo-unsloth-bnb-4bit), from [Tongyi-MAI/Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) | Apache-2.0 |
| ACE-Step 1.5 (turbo DiT, 5 Hz LM 1.7B, VAE) with Qwen3-Embedding-0.6B | Music generation: the songs the digital clone composes and sings | [ACE-Step/Ace-Step1.5](https://huggingface.co/ACE-Step/Ace-Step1.5), with [Qwen/Qwen3-Embedding-0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) | MIT (ACE-Step), Apache-2.0 (Qwen3-Embedding); the ACE-Step license text is downloaded with the model |
| YoloMT-450M, with the configuration and tokenizer of LFM2.5-VL-450M it is built on | Video and sound perception: captions of what a video shows | [Nessim/YoloMT](https://huggingface.co/Nessim/YoloMT) at `1fcce7a9`, [LiquidAI/LFM2.5-VL-450M](https://huggingface.co/LiquidAI/LFM2.5-VL-450M) at `fc6221ca` | **LFM Open License v1.0**; the license text is downloaded with the model |
| MiDashengLM-0.6B (fp32), with the model code it loads | Video and sound perception: captions of what a recording sounds like | [mispeech/midashenglm-0.6b-fp32](https://huggingface.co/mispeech/midashenglm-0.6b-fp32) at `3969e451` | Apache-2.0 |
| Lighthouse CG-DETR checkpoint trained on QVHighlights (`clip_cg_detr_qvhighlight.ckpt`) | Video and sound perception: finding moments in a video | "Lighthouse pre-trained weights" by Taichi Nishimura, [doi:10.5281/zenodo.13960580](https://doi.org/10.5281/zenodo.13960580) | CC BY 4.0; the QVHighlights annotations it was trained on are CC BY-NC-SA 4.0 (see the notice below) |
| Lighthouse QD-DETR checkpoint trained on CASTELLA (`clap_qd_detr_finetuned.ckpt`) | Video and sound perception: finding moments in a recording | "Weights of AMR models trained on CASTELLA and Clotho-Moment" by Hokuto Munakata, [doi:10.5281/zenodo.17422909](https://doi.org/10.5281/zenodo.17422909) | CC BY 4.0 |
| OpenAI CLIP ViT-B/32 | Video and sound perception: the image and text features for video moment search | [openai/CLIP](https://github.com/openai/CLIP) | MIT |
| Microsoft CLAP 2023 weights | Video and sound perception: the sound and text features for audio moment search | [microsoft/msclap](https://huggingface.co/microsoft/msclap) at `c47d4411` | MS-PL; the license text is downloaded with the weights |
| GPT-2 | Video and sound perception: the text encoder CLAP 2023 uses | [openai-community/gpt2](https://huggingface.co/openai-community/gpt2) at `607a30d7` | Modified MIT; the license text is downloaded with the model |

> **Non-commercial notice.** The LAM model weights are published by their authors under the Creative Commons Attribution-NonCommercial 4.0 International license ([text](https://creativecommons.org/licenses/by-nc/4.0/legalcode)). The face clone feature may therefore only be used for non-commercial purposes. Everything else in BlackShard is free for any use under the terms above.

> **LFM Open License.** YoloMT and the LFM2.5-VL-450M files it needs are distributed under the LFM Open License v1.0 ([text](https://huggingface.co/LiquidAI/LFM2.5-VL-450M/blob/main/LICENSE)), which allows commercial use only below an annual revenue of 10 million US dollars. An organization at or above that threshold needs its own license from Liquid AI to use video and sound perception.

> **QVHighlights.** The Lighthouse video checkpoint is published by its author under CC BY 4.0. It was trained on the QVHighlights annotations, which are released under CC BY-NC-SA 4.0.

## Tools and runtimes downloaded on first use

| Component | Used for | Source | License |
|---|---|---|---|
| OpenSearch 3.10.1, k-NN and Security plugins | Local memory index | [opensearch.org](https://opensearch.org) | Apache-2.0 |
| Eclipse Temurin JRE 25 | Runtime for OpenSearch | [adoptium.net](https://adoptium.net) | GPL-2.0 with Classpath Exception |
| OpenSearch MCP server and its Python dependencies | Lets the digital clone search its memory | [opensearch-project/opensearch-mcp-server-py](https://github.com/opensearch-project/opensearch-mcp-server-py), pinned in `src-tauri/resources/search/mcp-requirements.txt` | Apache-2.0 (each dependency under its own license) |
| llama.cpp (release b12971) | Running the photo description model | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | MIT |
| Bifrost gateway v2.6.0 | Connecting to API-key and local model providers | [maximhq/bifrost](https://github.com/maximhq/bifrost) | Apache-2.0 |
| Python 3.10 and the face engine's Python packages (PyTorch and others) | Running the face engine | Installed by uv from PyPI and download.pytorch.org, pinned in `src-tauri/resources/face-engine/requirements.txt` | Each package under its own license (PyTorch: BSD-3-Clause) |
| Python 3.12 and the image engine's Python packages (PyTorch, diffusers, transformers, bitsandbytes and others) | Running the image engine | Installed by uv from PyPI and download.pytorch.org, pinned in `src-tauri/resources/image-engine/requirements.txt`, or `requirements-cuda.txt` on computers with an NVIDIA graphics card | Each package under its own license (PyTorch: BSD-3-Clause; diffusers and transformers: Apache-2.0; bitsandbytes: MIT; the NVIDIA CUDA libraries installed with the CUDA build: NVIDIA's own license terms) |
| Python 3.12 and the music engine's Python packages (PyTorch, torchaudio, transformers, diffusers, soundfile and others) | Running the music engine | Installed by uv from PyPI and download.pytorch.org, pinned in `src-tauri/resources/music-engine/requirements.txt` | Each package's own license (mostly BSD, MIT and Apache-2.0; libsndfile with its MP3 encoder is LGPL-2.1) |
| Python 3.12 and the perception engine's Python packages (PyTorch, torchaudio, torchvision, transformers, PyAV, librosa, peft and others) | Running the perception engine | Installed by uv from PyPI and download.pytorch.org, pinned in `src-tauri/resources/perception-engine/requirements.txt`, or `requirements-cuda.txt` with an NVIDIA card | Each package under its own license (mostly BSD, MIT and Apache-2.0; PyAV bundles FFmpeg under the LGPL) |

## Bundled with the app

| Component | Source | License |
|---|---|---|
| `audio8-worker`, built from Audio8_TTS and llama.cpp at pinned commits by `scripts/build-audio8-runtime.sh` | [Edge0-AI/Audio8_TTS](https://github.com/Edge0-AI/Audio8_TTS), [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | Apache-2.0 and MIT |
| `uv` | [astral-sh/uv](https://github.com/astral-sh/uv) | Apache-2.0 or MIT |
| `ffmpeg` and `ffprobe`, built from the FFmpeg 9.1 release by `scripts/build-ffmpeg.sh`, with no GPL or non-free components; the script lists the exact configuration | [FFmpeg](https://ffmpeg.org), source: [ffmpeg-9.1.tar.xz](https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz) | LGPL-2.1-or-later |
| Face engine sources from LAM and LAM Audio2Expression (`src-tauri/resources/face-engine`) | [aigc3d/LAM](https://github.com/aigc3d/LAM), [aigc3d/LAM_Audio2Expression](https://github.com/aigc3d/LAM_Audio2Expression) | Apache-2.0 (code); license files are kept next to the sources |
| PyTorch3D compatibility code (`src-tauri/resources/face-engine/compat/pytorch3d`) | [facebookresearch/pytorch3d](https://github.com/facebookresearch/pytorch3d) | BSD-3-Clause |
| Body engine sources from SAM 3D Body (`src-tauri/resources/body-engine/sam3d`), prepared at a pinned commit by `scripts/build-body-engine.sh` | [facebookresearch/sam-3d-body](https://github.com/facebookresearch/sam-3d-body) | SAM License; the license file is kept next to the sources |
| DINOv3 backbone code (`src-tauri/resources/body-engine/dinov3`), at a pinned commit | [facebookresearch/dinov3](https://github.com/facebookresearch/dinov3) | DINOv3 License; the license file is kept next to the sources |
| Music engine sources from ACE-Step 1.5 (`src-tauri/resources/music-engine/ace-step`), at a pinned commit by `scripts/build-music-engine.sh` | [ace-step/ACE-Step-1.5](https://github.com/ace-step/ACE-Step-1.5) | MIT; the license file is kept next to the sources |
| Perception engine sources (`src-tauri/resources/perception-engine/vendor`), at pinned commits by `scripts/build-perception-engine.sh`: the YoloMT model code, Lighthouse, OpenAI CLIP and Microsoft CLAP | [NessimBenA/YoloMT](https://github.com/NessimBenA/YoloMT), [line/lighthouse](https://github.com/line/lighthouse), [openai/CLIP](https://github.com/openai/CLIP), [microsoft/CLAP](https://github.com/microsoft/CLAP) | Apache-2.0 (YoloMT, Lighthouse) and MIT (CLIP, CLAP); the license files are kept in `vendor/licenses` |

## Libraries

**Rust crates.** The backend depends on about 870 crates (see `src-tauri/Cargo.lock`). Almost all are licensed under MIT, Apache-2.0 or both. The remaining licenses are BSD-2-Clause, BSD-3-Clause, ISC, Zlib, Unicode-3.0, CC0-1.0, CDLA-Permissive-2.0 (`webpki-roots`, `webpki-root-certs`), bzip2-1.0.6 (`libbz2-rs-sys`) and MPL-2.0 (`symphonia` and its codec crates, `cssparser`, `selectors`, `dtoa-short`, `option-ext`). The MPL-2.0 crates are used unmodified; their source code is available from [crates.io](https://crates.io).

**JavaScript packages.** The interface is built with [React](https://react.dev), [three.js](https://threejs.org), [Radix UI](https://www.radix-ui.com), [Tailwind CSS](https://tailwindcss.com), [react-markdown](https://github.com/remarkjs/react-markdown), [remark-gfm](https://github.com/remarkjs/remark-gfm), [lucide](https://lucide.dev), [clsx](https://github.com/lukeed/clsx), [tailwind-merge](https://github.com/dcastil/tailwind-merge), [class-variance-authority](https://cva.style), the [Tauri](https://tauri.app) JavaScript API and [gaussian-splat-renderer-for-lam](https://www.npmjs.com/package/gaussian-splat-renderer-for-lam). All production npm dependencies are licensed under MIT, ISC, 0BSD or Apache-2.0 (see `package-lock.json`).

**vCard.** Contacts files are read with [calcard](https://github.com/stalwartlabs/calcard) by Stalwart Labs, licensed under Apache-2.0 or MIT.

**Application framework.** [Tauri](https://tauri.app) is licensed under Apache-2.0 or MIT.

## Example data

The test persona in `examples/personas` is fictional. The photos visible in the README screenshots are public domain (CC0) images from Wikimedia Commons; sources and authors are listed in [`docs/screenshots/CREDITS.md`](docs/screenshots/CREDITS.md).
