import csv
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "pgs" / "harmonized"
BASE = "https://ftp.ebi.ac.uk/pub/databases/spot/pgs/scores/{id}/ScoringFiles/Harmonized/{id}_hmPOS_{build}.txt.gz"


def fetch(job):
    pgs, build = job
    target = OUT / f"{pgs}_hmPOS_{build}.txt.gz"
    if target.exists() and subprocess.run(["gzip", "-t", str(target)], capture_output=True).returncode == 0:
        return pgs, build, "kept"
    part = target.with_suffix(".gz.part")
    for _ in range(5):
        r = subprocess.run(["curl", "-sfL", "--retry", "5", "--retry-delay", "5", "-C", "-", "--max-time", "1800", "-o", str(part), BASE.format(id=pgs, build=build)])
        if r.returncode == 0 and subprocess.run(["gzip", "-t", str(part)], capture_output=True).returncode == 0:
            part.rename(target)
            return pgs, build, "ok"
    return pgs, build, "failed"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ids = [r["pgs_id"] for r in csv.DictReader(open(ROOT / "results" / "pgs-traits-clean.tsv"), delimiter="\t")]
    jobs = [(i, b) for i in ids for b in ("GRCh37", "GRCh38")]
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(fetch, jobs))
    failed = [r for r in results if r[2] == "failed"]
    total = sum(p.stat().st_size for p in OUT.glob("*.txt.gz"))
    print(json.dumps({"files": len(results), "failed": failed, "bytes": total}))
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
