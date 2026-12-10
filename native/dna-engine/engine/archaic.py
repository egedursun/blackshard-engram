import gzip
from pathlib import Path

import numpy as np

BLOCK = 5_000_000


def table(pack):
    rows = []
    with gzip.open(Path(pack["neanderthal"]) / "archaic.tsv.gz", "rt") as f:
        next(f)
        for line in f:
            c, p, a, b, altai, vindija, chimp, mbuti = line.rstrip("\n").split("\t")
            rows.append((c, int(p), a, b, float(altai), float(vindija), float(chimp), float(mbuti)))
    return rows


def estimate(pack, frequency_of):
    num, den, blocks = [], [], []
    for c, p, a, b, altai, vindija, chimp, mbuti in table(pack):
        x = frequency_of(c, p, a, b)
        if x is None:
            continue
        num.append((altai - chimp) * (x - mbuti))
        den.append((altai - chimp) * (vindija - mbuti))
        blocks.append(int(c) * 1000 + p // BLOCK)
    if len(num) < 20000:
        return None
    num, den, blocks = np.array(num), np.array(den), np.array(blocks)
    est = num.sum() / den.sum()
    ids, inverse = np.unique(blocks, return_inverse=True)
    bn, bd = np.bincount(inverse, num), np.bincount(inverse, den)
    loo = (num.sum() - bn) / (den.sum() - bd)
    se = np.sqrt((len(ids) - 1) / len(ids) * ((loo - loo.mean()) ** 2).sum())
    return {"percent": round(float(est) * 100, 2), "standard_error": round(float(se) * 100, 2), "sites": int(len(num))}
