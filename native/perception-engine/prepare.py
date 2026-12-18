import pathlib
import shutil
import sys

work = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "*_test.py", "test_*.py", "tests")
shutil.copytree(engine_src / "engine", out / "engine", ignore=ignore)
for name in ("requirements.txt", "requirements-cuda.txt", "requirements.lock", "requirements-cuda.lock"):
    shutil.copy(engine_src / name, out / name)
vendor = out / "vendor"
(vendor / "yolomt").mkdir(parents=True)
for name in ("__init__.py", "model.py"):
    shutil.copy(work / "yolomt" / "yolomt" / name, vendor / "yolomt" / name)
shutil.copytree(work / "lighthouse" / "lighthouse", vendor / "lighthouse", ignore=ignore)
shutil.copytree(work / "clip" / "clip", vendor / "clip", ignore=ignore)
shutil.copytree(work / "clap" / "msclap", vendor / "msclap", ignore=ignore)
licenses = vendor / "licenses"
licenses.mkdir()
for source, name in (("yolomt", "YoloMT"), ("lighthouse", "Lighthouse"), ("clip", "CLIP"), ("clap", "CLAP")):
    shutil.copy(work / source / "LICENSE", licenses / f"{name}.LICENSE")
print(f"perception engine prepared at {out}")
