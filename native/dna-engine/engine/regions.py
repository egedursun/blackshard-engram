import gzip
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

import processes

WEAK = {"East_and_Southeast_Africa", "Iran", "North_Africa", "Levant"}


def sites(pack, chrom):
    out = set()
    with gzip.open(Path(pack["flare"]) / f"chr{chrom}.sites.tsv.gz", "rt") as f:
        for line in f:
            p, ref, alt = line.rstrip("\n").split("\t")
            out.add((int(p), ref, alt))
    return out


def write_target(path, chrom, phased, wanted):
    kept = 0
    with gzip.open(path, "wt", compresslevel=1) as out:
        out.write(f"##fileformat=VCFv4.2\n##contig=<ID={chrom}>\n##FORMAT=<ID=GT,Number=1,Type=String,Description=\"Genotype\">\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tSAMPLE\n")
        for pos, ref, alt, h1, h2 in zip(phased["pos"], phased["ref"], phased["alt"], phased["h1"], phased["h2"]):
            if (int(pos), ref, alt) in wanted:
                out.write(f"{chrom}\t{pos}\t.\t{ref}\t{alt}\t.\tPASS\t.\tGT\t{int(h1)}|{int(h2)}\n")
                kept += 1
    return kept


def run(pack, chrom, target, out):
    processes.run([pack["java"], "-Xmx2g", "-jar", pack["flare_jar"], f"ref={Path(pack['flare']) / f'chr{chrom}.ref.bref3'}", f"ref-panel={Path(pack['flare']) / 'panel.txt'}", f"gt={target}", f"map={Path(pack['maps']) / f'plink.chr{chrom}.GRCh37.map'}", f"out={out}", "array=true", "em=false", f"model={Path(pack['flare']) / 'flare.model'}", "nthreads=1"], "flare")
    return Path(f"{out}.anc.vcf.gz")


def counts(path):
    names, total = None, None
    with gzip.open(path, "rt") as f:
        for line in f:
            if line.startswith("##ANCESTRY"):
                names = {int(v): k for k, v in (x.split("=") for x in line.strip()[len("##ANCESTRY=<"):-1].split(","))}
                total = np.zeros(len(names))
            elif line[0] != "#":
                q = line.rstrip("\n").split("\t")
                fmt, v = q[8].split(":"), q[9].split(":")
                total[int(v[fmt.index("AN1")])] += 1
                total[int(v[fmt.index("AN2")])] += 1
    return names, total


def estimate(pack, targets, work, parallel):
    def one(item):
        chrom, target = item
        return counts(run(pack, chrom, target, Path(work) / f"flare.chr{chrom}"))

    total, names = None, None
    with ThreadPoolExecutor(parallel) as pool:
        for n, t in pool.map(one, targets):
            names = n
            total = t if total is None else total + t
    if total is None or total.sum() == 0:
        return None
    share = total / total.sum()
    order = sorted(range(len(share)), key=lambda i: -share[i])
    return {"shares": {names[i].replace("_", " "): round(float(share[i]), 3) for i in order if round(float(share[i]), 3) > 0}, "less_reliable": sorted(n.replace("_", " ") for n in WEAK), "markers": int(total.sum() // 2)}
