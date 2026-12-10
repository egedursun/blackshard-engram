MIN_MB = 3.0
MIN_SNPS = 150
MAX_HET = 2
MAX_GAP = 1_000_000
AUTOSOMES = [str(c) for c in range(1, 23)]


def points(genome, common_sites):
    by_chrom = {c: [] for c in AUTOSOMES}
    if genome.kind == "wgs":
        for c, p, ref, alt, freq in common_sites:
            mean = sum(freq) / len(freq)
            if c in by_chrom and 0.05 <= mean <= 0.95:
                d = genome.dosage(c, p, ref, alt)
                if d is not None:
                    by_chrom[c].append((p, d == 1))
    else:
        for (c, p), g in genome.calls.items():
            if c in by_chrom and len(g) == 2:
                by_chrom[c].append((p, g[0] != g[1]))
    return by_chrom


def runs(by_chrom):
    out = []
    for chrom in AUTOSOMES:
        sites = sorted(by_chrom[chrom])
        pos = [p for p, _ in sites]
        het = [h for _, h in sites]
        start, hets = 0, []

        def close(a, b):
            if b > a and pos[b] - pos[a] >= MIN_MB * 1e6 and b - a + 1 >= MIN_SNPS:
                out.append({"chrom": chrom, "start": pos[a], "end": pos[b], "length_mb": round((pos[b] - pos[a]) / 1e6, 2), "sites": b - a + 1})

        for i, h in enumerate(het):
            if i > start and pos[i] - pos[i - 1] > MAX_GAP:
                close(start, i - 1)
                start, hets = i, []
            if h:
                hets.append(i)
                if len(hets) > MAX_HET:
                    close(start, hets[0] - 1)
                    start = hets[0] + 1
                    hets = hets[1:]
        if pos:
            close(start, len(pos) - 1)
    total = round(sum(r["length_mb"] for r in out), 1)
    return {"runs": sorted(out, key=lambda r: -r["length_mb"]), "total_mb": total, "longer_than_5mb": sum(r["length_mb"] >= 5 for r in out)}
