import csv
import gzip
from pathlib import Path

import numpy as np

POPULATIONS = ["AFR", "AMR", "EAS", "EUR", "SAS"]
BANDS = ["very_low", "low", "average", "high", "very_high"]


def traits(pack):
    with open(Path(pack["pgs"]) / "traits.tsv", newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def reference(pack):
    table = {}
    with open(Path(pack["pgs"]) / "reference.tsv", newline="") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            table[(r["pgs_id"], r["population"])] = {"index": int(r["index"]), "used": int(r["variants_used"]), "total": int(r["variants_in_file"]), "cuts": [float(r[f"p{c}"]) for c in (20, 40, 60, 80)]}
    return table


def chromosome(pack, chrom, dosage_at, count):
    total = np.zeros(count)
    found = np.zeros(count, dtype=np.int64)
    with gzip.open(Path(pack["pgs"]) / "weights" / f"chr{chrom}.tsv.gz", "rt") as f:
        next(f)
        for line in f:
            pos, _, ref, alt, weights = line.rstrip("\n").split("\t")
            d = dosage_at(int(pos), ref, alt)
            if d is None:
                continue
            for item in weights.split(","):
                k, w = item.split(":")
                k = int(k)
                total[k] += float(w) * d
                found[k] += 1
    return total, found


def band(value, cuts):
    for i, c in enumerate(cuts):
        if value < c:
            return BANDS[i]
    return BANDS[-1]


def results(pack, total, found, population):
    ref = reference(pack)
    out = []
    for row in traits(pack):
        entry = ref.get((row["pgs_id"], population))
        if entry is None:
            continue
        k = entry["index"]
        share = found[k] / entry["used"] if entry["used"] else 0.0
        out.append({
            "trait": row["trait"],
            "category": row["category"],
            "pgs_id": row["pgs_id"],
            "band": band(total[k], entry["cuts"]),
            "strength": row["strength"],
            "metric": row["metric"],
            "metric_value": float(row["value"]),
            "evaluated_in": row["eval_ancestry"],
            "variants_in_score": entry["total"],
            "variants_read": int(found[k]),
            "share_of_usable_variants_read": round(float(share), 3),
            "compared_with": population,
            "grade_basis": row.get("grade_basis", ""),
        })
    return out
