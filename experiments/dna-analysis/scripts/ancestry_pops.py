import json
import multiprocessing as mp
import os
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_em as base

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "results" / "stage9-ancestry-populations.json"
SHARED = {}


def test_one(j):
    q, _ = base.em(SHARED["genotypes"][:, j], SHARED["p"])
    return j, q


def freqs(genotypes, groups, names):
    out = np.zeros((genotypes.shape[0], len(names)))
    for k, name in enumerate(names):
        g = genotypes[:, groups == name].astype(float)
        mask = g >= 0
        out[:, k] = (np.where(mask, g, 0).sum(1) + 0.5) / (2 * mask.sum(1) + 1)
    return out


def main():
    base.STEP = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    started = time.time()
    chips = {name: base.read_chip(base.DATA / path) for name, path in base.CHIPS.items()}
    samples, sites, genotypes = base.load_panel(set(chips["A 23andMe v5"]))
    pop_of, region_of = {}, {}
    with open(base.DATA / "1000g" / "samples.panel") as f:
        next(f)
        for line in f:
            s, pop, superpop, _ = line.split("\t", 3)
            pop_of[s], region_of[pop] = pop, superpop
    keep = [i for i, s in enumerate(samples) if s in pop_of]
    genotypes = genotypes[:, keep]
    groups = np.array([pop_of[samples[i]] for i in keep])
    names = sorted(set(groups), key=lambda p: (region_of[p], p))
    loaded = time.time() - started
    train = np.zeros(len(groups), dtype=bool)
    for name in names:
        idx = np.where(groups == name)[0]
        train[idx[::2]] = True
    p_train = freqs(genotypes[:, train], groups[train], names)
    per = {n: {"n": 0, "top": 0, "region": 0, "own_share": [], "confused_with": {}} for n in names}
    SHARED.update(genotypes=genotypes, p=p_train)
    tested = time.time()
    with mp.get_context("fork").Pool(os.cpu_count() - 1) as pool:
        results = pool.map(test_one, np.where(~train)[0].tolist(), chunksize=8)
    test_seconds = time.time() - tested
    for j, q in results:
        truth, top = groups[j], names[int(q.argmax())]
        r = per[truth]
        r["n"] += 1
        r["top"] += top == truth
        region_share = sum(q[k] for k, n in enumerate(names) if region_of[n] == region_of[truth])
        r["region"] += region_share >= 0.5
        r["own_share"].append(float(q[names.index(truth)]))
        if top != truth:
            r["confused_with"][top] = r["confused_with"].get(top, 0) + 1
    table = {
        n: {
            "region": region_of[n],
            "tested": r["n"],
            "top_population_correct": round(r["top"] / r["n"], 3),
            "region_majority_correct": round(r["region"] / r["n"], 3),
            "mean_own_share": round(float(np.mean(r["own_share"])), 3),
            "confused_with": dict(sorted(r["confused_with"].items(), key=lambda x: -x[1])[:3]),
        }
        for n, r in per.items()
    }
    p_all = freqs(genotypes, groups, names)
    people = {}
    for name, calls in chips.items():
        t = time.time()
        q, used = base.em(base.chip_vector(calls, sites), p_all)
        top = sorted(zip(names, q), key=lambda x: -x[1])[:5]
        people[name] = {"top": {k: round(float(v), 3) for k, v in top}, "sites_used": used, "seconds": round(time.time() - t, 2)}
    result = {"step": base.STEP, "panel_sites": len(sites), "samples": int(len(groups)), "load_seconds": round(loaded, 1), "test_seconds": round(test_seconds, 1), "populations": table, "people": people}
    OUT.write_text(json.dumps(result, indent=1))
    for n, r in table.items():
        print(n, r["region"], r["tested"], r["top_population_correct"], r["region_majority_correct"], r["mean_own_share"], r["confused_with"])
    print(json.dumps(people, indent=1))


if __name__ == "__main__":
    main()
