import csv
import gzip
import json
import subprocess
import sys
import time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
IMP = DATA / "imputation"
SCORES = DATA / "pgs" / "harmonized"
PACK = DATA / "pack" / "pgs"
POPS = ["AFR", "AMR", "EAS", "EUR", "SAS"]
CUTS = [20, 40, 60, 80]
CHROMS = [str(c) for c in range(1, 23)]
CHROMS_SET = set(CHROMS)
SPLIT = DATA / "pgs" / "split"
BASES = set("ACGT")


def java():
    return str(next((DATA / "tools").glob("jdk-*-jre")) / "Contents" / "Home" / "bin" / "java")


def score_ids():
    return [r["pgs_id"] for r in csv.DictReader(open(ROOT / "results" / "pgs-traits-clean.tsv"), delimiter="\t")]


def rows(path):
    with gzip.open(path, "rt") as f:
        header = None
        for line in f:
            if line.startswith("#"):
                continue
            parts = line.rstrip("\n").split("\t")
            if header is None:
                header = parts
                continue
            yield dict(zip(header, parts))


def split_score(job):
    k, pgs = job
    handles = {}
    count = 0
    for a, b in zip(rows(SCORES / f"{pgs}_hmPOS_GRCh37.txt.gz"), rows(SCORES / f"{pgs}_hmPOS_GRCh38.txt.gz")):
        chrom = a.get("hm_chr") or ""
        if chrom not in CHROMS_SET:
            continue
        count += 1
        ea, oa = (a.get("effect_allele") or "").upper(), (a.get("other_allele") or a.get("hm_inferOtherAllele") or "").upper()
        p37, p38 = a.get("hm_pos") or "", (b.get("hm_pos") or "") if b.get("hm_chr") == chrom else ""
        if oa not in BASES:
            described = (a.get("variant_description") or "").upper().split(":")
            oa = next((x for x in described[2:4] if x in BASES and x != ea), "") if len(described) >= 4 else ""
        if ea not in BASES or oa not in BASES | {""} or not p37.isdigit():
            continue
        try:
            w = float(a["effect_weight"])
        except (KeyError, ValueError):
            continue
        if chrom not in handles:
            path = SPLIT / chrom / f"{pgs}.tsv"
            path.parent.mkdir(parents=True, exist_ok=True)
            handles[chrom] = open(path, "w")
        handles[chrom].write(f"{p37}\t{p38 if p38.isdigit() else 0}\t{ea}\t{oa}\t{w!r}\n")
    for h in handles.values():
        h.close()
    return k, count


def load_chromosome(chrom, ids):
    table = defaultdict(list)
    for k, pgs in enumerate(ids):
        path = SPLIT / chrom / f"{pgs}.tsv"
        if not path.exists():
            continue
        for line in open(path):
            p37, p38, ea, oa, w = line.rstrip("\n").split("\t")
            table[int(p37)].append((k, ea, oa, float(w), int(p38)))
    return table


def score_chromosome(chrom):
    started = time.time()
    ids = score_ids()
    table = load_chromosome(chrom, ids)
    proc = subprocess.Popen([java(), "-jar", str(IMP / "unbref3.jar"), str(IMP / f"chr{chrom}.bref3")], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    sums, used, samples = None, np.zeros(len(ids), dtype=np.int64), None
    out = gzip.open(PACK / "weights" / f"chr{chrom}.tsv.gz", "wt")
    out.write("pos37\tpos38\tref\talt\tweights\n")
    for raw in proc.stdout:
        if raw.startswith(b"##"):
            continue
        if raw.startswith(b"#CHROM"):
            samples = raw.decode().rstrip("\n").split("\t")[9:]
            sums = np.zeros((len(ids), len(samples)))
            continue
        head = raw.split(b"\t", 5)
        pos = int(head[1])
        entries = table.get(pos)
        if not entries:
            continue
        ref, alt = head[3].decode(), head[4].decode()
        if len(ref) != 1 or len(alt) != 1:
            continue
        fields = raw.rstrip(b"\n").split(b"\t", 9)[9]
        gt = np.frombuffer(fields, dtype=np.uint8)
        dosage = (gt[0::4] - 48) + (gt[2::4] - 48)
        weights = []
        for k, ea, oa, w, p38 in entries:
            if ea == alt and oa in (ref, ""):
                sums[k] += w * dosage
                weights.append(f"{k}:{w:.6g}")
            elif ea == ref and oa in (alt, ""):
                sums[k] -= w * dosage
                weights.append(f"{k}:{-w:.6g}")
            else:
                continue
            used[k] += 1
        if weights:
            out.write(f"{pos}\t{entries[0][4]}\t{ref}\t{alt}\t{','.join(weights)}\n")
    proc.wait()
    out.close()
    return chrom, samples, sums, used, round(time.time() - started, 1)


def main():
    (PACK / "weights").mkdir(parents=True, exist_ok=True)
    ids = score_ids()
    pop = {}
    for line in list(open(DATA / "1000g" / "samples.panel"))[1:]:
        s, _, sp, _ = line.split("\t", 3)
        pop[s] = sp
    totals = np.zeros(len(ids), dtype=np.int64)
    started = time.time()
    with ProcessPoolExecutor(12) as pool:
        for k, count in pool.map(split_score, list(enumerate(ids))):
            totals[k] = count
    print("split", round(time.time() - started, 1), flush=True)
    total, used, timing, samples = None, np.zeros(len(ids), dtype=np.int64), {}, None
    with ProcessPoolExecutor(6) as pool:
        for chrom, s, sums, u, sec in pool.map(score_chromosome, CHROMS):
            samples = s
            total = sums if total is None else total + sums
            used += u
            timing[chrom] = sec
            print(chrom, sec, flush=True)
    groups = np.array([pop.get(s, "") for s in samples])
    with open(PACK / "reference.tsv", "w") as f:
        f.write("index\tpgs_id\tvariants_in_file\tvariants_used\tpopulation\tmean\tsd\t" + "\t".join(f"p{c}" for c in CUTS) + "\n")
        for k, pgs in enumerate(ids):
            for p in POPS:
                x = total[k, groups == p]
                q = np.percentile(x, CUTS)
                f.write(f"{k}\t{pgs}\t{totals[k]}\t{used[k]}\t{p}\t{x.mean():.6g}\t{x.std():.6g}\t" + "\t".join(f"{v:.6g}" for v in q) + "\n")
    coverage = used / np.maximum(totals, 1)
    report = {"scores": len(ids), "samples": len(samples), "chrom_seconds": timing, "coverage_min": round(float(coverage.min()), 3), "coverage_median": round(float(np.median(coverage)), 3), "low_coverage": [ids[k] for k in np.where(coverage < 0.5)[0]]}
    (ROOT / "results" / "stage13-pgs-reference.json").write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
