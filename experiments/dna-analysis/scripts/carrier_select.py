import csv
import gzip
import json
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GENCC = ROOT / "data" / "carrier" / "gencc.tsv"
CLINVAR = ROOT / "data" / "mirror" / "dna" / "clinvar" / "2026-12-08" / "clinvar_GRCh37.vcf.gz"
RUNS = ROOT / "data" / "runs"
GENES_OUT = ROOT / "results" / "carrier-genes.tsv"
OUT = ROOT / "results" / "stage7-carrier.json"
EVIDENCE = {"Definitive", "Strong", "Moderate"}
RECESSIVE = {"Autosomal recessive": "AR", "X-linked recessive": "XL", "X-linked": "XL"}
DOMINANT = {"Autosomal dominant", "Semidominant"}
STARS = {
    "practice_guideline": 4,
    "reviewed_by_expert_panel": 3,
    "criteria_provided,_multiple_submitters,_no_conflicts": 2,
    "criteria_provided,_single_submitter": 1,
}
EVIDENCE_LEVEL = {4: "expert", 3: "expert", 2: "multiple labs", 1: "single lab"}
CHIPS = {
    "a-23andme-v5": "openhumans/person-a/chip-23andme-v5.txt",
    "a-ancestrydna": "openhumans/person-a/chip-ancestrydna.txt",
    "b-23andme-v5": "openhumans/person-b/chip-23andme-2018.txt",
    "c-23andme-v3-restored": "openhumans/person-c/chip-23andme-2016.header-restored.txt",
}
PAIRS = {
    "a-23andme-v5": "a-wgs",
    "a-ancestrydna": "a-wgs",
    "b-23andme-v5": "b-wgs",
    "c-23andme-v3-restored": "c-wgs",
    "corpas-23andme-v2": "corpas-wgs",
}


def gene_table():
    genes = defaultdict(lambda: {"modes": set(), "diseases": set(), "submitters": set(), "dominant": False})
    for row in csv.DictReader(open(GENCC), delimiter="\t"):
        if row["classification_title"] not in EVIDENCE:
            continue
        gene = genes[row["gene_symbol"]]
        if row["moi_title"] in RECESSIVE:
            gene["modes"].add(RECESSIVE[row["moi_title"]])
            gene["diseases"].add(row["disease_title"])
            gene["submitters"].add(row["submitter_title"])
        elif row["moi_title"] in DOMINANT:
            gene["dominant"] = True
    return {k: v for k, v in genes.items() if v["modes"]}


def info(field):
    return dict(x.split("=", 1) for x in field.split(";") if "=" in x)


def pathogenic(sig):
    parts = set(sig.split("|")[0].split("/"))
    return bool(parts & {"Pathogenic", "Likely_pathogenic"}) and not (parts & {"Benign", "Likely_benign", "Uncertain_significance"})


def clinvar(genes):
    out = {}
    with gzip.open(CLINVAR, "rt") as f:
        for line in f:
            if line.startswith("#"):
                continue
            chrom, pos, vid, ref, alt, _, _, field = line.rstrip("\n").split("\t")[:8]
            i = info(field)
            if not pathogenic(i.get("CLNSIG", "")):
                continue
            symbols = {g.split(":")[0] for g in i.get("GENEINFO", "").split("|") if g}
            hit = symbols & genes.keys()
            if not hit:
                continue
            stars = STARS.get(i.get("CLNREVSTAT", ""), 0)
            if stars == 0:
                continue
            rs = i.get("RS")
            out[f"{chrom}:{pos}:{ref}:{alt}"] = {
                "rsid": f"rs{rs}" if rs else None,
                "gene": sorted(hit)[0],
                "stars": stars,
                "evidence": EVIDENCE_LEVEL[stars],
                "snv": len(ref) == 1 and len(alt) == 1,
                "alt": alt,
                "af": max([float(i[k]) for k in ("AF_ESP", "AF_EXAC", "AF_TGP") if k in i] or [0.0]),
            }
    return out


def chip_genotypes(path):
    calls = defaultdict(list)
    for line in open(ROOT / "data" / path, errors="replace"):
        if line.startswith("#") or not (line.startswith("rs") or line.startswith("i")):
            continue
        parts = line.replace(",", "\t").replace('"', "").split()
        if len(parts) < 4:
            continue
        genotype = parts[3] + parts[4] if len(parts) >= 5 and len(parts[3]) == 1 else parts[3]
        calls[f"{parts[1]}:{parts[2]}"].append((parts[0], genotype))
    return calls


def wgs_hits(run):
    rows = csv.DictReader(open(RUNS / run / "clinvar-hits.tsv"), delimiter="\t")
    return {r["rsid"] for r in rows}


def band(af):
    if af == 0:
        return "no frequency"
    if af < 1e-4:
        return "<0.01%"
    if af < 1e-3:
        return "0.01-0.1%"
    return ">=0.1%"


def main():
    genes = gene_table()
    with open(GENES_OUT, "w", newline="") as f:
        w = csv.writer(f, delimiter="\t")
        w.writerow(["gene", "inheritance", "also_dominant", "diseases", "submitters"])
        for name in sorted(genes):
            g = genes[name]
            w.writerow([name, ",".join(sorted(g["modes"])), g["dominant"], " | ".join(sorted(g["diseases"])), len(g["submitters"])])
    variants = clinvar(genes)
    by_site = defaultdict(list)
    for key, v in variants.items():
        chrom, pos = key.split(":")[:2]
        by_site[f"{chrom}:{pos}"].append(v)
    result = {
        "genes": len(genes),
        "genes_ar": sum("AR" in g["modes"] for g in genes.values()),
        "genes_x": sum("XL" in g["modes"] for g in genes.values()),
        "genes_also_dominant": sum(g["dominant"] for g in genes.values()),
        "variants": len(variants),
        "variants_by_evidence": dict(Counter(v["evidence"] for v in variants.values())),
        "variants_snv": sum(v["snv"] for v in variants.values()),
        "chips": {},
    }
    confirmed, total = Counter(), Counter()
    for run, path in CHIPS.items():
        calls = chip_genotypes(path)
        typed = [site for site in by_site if site in calls]
        carried = []
        for site in typed:
            for probe, genotype in calls[site]:
                match = [v for v in by_site[site] if v["snv"] and v["alt"] in genotype]
                if match:
                    carried.append((probe, genotype, max(match, key=lambda v: v["stars"])))
        truth = wgs_hits(PAIRS[run])
        rows = []
        for probe, genotype, v in carried:
            ok = bool({probe, v["rsid"]} & truth)
            copies = genotype.count(v["alt"])
            rows.append({"probe": probe, "rsid": v["rsid"], "gene": v["gene"], "stars": v["stars"], "af": v["af"], "genotype": genotype, "copies": copies, "in_genome": ok})
            total[f"copies {copies}"] += 1
            confirmed[f"copies {copies}"] += ok
            for key in (f"stars>={min(v['stars'], 2)}", f"af {band(v['af'])}"):
                total[key] += 1
                confirmed[key] += ok
        result["chips"][run] = {
            "carrier_variants_typed": len(typed),
            "carrier_variants_carried": len(carried),
            "confirmed_by_genome": sum(r["in_genome"] for r in rows),
            "carried": rows,
        }
    result["confirmation"] = {k: f"{confirmed[k]}/{total[k]}" for k in sorted(total)}
    OUT.write_text(json.dumps(result, indent=2))
    print(json.dumps({k: v for k, v in result.items() if k != "chips"}, indent=1))
    for run, c in result["chips"].items():
        print(run, c["carrier_variants_typed"], "typed |", c["carrier_variants_carried"], "carried |", c["confirmed_by_genome"], "confirmed")


if __name__ == "__main__":
    main()
