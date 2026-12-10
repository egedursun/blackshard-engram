import gzip
import json
import subprocess
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_aadr as aadr
import ancestry_flare as F
import ancestry_regions as regions
import build_pack as pack

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "data" / "flare-v2"
OUT = ROOT / "results" / "stage14-flare-validation.json"
PER_REGION = 20
CHROMS = sys.argv[1].split(",") if len(sys.argv) > 1 else F.CHROMS


def split_samples():
    groups = aadr.modern_groups()
    ref, test, seen = {}, {}, defaultdict(int)
    for s, (g, _) in sorted(groups.items()):
        if g not in regions.REGION_OF:
            continue
        if g in pack.ADMIXED:
            if seen[g] < 6:
                test[s] = ("admixed", g)
            seen[g] += 1
            continue
        region = pack.MOVE.get(g, regions.REGION_OF[g]).replace(" ", "_")
        if seen[g] % 2 == 0:
            ref[s] = region
        else:
            test[s] = (region, g)
        seen[g] += 1
    per = defaultdict(list)
    for s, (r, g) in test.items():
        per[r].append(s)
    keep = set()
    for r, members in per.items():
        step = max(1, len(members) // PER_REGION)
        keep.update(members[::step][:PER_REGION] if r != "admixed" else members)
    return ref, {s: v for s, v in test.items() if s in keep}


def subset(c, ref, test):
    with gzip.open(F.WORK / f"chr{c}.phased.vcf.gz", "rt") as src, gzip.open(WORK / f"chr{c}.ref.vcf.gz", "wt", compresslevel=1) as r, gzip.open(WORK / f"chr{c}.study.vcf.gz", "wt", compresslevel=1) as t:
        cols = None
        for line in src:
            if line.startswith("##"):
                r.write(line)
                t.write(line)
                continue
            parts = line.rstrip("\n").split("\t")
            if cols is None:
                cols = ([i for i, s in enumerate(parts) if i < 9 or s in ref], [i for i, s in enumerate(parts) if i < 9 or s in test])
            r.write("\t".join(parts[i] for i in cols[0]) + "\n")
            t.write("\t".join(parts[i] for i in cols[1]) + "\n")
    return c


def flare(c):
    t = time.time()
    subprocess.run([F.java(), "-Xmx6g", "-jar", str(F.FLARE), f"ref={WORK / f'chr{c}.ref.vcf.gz'}", f"ref-panel={WORK / 'panel.txt'}", f"gt={WORK / f'chr{c}.study.vcf.gz'}", f"map={F.IMP / f'plink.chr{c}.GRCh37.map'}", f"out={WORK / f'chr{c}.flare'}", "array=true", "em=false", "nthreads=2"], check=True, capture_output=True)
    return c, round(time.time() - t, 1)


def counts(c):
    names, samples, total = None, None, None
    with gzip.open(WORK / f"chr{c}.flare.anc.vcf.gz", "rt") as f:
        for line in f:
            if line.startswith("##ANCESTRY"):
                names = {int(v): k for k, v in (x.split("=") for x in line.strip()[len("##ANCESTRY=<"):-1].split(","))}
            elif line.startswith("#CHROM"):
                samples = line.rstrip("\n").split("\t")[9:]
                total = np.zeros((len(samples), len(names)))
            elif not line.startswith("#"):
                parts = line.rstrip("\n").split("\t")
                fmt = parts[8].split(":")
                a1, a2 = fmt.index("AN1"), fmt.index("AN2")
                for k, field in enumerate(parts[9:]):
                    v = field.split(":")
                    total[k, int(v[a1])] += 1
                    total[k, int(v[a2])] += 1
    return samples, names, total


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    ref, test = split_samples()
    with open(WORK / "panel.txt", "w") as f:
        for s, r in ref.items():
            f.write(f"{s}\t{r}\n")
    started = time.time()
    with ThreadPoolExecutor(7) as pool:
        list(pool.map(lambda c: subset(c, ref, test), CHROMS))
        timing = dict(pool.map(flare, CHROMS))
    wall = round(time.time() - started, 1)
    total, names, samples = None, None, None
    for c in CHROMS:
        samples, names, t = counts(c)
        total = t if total is None else total + t
    shares = total / total.sum(1, keepdims=True)
    order = [names[i] for i in range(len(names))]
    per = defaultdict(lambda: {"n": 0, "top": 0, "own": []})
    admixed = defaultdict(list)
    for s, q in zip(samples, shares):
        region, group = test[s]
        if region == "admixed":
            admixed[group].append(q)
            continue
        r = per[region]
        r["n"] += 1
        r["top"] += order[int(q.argmax())] == region
        r["own"].append(float(q[order.index(region)]))
    table = {k: {"tested": v["n"], "top_region_correct": round(v["top"] / v["n"], 3), "mean_own_share": round(float(np.mean(v["own"])), 3)} for k, v in sorted(per.items())}
    mixed = {g: {order[i]: round(float(x), 3) for i, x in enumerate(np.mean(qs, 0)) if x >= 0.05} for g, qs in admixed.items()}
    n = sum(v["n"] for v in per.values())
    result = {"chromosomes": CHROMS, "reference_people": len(ref), "test_people": len(test), "wall_seconds": wall, "flare_seconds": timing, "overall_top_region_correct": round(sum(v["top"] for v in per.values()) / n, 3), "overall_mean_own_share": round(float(np.mean([x for v in per.values() for x in v["own"]])), 3), "regions": table, "admixed_groups": mixed}
    OUT.write_text(json.dumps(result, indent=1))
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
