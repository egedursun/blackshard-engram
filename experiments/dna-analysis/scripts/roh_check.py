import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_aadr as aadr
import ancestry_em as base
from gnomancer import roh

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results" / "stage10-roh.json"
HIGH = ("Brahui", "Balochi", "Makrani", "Kalash", "Pathan", "Burusho", "Sindhi_Pakistan", "BedouinA", "BedouinB", "Druze", "Yemeni_Highlands", "Mozabite", "Karitiana", "Mbuti")
PER_GROUP = 6


def frame(sites, column):
    letters = []
    for (chrom, pos, a, b), g in zip(sites, column):
        letters.append(None if g < 0 else (a + a, a + b, b + b)[int(g)])
    return pd.DataFrame({"chrom": [s[0] for s in sites], "pos": [s[1] for s in sites], "genotype": letters})


def total(df):
    r = roh.find_roh(df)
    return round(float(r.length_mb.sum()), 1) if not r.empty else 0.0, int((r.length_mb >= 5).sum()) if not r.empty else 0


def main():
    groups = aadr.modern_groups()
    chosen = {}
    for sample, (g, _) in groups.items():
        if g in HIGH and sum(1 for v in chosen.values() if v == g) < PER_GROUP:
            chosen[sample] = g
    every = {(l.split()[1], int(l.split()[3])) for l in open(f"{aadr.PREFIX}.snp")}
    samples, sites, genotypes = aadr.read_geno(every, set(chosen))
    chips = {"23andMe v5": set(base.read_chip(base.DATA / base.CHIPS["A 23andMe v5"])), "AncestryDNA": set(base.read_chip(base.DATA / base.CHIPS["A AncestryDNA"]))}
    masks = {k: np.array([(c, p) in v for c, p, _, _ in sites]) for k, v in chips.items()}
    rows = []
    for j, s in enumerate(samples):
        full = total(frame(sites, genotypes[:, j]))
        row = {"sample_group": chosen[s], "all_sites_mb": full[0], "all_sites_long": full[1]}
        for k, m in masks.items():
            sub = [x for x, keep in zip(sites, m) if keep]
            t = total(frame(sub, genotypes[m, j]))
            row[f"{k}_mb"], row[f"{k}_long"] = t
        rows.append(row)
    df = pd.DataFrame(rows)
    summary = {"people": len(df), "sites": len(sites), "chip_sites": {k: int(m.sum()) for k, m in masks.items()}}
    for k in chips:
        summary[f"{k}_correlation"] = round(float(np.corrcoef(df.all_sites_mb, df[f"{k}_mb"])[0, 1]), 3)
        summary[f"{k}_mean_ratio"] = round(float((df[f"{k}_mb"] + 1).sum() / (df.all_sites_mb + 1).sum()), 3)
    OUT.write_text(json.dumps({"summary": summary, "people": rows}, indent=1))
    print(json.dumps(summary, indent=1))
    print(df.groupby("sample_group")[["all_sites_mb", "23andMe v5_mb", "AncestryDNA_mb"]].mean().round(0).to_string())


if __name__ == "__main__":
    main()
