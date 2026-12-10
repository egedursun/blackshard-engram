import gzip
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
PACK = ROOT / "data" / "pack" / "pgs"
WORK = ROOT / "data" / "imputation" / "work"
SCORES = 165


def chromosome(job):
    prefix, c = job
    dosage = {}
    with gzip.open(WORK / f"{prefix}.chr{c}.vcf.gz", "rt") as f:
        for line in f:
            if line[0] == "#":
                continue
            q = line.split("\t", 10)
            fmt = q[8].split(":")
            if "DS" in fmt and "," not in q[4]:
                dosage[(int(q[1]), q[3], q[4])] = float(q[9].rstrip("\n").split(":")[fmt.index("DS")])
    total = np.zeros(SCORES)
    with gzip.open(PACK / "weights" / f"chr{c}.tsv.gz", "rt") as f:
        next(f)
        for line in f:
            pos, _, ref, alt, weights = line.rstrip("\n").split("\t")
            d = dosage.get((int(pos), ref, alt))
            if d is None:
                continue
            for item in weights.split(","):
                k, w = item.split(":")
                total[int(k)] += float(w) * d
    return total


def main():
    prefix = sys.argv[1] if len(sys.argv) > 1 else "a-v5"
    t = time.time()
    with ProcessPoolExecutor(7) as pool:
        total = sum(pool.map(chromosome, [(prefix, str(c)) for c in range(1, 23)]))
    print(json.dumps({"person": prefix, "seconds": round(time.time() - t, 1), "first_scores": [round(float(x), 4) for x in total[:5]]}))


if __name__ == "__main__":
    main()
