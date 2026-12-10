import gzip
from pathlib import Path

import numpy as np

POPULATIONS = ["AFR", "AMR", "EAS", "EUR", "SAS"]
STEP = 4


def load(pack):
    sites = []
    with gzip.open(Path(pack["ancestry"]) / "superpopulations.tsv.gz", "rt") as f:
        next(f)
        for line in f:
            c, p, ref, alt, *freq = line.rstrip("\n").split("\t")
            sites.append((c, int(p), ref, alt, [float(x) for x in freq]))
    return sites


def em(g, p, iterations=200):
    q = np.full(p.shape[1], 1 / p.shape[1])
    for _ in range(iterations):
        f = np.clip(p @ q, 1e-6, 1 - 1e-6)
        a = (g[:, None] * p * q) / f[:, None]
        b = ((2 - g)[:, None] * (1 - p) * q) / (1 - f)[:, None]
        new = (a + b).sum(0)
        new /= new.sum()
        if np.abs(new - q).max() < 1e-6:
            return new
        q = new
    return q


def estimate(pack, dosage):
    g, p = [], []
    n = 0
    for chrom, pos, ref, alt, freq in load(pack):
        d = dosage(chrom, pos, ref, alt)
        if d is None:
            continue
        n += 1
        if n % STEP:
            continue
        g.append(round(d))
        p.append(freq)
    if len(g) < 5000:
        return None
    q = em(np.array(g, dtype=float), np.array(p))
    shares = {POPULATIONS[i]: round(float(x), 3) for i, x in enumerate(q)}
    return {"shares": shares, "nearest": max(shares, key=shares.get), "sites": len(g)}
