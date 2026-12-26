# Third-party notices

BlackShard is licensed under the [Apache License 2.0](LICENSE). It is built on open-source libraries and, at the user's request, downloads and runs open models and tools on the user's own computer. This file lists those components, where they come from and the terms they are distributed under. Each component remains under its own license; nothing here changes those terms.

## Models downloaded on first use

These files are not part of the BlackShard source code or installers. When the user turns the related feature on, the app downloads them, verifies their SHA-256 checksums and stores them on the user's computer. Unchanged copies of the files, each with its license text, are kept in [egedursun/blackshard-models](https://huggingface.co/egedursun/blackshard-models), and the app downloads from there so it keeps working if an original source goes offline. The LAM assets (`LAM_human_model.tar`, `thirdparty_models.tar`) are the exception: they are still downloaded from [3DAIGC/LAM-assets](https://huggingface.co/3DAIGC/LAM-assets). They contain the FLAME 2023 head model, whose [license](https://flame.is.tue.mpg.de/modellicense.html) does not allow it to be copied, shared or distributed, so the mirror cannot hold a copy. The Source column below names where each file originally comes from.

| Model | Used for | Source | License |
|---|---|---|---|
| Whisper large-v3-turbo (ggml, q5_0) | Speech recognition | [ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) | MIT |
| Silero VAD | Finding speech in recordings | [onnx-community/silero-vad](https://huggingface.co/onnx-community/silero-vad) | MIT |
| 3D-Speaker CAM++ (ONNX) | Telling speakers apart in experiences | [csukuangfj/speaker-embedding-models](https://huggingface.co/csukuangfj/speaker-embedding-models), from [3D-Speaker](https://github.com/modelscope/3D-Speaker) | Apache-2.0 |
| multilingual-e5-small (int8 ONNX) | Field tagging: which Engrave fields a piece of text is about | [intfloat/multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) | MIT |
| VoxCPM2 | Voice clone | [openbmb/VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) | Apache-2.0; the license text is downloaded with the model |
| LAM-20K and LAM assets | Face clone (3D head from one photo) | [3DAIGC/LAM-20K](https://huggingface.co/3DAIGC/LAM-20K), [3DAIGC/LAM-assets](https://huggingface.co/3DAIGC/LAM-assets) | **CC BY-NC 4.0** (model weights) |
| LAM Audio2Expression assets | Face clone (the head template used when packaging the clone) | [3DAIGC/LAM_audio2exp](https://huggingface.co/3DAIGC/LAM_audio2exp) | Apache-2.0 |
| ampixa-talkinghead (derived from Ditto by Ant Group) | Talking face (animates the profile photo while a reply is read aloud) | [ampixa/talkinghead](https://huggingface.co/ampixa/talkinghead) | Apache-2.0; the LivePortrait-derived networks are MIT; MediaPipe Face Landmarker: Apache-2.0. The license and notice files are downloaded with the model |
| multilingual-basic-emotions-base (fine-tuned from mmBERT) | Talking face (picks the facial emotion of each sentence) | [Horizon-Labs/multilingual-basic-emotions-base](https://huggingface.co/Horizon-Labs/multilingual-basic-emotions-base) | Apache-2.0; the license text is downloaded with the model |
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
| Python 3.11 and the talking-face engine's Python packages (ONNX Runtime, MediaPipe, OpenCV, librosa, tokenizers, Core ML Tools on Apple silicon) | Running the talking-face engine | Installed by uv from PyPI, pinned in `src-tauri/resources/talk-engine/requirements.txt`, or `requirements-cuda.txt` on computers with an NVIDIA graphics card | Each package under its own license (mostly Apache-2.0, BSD and MIT; librosa: ISC) |
| Python 3.12 and the voice engine's Python packages (PyTorch, transformers, librosa and others) | Running the voice engine | Installed by uv from PyPI and download.pytorch.org, pinned in `src-tauri/resources/voice-engine/requirements.txt`, or `requirements-cuda.txt` on computers with an NVIDIA graphics card | Each package under its own license (mostly BSD, MIT and Apache-2.0; PyTorch: BSD-3-Clause; librosa: ISC) |
| Python 3.12 and the perception engine's Python packages (PyTorch, torchaudio, torchvision, transformers, PyAV, librosa, peft and others) | Running the perception engine | Installed by uv from PyPI and download.pytorch.org, pinned in `src-tauri/resources/perception-engine/requirements.txt`, or `requirements-cuda.txt` with an NVIDIA card | Each package under its own license (mostly BSD, MIT and Apache-2.0; PyAV bundles FFmpeg under the LGPL) |

## DNA data and tools downloaded on first use

When the user downloads the DNA data on the DNA page, the app downloads these files from [egedursun/blackshard-models](https://huggingface.co/egedursun/blackshard-models) at a pinned commit and checks each one's SHA-256 checksum. The mirror keeps unchanged copies, or tables derived from them, with each source's license or terms next to them. The app's own DNA engine (`native/dna-engine`, Apache-2.0) runs them on the user's computer; no DNA leaves it.

| Component | Used for | Source | License |
|---|---|---|---|
| Beagle 5.5 (`beagle.27Feb25.75f.jar`) and its bref3 tool | Filling in the genotypes a chip file lacks; phasing whole genomes | [faculty.washington.edu/browning/beagle](https://faculty.washington.edu/browning/beagle/beagle.html) | GPL-3.0; run as a separate program |
| FLARE 0.6.1 | Regional ancestry from phased haplotypes | [browning-lab/flare](https://github.com/browning-lab/flare) | Apache-2.0 |
| PharmCAT 3.4.0 | Reading the allele pairs of medicine genes and the CPIC, DPWG and FDA advice for them | [PharmGKB/PharmCAT](https://github.com/PharmGKB/PharmCAT) | MPL-2.0 |
| Haplogrep 3.3.2 with PhyloTree 17.3 (rCRS) | Maternal lineage | [genepi/haplogrep3](https://github.com/genepi/haplogrep3) | MIT |
| 1000 Genomes phase 3 v5a reference panel (b37, bref3) and genetic maps | Imputation and phasing; the reference distributions of the polygenic scores | [bochet.gcc.biostat.washington.edu/beagle](https://bochet.gcc.biostat.washington.edu/beagle/1000_Genomes_phase3_v5a/), from the [1000 Genomes Project](https://www.internationalgenome.org) | 1000 Genomes data reuse policy (open, no restrictions) |
| Allen Ancient DNA Resource v66.p1, Human Origins set | Regional ancestry reference panel; archaic genomes for the Neanderthal share | [Harvard Dataverse doi:10.7910/DVN/FFIDCW](https://doi.org/10.7910/DVN/FFIDCW) | CC0 |
| ClinVar (2026-12-08, GRCh37) | Pathogenic variants and carrier status | [NCBI ClinVar](https://www.ncbi.nlm.nih.gov/clinvar/) | Public domain (NCBI) |
| PGS Catalog scores (164 traits) | Polygenic scores | [PGS Catalog](https://www.pgscatalog.org); each score's own publication | EMBL-EBI terms of use; scores restricted to academic or non-commercial use are left out |
| GWAS Catalog associations (2026-12-08) | Large-effect variants | [EBI GWAS Catalog](https://www.ebi.ac.uk/gwas/) | EMBL-EBI terms of use |
| GenCC gene–disease validity | Which genes are recessive, for carrier status | [thegencc.org](https://thegencc.org) | CC0 |
| PharmGKB clinical annotations (2025-07-05) | Drug-response annotations | [ClinPGx / PharmGKB](https://www.clinpgx.org) | **CC BY-SA 4.0** with PharmGKB's added terms; the license text is downloaded with them |
| YFull YTree v14.06.00 | Paternal lineage tree | [YFullTeam/YTree](https://github.com/YFullTeam/YTree) | CC BY 4.0 |
| Yleaf hg19 positions | Positions of the Y markers | [genid/Yleaf](https://github.com/genid/Yleaf) | GPL-3.0 |
| Ensembl assembly chains (GRCh38 to GRCh37, NCBI36 to GRCh37) and the GRCh37 chrY sequence | Converting positions between genome builds | [Ensembl](https://www.ensembl.org) | No restrictions (Ensembl) |
| Marker panel and its population frequencies | Single-variant traits | [gnomancer](https://github.com/gnomancer) tables | MIT |
| `snps` 2.12.1 and its chip cluster table | Reading consumer chip files | [apriha/snps](https://github.com/apriha/snps) | BSD-3-Clause |
| Python 3.12 and the DNA engine's packages (numpy, pandas, snps and their dependencies) | Running the DNA engine | Installed by uv from PyPI, pinned in `src-tauri/resources/dna-engine/requirements.txt` | Each package under its own license (numpy, pandas, snps: BSD-3-Clause) |

The DNA engine runs Beagle, FLARE, PharmCAT and Haplogrep with the Java runtime that the memory index installs.

> **PharmGKB.** The drug-response annotations are distributed under CC BY-SA 4.0 with PharmGKB's additional terms, shown to the user before the download; the app uses them for the user's personal, non-commercial information.

## Bundled with the app

| Component | Source | License |
|---|---|---|
| `uv` | [astral-sh/uv](https://github.com/astral-sh/uv) | Apache-2.0 or MIT |
| Archery sounds in Engram World (`world/public/sfx-games`: arrow-hit, arrow-nock, arrow-whoosh, bow-draw, bow-release), trimmed and encoded to Opus; each file's source page, author and changes are listed in `world/src/panel/games/skill3d/sounds.json` | [freesound.org](https://freesound.org): cyoung510, MHockett, craigsmith, Paveroux, matthewHoldenSound | CC0 1.0 |
| `ffmpeg` and `ffprobe`, built from the FFmpeg 9.1 release by `scripts/build-ffmpeg.sh`, with no GPL or non-free components; the script lists the exact configuration | [FFmpeg](https://ffmpeg.org), source: [ffmpeg-9.1.tar.xz](https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz) | LGPL-2.1-or-later |
| `blackshard-bwrap` (Linux only), built from the bubblewrap 0.11.0 release by `scripts/build-sandbox.sh` to isolate Specter workspaces | [containers/bubblewrap](https://github.com/containers/bubblewrap), source: [bubblewrap-0.11.0.tar.xz](https://github.com/containers/bubblewrap/releases/download/v0.11.0/bubblewrap-0.11.0.tar.xz) | LGPL-2.0-or-later |
| Face engine sources from LAM (`src-tauri/resources/face-engine`) | [aigc3d/LAM](https://github.com/aigc3d/LAM) | Apache-2.0 (code); license files are kept next to the sources |
| Talking-face engine sources from ampixa-talkinghead (`src-tauri/resources/talk-engine/ampixa_talkinghead`) at a pinned commit by `scripts/build-talk-engine.sh` | [Ampixa/talkinghead](https://github.com/Ampixa/talkinghead) | Apache-2.0; the license and notice files are kept next to the sources |
| Talking-face test recording (`native/talk-engine/sample/speech.wav`): clip LJ014-0263 of the LJ Speech Dataset by Keith Ito and Linda Johnson, padded with silence to 7 seconds; it drives the silent talking-face test on the profile page | [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/), from LibriVox recordings | Public domain |
| PyTorch3D compatibility code (`src-tauri/resources/face-engine/compat/pytorch3d`) | [facebookresearch/pytorch3d](https://github.com/facebookresearch/pytorch3d) | BSD-3-Clause |
| Body engine sources from SAM 3D Body (`src-tauri/resources/body-engine/sam3d`), prepared at a pinned commit by `scripts/build-body-engine.sh` | [facebookresearch/sam-3d-body](https://github.com/facebookresearch/sam-3d-body) | SAM License; the license file is kept next to the sources |
| DINOv3 backbone code (`src-tauri/resources/body-engine/dinov3`), at a pinned commit | [facebookresearch/dinov3](https://github.com/facebookresearch/dinov3) | DINOv3 License; the license file is kept next to the sources |
| Music engine sources from ACE-Step 1.5 (`src-tauri/resources/music-engine/ace-step`), at a pinned commit by `scripts/build-music-engine.sh` | [ace-step/ACE-Step-1.5](https://github.com/ace-step/ACE-Step-1.5) | MIT; the license file is kept next to the sources |
| Voice engine sources from VoxCPM (`src-tauri/resources/voice-engine/voxcpm`), the VoxCPM2 model and its modules at a pinned commit by `scripts/build-voice-engine.sh` | [OpenBMB/VoxCPM](https://github.com/OpenBMB/VoxCPM) | Apache-2.0; the license file is kept next to the sources |
| Perception engine sources (`src-tauri/resources/perception-engine/vendor`), at pinned commits by `scripts/build-perception-engine.sh`: the YoloMT model code, Lighthouse, OpenAI CLIP and Microsoft CLAP | [NessimBenA/YoloMT](https://github.com/NessimBenA/YoloMT), [line/lighthouse](https://github.com/line/lighthouse), [openai/CLIP](https://github.com/openai/CLIP), [microsoft/CLAP](https://github.com/microsoft/CLAP) | Apache-2.0 (YoloMT, Lighthouse) and MIT (CLIP, CLAP); the license files are kept in `vendor/licenses` |

## Libraries

**Rust crates.** The backend depends on about 870 crates (see `src-tauri/Cargo.lock`). Almost all are licensed under MIT, Apache-2.0 or both. The remaining licenses are BSD-2-Clause, BSD-3-Clause, ISC, Zlib, Unicode-3.0, CC0-1.0, CDLA-Permissive-2.0 (`webpki-roots`, `webpki-root-certs`), bzip2-1.0.6 (`libbz2-rs-sys`) and MPL-2.0 (`symphonia` and its codec crates, `cssparser`, `selectors`, `dtoa-short`, `option-ext`). The MPL-2.0 crates are used unmodified; their source code is available from [crates.io](https://crates.io). Two crates from [webrtc-rs](https://github.com/webrtc-rs/webrtc) (MIT or Apache-2.0) are carried in a modified form: `webrtc` 0.17.4 is kept in `crates/webrtc`, changed so that one data channel that fails to open no longer stops a connection from accepting the next ones; `turn` 0.17.4 is kept in `crates/turn`, changed so that its client asks an IPv6-only server for an IPv6 relayed address when an IPv4 one is refused. `libp2p-webrtc` 0.10.0-alpha from [rust-libp2p](https://github.com/libp2p/rust-libp2p) (MIT) is kept in `crates/libp2p-webrtc`, changed so that its IPv6 listening socket takes only IPv6 (`IPV6_V6ONLY`), so an IPv4 and an IPv6 listener share one port on every system. `libp2p-tcp` 0.45.0 from the same project (MIT) is kept in `crates/libp2p-tcp`, changed so that no other socket can bind the port it listens on: on Windows its listening socket sets `SO_EXCLUSIVEADDRUSE` instead of `SO_REUSEADDR`, on other systems it no longer sets `SO_REUSEPORT`, and a dial no longer binds to a listening port.

**JavaScript packages.** The interface is built with [React](https://react.dev), [three.js](https://threejs.org), [Radix UI](https://www.radix-ui.com), [Tailwind CSS](https://tailwindcss.com), [react-markdown](https://github.com/remarkjs/react-markdown), [remark-gfm](https://github.com/remarkjs/remark-gfm), [lucide](https://lucide.dev), [clsx](https://github.com/lukeed/clsx), [tailwind-merge](https://github.com/dcastil/tailwind-merge), [class-variance-authority](https://cva.style), the [Tauri](https://tauri.app) JavaScript API and [gaussian-splat-renderer-for-lam](https://www.npmjs.com/package/gaussian-splat-renderer-for-lam). BlackShard Mobile, the phone app built from the same interface, also ships [js-libp2p](https://github.com/libp2p/js-libp2p) (`libp2p`, the `@libp2p` packages, `@chainsafe/libp2p-noise`, `@chainsafe/libp2p-yamux` and `@multiformats/multiaddr`; Apache-2.0 or MIT) for its connection to the computer, and two QR code readers: [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT), whose reader is [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp) (Apache-2.0) compiled to WebAssembly, and [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0). Its service worker (`mobile-sw.js`) is BlackShard's own code. Everything the interface and the phone app ship is licensed under MIT, ISC, 0BSD or Apache-2.0 (some packages under Apache-2.0 or MIT), except `normalize-wheel` (BSD-3-Clause), which `react-easy-crop` uses. Some packages in `package-lock.json` never reach either bundle, such as `node-datachannel` (MPL-2.0), the Node.js WebRTC backend of `@libp2p/webrtc`.

**vCard.** Contacts files are read with [calcard](https://github.com/stalwartlabs/calcard) by Stalwart Labs, licensed under Apache-2.0 or MIT.

**Application framework.** [Tauri](https://tauri.app) is licensed under Apache-2.0 or MIT.

## Example data

The test persona in `examples/personas` is fictional. The photos visible in the README screenshots are public domain (CC0) images from Wikimedia Commons; sources and authors are listed in [`docs/screenshots/CREDITS.md`](docs/screenshots/CREDITS.md).
