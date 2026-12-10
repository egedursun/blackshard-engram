import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUTO = ROOT / "results" / "pgs-traits-clean.tsv"
REVIEW = ROOT / "results" / "pgs-grade-review.tsv"
REFERENCE = ROOT / "data" / "pack" / "pgs" / "reference.tsv"
OUT = ROOT / "results" / "pgs-traits-final.tsv"
LOWER = {"strong": "moderate", "moderate": "weak", "weak": "weak"}
MIN_COVERAGE = 0.5


def main():
    review = {r["trait"]: r for r in csv.DictReader(open(REVIEW), delimiter="\t")}
    coverage = {}
    for r in csv.DictReader(open(REFERENCE), delimiter="\t"):
        coverage[r["pgs_id"]] = int(r["variants_used"]) / max(int(r["variants_in_file"]), 1)
    rows = []
    for r in csv.DictReader(open(AUTO), delimiter="\t"):
        change = review.get(r["trait"])
        if change and change["action"] == "drop":
            continue
        basis = "automatic"
        if change:
            r["metric"], r["value"], r["strength"], basis = change["metric"], change["value"], change["strength"], change["basis"]
        share = coverage[r["pgs_id"]]
        if share < MIN_COVERAGE:
            r["strength"] = LOWER[r["strength"]]
            basis += f"; one grade lower: only {share:.0%} of the score's variants are in the reference panel"
        r["panel_coverage"] = round(share, 3)
        r["grade_basis"] = basis
        rows.append(r)
    with open(OUT, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()), delimiter="\t")
        w.writeheader()
        w.writerows(rows)
    counts = {}
    for r in rows:
        counts[r["strength"]] = counts.get(r["strength"], 0) + 1
    print(len(rows), counts, "lowered for coverage:", sum("one grade lower" in r["grade_basis"] for r in rows))


if __name__ == "__main__":
    main()
