import bisect
import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_em as base
from liftover import Chain

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TABLE = DATA / "pack" / "neanderthal" / "archaic.tsv.gz"
CHAIN = DATA / "liftover" / "GRCh37_to_GRCh38.chain.gz"
WORK = DATA / "imputation" / "work"
OUT = ROOT / "results" / "stage15-neanderthal-chips.json"
BLOCK = 5_000_000
COMPLEMENT = str.maketrans("ACGT", "TGCA")


def table():
    sites = []
    with gzip.open(TABLE, "rt") as f:
        next(f)
        for line in f:
            c, p, a, b, altai, vindija, chimp, mbuti = line.rstrip("\n").split("\t")
            sites.append((c, int(p), a, b, float(altai), float(vindija), float(chimp), float(mbuti)))
    return sites


def estimate(sites, freq):
    num, den, blocks = [], [], []
    for (c, p, a, b, altai, vindija, chimp, mbuti), x in zip(sites, freq):
        if x is None:
            continue
        num.append((altai - chimp) * (x - mbuti))
        den.append((altai - chimp) * (vindija - mbuti))
        blocks.append(int(c) * 1000 + p // BLOCK)
    num, den, blocks = np.array(num), np.array(den), np.array(blocks)
    est = num.sum() / den.sum()
    ids = np.unique(blocks)
    loo = np.array([(num.sum() - num[blocks == k].sum()) / (den.sum() - den[blocks == k].sum()) for k in ids])
    se = np.sqrt((len(ids) - 1) / len(ids) * ((loo - loo.mean()) ** 2).sum())
    return {"percent": round(float(est) * 100, 2), "se": round(float(se) * 100, 2), "sites": int(len(num))}


def orient(a, b, ref, alt, dose):
    if (ref, alt) == (a, b):
        return dose / 2
    if (ref, alt) == (b, a):
        return 1 - dose / 2
    return None


def from_chip(sites, path):
    calls = base.read_chip(DATA / path)
    out = []
    for c, p, a, b, *_ in sites:
        g = calls.get((c, p))
        if not g or len(g) != 2 or any(x not in (a, b) for x in g):
            out.append(None)
        else:
            out.append(g.count(b) / 2)
    return out


def from_imputed(sites, prefix):
    want = defaultdict(dict)
    for i, (c, p, *_) in enumerate(sites):
        want[c][p] = i
    out = [None] * len(sites)
    for c, positions in want.items():
        with gzip.open(WORK / f"{prefix}.chr{c}.vcf.gz", "rt") as f:
            for line in f:
                if line.startswith("#"):
                    continue
                q = line.split("\t", 10)
                i = positions.get(int(q[1]))
                if i is None or "," in q[4]:
                    continue
                fields = dict(zip(q[8].split(":"), q[9].rstrip("\n").split(":")))
                dose = float(fields["DS"]) if "DS" in fields else sum(int(x) for x in fields["GT"].replace("|", "/").split("/"))
                out[i] = orient(sites[i][2], sites[i][3], q[3], q[4], dose)
    return out


def from_genome(sites, path, chain):
    lifted = defaultdict(dict)
    for i, (c, p, *_) in enumerate(sites):
        hit = chain.point(c, p)
        if hit and hit[0] == c and hit[2] == "+":
            lifted[c][hit[1]] = i
    out = [None] * len(sites)
    blocks = defaultdict(list)
    opener = gzip.open if str(path).endswith(".gz") else open
    with opener(DATA / path, "rt") as f:
        for line in f:
            if line.startswith("#"):
                continue
            q = line.split("\t", 10)
            c = q[0].removeprefix("chr")
            if c not in lifted:
                continue
            pos = int(q[1])
            gt = q[9].split(":", 1)[0].replace("|", "/")
            if q[4] in (".", "<NON_REF>", "<*>"):
                end = next((int(x[4:]) for x in q[7].split(";") if x.startswith("END=")), pos)
                if gt == "0/0":
                    blocks[c].append((pos, end))
                continue
            i = lifted[c].get(pos)
            if i is None or "." in gt:
                continue
            alleles = [q[3]] + q[4].split(",")
            g = [alleles[int(x)] for x in gt.split("/")]
            a, b = sites[i][2], sites[i][3]
            if all(len(x) == 1 for x in g):
                if all(x in (a, b) for x in g):
                    out[i] = g.count(b) / 2
                elif all(x.translate(COMPLEMENT) in (a, b) for x in g):
                    out[i] = [x.translate(COMPLEMENT) for x in g].count(b) / 2
    for c, positions in lifted.items():
        spans = sorted(blocks[c])
        starts = [s for s, _ in spans]
        for pos, i in positions.items():
            if out[i] is not None:
                continue
            k = bisect.bisect_right(starts, pos) - 1
            if k >= 0 and spans[k][1] >= pos:
                ref = reference_base(sites[i][0], sites[i][1])
                a, b = sites[i][2], sites[i][3]
                out[i] = 1.0 if ref == b else 0.0 if ref == a else None
    return out


REFERENCE = {}


def reference_base(chrom, pos):
    if chrom not in REFERENCE:
        table = {}
        with gzip.open(DATA / "imputation" / f"chr{chrom}.sites.tsv.gz", "rt") as f:
            for line in f:
                if not line.startswith("#"):
                    _, p, _, ref, _ = line.rstrip("\n").split("\t")
                    table[int(p)] = ref
        REFERENCE[chrom] = table
    return REFERENCE[chrom].get(pos)


def main():
    sites = table()
    genome = from_genome(sites, "openhumans/person-a/wgs-30x-2.vcf", Chain(CHAIN))
    result = {"archaic_sites": len(sites), "genome_A": estimate(sites, genome)}
    print("genome_A", result["genome_A"], flush=True)
    sources = {
        "chip_A_23andMe_v5": lambda: from_chip(sites, "openhumans/person-a/chip-23andme-v5.txt"),
        "chip_A_AncestryDNA": lambda: from_chip(sites, "openhumans/person-a/chip-ancestrydna.txt"),
        "imputed_A_23andMe_v5": lambda: from_imputed(sites, "a-v5"),
        "imputed_A_AncestryDNA": lambda: from_imputed(sites, "a-anc"),
        "imputed_B_23andMe_v5": lambda: from_imputed(sites, "b-v5"),
        "imputed_C_23andMe_v3": lambda: from_imputed(sites, "c-v3"),
    }
    for label, read in sources.items():
        values = read()
        result[label] = estimate(sites, values)
        if label.startswith("imputed_A") or label.startswith("chip_A"):
            pairs = [(g, m) for g, m in zip(genome, values) if g is not None and m is not None]
            result[label]["dosage_correlation_with_genome"] = round(float(np.corrcoef([g for g, _ in pairs], [m for _, m in pairs])[0, 1]), 3)
        print(label, result[label], flush=True)
    OUT.write_text(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
