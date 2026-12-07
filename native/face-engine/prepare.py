import pathlib
import re
import shutil
import sys

lam_src = pathlib.Path(sys.argv[1])
a2e_src = pathlib.Path(sys.argv[2])
out = pathlib.Path(sys.argv[3])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "*.cu", "*.pyx", "*.c", "*.hpp")

shutil.copytree(engine_src / "engine", out / "engine", ignore=ignore)
shutil.copytree(engine_src / "compat", out / "compat", ignore=ignore)
shutil.copy(engine_src / "requirements.txt", out / "requirements.txt")

lam = out / "lam"
for part in ["lam", "vhap", "external", "configs"]:
    shutil.copytree(lam_src / part, lam / part, ignore=ignore)
(lam / "tools").mkdir()
for name in ["__init__.py", "flame_tracking_single_image.py"]:
    shutil.copy(lam_src / "tools" / name, lam / "tools" / name)
for name in ["LICENSE", "LICENSE_WEIGHT"]:
    shutil.copy(lam_src / name, lam / name)

a2e = out / "a2e"
for part in ["models", "configs", "utils"]:
    shutil.copytree(a2e_src / part, a2e / part, ignore=ignore)
(a2e / "engines").mkdir()
for name in ["__init__.py", "defaults.py"]:
    shutil.copy(a2e_src / "engines" / name, a2e / "engines" / name)
shutil.copy(a2e_src / "LICENSE", a2e / "LICENSE")


def edit(path, old, new, count=1):
    text = path.read_text(encoding="utf-8")
    if old not in text:
        raise SystemExit(f"patch target missing in {path}: {old[:60]!r}")
    path.write_text(text.replace(old, new, count), encoding="utf-8")


device_patterns = [
    (re.compile(r"\.cuda\(\)"), ".cpu()"),
    (re.compile(r"(['\"])cuda:0\1"), r"\1cpu\1"),
    (re.compile(r"(['\"])cuda\1"), r"\1cpu\1"),
]
for root in [lam / "lam", lam / "vhap", lam / "external", lam / "tools"]:
    for path in root.rglob("*.py"):
        text = path.read_text(encoding="utf-8", errors="ignore")
        patched = text
        for pattern, repl in device_patterns:
            patched = pattern.sub(repl, patched)
        if patched != text:
            path.write_text(patched, encoding="utf-8")

config = lam / "configs" / "vhap_tracking" / "base_tracking_config.yaml"
text = config.read_text(encoding="utf-8")
text = text.replace("device: cuda", "device: cpu").replace("backend: nvdiffrast", "backend: pytorch3d")
config.write_text(text, encoding="utf-8")

edit(lam / "external/landmark_detection/FaceBoxesV2/utils/nms_wrapper.py",
     "from .nms.cpu_nms import cpu_nms, cpu_soft_nms",
     "from .nms.py_cpu_nms import py_cpu_nms as cpu_nms")
edit(lam / "tools/flame_tracking_single_image.py", "device_ids=[0])", "device_ids=[-1])")
edit(lam / "lam/models/encoders/dinov2_fusion_wrapper.py",
     "self.model = self._build_dinov2(model_name, modulation_dim=modulation_dim)",
     "self.model = self._build_dinov2(model_name, modulation_dim=modulation_dim, pretrained=False)")
edit(lam / "vhap/model/tracker.py",
     "        if stage is None or isinstance(self.cfg.pipeline[stage], PhotometricStageConfig):\n",
     "        if (stage is None and self.cfg.exp.photometric) or (stage is not None and isinstance(self.cfg.pipeline[stage], PhotometricStageConfig)):\n")
edit(lam / "vhap/model/tracker.py",
     '            photo_loss.append(log_dict["photo"].item())',
     '            if "photo" in log_dict:\n                photo_loss.append(log_dict["photo"].item())')
(lam / "vhap/util/render_pytorch3d.py").write_text(
    "from vhap.util.render_nvdiffrast import NVDiffRenderer\n\n\n"
    "class PyTorch3DRenderer(NVDiffRenderer):\n"
    "    def __init__(self):\n"
    "        self.fragment_cache = None\n",
    encoding="utf-8",
)
print(f"face engine prepared at {out}")
