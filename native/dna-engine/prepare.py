import pathlib
import shutil
import sys

out = pathlib.Path(sys.argv[1])
engine_src = pathlib.Path(__file__).resolve().parent

shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ignore = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "*_test.py", "test_*.py", "tests")
shutil.copytree(engine_src / "engine", out / "engine", ignore=ignore)
shutil.copy(engine_src / "requirements.txt", out / "requirements.txt")
print(f"dna engine prepared at {out}")
