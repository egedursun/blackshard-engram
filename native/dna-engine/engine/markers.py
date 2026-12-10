import csv
from pathlib import Path

COMPLEMENT = str.maketrans("ACGT", "TGCA")


def rows(path):
    with open(path, newline="") as f:
        return list(csv.DictReader((line for line in f if not line.startswith("#")), delimiter="\t"))


def evaluate(pack, genome):
    folder = Path(pack["markers"])
    sites = {r["rsid"]: r for r in rows(folder / "sites.tsv")}
    freqs = {r["rsid"]: r for r in rows(folder / "marker_frequencies.tsv")}
    out = []
    for m in rows(folder / "markers.tsv"):
        rsid = m["rsid"]
        key = genome.rsids.get(rsid)
        site = sites.get(rsid)
        if key is None and site and site.get("pos37", "").isdigit():
            key = (site["chrom"], int(site["pos37"]))
        g = genome.genotype(*key) if key else None
        if g is None and key and genome.absent_is_reference and key not in genome.nocalls and site and site.get("ref37"):
            g = site["ref37"] * genome.ploidy(key[0])
        entry = {"rsid": rsid, "category": m["category"], "gene": m["gene"], "label": m["label"], "effect_allele": m["effect"], "genotype": g, "copies": None, "interpretation": None, "note": m.get("note") or None}
        if g:
            effect = m["effect"]
            if effect not in g and effect.translate(COMPLEMENT) in g and {m["ref"], effect} not in ({"A", "T"}, {"C", "G"}):
                effect = effect.translate(COMPLEMENT)
            copies = g.count(effect)
            entry["copies"] = copies
            entry["interpretation"] = m.get(f"interp{min(copies, 2)}") or None
        f = freqs.get(rsid)
        if f:
            entry["effect_allele_frequency"] = {p: float(f[p]) for p in ("AFR", "AMR", "EAS", "EUR", "SAS") if f.get(p) not in (None, "")}
        out.append(entry)
    return out
