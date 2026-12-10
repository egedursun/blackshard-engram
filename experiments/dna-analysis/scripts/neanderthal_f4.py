import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_aadr as aadr
import ancestry_em as base

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results" / "stage12-neanderthal.json"
ARCHAIC = {"altai": "AltaiNeanderthal.DG", "vindija": "Vindija.DG", "chimp": "Chimp.REF"}
TESTS = ("French", "English", "Spanish", "Sardinian", "Russian", "Turkish", "Iranian", "Druze", "Han", "Japanese", "Papuan", "Karitiana", "Yoruba", "YRI", "Mandenka", "Biaka")
PER_GROUP = 8
BLOCK = 5_000_000


def freq(g):
    return np.where(g >= 0, g / 2.0, np.nan)


def ratio(x, mbuti, altai, vindija, chimp, blocks):
    ok = ~(np.isnan(x) | np.isnan(mbuti) | np.isnan(altai) | np.isnan(vindija) | np.isnan(chimp))
    num = (altai - chimp) * (x - mbuti)
    den = (altai - chimp) * (vindija - mbuti)
    n, d = np.where(ok, num, 0), np.where(ok, den, 0)
    est = n.sum() / d.sum()
    ids = np.unique(blocks[ok])
    loo = np.array([(n.sum() - n[blocks == b].sum()) / (d.sum() - d[blocks == b].sum()) for b in ids])
    se = np.sqrt((len(ids) - 1) / len(ids) * ((loo - loo.mean()) ** 2).sum())
    return float(est), float(se), int(ok.sum())


def main():
    groups = aadr.modern_groups()
    wanted = {s for s, (g, _) in groups.items() if g == "Mbuti"}
    chosen = {}
    for s, (g, _) in groups.items():
        if g in TESTS and sum(v == g for v in chosen.values()) < PER_GROUP:
            chosen[s] = g
    every = {(l.split()[1], int(l.split()[3])) for l in open(f"{aadr.PREFIX}.snp")}
    samples, sites, g = aadr.read_geno(every, wanted | set(chosen) | set(ARCHAIC.values()))
    col = {s: i for i, s in enumerate(samples)}
    mb = [col[s] for s in wanted]
    mbuti = np.nanmean(np.where(g[:, mb] >= 0, g[:, mb] / 2.0, np.nan), axis=1)
    arch = {k: freq(g[:, col[v]]) for k, v in ARCHAIC.items()}
    blocks = np.array([int(c) * 1000 + p // BLOCK for c, p, _, _ in sites])
    chip = set(base.read_chip(base.DATA / base.CHIPS["A 23andMe v5"]))
    on_chip = np.array([(c, p) in chip for c, p, _, _ in sites])
    rows = []
    for s, grp in chosen.items():
        x = freq(g[:, col[s]])
        full = ratio(x, mbuti, arch["altai"], arch["vindija"], arch["chimp"], blocks)
        sub = ratio(np.where(on_chip, x, np.nan), mbuti, arch["altai"], arch["vindija"], arch["chimp"], blocks)
        rows.append({"group": grp, "all_sites": round(full[0] * 100, 2), "all_se": round(full[1] * 100, 2), "chip_sites": round(sub[0] * 100, 2), "chip_se": round(sub[1] * 100, 2), "chip_n": sub[2]})
    summary = {}
    for grp in TESTS:
        r = [x for x in rows if x["group"] == grp]
        if r:
            summary[grp] = {k: round(float(np.mean([x[k] for x in r])), 2) for k in ("all_sites", "all_se", "chip_sites", "chip_se")} | {"people": len(r)}
    corr = float(np.corrcoef([x["all_sites"] for x in rows], [x["chip_sites"] for x in rows])[0, 1])
    OUT.write_text(json.dumps({"sites": len(sites), "chip_sites": int(on_chip.sum()), "per_group": summary, "chip_vs_all_correlation": round(corr, 3), "people": rows}, indent=1))
    print("sites", len(sites), "chip", int(on_chip.sum()), "corr", round(corr, 3))
    for k, v in summary.items():
        print(k, v)


if __name__ == "__main__":
    main()
