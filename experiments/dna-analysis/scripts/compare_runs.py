import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUNS = ROOT / "data" / "runs"
OUT = ROOT / "results" / "stage3-concordance.json"

PAIRS = [
    ("A 23andMe v5", "a-23andme-v5", "a-wgs"),
    ("A AncestryDNA", "a-ancestrydna", "a-wgs"),
    ("B 23andMe v5", "b-23andme-v5", "b-wgs"),
    ("C 23andMe v3", "c-23andme-v3-restored", "c-wgs"),
    ("Corpas 23andMe v2", "corpas-23andme-v2", "corpas-wgs"),
]

CHIPS = {
    "a-23andme-v5": "openhumans/person-a/chip-23andme-v5.txt",
    "a-ancestrydna": "openhumans/person-a/chip-ancestrydna.txt",
    "b-23andme-v5": "openhumans/person-b/chip-23andme-2018.txt",
    "c-23andme-v3-restored": "openhumans/person-c/chip-23andme-2016.header-restored.txt",
    "corpas-23andme-v2": "corpas/chip-23andme-v2.txt",
}

MISSING = {"", "--", "00", "NA", "n/a", "no call", "not typed"}


def rows(run, name):
    path = RUNS / run / name
    if not path.exists():
        return []
    with open(path, newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def summary(run):
    return json.loads((RUNS / run / "summary.json").read_text())


def chip_rsids(run):
    ids = set()
    with open(ROOT / "data" / CHIPS[run], errors="replace") as f:
        for line in f:
            if line.startswith("#") or not line.strip():
                continue
            first = line.replace(",", "\t").split("\t", 1)[0].strip().strip('"')
            ids.add(first)
    return ids


def markers(chip, wgs):
    w = {r["rsid"]: r for r in rows(wgs, "marker-panel.tsv")}
    measured = agree = 0
    differ = []
    for r in rows(chip, "marker-panel.tsv"):
        other = w.get(r["rsid"])
        if r["genotype"].strip() in MISSING or other is None or other["genotype"].strip() in MISSING:
            continue
        if "/" not in r["effect_count"] or "/" not in other["effect_count"]:
            continue
        measured += 1
        if r["effect_count"] == other["effect_count"]:
            agree += 1
        else:
            differ.append({"rsid": r["rsid"], "gene": r["gene"], "label": r["label"], "chip": r["genotype"], "wgs": other["genotype"], "wgs_basis": other.get("basis", "")})
    total = len(rows(chip, "marker-panel.tsv"))
    return {"panel": total, "measured_both": measured, "agree": agree, "differ": differ}


def clinvar(chip, wgs):
    chip_hits = rows(chip, "clinvar-hits.tsv")
    wgs_hits = rows(wgs, "clinvar-hits.tsv")
    wgs_ids = {h["rsid"] for h in wgs_hits} | {h["variant"].split(":")[-1] for h in wgs_hits}
    typed = chip_rsids(chip)
    out = {"chip_hits": len(chip_hits), "confirmed": [], "not_in_wgs": [], "wgs_only_typed_on_chip": [], "wgs_only_not_on_chip": 0}
    for h in chip_hits:
        key = h["variant"].split(":")[-1]
        entry = {"rsid": h["rsid"], "gene": h["gene"], "significance": h["significance"], "stars": h["stars"], "alt_af": h["alt_af"], "genotype": h["genotype"]}
        (out["confirmed"] if h["rsid"] in wgs_ids or key in wgs_ids else out["not_in_wgs"]).append(entry)
    chip_ids = {h["rsid"] for h in chip_hits}
    for h in wgs_hits:
        if h["rsid"] in chip_ids:
            continue
        if h["rsid"] in typed:
            out["wgs_only_typed_on_chip"].append({"rsid": h["rsid"], "gene": h["gene"], "significance": h["significance"]})
        else:
            out["wgs_only_not_on_chip"] += 1
    return out


def pharmcat(chip, wgs):
    w = {r["gene"]: r for r in rows(wgs, "pharmcat-calls.tsv")}
    genes = []
    for r in rows(chip, "pharmcat-calls.tsv"):
        other = w.get(r["gene"])
        if other is None:
            continue
        genes.append({
            "gene": r["gene"],
            "chip": r["diplotype"],
            "wgs": other["diplotype"],
            "same_diplotype": r["diplotype"] == other["diplotype"],
            "chip_phenotype": r["phenotype"],
            "wgs_phenotype": other["phenotype"],
            "same_phenotype": r["phenotype"] == other["phenotype"],
            "chip_typed": r["typed"],
            "wgs_typed": other["typed"],
        })
    return {"genes": len(genes), "same_diplotype": sum(g["same_diplotype"] for g in genes), "same_phenotype": sum(g["same_phenotype"] for g in genes), "detail": genes}


def ancestry_markers():
    base = Path.home() / ".ezancestry" / "data" / "aisnps"
    sets = {}
    for name in ("kidd", "seldin"):
        path = base / f"{name}.aisnp.txt"
        if path.exists():
            sets[name] = {line.split()[0] for line in path.read_text().splitlines() if line.startswith("rs")}
    return sets


def main():
    aisnps = ancestry_markers()
    report = []
    for label, chip, wgs in PAIRS:
        a, b = summary(chip), summary(wgs)
        typed = chip_rsids(chip)
        report.append({
            "pair": label,
            "chip_run": chip,
            "wgs_run": wgs,
            "markers": markers(chip, wgs),
            "clinvar": clinvar(chip, wgs),
            "pharmcat": pharmcat(chip, wgs),
            "mt": {"chip": (a.get("mt") or {}).get("haplogroup"), "wgs": (b.get("mt") or {}).get("haplogroup")},
            "ancestry": {
                "chip": [(a.get("ancestry") or {}).get(k) for k in ("superpopulation_code", "population_code")],
                "wgs": [(b.get("ancestry") or {}).get(k) for k in ("superpopulation_code", "population_code")],
                "aisnps_on_chip": {k: f"{len(v & typed)}/{len(v)}" for k, v in aisnps.items()},
            },
        })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(report, indent=1, ensure_ascii=False))
    for r in report:
        m, c, p = r["markers"], r["clinvar"], r["pharmcat"]
        print(f"== {r['pair']}")
        print(f"  markers: {m['agree']}/{m['measured_both']} agree (panel {m['panel']})" + (f"; differ: {[(d['rsid'], d['gene'], d['chip'], d['wgs'], d['wgs_basis']) for d in m['differ']]}" if m["differ"] else ""))
        print(f"  clinvar: chip hits {c['chip_hits']}, confirmed by WGS {len(c['confirmed'])}, not in WGS {len(c['not_in_wgs'])}, WGS-only but typed on chip {len(c['wgs_only_typed_on_chip'])}, WGS-only not on chip {c['wgs_only_not_on_chip']}")
        print(f"  pharmcat: {p['same_diplotype']}/{p['genes']} same diplotype, {p['same_phenotype']}/{p['genes']} same phenotype")
        print(f"  mt: chip {r['mt']['chip']} | wgs {r['mt']['wgs']}")
        print(f"  ancestry: chip {r['ancestry']['chip']} | wgs {r['ancestry']['wgs']} | AISNPs on chip {r['ancestry']['aisnps_on_chip']}")
    print(f"written {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    sys.exit(main())
