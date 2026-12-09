import bisect
import csv
import gzip
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PKG = DATA / "venv" / "lib" / "python3.12" / "site-packages" / "gnomancer" / "data" / "pgs"
OUT = ROOT / "results" / "stage4-pgs.json"
POP = "EUR"
PAIRS = [
    ("A 23andMe v5", "openhumans/person-a/chip-23andme-v5.txt", "a-wgs"),
    ("A AncestryDNA", "openhumans/person-a/chip-ancestrydna.txt", "a-wgs"),
    ("B 23andMe v5", "openhumans/person-b/chip-23andme-2018.txt", "b-wgs"),
    ("C 23andMe v3", "openhumans/person-c/chip-23andme-2016.header-restored.txt", "c-wgs"),
]


def read_chip(path):
    calls = {}
    for line in open(DATA / path, errors="replace"):
        if line.startswith("#"):
            continue
        parts = line.replace(",", "\t").replace('"', "").split()
        if len(parts) == 5:
            g = (parts[3] + parts[4]).upper()
        elif len(parts) == 4:
            g = parts[3].upper()
        else:
            continue
        calls[parts[0]] = g
        if parts[2].isdigit():
            calls[(parts[1], int(parts[2]))] = g
    return calls


def rsid_of(pid):
    out = {}
    with gzip.open(DATA / "pgs" / f"{pid}_hmPOS_GRCh38.txt.gz", "rt") as f:
        rows = csv.DictReader((l for l in f if not l.startswith("#")), delimiter="\t")
        for r in rows:
            if r.get("hm_pos"):
                keys = [k for k in (r.get("hm_rsID"), r.get("rsID")) if k]
                if r.get("chr_position", "").isdigit():
                    keys.append((r["chr_name"], int(r["chr_position"])))
                out[(r["hm_chr"], int(r["hm_pos"]))] = keys
    return out


def variants(pid):
    with open(PKG / f"{pid}.tsv", newline="") as f:
        return list(csv.DictReader((l for l in f if not l.startswith("#")), delimiter="\t"))


def flip(a):
    return {"A": "T", "T": "A", "C": "G", "G": "C"}.get(a, a)


def chip_score(pid, meta, calls):
    ids = rsid_of(pid)
    total = var_observed = 0.0
    typed = 0
    vs = variants(pid)
    for v in vs:
        w = float(v["weight"])
        p_eff = float(v[f"af_{POP}"])
        g = next((calls[k] for k in ids.get((v["chrom"], int(v["pos"])), []) if k in calls), "")
        alleles = {v["ref"], v["alt"]}
        if len(g) == 2 and set(g) <= alleles:
            dosage = g.count(v["effect"])
        elif len(g) == 2 and {flip(c) for c in g} <= alleles and alleles != {"A", "T"} and alleles != {"C", "G"}:
            dosage = "".join(flip(c) for c in g).count(v["effect"])
        else:
            total += 2 * p_eff * w
            continue
        typed += 1
        total += dosage * w
        var_observed += 2 * p_eff * (1 - p_eff) * w * w
    ref = meta["reference"][POP]
    scores = ref["scores"]
    naive = 100 * (bisect.bisect_left(scores, total) + bisect.bisect_right(scores, total)) / (2 * len(scores))
    mean = ref["mean"]
    adjusted = 100 * 0.5 * (1 + math.erf((total - mean) / math.sqrt(2 * var_observed))) if var_observed else None
    return {"typed": typed, "variants": len(vs), "score": round(total, 4), "naive_percentile": round(naive, 1), "adjusted_percentile": round(adjusted, 1) if adjusted is not None else None}


def main():
    index = json.loads((PKG / "index.json").read_text())
    report = []
    for name, chip, wgs in PAIRS:
        calls = read_chip(chip)
        truth = {r["id"]: r for r in json.loads((DATA / "runs" / wgs / "summary.json").read_text())["polygenic"]["results"]}
        for pid, meta in index.items():
            t = truth.get(pid) or {}
            c = chip_score(pid, meta, calls)
            report.append({"chip": name, "score": pid, "label": meta["label"], **c, "wgs_percentile": t.get("percentile"), "wgs_population": t.get("population")})
    OUT.write_text(json.dumps(report, indent=1))
    for r in report:
        print(f"{r['chip']:14} {r['label'][:24]:24} typed {r['typed']:3}/{r['variants']:3}  chip naive {r['naive_percentile']:5}  adjusted {r['adjusted_percentile']}  | wgs {r['wgs_percentile']} ({r['wgs_population']})")


if __name__ == "__main__":
    main()
