import bisect
import gzip
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import y_yfull as Y

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "results" / "stage16-y-pairs.json"
FASTA = DATA / "liftover" / "GRCh38.chrY.fa.gz"


def chip(path):
    calls = {}
    for line in open(DATA / path, errors="replace"):
        q = line.replace(",", "\t").replace('"', "").split()
        if len(q) >= 4 and q[1] in ("Y", "24"):
            g = q[3] + (q[4] if len(q) >= 5 and len(q[3]) == 1 else "")
            g = g.upper()
            if g and g[0] in "ACGT" and len(set(g)) == 1:
                calls[int(q[2])] = g[0]
    return calls


def reference():
    with gzip.open(FASTA, "rt") as f:
        next(f)
        return "".join(line.strip() for line in f)


def genome(path, wanted, ref):
    calls, blocks = {}, []
    opener = gzip.open if path.endswith(".gz") else open
    with opener(DATA / path, "rt") as f:
        for line in f:
            if line[0] == "#" or not (line.startswith("chrY\t") or line.startswith("Y\t")):
                continue
            q = line.split("\t", 10)
            pos = int(q[1])
            gt = q[9].split(":", 1)[0].replace("|", "/").split("/")
            if q[4] in (".", "<NON_REF>", "<*>"):
                if gt[0] == "0":
                    end = next((int(x[4:]) for x in q[7].split(";") if x.startswith("END=")), pos)
                    blocks.append((pos, end))
                continue
            if pos in wanted and gt[0] not in (".",):
                alleles = [q[3]] + q[4].split(",")
                a = alleles[int(gt[0])]
                if len(a) == 1:
                    calls[pos] = a
    covered = 0
    blocks.sort()
    starts = [s for s, _ in blocks]
    for pos in wanted:
        if pos in calls:
            continue
        k = bisect.bisect_right(starts, pos) - 1
        if k >= 0 and blocks[k][1] >= pos:
            calls[pos] = ref[pos - 1].upper()
            covered += 1
    return calls, covered, bool(blocks)


def main():
    t37, t38 = Y.Tree(Y.POSITIONS), Y.Tree(DATA / "ytree" / "new_positions_hg38.txt")
    wanted38 = {p for sites in t38.sites.values() for p, _, _ in sites}
    ref = reference()
    result = {}
    genomes = {"A": "openhumans/person-a/wgs-30x-2.vcf", "B": "openhumans/person-b/wgs-nebula.vcf.gz"}
    chips = {"A": ["openhumans/person-a/chip-23andme-v5.txt", "openhumans/person-a/chip-ancestrydna.txt"], "B": ["openhumans/person-b/chip-23andme-2018.txt"]}
    for person, path in genomes.items():
        calls, covered, has_blocks = genome(path, wanted38, ref)
        if not has_blocks:
            for p in wanted38:
                calls.setdefault(p, ref[p - 1].upper())
        truth, scored = t38.call(calls)
        entry = {"genome_call": truth, "genome_depth": t38.depth.get(truth), "genome_sites": len(calls), "reference_block_sites": covered, "variants_only_assumed_reference": not has_blocks, "chips": {}}
        for c in chips[person]:
            got, _ = t37.call(chip(c))
            entry["chips"][c] = {"call": got, "depth": t37.depth.get(got), "relation_to_genome": t37.relation(got, truth)}
        result[person] = entry
        print(person, json.dumps(entry), flush=True)
    OUT.write_text(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
