import pathlib
import shutil
import sys

out = pathlib.Path(sys.argv[1])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
shutil.copytree(engine_src / "engine", out / "engine", ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))
for name in ("requirements.txt", "requirements-cuda.txt", "requirements.lock", "requirements-cuda.lock"):
    shutil.copy(engine_src / name, out / name)
print(f"image engine prepared at {out}")
