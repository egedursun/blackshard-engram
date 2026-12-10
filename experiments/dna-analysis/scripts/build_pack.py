import csv
import gzip
import hashlib
import json
import shutil
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ancestry_aadr as aadr
import ancestry_regions as regions

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PACK = DATA / "pack"
POPS = ["AFR", "AMR", "EAS", "EUR", "SAS"]
ADMIXED = {"Turkish", "Uzbek", "Kazakh", "Karakalpak", "Kyrgyz_China", "Uyghur", "Dungan", "Hazara", "Tatar_Kazan", "Tatar_Mishar", "Tatar_Astrakhan", "Tatar_Siberian", "Bashkir", "Chuvash", "Nogai_Stavropol", "AfricanAmericans"}
MOVE = {"Tajik": "Iran"}
ARCHAIC = {"altai": "AltaiNeanderthal.DG", "vindija": "Vindija.DG", "chimp": "Chimp.REF"}


def ancestry_table():
    out = PACK / "ancestry" / "superpopulations.tsv.gz"
    out.parent.mkdir(parents=True, exist_ok=True)
    pop = {}
    for line in list(open(DATA / "1000g" / "samples.panel"))[1:]:
        s, _, sp, _ = line.split("\t", 3)
        pop[s] = sp
    with gzip.open(DATA / "1000g" / "chip-omni25.vcf.gz", "rt") as f, gzip.open(out, "wt") as w:
        w.write("chrom\tpos\tref\talt\t" + "\t".join(POPS) + "\n")
        cols = None
        kept = 0
        for line in f:
            if line.startswith("##"):
                continue
            if line.startswith("#CHROM"):
                samples = line.rstrip("\n").split("\t")[9:]
                cols = {p: [i for i, s in enumerate(samples) if pop.get(s) == p] for p in POPS}
                continue
            chrom, pos, _, ref, alt, rest = line.split("\t", 5)
            if not chrom.isdigit() or len(ref) != 1 or len(alt) != 1:
                continue
            fields = rest.rstrip("\n").split("\t")[4:]
            g = np.array([-1 if x[0] == "." or x[-1] == "." else int(x[0]) + int(x[-1]) for x in fields])
            ok = g >= 0
            af = g[ok].mean() / 2 if ok.any() else 0
            if not 0.01 <= af <= 0.99:
                continue
            freqs = []
            for p in POPS:
                x = g[cols[p]]
                m = x >= 0
                freqs.append((x[m].sum() + 0.5) / (2 * m.sum() + 1))
            w.write(f"{chrom}\t{pos}\t{ref}\t{alt}\t" + "\t".join(f"{v:.4f}" for v in freqs) + "\n")
            kept += 1
    return {"sites": kept}


def flare_reference():
    out = PACK / "flare"
    out.mkdir(parents=True, exist_ok=True)
    groups = {k: v for k, v in aadr.modern_groups().items() if v[0] in regions.REGION_OF and v[0] not in ADMIXED}
    region = {s: MOVE.get(g, regions.REGION_OF[g]) for s, (g, _) in groups.items()}
    with open(out / "panel.txt", "w") as f:
        for s, r in sorted(region.items()):
            f.write(f"{s}\t{r.replace(' ', '_')}\n")
    for c in range(1, 23):
        with gzip.open(DATA / "flare" / f"chr{c}.phased.vcf.gz", "rt") as src, gzip.open(out / f"chr{c}.ref.vcf.gz", "wt", compresslevel=6) as dst:
            cols = None
            for line in src:
                if line.startswith("##"):
                    dst.write(line)
                    continue
                parts = line.rstrip("\n").split("\t")
                if cols is None:
                    cols = [i for i, s in enumerate(parts) if i < 9 or s in region]
                dst.write("\t".join(parts[i] for i in cols) + "\n")
    counts = {}
    for r in region.values():
        counts[r] = counts.get(r, 0) + 1
    return {"people": len(region), "regions": counts}


def y_tree():
    out = PACK / "y"
    out.mkdir(parents=True, exist_ok=True)
    for name in ("current_tree.json", "new_positions_hg19.txt", "new_positions_hg38.txt", "LICENSE.md"):
        shutil.copy(DATA / "ytree" / name, out / name)
    return {"files": 4}


def neanderthal():
    out = PACK / "neanderthal" / "archaic.tsv.gz"
    out.parent.mkdir(parents=True, exist_ok=True)
    groups = aadr.modern_groups()
    mbuti = {s for s, (g, _) in groups.items() if g == "Mbuti"}
    every = {(l.split()[1], int(l.split()[3])) for l in open(f"{aadr.PREFIX}.snp")}
    samples, sites, g = aadr.read_geno(every, mbuti | set(ARCHAIC.values()))
    col = {s: i for i, s in enumerate(samples)}
    mb = [col[s] for s in mbuti]
    gm = g[:, mb].astype(float)
    gm[gm < 0] = np.nan
    mbuti_f = np.nanmean(gm, axis=1) / 2
    arch = {k: g[:, col[v]] for k, v in ARCHAIC.items()}
    kept = 0
    with gzip.open(out, "wt") as w:
        w.write("chrom\tpos\tallele_a\tallele_b\taltai\tvindija\tchimp\tmbuti\n")
        for i, (c, p, a, b) in enumerate(sites):
            vals = [arch[k][i] for k in ("altai", "vindija", "chimp")]
            if any(v < 0 for v in vals) or np.isnan(mbuti_f[i]):
                continue
            if vals[0] == vals[2]:
                continue
            w.write(f"{c}\t{p}\t{a}\t{b}\t" + "\t".join(f"{v / 2:g}" for v in vals) + f"\t{mbuti_f[i]:.4f}\n")
            kept += 1
    return {"sites": kept}


def tables():
    out = PACK / "tables"
    out.mkdir(parents=True, exist_ok=True)
    shutil.copy(ROOT / "results" / "gwas-notable-variants.tsv", out / "gwas-notable-variants.tsv")
    shutil.copy(ROOT / "results" / "carrier-genes.tsv", out / "carrier-genes.tsv")
    shutil.copy(ROOT / "results" / "pgs-traits-clean.tsv", out / "pgs-traits.tsv")
    shutil.copy(DATA / "pgx" / "pgx-annotations.tsv", out / "pharmgkb-annotations.tsv")
    shutil.copy(DATA / "pgx" / "ca" / "LICENSE.txt", out / "LICENSE-PharmGKB.txt")
    return {"files": 5}


def manifest():
    rows = []
    for p in sorted(PACK.rglob("*")):
        if p.is_file() and p.name != "MANIFEST.tsv":
            h = hashlib.sha256()
            with open(p, "rb") as f:
                for chunk in iter(lambda: f.read(1 << 20), b""):
                    h.update(chunk)
            rows.append((str(p.relative_to(PACK)), p.stat().st_size, h.hexdigest()))
    with open(PACK / "MANIFEST.tsv", "w") as f:
        for r in rows:
            f.write("\t".join(map(str, r)) + "\n")
    return {"files": len(rows), "bytes": sum(r[1] for r in rows)}


STEPS = {"ancestry": ancestry_table, "flare": flare_reference, "y": y_tree, "neanderthal": neanderthal, "tables": tables, "manifest": manifest}


def main():
    names = sys.argv[1:] or list(STEPS)
    report = {}
    for name in names:
        report[name] = STEPS[name]()
        print(name, json.dumps(report[name]), flush=True)


if __name__ == "__main__":
    main()
