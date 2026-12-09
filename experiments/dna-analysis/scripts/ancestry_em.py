import gzip
import json
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "results" / "stage4-ancestry.json"
POPS = ["AFR", "AMR", "EAS", "EUR", "SAS"]
STEP = 4
CHIPS = {
    "A 23andMe v5": "openhumans/person-a/chip-23andme-v5.txt",
    "A AncestryDNA": "openhumans/person-a/chip-ancestrydna.txt",
    "B 23andMe v5": "openhumans/person-b/chip-23andme-2018.txt",
    "C 23andMe v3": "openhumans/person-c/chip-23andme-2016.header-restored.txt",
    "Corpas 23andMe v2": "corpas/chip-23andme-v2.txt",
}


def read_chip(path):
    calls = {}
    with open(path, errors="replace") as f:
        for line in f:
            if line.startswith("#") or not line.strip():
                continue
            parts = line.replace(",", "\t").replace('"', "").split()
            if len(parts) == 5:
                rsid, chrom, pos, a, b = parts
                genotype = a + b
            elif len(parts) >= 4:
                rsid, chrom, pos, genotype = parts[:4]
            else:
                continue
            if not pos.isdigit():
                continue
            calls[(chrom, int(pos))] = genotype.upper()
    return calls


def load_panel(chip_sites):
    samples, sites, rows = None, [], []
    with gzip.open(DATA / "1000g" / "chip-omni25.vcf.gz", "rt") as f:
        n = 0
        for line in f:
            if line.startswith("##"):
                continue
            if line.startswith("#CHROM"):
                samples = line.rstrip("\n").split("\t")[9:]
                continue
            chrom, pos, _, ref, alt, rest = line.split("\t", 5)
            if not chrom.isdigit() or len(ref) != 1 or len(alt) != 1 or (chrom, int(pos)) not in chip_sites:
                continue
            n += 1
            if n % STEP:
                continue
            fields = rest.rstrip("\n").split("\t")[4:]
            g = np.array([-1 if x[0] == "." or x[-1] == "." else int(x[0]) + int(x[-1]) for x in fields], dtype=np.int8)
            ok = g >= 0
            af = g[ok].mean() / 2 if ok.any() else 0
            if 0.01 <= af <= 0.99:
                sites.append((chrom, int(pos), ref, alt))
                rows.append(g)
    return samples, sites, np.vstack(rows)


def freqs(genotypes, groups):
    out = np.zeros((genotypes.shape[0], len(POPS)))
    for k, pop in enumerate(POPS):
        g = genotypes[:, groups == pop].astype(float)
        mask = g >= 0
        out[:, k] = ((np.where(mask, g, 0).sum(1)) + 0.5) / (2 * mask.sum(1) + 1)
    return out


def em(g, p, iterations=200):
    ok = g >= 0
    g, p = g[ok].astype(float), p[ok]
    q = np.full(p.shape[1], 1 / p.shape[1])
    for _ in range(iterations):
        f = np.clip(p @ q, 1e-6, 1 - 1e-6)
        a = (g[:, None] * p * q) / f[:, None]
        b = ((2 - g)[:, None] * (1 - p) * q) / (1 - f)[:, None]
        new = (a + b).sum(0) / (2 * len(g))
        if np.abs(new - q).max() < 1e-6:
            q = new
            break
        q = new
    return q, int(ok.sum())


def chip_vector(calls, sites):
    g = np.full(len(sites), -1, dtype=np.int8)
    for i, (chrom, pos, ref, alt) in enumerate(sites):
        call = calls.get((chrom, pos))
        if not call or len(call) != 2 or any(c not in (ref, alt) for c in call):
            continue
        g[i] = call.count(alt)
    return g


def main():
    started = time.time()
    chips = {name: read_chip(DATA / path) for name, path in CHIPS.items()}
    v5 = set(chips["A 23andMe v5"])
    samples, sites, genotypes = load_panel(v5)
    pop_of = {}
    with open(DATA / "1000g" / "samples.panel") as f:
        next(f)
        for line in f:
            s, _, superpop, _ = line.split("\t", 3)
            pop_of[s] = superpop
    keep = [i for i, s in enumerate(samples) if s in pop_of]
    genotypes = genotypes[:, keep]
    groups = np.array([pop_of[samples[i]] for i in keep])
    loaded = time.time() - started

    train = np.zeros(len(groups), dtype=bool)
    for pop in POPS:
        idx = np.where(groups == pop)[0]
        train[idx[::2]] = True
    p_train = freqs(genotypes[:, train], groups[train])
    confusion = {pop: {q: 0 for q in POPS} for pop in POPS}
    shares = {pop: [] for pop in POPS}
    for j in np.where(~train)[0]:
        q, _ = em(genotypes[:, j], p_train)
        confusion[groups[j]][POPS[int(q.argmax())]] += 1
        shares[groups[j]].append(q)
    accuracy = {pop: confusion[pop][pop] / sum(confusion[pop].values()) for pop in POPS}
    mean_shares = {pop: dict(zip(POPS, np.round(np.mean(shares[pop], axis=0), 3).tolist())) for pop in POPS}

    p_all = freqs(genotypes, groups)
    people = {}
    for name, calls in chips.items():
        t = time.time()
        q, used = em(chip_vector(calls, sites), p_all)
        people[name] = {"shares": dict(zip(POPS, np.round(q, 3).tolist())), "sites_used": used, "seconds": round(time.time() - t, 3)}

    result = {
        "panel_sites": len(sites),
        "samples": int(len(groups)),
        "load_seconds": round(loaded, 1),
        "test_accuracy": accuracy,
        "test_confusion": confusion,
        "test_mean_shares": mean_shares,
        "people": people,
    }
    OUT.write_text(json.dumps(result, indent=1))
    print(json.dumps({k: result[k] for k in ("panel_sites", "samples", "load_seconds", "test_accuracy")}, indent=1))
    for pop in POPS:
        print(pop, mean_shares[pop])
    for name, r in people.items():
        print(f"{name:18} sites {r['sites_used']:6} {r['seconds']}s {r['shares']}")


if __name__ == "__main__":
    main()
