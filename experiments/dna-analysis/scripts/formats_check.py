import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import ancestry_em
import numpy as np
import y_poznik

DATA = ROOT / "data"
OUT = ROOT / "results" / "stage6-formats.json"
FILES = {
    "FamilyTreeDNA 2022": "openhumans/formats/ftdna-2022.csv",
    "MyHeritage 2026 (MHv1.0)": "openhumans/formats/myheritage-2026.csv",
    "MyHeritage 2018": "openhumans/formats/myheritage-2018-csv.csv",
    "MyHeritage VCF (user-converted)": "openhumans/formats/myheritage-2026-vcf.vcf",
    "LivingDNA (snps fixture)": "formats/livingdna-snps-fixture.csv",
}


def snps_view(path):
    from snps import SNPs
    s = SNPs(str(path))
    return {"source": s.source, "count": s.count, "build": s.build, "sex": s.determine_sex()}


def main():
    started = time.time()
    v5 = set(ancestry_em.read_chip(DATA / ancestry_em.CHIPS["A 23andMe v5"]))
    samples, sites, genotypes = ancestry_em.load_panel(v5)
    pop_of = {}
    with open(DATA / "1000g" / "samples.panel") as f:
        next(f)
        for line in f:
            s, _, superpop, _ = line.split("\t", 3)
            pop_of[s] = superpop
    keep = [i for i, s in enumerate(samples) if s in pop_of]
    p_all = ancestry_em.freqs(genotypes[:, keep], np.array([pop_of[samples[i]] for i in keep]))
    nodes, snps, ancestral, parent = y_poznik.load_tree()
    truth = y_poznik.labels()
    reference = {}
    import gzip
    with gzip.open(DATA / "1000g" / "chrY-60555-snps.vcf.gz", "rt") as f:
        names = None
        for line in f:
            if line.startswith("##"):
                continue
            if line.startswith("#CHROM"):
                names = line.rstrip("\n").split("\t")[9:]
                continue
            parts = line.rstrip("\n").split("\t")
            pos = int(parts[1])
            alleles = [parts[3]] + parts[4].split(",")
            for s, g in zip(names, parts[9:]):
                gt = g.split(":")[0]
                if gt not in (".", "./."):
                    reference.setdefault(s, {})[pos] = alleles[int(gt[0])]
    report = {}
    for name, rel in FILES.items():
        path = DATA / rel
        entry = {}
        try:
            entry["snps"] = snps_view(path)
        except Exception as e:
            entry["snps"] = {"error": str(e)[:200]}
        calls = ancestry_em.read_chip(path)
        entry["our_reader_rows"] = len(calls)
        q, used = ancestry_em.em(ancestry_em.chip_vector(calls, sites), p_all)
        entry["ancestry"] = {"shares": dict(zip(ancestry_em.POPS, np.round(q, 3).tolist())), "sites_used": used}
        ycalls = {p: a for p, a in y_poznik.chip_y(path).items() if p in snps}
        if len(ycalls) >= 50:
            label, top = y_poznik.nearest(ycalls, reference, truth)
            entry["y"] = {"haplogroup": label, "snps_used": len(ycalls)}
        else:
            entry["y"] = {"haplogroup": None, "snps_used": len(ycalls)}
        report[name] = entry
        print(name, json.dumps(entry, default=str), flush=True)
    OUT.write_text(json.dumps(report, indent=1, default=str))
    print(f"done in {time.time() - started:.0f}s")


if __name__ == "__main__":
    main()
