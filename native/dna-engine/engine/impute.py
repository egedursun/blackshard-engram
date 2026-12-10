import gzip
from pathlib import Path

import numpy as np

import processes
from errors import DnaError

CODES = "ACGT"
COMPLEMENT = {"A": "T", "C": "G", "G": "C", "T": "A"}


def panel_sites(pack, chrom):
    data = np.load(Path(pack["imputation_sites"]) / f"chr{chrom}.npz")
    return data["pos"], data["alleles"]


def target_rows(genome, chrom, positions, alleles, only=None):
    rows = []
    keep = np.ones(len(positions), dtype=bool)
    keep[1:] &= positions[1:] != positions[:-1]
    keep[:-1] &= positions[:-1] != positions[1:]
    if genome.kind == "wgs":
        index = np.arange(len(positions)) if only is None else np.flatnonzero(np.isin(positions, only))
        for i in index:
            if not keep[i]:
                continue
            pos = int(positions[i])
            ref, alt = CODES[alleles[i] >> 2], CODES[alleles[i] & 3]
            dose = genome.dosage(chrom, pos, ref, alt)
            if dose is None:
                continue
            rows.append((pos, ref, alt, ("0/0", "0/1", "1/1")[dose]))
        return rows
    calls = [(p, g) for (c, p), g in genome.calls.items() if c == chrom and len(g) == 2]
    if not calls:
        return rows
    wanted = np.array([p for p, _ in calls], dtype=np.int64)
    at = np.searchsorted(positions, wanted)
    for (pos, g), i in zip(calls, at):
        if i >= len(positions) or positions[i] != pos or not keep[i]:
            continue
        ref, alt = CODES[alleles[i] >> 2], CODES[alleles[i] & 3]
        if not all(a in (ref, alt) for a in g):
            if {ref, alt} in ({"A", "T"}, {"C", "G"}):
                continue
            g = "".join(COMPLEMENT[a] for a in g)
            if not all(a in (ref, alt) for a in g):
                continue
        rows.append((pos, ref, alt, "/".join("0" if a == ref else "1" for a in g)))
    rows.sort()
    return rows


def write_target(path, chrom, rows):
    with open(path, "w", newline="\n") as out:
        out.write(f"##fileformat=VCFv4.2\n##contig=<ID={chrom}>\n##FORMAT=<ID=GT,Number=1,Type=String,Description=\"Genotype\">\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tSAMPLE\n")
        for pos, ref, alt, gt in rows:
            out.write(f"{chrom}\t{pos}\t.\t{ref}\t{alt}\t.\tPASS\t.\tGT\t{gt}\n")


def beagle(pack, chrom, target, out, threads, memory_gb, impute=True):
    command = [pack["java"], f"-Xmx{memory_gb}g", "-jar", pack["beagle"], f"gt={target}", f"ref={Path(pack['imputation_panel']) / pack['panel_name'].format(chrom=chrom)}", f"map={Path(pack['maps']) / f'plink.chr{chrom}.GRCh37.map'}", f"out={out}", f"nthreads={threads}"]
    if not impute:
        command.append("impute=false")
    processes.run(command, "beagle")
    if not Path(f"{out}.vcf.gz").exists():
        raise DnaError("beagle", "Beagle wrote no output")
    return Path(f"{out}.vcf.gz")


def read_imputed(path):
    pos, ref, alt, ds, h1, h2 = [], [], [], [], [], []
    with gzip.open(path, "rt") as f:
        for line in f:
            if line[0] == "#":
                continue
            q = line.split("\t", 10)
            r, a = q[3], q[4]
            if len(r) != 1 or len(a) != 1:
                continue
            fields = q[9].rstrip("\n").split(":")
            fmt = q[8].split(":")
            gt = fields[fmt.index("GT")]
            if len(gt) != 3 or gt[1] not in "|/":
                continue
            pos.append(int(q[1]))
            ref.append(r)
            alt.append(a)
            ds.append(float(fields[fmt.index("DS")]) if "DS" in fmt else float(gt[0]) + float(gt[2]))
            h1.append(gt[0] == "1")
            h2.append(gt[2] == "1")
    return {"pos": np.array(pos, dtype=np.int64), "ref": np.array(ref), "alt": np.array(alt), "ds": np.array(ds, dtype=np.float32), "h1": np.array(h1), "h2": np.array(h2)}
