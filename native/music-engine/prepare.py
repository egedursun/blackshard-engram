import pathlib
import shutil
import sys

ace_src = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "*_test.py", "test_*.py", "tests")
shutil.copytree(engine_src / "engine", out / "engine", ignore=ignore)
for name in ("requirements.txt", "requirements-cuda.txt", "requirements.lock", "requirements-cuda.lock"):
    shutil.copy(engine_src / name, out / name)
ace = out / "ace-step"
shutil.copytree(ace_src / "acestep", ace / "acestep", ignore=ignore)
shutil.copy(ace_src / "LICENSE", ace / "LICENSE")
print(f"music engine prepared at {out}")
