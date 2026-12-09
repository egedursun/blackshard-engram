import collections
import gzip
import json
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
MAP = DATA / "1000g" / "chrY" / "1000Y.Supplementary.Data.File.20160224" / "5.snp.to.branch.mappings"
OUT = ROOT / "results" / "stage4-y.json"
GROUPS = ["a1", "a2", "b", "c", "d1", "d2", "e1", "e2"]
CHIPS = {
    "A 23andMe v5": "openhumans/person-a/chip-23andme-v5.txt",
    "A AncestryDNA": "openhumans/person-a/chip-ancestrydna.txt",
}


def load_tree():
    nodes, snps = {}, collections.defaultdict(list)
    for g in GROUPS:
        for line in open(MAP / "branches" / f"branches.{g}.txt"):
            left, _, right = line.partition("|")
            index = left.split()[0]
            nodes[f"{g}.{index}"] = frozenset(right.split())
        for line in open(MAP / "snps" / f"snps.unpolarized.{g}.txt"):
            index, pos, a1, a2, flag = line.split()[:5]
            if flag == ".":
                snps[int(pos)].append((f"{g}.{index}", a1, a2))
    ancestral = {}
    for line in open(MAP / "snps" / "snps.global.ancestral.alleles.txt"):
        pos, allele = line.split()
        ancestral[int(pos)] = allele
    ordered = sorted(nodes, key=lambda n: len(nodes[n]))
    parent = {}
    for i, n in enumerate(ordered):
        for m in ordered[i + 1:]:
            if len(nodes[m]) > len(nodes[n]) and nodes[n] < nodes[m]:
                parent[n] = m
                break
    return nodes, snps, ancestral, parent


def labels():
    truth = {}
    for g in GROUPS:
        for line in open(MAP / "samples" / f"samples.{g}.treeOrder.txt"):
            parts = line.split()
            truth[parts[0]] = {"short": parts[3], "long": parts[4]}
    return truth


def classify(calls, nodes, snps, ancestral, parent, exclude=None):
    score = collections.Counter()
    for pos, allele in calls.items():
        anc = ancestral.get(pos)
        for node, a1, a2 in snps.get(pos, ()):
            if exclude and nodes[node] == exclude:
                continue
            derived = a2 if anc == a1 else a1 if anc == a2 else None
            if derived is None:
                continue
            if allele == derived:
                score[node] += 1
            elif allele == anc:
                score[node] -= 1
    best, best_total = None, 0
    for node in score:
        if score[node] <= 0:
            continue
        total, cur, ok = 0, node, True
        while cur is not None:
            total += score.get(cur, 0)
            if score.get(cur, 0) < 0:
                ok = False
                break
            cur = parent.get(cur)
        if ok and (total > best_total or (total == best_total and best is not None and len(nodes[node]) < len(nodes[best]))):
            best, best_total = node, total
    return best


def node_label(node, nodes, truth):
    if node is None:
        return None
    longs = [truth[s]["long"] for s in nodes[node] if s in truth]
    if not longs:
        return None
    prefix = longs[0]
    for x in longs[1:]:
        while not x.startswith(prefix):
            prefix = prefix[:-1]
    return prefix or collections.Counter(truth[s]["short"] for s in nodes[node] if s in truth).most_common(1)[0][0]


def chip_y(path):
    out = {}
    for line in open(path, errors="replace"):
        if line.startswith("#"):
            continue
        parts = line.replace(",", "\t").replace('"', "").split()
        if len(parts) >= 4 and parts[1] in ("Y", "24") and parts[2].isdigit():
            g = parts[3] if len(parts) == 4 else parts[3] + parts[4]
            g = g.upper()
            if len(g) == 2 and g[0] == g[1]:
                g = g[0]
            if len(g) == 1 and g in "ACGT":
                out[int(parts[2])] = g
    return out


def nearest(calls, reference, truth, exclude=None, k=3):
    scored = []
    for s, ref in reference.items():
        if s == exclude or s not in truth:
            continue
        shared = [p for p in calls if p in ref]
        if len(shared) < 50:
            continue
        mismatch = sum(calls[p] != ref[p] for p in shared)
        scored.append((mismatch / len(shared), mismatch, s))
    scored.sort()
    top = scored[:k]
    if not top:
        return None, []
    longs = [truth[s]["long"] for _, _, s in top]
    prefix = longs[0]
    for x in longs[1:]:
        while not x.startswith(prefix):
            prefix = prefix[:-1]
    return prefix or truth[top[0][2]]["short"], [(s, round(r, 4)) for r, _, s in top]


def main():
    started = time.time()
    nodes, snps, ancestral, parent = load_tree()
    truth = labels()
    v5 = set(chip_y(DATA / CHIPS["A 23andMe v5"]))
    on_chip = v5 & set(snps)
    samples, genotypes = None, collections.defaultdict(dict)
    with gzip.open(DATA / "1000g" / "chrY-60555-snps.vcf.gz", "rt") as f:
        for line in f:
            if line.startswith("##"):
                continue
            if line.startswith("#CHROM"):
                samples = line.rstrip("\n").split("\t")[9:]
                continue
            parts = line.rstrip("\n").split("\t")
            pos = int(parts[1])
            if pos not in on_chip:
                continue
            alleles = [parts[3]] + parts[4].split(",")
            for s, g in zip(samples, parts[9:]):
                gt = g.split(":")[0]
                if gt not in (".", "./."):
                    genotypes[s][pos] = alleles[int(gt[0])]
    results = {"exact_or_ancestor": 0, "major_letter": 0, "tested": 0, "no_call": 0}
    depth = []
    examples = []
    for s, calls in genotypes.items():
        if s not in truth:
            continue
        label, _ = nearest(calls, genotypes, truth, exclude=s)
        results["tested"] += 1
        if label is None:
            results["no_call"] += 1
            continue
        true_long = truth[s]["long"]
        if true_long.startswith(label):
            results["exact_or_ancestor"] += 1
        if label[:1] == true_long[:1]:
            results["major_letter"] += 1
        depth.append(len(label))
        if len(examples) < 12:
            examples.append({"sample": s, "truth": true_long, "predicted": label, "snps_used": len(calls)})
    people = {}
    for name, path in CHIPS.items():
        calls = {p: a for p, a in chip_y(DATA / path).items() if p in snps}
        label, top = nearest(calls, genotypes, truth)
        people[name] = {"haplogroup": label, "nearest": top, "snps_used": len(calls)}
    out = {
        "tree_nodes": len(nodes),
        "tree_snps": len(snps),
        "y_snps_on_23andme_v5": len(v5),
        "tree_snps_on_23andme_v5": len(on_chip),
        "results": results,
        "mean_label_length": round(sum(depth) / max(1, len(depth)), 2),
        "examples": examples,
        "people": people,
        "seconds": round(time.time() - started, 1),
    }
    OUT.write_text(json.dumps(out, indent=1))
    print(json.dumps({k: out[k] for k in ("tree_nodes", "tree_snps", "y_snps_on_23andme_v5", "tree_snps_on_23andme_v5", "results", "mean_label_length", "people", "seconds")}, indent=1))
    for e in examples:
        print(e)


if __name__ == "__main__":
    main()
