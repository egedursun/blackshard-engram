import bisect
import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_em as base
from liftover import Chain

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SITES = DATA / "pack" / "ancestry" / "superpopulations.tsv.gz"
CHAIN = DATA / "liftover" / "GRCh37_to_GRCh38.chain.gz"
WORK = DATA / "imputation" / "work"
OUT = ROOT / "results" / "stage17-roh-pairs.json"
MIN_MAF = 0.05


def common_sites():
    out = []
    with gzip.open(SITES, "rt") as f:
        next(f)
        for line in f:
            c, p, ref, alt, *freqs = line.rstrip("\n").split("\t")
            m = sum(map(float, freqs)) / len(freqs)
            if MIN_MAF <= m <= 1 - MIN_MAF:
                out.append((c, int(p), ref, alt))
    return out


def frame(sites, calls):
    rows = [(c, p, calls[i]) for i, (c, p, _, _) in enumerate(sites) if calls[i]]
    return pd.DataFrame(rows, columns=["chrom", "pos", "genotype"])


def chip(sites, path):
    raw = base.read_chip(DATA / path)
    return [raw.get((c, p)) if raw.get((c, p)) and len(raw.get((c, p))) == 2 else None for c, p, _, _ in sites]


def raw_chip_frame(path):
    raw = base.read_chip(DATA / path)
    rows = [(c, p, g) for (c, p), g in raw.items() if c.isdigit() and len(g) == 2 and g.isalpha()]
    return pd.DataFrame(rows, columns=["chrom", "pos", "genotype"])


def imputed(sites, prefix):
    index = defaultdict(dict)
    for i, (c, p, _, _) in enumerate(sites):
        index[c][p] = i
    out = [None] * len(sites)
    for c, positions in index.items():
        with gzip.open(WORK / f"{prefix}.chr{c}.vcf.gz", "rt") as f:
            for line in f:
                if line[0] == "#":
                    continue
                q = line.split("\t", 10)
                i = positions.get(int(q[1]))
                if i is None or "," in q[4]:
                    continue
                gt = q[9].split(":", 1)[0].replace("|", "/").split("/")
                alleles = [q[3], q[4]]
                out[i] = alleles[int(gt[0])] + alleles[int(gt[1])]
    return out


def genome(sites, path, chain, assume_reference, bed=None):
    lifted = defaultdict(dict)
    for i, (c, p, _, _) in enumerate(sites):
        hit = chain.point(c, p)
        if hit and hit[0] == c and hit[2] == "+":
            lifted[c][hit[1]] = i
    out = [None] * len(sites)
    blocks = defaultdict(list)
    opener = gzip.open if path.endswith(".gz") else open
    with opener(DATA / path, "rt") as f:
        for line in f:
            if line[0] == "#":
                continue
            q = line.split("\t", 10)
            c = q[0].removeprefix("chr")
            if c not in lifted:
                continue
            pos = int(q[1])
            gt = q[9].split(":", 1)[0].replace("|", "/").split("/")
            if q[4] in (".", "<NON_REF>", "<*>"):
                if gt[0] == "0":
                    end = next((int(x[4:]) for x in q[7].split(";") if x.startswith("END=")), pos)
                    blocks[c].append((pos, end))
                continue
            i = lifted[c].get(pos)
            if i is None or "." in gt or len(gt) != 2:
                continue
            alleles = [q[3]] + q[4].split(",")
            g = [alleles[int(x)] for x in gt]
            if all(len(x) == 1 for x in g):
                out[i] = "".join(g)
    regions = defaultdict(list)
    if bed:
        opener = gzip.open if bed.endswith(".gz") else open
        with opener(DATA / bed, "rt") as f:
            for line in f:
                q = line.split("\t")
                regions[q[0].removeprefix("chr")].append((int(q[1]) + 1, int(q[2])))
    for c, positions in lifted.items():
        spans = sorted(blocks[c]) if blocks[c] else sorted(regions[c])
        starts = [s for s, _ in spans]
        for pos, i in positions.items():
            if out[i] is not None:
                continue
            ref = sites[i][2]
            if spans:
                k = bisect.bisect_right(starts, pos) - 1
                if k >= 0 and spans[k][1] >= pos:
                    out[i] = ref + ref
            elif assume_reference:
                out[i] = ref + ref
    return out


MIN_MB, MIN_SNPS, MAX_HET, MAX_GAP = 3.0, 150, 2, 1_000_000


def find_roh(df):
    runs = []
    for ch in [str(i) for i in range(1, 23)]:
        sub = df[df.chrom == ch].sort_values("pos")
        pos = sub.pos.to_numpy()
        het = [len(g) == 2 and g[0] != g[1] for g in sub.genotype.to_numpy()]
        start, hets = 0, []

        def close(a, b):
            if b > a and pos[b] - pos[a] >= MIN_MB * 1e6 and b - a + 1 >= MIN_SNPS:
                runs.append(dict(chrom=ch, start=int(pos[a]), end=int(pos[b]), length_mb=round((pos[b] - pos[a]) / 1e6, 2), snps=b - a + 1))

        for i, h in enumerate(het):
            if i > start and pos[i] - pos[i - 1] > MAX_GAP:
                close(start, i - 1)
                start, hets = i, []
            if h:
                hets.append(i)
                if len(hets) > MAX_HET:
                    close(start, hets[0] - 1)
                    start = hets[0] + 1
                    hets = hets[1:]
        if len(pos):
            close(start, len(pos) - 1)
    return pd.DataFrame(runs, columns=["chrom", "start", "end", "length_mb", "snps"])


def summary(df):
    r = find_roh(df) if len(df) else pd.DataFrame()
    if r.empty:
        return {"runs": 0, "total_mb": 0.0, "segments": []}
    return {"runs": int(len(r)), "total_mb": round(float(r.length_mb.sum()), 1), "segments": [(str(a.chrom), int(a.start), int(a.end), float(a.length_mb), int(a.snps)) for a in r.itertuples()]}


def overlap(a, b):
    total = 0
    for c, s, e, *_ in a:
        for c2, s2, e2, *_ in b:
            if c == c2:
                total += max(0, min(e, e2) - max(s, s2))
    return round(total / 1e6, 1)


def main():
    sites = common_sites()
    chain = Chain(CHAIN)
    people = {
        "A": {"genome": ("openhumans/person-a/wgs-30x-2.vcf", False, None), "chips": [("23andMe v5", "openhumans/person-a/chip-23andme-v5.txt", "a-v5"), ("AncestryDNA", "openhumans/person-a/chip-ancestrydna.txt", "a-anc")]},
        "B": {"genome": ("openhumans/person-b/wgs-nebula.vcf.gz", True, None), "chips": [("23andMe v5", "openhumans/person-b/chip-23andme-2018.txt", "b-v5")]},
        "C": {"genome": ("openhumans/person-c/wgs-giab-benchmark-grch38.vcf.gz", False, "openhumans/person-c/wgs-giab-benchmark-grch38.bed"), "chips": [("23andMe v3", "openhumans/person-c/chip-23andme-2016.header-restored.txt", "c-v3")]},
    }
    result = {"common_sites": len(sites)}
    for person, spec in people.items():
        path, assume_reference, bed = spec["genome"]
        g = summary(frame(sites, genome(sites, path, chain, assume_reference, bed)))
        entry = {"genome": g, "chips": {}}
        for label, path, prefix in spec["chips"]:
            raw = summary(raw_chip_frame(path))
            imp = summary(frame(sites, imputed(sites, prefix)))
            entry["chips"][label] = {"raw_chip": {k: raw[k] for k in ("runs", "total_mb")} | {"overlap_with_genome_mb": overlap(raw["segments"], g["segments"])}, "imputed_common_sites": {k: imp[k] for k in ("runs", "total_mb")} | {"overlap_with_genome_mb": overlap(imp["segments"], g["segments"])}}
        result[person] = entry
        print(person, json.dumps({"genome": {k: g[k] for k in ("runs", "total_mb")}, "chips": entry["chips"]}), flush=True)
    OUT.write_text(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
