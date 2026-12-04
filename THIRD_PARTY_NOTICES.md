# Third-party notices

BlackShard is licensed under the [Apache License 2.0](LICENSE). It is built on open-source libraries and, at the user's request, downloads and runs open models and tools on the user's own computer. This file lists those components, where they come from and the terms they are distributed under. Each component remains under its own license; nothing here changes those terms.

## Models downloaded on first use

These files are not part of the BlackShard source code or installers. The app downloads them from the listed sources when the user turns the related feature on, verifies their SHA-256 checksums and stores them on the user's computer.

| Model | Used for | Source | License |
|---|---|---|---|
| Whisper large-v3-turbo (ggml, q5_0) | Speech recognition | [ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) | MIT |
| Silero VAD | Finding speech in recordings | [onnx-community/silero-vad](https://huggingface.co/onnx-community/silero-vad) | MIT |
| 3D-Speaker CAM++ (ONNX) | Telling speakers apart in experiences | [csukuangfj/speaker-embedding-models](https://huggingface.co/csukuangfj/speaker-embedding-models), from [3D-Speaker](https://github.com/modelscope/3D-Speaker) | Apache-2.0 |
| Audio8-TTS-Realistic-Air | Voice clone | [Edge0/Audio8-TTS-Realistic-Air](https://huggingface.co/Edge0/Audio8-TTS-Realistic-Air) | Apache-2.0 |
| LAM-20K and LAM assets | Face clone (3D head from one photo) | [3DAIGC/LAM-20K](https://huggingface.co/3DAIGC/LAM-20K), [3DAIGC/LAM-assets](https://huggingface.co/3DAIGC/LAM-assets) | **CC BY-NC 4.0** (model weights) |
| LAM Audio2Expression | Face clone (lip and facial motion from audio) | [3DAIGC/LAM_audio2exp](https://huggingface.co/3DAIGC/LAM_audio2exp) | Apache-2.0 |
| Qwen3-VL-2B-Instruct (GGUF) | Describing photos | [Qwen/Qwen3-VL-2B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF) | Apache-2.0 |
| SigLIP 2 base patch16-256 (ONNX) | Searching photos by meaning | [onnx-community/siglip2-base-patch16-256-ONNX](https://huggingface.co/onnx-community/siglip2-base-patch16-256-ONNX), from [google/siglip2-base-patch16-256](https://huggingface.co/google/siglip2-base-patch16-256) | Apache-2.0 |

> **Non-commercial notice.** The LAM model weights are published by their authors under the Creative Commons Attribution-NonCommercial 4.0 International license ([text](https://creativecommons.org/licenses/by-nc/4.0/legalcode)). The face clone feature may therefore only be used for non-commercial purposes. Everything else in BlackShard is free for any use under the terms above.

## Tools and runtimes downloaded on first use

| Component | Used for | Source | License |
|---|---|---|---|
| OpenSearch 3.10.1, k-NN and Security plugins | Local memory index | [opensearch.org](https://opensearch.org) | Apache-2.0 |
| Eclipse Temurin JRE 25 | Runtime for OpenSearch | [adoptium.net](https://adoptium.net) | GPL-2.0 with Classpath Exception |
| OpenSearch MCP server and its Python dependencies | Lets the digital clone search its memory | [opensearch-project/opensearch-mcp-server-py](https://github.com/opensearch-project/opensearch-mcp-server-py), pinned in `src-tauri/resources/search/mcp-requirements.txt` | Apache-2.0 (each dependency under its own license) |
| llama.cpp (release b12971) | Running the photo description model | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | MIT |
| Bifrost gateway v2.6.0 | Connecting to API-key and local model providers | [maximhq/bifrost](https://github.com/maximhq/bifrost) | Apache-2.0 |
| Python 3.10 and the face engine's Python packages (PyTorch and others) | Running the face engine | Installed by uv from PyPI and download.pytorch.org, pinned in `src-tauri/resources/face-engine/requirements.txt` | Each package under its own license (PyTorch: BSD-3-Clause) |

## Bundled with the app

| Component | Source | License |
|---|---|---|
| `audio8-worker`, built from Audio8_TTS and llama.cpp at pinned commits by `scripts/build-audio8-runtime.sh` | [Edge0-AI/Audio8_TTS](https://github.com/Edge0-AI/Audio8_TTS), [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | Apache-2.0 and MIT |
| `uv` | [astral-sh/uv](https://github.com/astral-sh/uv) | Apache-2.0 or MIT |
| Face engine sources from LAM and LAM Audio2Expression (`src-tauri/resources/face-engine`) | [aigc3d/LAM](https://github.com/aigc3d/LAM), [aigc3d/LAM_Audio2Expression](https://github.com/aigc3d/LAM_Audio2Expression) | Apache-2.0 (code); license files are kept next to the sources |
| PyTorch3D compatibility code (`src-tauri/resources/face-engine/compat/pytorch3d`) | [facebookresearch/pytorch3d](https://github.com/facebookresearch/pytorch3d) | BSD-3-Clause |

## Libraries

**Rust crates.** The backend depends on about 870 crates (see `src-tauri/Cargo.lock`). Almost all are licensed under MIT, Apache-2.0 or both. The remaining licenses are BSD-2-Clause, BSD-3-Clause, ISC, Zlib, Unicode-3.0, CC0-1.0, CDLA-Permissive-2.0 (`webpki-roots`, `webpki-root-certs`), bzip2-1.0.6 (`libbz2-rs-sys`) and MPL-2.0 (`symphonia` and its codec crates, `cssparser`, `selectors`, `dtoa-short`, `option-ext`). The MPL-2.0 crates are used unmodified; their source code is available from [crates.io](https://crates.io).

**JavaScript packages.** The interface is built with [React](https://react.dev), [three.js](https://threejs.org), [Radix UI](https://www.radix-ui.com), [Tailwind CSS](https://tailwindcss.com), [react-markdown](https://github.com/remarkjs/react-markdown), [remark-gfm](https://github.com/remarkjs/remark-gfm), [lucide](https://lucide.dev), [clsx](https://github.com/lukeed/clsx), [tailwind-merge](https://github.com/dcastil/tailwind-merge), [class-variance-authority](https://cva.style), the [Tauri](https://tauri.app) JavaScript API and [gaussian-splat-renderer-for-lam](https://www.npmjs.com/package/gaussian-splat-renderer-for-lam). All production npm dependencies are licensed under MIT, ISC, 0BSD or Apache-2.0 (see `package-lock.json`).

**Application framework.** [Tauri](https://tauri.app) is licensed under Apache-2.0 or MIT.

## Example data

The test persona in `examples/personas` is fictional. The photos visible in the README screenshots are public domain (CC0) images from Wikimedia Commons; sources and authors are listed in [`docs/screenshots/CREDITS.md`](docs/screenshots/CREDITS.md).
