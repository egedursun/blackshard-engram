import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "pgx" / "ca"
OUT = ROOT / "data" / "pgx" / "pgx-annotations.tsv"
REPORT = ROOT / "results" / "stage8-pgx.json"
LEVELS = {"1A", "1B", "2A", "2B", "3"}
COMPLEMENT = str.maketrans("ACGT", "TGCA")
CHIPS = {
    "a-23andme-v5": "openhumans/person-a/chip-23andme-v5.txt",
    "a-ancestrydna": "openhumans/person-a/chip-ancestrydna.txt",
    "b-23andme-v5": "openhumans/person-b/chip-23andme-2018.txt",
    "c-23andme-v3": "openhumans/person-c/chip-23andme-2016.header-restored.txt",
}
GENOME = "openhumans/person-a/wgs-30x-2.vcf"


def annotations():
    notes = {r["Clinical Annotation ID"]: r for r in csv.DictReader(open(SOURCE / "clinical_annotations.tsv"), delimiter="\t")}
    keep = {k: v for k, v in notes.items() if v["Level of Evidence"] in LEVELS}
    texts = defaultdict(dict)
    for r in csv.DictReader(open(SOURCE / "clinical_ann_alleles.tsv"), delimiter="\t"):
        if r["Clinical Annotation ID"] in keep:
            texts[r["Clinical Annotation ID"]][r["Genotype/Allele"]] = r["Annotation Text"]
    return keep, texts


def chip(path):
    calls = {}
    for line in open(ROOT / "data" / path, errors="replace"):
        if not line.startswith("rs"):
            continue
        parts = line.replace(",", "\t").replace('"', "").split()
        if len(parts) >= 4:
            calls[parts[0]] = parts[3] + parts[4] if len(parts) >= 5 and len(parts[3]) == 1 else parts[3]
    return calls


def genome(path, wanted):
    calls = {}
    for line in open(ROOT / "data" / path):
        if line.startswith("#"):
            continue
        parts = line.split("\t", 10)
        if parts[2] not in wanted or parts[4] == ".":
            continue
        alleles = [parts[3]] + parts[4].split(",")
        gt = parts[9].split(":", 1)[0].replace("|", "/").split("/")
        if "." in gt or any(len(alleles[int(g)]) != 1 for g in gt):
            continue
        calls[parts[2]] = "".join(sorted(alleles[int(g)] for g in gt))
    return calls


def main():
    keep, texts = annotations()
    rows = []
    for nid, note in keep.items():
        variant = note["Variant/Haplotypes"]
        for genotype, text in texts.get(nid, {}).items():
            rows.append([nid, variant, note["Gene"], note["Level of Evidence"], note["Phenotype Category"], note["Drug(s)"], note["Phenotype(s)"], genotype, text])
    with open(OUT, "w", newline="") as f:
        w = csv.writer(f, delimiter="\t")
        w.writerow(["annotation_id", "variant", "gene", "level", "category", "drugs", "phenotypes", "genotype", "text"])
        w.writerows(rows)
    alleles = defaultdict(set)
    for nid, note in keep.items():
        if re.fullmatch(r"rs\d+", note["Variant/Haplotypes"]):
            for g in texts.get(nid, {}):
                if re.fullmatch(r"[ACGT]{1,2}", g):
                    alleles[note["Variant/Haplotypes"]].update(g)
    report = {
        "annotations": len(keep),
        "by_level": dict(sorted(Counter(n["Level of Evidence"] for n in keep.values()).items())),
        "genes": len({g for n in keep.values() for g in n["Gene"].split(";") if g}),
        "drugs": len({n["Drug(s)"] for n in keep.values()}),
        "snp_annotations_with_genotypes": len(alleles),
        "chips": {},
    }
    genome_calls = genome(GENOME, set(alleles))
    for run, path in CHIPS.items():
        calls = chip(path)
        strand = Counter()
        concord = Counter()
        for rs, known in alleles.items():
            call = calls.get(rs)
            if not call or call in ("--", "00") or not re.fullmatch(r"[ACGT]{1,2}", call):
                continue
            seen = set(call)
            if seen <= known:
                strand["same strand"] += 1
            elif set(call.translate(COMPLEMENT)) <= known:
                strand["opposite strand"] += 1
            else:
                strand["allele not in annotation"] += 1
            if run.startswith("a-") and rs in genome_calls:
                concord["agree" if "".join(sorted(call)) == genome_calls[rs] else "differ"] += 1
        report["chips"][run] = {"typed": sum(strand.values()), "strand": dict(strand), "vs_genome_variant_sites": dict(concord)}
    REPORT.write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
