import pathlib
import shutil
import sys

sam_src = pathlib.Path(sys.argv[1])
dino_src = pathlib.Path(sys.argv[2])
out = pathlib.Path(sys.argv[3])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store")

shutil.copytree(engine_src / "engine", out / "engine", ignore=ignore)
for name in ("requirements.txt", "requirements.lock"):
    shutil.copy(engine_src / name, out / name)
sam = out / "sam3d"
shutil.copytree(sam_src / "sam_3d_body", sam / "sam_3d_body", ignore=ignore)
shutil.copy(sam_src / "LICENSE", sam / "LICENSE")
dino = out / "dinov3"
shutil.copytree(dino_src / "dinov3", dino / "dinov3", ignore=ignore)
shutil.copy(dino_src / "LICENSE.md", dino / "LICENSE.md")


def edit(path, old, new, count=1):
    text = path.read_text(encoding="utf-8")
    if text.count(old) < count:
        raise SystemExit(f"patch target missing in {path}: {old[:60]!r}")
    path.write_text(text.replace(old, new) if count == -1 else text.replace(old, new, count), encoding="utf-8")


package = sam / "sam_3d_body"
arch = package / "models" / "meta_arch" / "sam3d_body.py"
edit(arch, ".cuda()", ".to(self.device)", 5)
text = arch.read_text(encoding="utf-8")
if ".cuda()" in text:
    raise SystemExit("unexpected .cuda() left in sam3d_body.py")
edit(arch, 'recursive_to(batch_lhand, "cuda")', "recursive_to(batch_lhand, self.device)")
edit(arch, 'recursive_to(batch_rhand, "cuda")', "recursive_to(batch_rhand, self.device)")
edit(package / "sam_3d_body_estimator.py", 'recursive_to(batch, "cuda")', "recursive_to(batch, self.device)")
edit(
    package / "models" / "heads" / "mhr_head.py",
    "        curr_skinned_verts, curr_skel_state = self.mhr(\n            shape_params, model_params, expr_params\n        )\n",
    "        target = shape_params.device\n"
    "        curr_skinned_verts, curr_skel_state = self.mhr(\n"
    "            shape_params.cpu(), model_params.cpu(), expr_params.cpu() if expr_params is not None else None\n"
    "        )\n"
    "        curr_skinned_verts = curr_skinned_verts.to(target)\n"
    "        curr_skel_state = curr_skel_state.to(target)\n",
)
edit(
    package / "models" / "backbones" / "dinov3.py",
    '        self.encoder = torch.hub.load(\n            "facebookresearch/dinov3",\n            self.name,\n            source="github",\n            pretrained=False,\n',
    "        from dinov3.hub import backbones as dinov3_backbones\n\n"
    "        self.encoder = getattr(dinov3_backbones, self.name)(\n"
    "            pretrained=False,\n",
)
for path in package.rglob("*.py"):
    if '"cuda"' in path.read_text(encoding="utf-8") and path.name in {"sam3d_body.py", "sam_3d_body_estimator.py"}:
        raise SystemExit(f"hard-coded cuda left in {path}")
print(f"body engine prepared at {out}")
