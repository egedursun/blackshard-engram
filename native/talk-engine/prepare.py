import pathlib
import shutil
import sys

ampixa_src = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "web", "cli.py")
shutil.copytree(engine_src / "engine", out / "engine", ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))
for name in ("requirements.txt", "requirements-cuda.txt"):
    shutil.copy(engine_src / name, out / name)
shutil.copytree(ampixa_src / "ampixa_talkinghead", out / "ampixa_talkinghead", ignore=ignore)
for name in ("LICENSE", "NOTICE"):
    shutil.copy(ampixa_src / name, out / "ampixa_talkinghead" / name)
print(f"talk engine prepared at {out}")
