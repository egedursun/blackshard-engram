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
shutil.copytree(engine_src / "sample", out / "sample")
for name in ("requirements.txt", "requirements-cuda.txt", "requirements.lock", "requirements-cuda.lock"):
    shutil.copy(engine_src / name, out / name)
shutil.copytree(ampixa_src / "ampixa_talkinghead", out / "ampixa_talkinghead", ignore=ignore)
for name in ("LICENSE", "NOTICE"):
    shutil.copy(ampixa_src / name, out / "ampixa_talkinghead" / name)

compositor = out / "ampixa_talkinghead" / "_compositor.py"
text = compositor.read_text(encoding="utf-8")
old = "imageio.get_writer(path, fps=25,"
if old not in text:
    raise SystemExit(f"patch target missing in {compositor}")
compositor.write_text(text.replace(old, 'imageio.get_writer(path, fps=float(os.environ.get("AMPIXA_TH_FPS", "25")),'), encoding="utf-8")

print(f"talk engine prepared at {out}")
