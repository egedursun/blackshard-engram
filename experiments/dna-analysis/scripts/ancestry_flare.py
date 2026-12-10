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
import ancestry_regions as regions

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WORK = DATA / "flare"
IMP = DATA / "imputation"
FLARE = DATA / "tools" / "flare" / "flare.jar"
OUT = ROOT / "results" / "stage9-ancestry-flare.json"
CHROMS = [str(c) for c in range(1, 23)]
THREADS = 7


def java():
    return str(next((DATA / "tools").glob("jdk-*-jre")) / "Contents" / "Home" / "bin" / "java")


def write_vcfs():
    groups = {k: v for k, v in aadr.modern_groups().items() if v[0] in regions.REGION_OF}
    every = {(l.split()[1], int(l.split()[3])) for l in open(f"{aadr.PREFIX}.snp")}
    samples, sites, genotypes = aadr.read_geno(every, set(groups))
    ok = (genotypes >= 0).mean(1) >= 0.9
    af = np.where(genotypes >= 0, genotypes, 0).sum(1) / (2 * np.maximum((genotypes >= 0).sum(1), 1))
    keep = ok & (af >= 0.01) & (af <= 0.99)
    genotypes, sites = genotypes[keep], [s for s, k in zip(sites, keep) if k]
    group = [groups[s][0] for s in samples]
    train = set()
    seen = defaultdict(int)
    for s, g in zip(samples, group):
        if seen[g] % 2 == 0:
            train.add(s)
        seen[g] += 1
    WORK.mkdir(parents=True, exist_ok=True)
    with open(WORK / "panel.txt", "w") as f:
        for s, g in zip(samples, group):
            if s in train:
                f.write(f"{s}\t{regions.REGION_OF[g].replace(' ', '_')}\n")
    with open(WORK / "test.txt", "w") as f:
        for s, g in zip(samples, group):
            if s not in train:
                f.write(f"{s}\t{regions.REGION_OF[g].replace(' ', '_')}\t{g}\n")
    code = {-1: "./.", 0: "0/0", 1: "0/1", 2: "1/1"}
    order = sorted(range(len(sites)), key=lambda i: (int(sites[i][0]), sites[i][1]))
    handles = {}
    for c in CHROMS:
        h = gzip.open(WORK / f"chr{c}.raw.vcf.gz", "wt", compresslevel=1)
        h.write("##fileformat=VCFv4.2\n##FORMAT=<ID=GT,Number=1,Type=String,Description=\"Genotype\">\n")
        h.write("#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\t" + "\t".join(samples) + "\n")
        handles[c] = h
    last = {}
    for i in order:
        chrom, pos, a, b = sites[i]
        if last.get(chrom) == pos:
            continue
        last[chrom] = pos
        handles[chrom].write(f"{chrom}\t{pos}\t.\t{a}\t{b}\t.\tPASS\t.\tGT\t" + "\t".join(code[int(x)] for x in genotypes[i]) + "\n")
    for h in handles.values():
        h.close()
    return len(samples), len(train), len(sites)


def phase(c):
    out = WORK / f"chr{c}.phased"
    if Path(f"{out}.vcf.gz").exists():
        return c, 0.0
    t = time.time()
    subprocess.run([java(), "-Xmx5g", "-jar", str(IMP / "beagle.jar"), f"gt={WORK / f'chr{c}.raw.vcf.gz'}", f"map={IMP / f'plink.chr{c}.GRCh37.map'}", f"out={out}", "nthreads=2"], check=True, capture_output=True)
    return c, time.time() - t


def split(c):
    test = {l.split("\t")[0] for l in open(WORK / "test.txt")}
    with gzip.open(WORK / f"chr{c}.phased.vcf.gz", "rt") as src, gzip.open(WORK / f"chr{c}.ref.vcf.gz", "wt", compresslevel=1) as ref, gzip.open(WORK / f"chr{c}.study.vcf.gz", "wt", compresslevel=1) as study:
        cols = None
        for line in src:
            if line.startswith("##"):
                ref.write(line)
                study.write(line)
                continue
            parts = line.rstrip("\n").split("\t")
            if cols is None:
                cols = [i for i, s in enumerate(parts) if i >= 9 and s not in test], [i for i, s in enumerate(parts) if i >= 9 and s in test]
            ref.write("\t".join(parts[:9] + [parts[i] for i in cols[0]]) + "\n")
            study.write("\t".join(parts[:9] + [parts[i] for i in cols[1]]) + "\n")
    return c


def flare(c):
    out = WORK / f"chr{c}.flare"
    t = time.time()
    subprocess.run([java(), "-Xmx6g", "-jar", str(FLARE), f"ref={WORK / f'chr{c}.ref.vcf.gz'}", f"ref-panel={WORK / 'panel.txt'}", f"gt={WORK / f'chr{c}.study.vcf.gz'}", f"map={IMP / f'plink.chr{c}.GRCh37.map'}", f"out={out}", "array=true", "em=false", "nthreads=2"], check=True, capture_output=True)
    return c, time.time() - t


def local_counts(c):
    counts, names, samples = None, None, None
    with gzip.open(WORK / f"chr{c}.flare.anc.vcf.gz", "rt") as f:
        for line in f:
            if line.startswith("##ANCESTRY"):
                body = line.strip()[len("##ANCESTRY=<"):-1]
                names = {int(v): k for k, v in (x.split("=") for x in body.split(","))}
                continue
            if line.startswith("##"):
                continue
            parts = line.rstrip("\n").split("\t")
            if line.startswith("#CHROM"):
                samples = parts[9:]
                counts = np.zeros((len(samples), len(names)))
                continue
            fmt = parts[8].split(":")
            a1, a2 = fmt.index("AN1"), fmt.index("AN2")
            for k, field in enumerate(parts[9:]):
                v = field.split(":")
                counts[k, int(v[a1])] += 1
                counts[k, int(v[a2])] += 1
    return samples, names, counts


def main():
    timing = {}
    if not (WORK / "chr22.raw.vcf.gz").exists():
        t = time.time()
        timing["samples"], timing["reference"], timing["sites"] = write_vcfs()
        timing["write_seconds"] = round(time.time() - t, 1)
    t = time.time()
    with ThreadPoolExecutor(THREADS) as pool:
        timing["phase_seconds_per_chrom"] = {c: round(s, 1) for c, s in pool.map(phase, CHROMS)}
        list(pool.map(split, CHROMS))
    timing["phase_wall_seconds"] = round(time.time() - t, 1)
    t = time.time()
    with ThreadPoolExecutor(7) as pool:
        timing["flare_seconds_per_chrom"] = {c: round(s, 1) for c, s in pool.map(flare, CHROMS)}
    timing["flare_wall_seconds"] = round(time.time() - t, 1)
    total, names, samples = None, None, None
    for c in CHROMS:
        samples, names, counts = local_counts(c)
        total = counts if total is None else total + counts
    shares = total / total.sum(1, keepdims=True)
    truth = {l.split("\t")[0]: (l.split("\t")[1], l.rstrip("\n").split("\t")[2]) for l in open(WORK / "test.txt")}
    order = [names[i] for i in range(len(names))]
    per = defaultdict(lambda: {"n": 0, "top": 0, "own": []})
    groups = defaultdict(list)
    for s, q in zip(samples, shares):
        region, group = truth[s]
        r = per[region]
        r["n"] += 1
        r["top"] += order[int(q.argmax())] == region
        r["own"].append(float(q[order.index(region)]))
        groups[group].append(q)
    table = {k: {"tested": v["n"], "top_region_correct": round(v["top"] / v["n"], 3), "mean_own_share": round(float(np.mean(v["own"])), 3)} for k, v in per.items()}
    group_means = {g: {order[i]: round(float(x), 3) for i, x in enumerate(np.mean(qs, 0)) if x >= 0.05} for g, qs in groups.items()}
    n = sum(v["n"] for v in per.values())
    result = {"timing": timing, "overall_top_region_correct": round(sum(v["top"] for v in per.values()) / n, 3), "overall_mean_own_share": round(float(np.mean([x for v in per.values() for x in v["own"]])), 3), "regions_table": table, "group_mean_shares": group_means}
    OUT.write_text(json.dumps(result, indent=1))
    print(json.dumps({k: v for k, v in result.items() if k != "group_mean_shares"}, indent=1))
    for g in ("Turkish", "Armenian", "Georgian", "Azeri", "Greek", "Bulgarian", "Hungarian", "Uzbek", "Kazakh", "Egyptian", "Lebanese_Muslim", "French", "English", "Spanish", "Russian"):
        print(g, group_means.get(g))


if __name__ == "__main__":
    main()
