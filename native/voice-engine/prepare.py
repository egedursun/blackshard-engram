import pathlib
import shutil
import sys

voxcpm_src = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store")
shutil.copytree(engine_src / "engine", out / "engine", ignore=ignore)
for name in ("requirements.txt", "requirements-cuda.txt", "requirements.lock", "requirements-cuda.lock"):
    shutil.copy(engine_src / name, out / name)

package = voxcpm_src / "src" / "voxcpm"
target = out / "voxcpm"
target.mkdir()
(target / "__init__.py").write_text("", encoding="utf-8")
shutil.copytree(package / "modules", target / "modules", ignore=ignore)
(target / "model").mkdir()
(target / "model" / "__init__.py").write_text("", encoding="utf-8")
for name in ("voxcpm2.py", "utils.py"):
    shutil.copy(package / "model" / name, target / "model" / name)
shutil.copy(voxcpm_src / "LICENSE", target / "LICENSE")
print(f"voice engine prepared at {out}")
