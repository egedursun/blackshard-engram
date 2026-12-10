import csv
import gzip
from pathlib import Path

STARS = {
    "practice_guideline": 4,
    "reviewed_by_expert_panel": 3,
    "criteria_provided,_multiple_submitters,_no_conflicts": 2,
    "criteria_provided,_single_submitter": 1,
}
EVIDENCE = {4: "expert_panel", 3: "expert_panel", 2: "multiple_labs", 1: "single_lab"}
CONSERVATIVE = {"Benign", "Likely_benign", "Uncertain_significance"}


def info(field):
    out = {}
    for item in field.split(";"):
        if "=" in item:
            k, v = item.split("=", 1)
            out[k] = v
    return out


def conditions(raw):
    seen, out = set(), []
    for part in raw.replace(",", "|").split("|"):
        name = part.replace("_", " ").strip()
        if name and name.lower() not in ("not provided", "not specified") and name.lower() not in seen:
            seen.add(name.lower())
            out.append(name)
    return out


def genes(pack):
    table = {}
    with open(Path(pack["tables"]) / "carrier-genes.tsv", newline="") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            table[r["gene"]] = {"inheritance": r["inheritance"].split(","), "also_dominant": r["also_dominant"] == "True"}
    return table


def scan(pack, genome):
    recessive = genes(pack)
    findings = []
    with gzip.open(pack["clinvar_37"], "rt") as f:
        for line in f:
            if line[0] == "#" or "athogenic" not in line:
                continue
            chrom, pos, vid, ref, alt, _, _, field = line.rstrip("\n").split("\t")[:8]
            if len(ref) != 1 or len(alt) != 1:
                continue
            i = info(field)
            significance = i.get("CLNSIG", "")
            parts = set(significance.split("|")[0].split("/"))
            if not parts & {"Pathogenic", "Likely_pathogenic"} or parts & CONSERVATIVE:
                continue
            stars = STARS.get(i.get("CLNREVSTAT", ""), 0)
            if stars == 0:
                continue
            c = "MT" if chrom in ("MT", "M") else chrom
            p = int(pos)
            g = genome.genotype(c, p)
            if g is None or alt not in g:
                continue
            copies = g.count(alt)
            symbols = [x.split(":")[0] for x in i.get("GENEINFO", "").split("|") if x]
            gene = next((s for s in symbols if s in recessive), symbols[0] if symbols else "")
            mode = recessive.get(gene)
            haploid = genome.ploidy(c) == 1 or len(g) == 1
            carrier = bool(mode) and not haploid and copies == 1 and (c != "X" or genome.sex == "female")
            caution = genome.kind == "chip" and (copies == 2 or (c == "X" and genome.sex == "male") or haploid)
            findings.append({
                "variant": f"rs{i['RS']}" if i.get("RS") else f"{c}:{p}",
                "chrom": c,
                "pos": p,
                "gene": gene,
                "significance": significance.split("|")[0].replace("_", " "),
                "evidence": EVIDENCE[stars],
                "stars": stars,
                "conditions": conditions(i.get("CLNDN", "")),
                "genotype": g,
                "copies": copies,
                "inheritance": mode["inheritance"] if mode else [],
                "also_dominant": bool(mode and mode["also_dominant"]),
                "carrier": carrier,
                "chip_caution": caution,
                "clinvar_id": vid,
            })
    return findings
