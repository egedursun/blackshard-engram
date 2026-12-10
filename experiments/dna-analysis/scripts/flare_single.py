import gzip
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_flare as F

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PACK = DATA / "pack" / "flare"
WORK = DATA / "flare-single"
OUT = ROOT / "results" / "stage18-flare-single.json"
THREADS = int(sys.argv[2]) if len(sys.argv) > 2 else 7
PREFIX = sys.argv[1] if len(sys.argv) > 1 else "a-v5"


def target(c):
    sites = set()
    with gzip.open(PACK / f"chr{c}.ref.vcf.gz", "rt") as f:
        for line in f:
            if line[0] != "#":
                q = line.split("\t", 5)
                sites.add((int(q[1]), q[3], q[4]))
    kept = 0
    with gzip.open(DATA / "imputation" / "work" / f"{PREFIX}.chr{c}.vcf.gz", "rt") as src, gzip.open(WORK / f"chr{c}.study.vcf.gz", "wt", compresslevel=1) as dst:
        for line in src:
            if line.startswith("##"):
                dst.write(line)
                continue
            if line.startswith("#"):
                dst.write(line)
                continue
            q = line.rstrip("\n").split("\t")
            if (int(q[1]), q[3], q[4]) in sites:
                gt = q[9].split(":", 1)[0]
                dst.write("\t".join(q[:8] + ["GT", gt]) + "\n")
                kept += 1
    return kept


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    t = time.time()
    kept = {c: target(c) for c in F.CHROMS}
    prep = time.time() - t
    timing, peak = {}, 0
    started = time.time()
    for c in F.CHROMS:
        t = time.time()
        proc = subprocess.run(["/usr/bin/time", "-l", F.java(), "-Xmx4g", "-jar", str(F.FLARE), f"ref={PACK / f'chr{c}.ref.vcf.gz'}", f"ref-panel={PACK / 'panel.txt'}", f"gt={WORK / f'chr{c}.study.vcf.gz'}", f"map={F.IMP / f'plink.chr{c}.GRCh37.map'}", f"out={WORK / f'chr{c}.flare'}", "array=true", f"nthreads={THREADS}"], capture_output=True, text=True, check=True)
        timing[c] = round(time.time() - t, 1)
        for line in proc.stderr.splitlines():
            if "maximum resident set size" in line:
                peak = max(peak, int(line.split()[0]))
    total = None
    names = None
    for c in F.CHROMS:
        _, names, counts = read(c)
        total = counts if total is None else total + counts
    shares = (total / total.sum()).ravel()
    order = [names[i] for i in range(len(names))]
    result = {"person": PREFIX, "threads": THREADS, "sites": sum(kept.values()), "prepare_seconds": round(prep, 1), "flare_seconds": round(time.time() - started, 1), "per_chromosome": timing, "peak_memory_mb": round(peak / 1048576), "shares": {order[i]: round(float(x), 3) for i, x in sorted(enumerate(shares), key=lambda x: -x[1]) if x >= 0.01}}
    OUT.write_text(json.dumps(result, indent=1))
    print(json.dumps(result, indent=1))


def read(c):
    names, counts = None, None
    with gzip.open(WORK / f"chr{c}.flare.anc.vcf.gz", "rt") as f:
        for line in f:
            if line.startswith("##ANCESTRY"):
                names = {int(v): k for k, v in (x.split("=") for x in line.strip()[len("##ANCESTRY=<"):-1].split(","))}
                counts = np.zeros(len(names))
            elif line[0] != "#":
                q = line.rstrip("\n").split("\t")
                fmt = q[8].split(":")
                v = q[9].split(":")
                counts[int(v[fmt.index("AN1")])] += 1
                counts[int(v[fmt.index("AN2")])] += 1
    return None, names, counts


if __name__ == "__main__":
    main()
