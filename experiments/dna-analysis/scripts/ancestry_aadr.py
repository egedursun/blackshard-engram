import json
import multiprocessing as mp
import os
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_em as base

ROOT = Path(__file__).resolve().parent.parent
AADR = ROOT / "data" / "aadr"
PREFIX = AADR / "v66.p1_HO.aadr.patch.PUB"
ANNO = AADR / "v66.p1_HO.aadr.PUB.anno"
OUT = ROOT / "results" / "stage9-ancestry-aadr.json"
MIN_GROUP = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 10
DROP = ("QCremove", "Ignore", "-o", "_o", "Relative", "outlier", "contam", "lowcov")
SHARED = {}
ORDER = "big"


def modern_groups():
    a = pd.read_csv(ANNO, sep="\t", dtype=str, low_memory=False)
    cols = list(a.columns)
    gid, date, group, country = cols[0], cols[10], cols[14], cols[16]
    m = a[a[gid].str.strip().str.endswith(".HO") & (a[date].str.strip() == "0") & a["ASSESSMENT"].str.strip().eq("Pass")]
    m = m[~m[group].apply(lambda g: any(k.lower() in g.lower() for k in DROP))]
    sizes = m[group].value_counts()
    m = m[m[group].isin(sizes[sizes >= MIN_GROUP].index)]
    return {r[gid].strip(): (r[group], r[country]) for _, r in m.iterrows()}


def read_geno(chip_sites, wanted):
    ind = [l.split()[0] for l in open(f"{PREFIX}.ind")]
    snps = [l.split() for l in open(f"{PREFIX}.snp")]
    cols = [i for i, s in enumerate(ind) if s in wanted]
    rowlen = max(48, (len(snps) + 3) // 4)
    keep = np.array([i for i, s in enumerate(snps) if s[1].isdigit() and int(s[1]) <= 22 and (s[1], int(s[3])) in chip_sites and len(s[4]) == 1 and len(s[5]) == 1])
    out = np.empty((len(keep), len(cols)), dtype=np.int8)
    with open(f"{PREFIX}.geno", "rb") as f:
        skip = os.path.getsize(f"{PREFIX}.geno") - rowlen * len(ind)
        header = f.read(skip)
        assert header.startswith(b"TGENO") and 0 < skip <= rowlen, header[:20]
        for c, i in enumerate(cols):
            f.seek(skip + rowlen * i)
            bits = np.unpackbits(np.frombuffer(f.read(rowlen), dtype=np.uint8), bitorder=ORDER).reshape(-1, 2)
            g = (bits[:, 0] * 2 + bits[:, 1] if ORDER == "big" else bits[:, 1] * 2 + bits[:, 0])[keep].astype(np.int8)
            g[g == 3] = -1
            g[g >= 0] = 2 - g[g >= 0]
            out[:, c] = g
    sites = [(snps[i][1], int(snps[i][3]), snps[i][4], snps[i][5]) for i in keep]
    return [ind[c] for c in cols], sites, out


def freqs(genotypes, labels, names):
    out = np.zeros((genotypes.shape[0], len(names)))
    for k, name in enumerate(names):
        g = genotypes[:, labels == name].astype(float)
        mask = g >= 0
        out[:, k] = (np.where(mask, g, 0).sum(1) + 0.5) / (2 * mask.sum(1) + 1)
    return out


def test_one(j):
    q, _ = base.em(SHARED["genotypes"][:, j], SHARED["p"])
    return j, q


def main():
    started = time.time()
    chips = {name: base.read_chip(base.DATA / path) for name, path in base.CHIPS.items() if "Corpas" not in name}
    groups = modern_groups()
    samples, sites, genotypes = read_geno(set(chips["A 23andMe v5"]), set(groups))
    ok = (genotypes >= 0).mean(1) >= 0.9
    af = np.where(genotypes >= 0, genotypes, 0).sum(1) / (2 * np.maximum((genotypes >= 0).sum(1), 1))
    keep = ok & (af >= 0.01) & (af <= 0.99)
    genotypes, sites = genotypes[keep], [s for s, k in zip(sites, keep) if k]
    labels = np.array([groups[s][0] for s in samples])
    country = {groups[s][0]: groups[s][1] for s in samples}
    names = sorted(set(labels))
    loaded = time.time() - started
    train = np.zeros(len(labels), dtype=bool)
    for name in names:
        idx = np.where(labels == name)[0]
        train[idx[::2]] = True
    SHARED.update(genotypes=genotypes, p=freqs(genotypes[:, train], labels[train], names))
    tested = time.time()
    with mp.get_context("fork").Pool(os.cpu_count() - 1) as pool:
        results = pool.map(test_one, np.where(~train)[0].tolist(), chunksize=4)
    test_seconds = time.time() - tested
    per = {n: Counter() for n in names}
    confused = {n: Counter() for n in names}
    shares = {n: [] for n in names}
    for j, q in results:
        truth, top = labels[j], names[int(q.argmax())]
        per[truth]["n"] += 1
        per[truth]["group"] += top == truth
        per[truth]["country"] += country[top] == country[truth]
        shares[truth].append(float(q[names.index(truth)]))
        if top != truth:
            confused[truth][top] += 1
    table = {
        n: {
            "country": country[n],
            "tested": per[n]["n"],
            "top_group_correct": round(per[n]["group"] / per[n]["n"], 3),
            "top_group_same_country": round(per[n]["country"] / per[n]["n"], 3),
            "mean_own_share": round(float(np.mean(shares[n])), 3),
            "confused_with": dict(confused[n].most_common(3)),
        }
        for n in names
    }
    p_all = freqs(genotypes, labels, names)
    people = {}
    for name, calls in chips.items():
        q, used = base.em(base.chip_vector(calls, sites), p_all)
        people[name] = {"top": {k: round(float(v), 3) for k, v in sorted(zip(names, q), key=lambda x: -x[1])[:6]}, "sites_used": used}
    total = sum(per[n]["n"] for n in names)
    result = {
        "min_group": MIN_GROUP,
        "groups": len(names),
        "samples": int(len(labels)),
        "sites": len(sites),
        "load_seconds": round(loaded, 1),
        "test_seconds": round(test_seconds, 1),
        "overall_top_group_correct": round(sum(per[n]["group"] for n in names) / total, 3),
        "overall_same_country": round(sum(per[n]["country"] for n in names) / total, 3),
        "groups_table": table,
        "people": people,
    }
    OUT.write_text(json.dumps(result, indent=1))
    print(json.dumps({k: v for k, v in result.items() if k != "groups_table"}, indent=1))
    for n, r in sorted(table.items(), key=lambda x: x[1]["top_group_correct"]):
        print(n, r["country"], r["tested"], r["top_group_correct"], r["top_group_same_country"], r["mean_own_share"], r["confused_with"])


if __name__ == "__main__":
    main()
