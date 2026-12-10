import csv
from pathlib import Path


def notable(pack, genome):
    out = []
    with open(Path(pack["tables"]) / "gwas-notable-variants.tsv", newline="") as f:
        for r in csv.DictReader(f, delimiter="\t"):
            if not r.get("pos37"):
                continue
            key = genome.rsids.get(r["SNPS"]) or (r["chrom37"], int(r["pos37"]))
            g = genome.genotype(*key)
            if g is None and genome.absent_is_reference and r.get("ref37") and key not in genome.nocalls:
                g = r["ref37"] * genome.ploidy(key[0])
            if g is None:
                continue
            copies = g.count(r["risk_allele"])
            if copies == 0:
                continue
            out.append({
                "trait": r["MAPPED_TRAIT"],
                "variant": r["SNPS"],
                "gene": r["MAPPED_GENE"],
                "risk_allele": r["risk_allele"],
                "genotype": g,
                "copies": copies,
                "odds_ratio": float(r["effect"]),
                "confidence_interval": r["95% CI (TEXT)"],
                "p_value": r["P-VALUE"],
                "strength": r["strength"],
                "has_polygenic_score": r["has_pgs"] == "True",
                "study": r["STUDY ACCESSION"],
                "pubmed": r["PUBMEDID"],
            })
    return out
