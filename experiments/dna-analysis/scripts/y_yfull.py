import gzip
import json
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TREE = DATA / "ytree" / "current_tree.json"
POSITIONS = DATA / "ytree" / "new_positions_hg19.txt"
PANEL = DATA / "1000g" / "chrY-60555-snps.vcf.gz"
CALLS = DATA / "1000g" / "chrY-haplogroup-calls.txt"
OUT = ROOT / "results" / "stage11-y-yfull.json"
CHIP = DATA / "openhumans" / "person-a" / "chip-23andme-v5.txt"
MIN_PATH = 0.9
PENALTY = 2


class Tree:
    def __init__(self, positions=POSITIONS):
        self.parent, self.depth, self.alias = {}, {}, defaultdict(list)
        root = json.load(open(TREE))
        stack = [(root, None, 0)]
        while stack:
            node, parent, depth = stack.pop()
            nid = node["id"]
            self.parent[nid], self.depth[nid] = parent, depth
            for s in (node.get("snps") or "").replace(",", " ").split():
                for name in s.split("/"):
                    self.alias[name].append(nid)
            for child in node.get("children", []):
                stack.append((child, nid, depth + 1))
        self.sites = defaultdict(list)
        for line in open(positions):
            q = line.rstrip("\n").split("\t")
            if len(q) >= 7 and q[3].isdigit() and q[2] in self.parent and len(q[5]) == 1 and len(q[6]) == 1:
                self.sites[q[2]].append((int(q[3]), q[5], q[6]))

    def ancestors(self, nid):
        out = []
        while nid is not None:
            out.append(nid)
            nid = self.parent[nid]
        return out

    def call(self, alleles):
        score = {}
        for nid, sites in self.sites.items():
            d = a = 0
            for pos, anc, der in sites:
                x = alleles.get(pos)
                d += x == der
                a += x == anc
            if d or a:
                score[nid] = (d, a)
        best, best_key = None, None
        for nid, (d, a) in score.items():
            if d == 0 or a > d:
                continue
            path = self.ancestors(nid)
            pd = sum(score.get(p, (0, 0))[0] for p in path)
            pa = sum(score.get(p, (0, 0))[1] for p in path)
            if pd / (pd + pa) < MIN_PATH:
                continue
            key = (pd - PENALTY * pa, self.depth[nid])
            if best_key is None or key > best_key:
                best, best_key = nid, key
        return best, len(score)

    def relation(self, call, truth):
        if call is None or truth is None:
            return "no call"
        if truth in self.ancestors(call):
            return "same or deeper"
        if call in self.ancestors(truth):
            return "shallower"
        return "different lineage"


def panel(positions=None):
    people = None
    calls = defaultdict(dict)
    with gzip.open(PANEL, "rt") as f:
        for line in f:
            if line.startswith("##"):
                continue
            q = line.rstrip("\n").split("\t")
            if q[0] == "#CHROM":
                people = q[9:]
                continue
            pos = int(q[1])
            if positions is not None and pos not in positions:
                continue
            alleles = [q[3]] + q[4].split(",")
            for person, gt in zip(people, q[9:]):
                g = gt.split(":")[0]
                if g not in (".", "./."):
                    calls[person][pos] = alleles[int(g[0])]
    return calls


def chip_positions():
    out = set()
    for line in open(CHIP, errors="replace"):
        q = line.split()
        if len(q) >= 3 and q[1] == "Y":
            out.add(int(q[2]))
    return out


def main():
    tree = Tree()
    truth = {}
    for line in open(CALLS):
        q = line.split()
        if len(q) >= 3 and "-" in q[2]:
            label, snp = q[2].split("-", 1)
            match = [n for n in tree.alias.get(snp, []) if n[0] == label[0]]
            truth[q[0]] = match[0] if match else None
    result = {"tree_nodes": len(tree.parent), "nodes_with_positions": len(tree.sites), "positions": sum(len(v) for v in tree.sites.values()), "truth_mapped": sum(v is not None for v in truth.values()), "truth_total": len(truth)}
    for label, positions in (("all 60,555 sites", None), ("23andMe v5 sites", chip_positions())):
        calls = panel(positions)
        rel, depth_gain, examples, letters = Counter(), [], [], Counter()
        for person, t in truth.items():
            if t is None or person not in calls:
                continue
            c, scored = tree.call(calls[person])
            r = tree.relation(c, t)
            rel[r] += 1
            letters[(c or "?")[0] == t[0]] += 1
            if c is not None:
                depth_gain.append(tree.depth[c] - tree.depth[t])
            if r == "different lineage" and len(examples) < 5:
                examples.append({"person_truth": t, "call": c})
        result[label] = {"relation": dict(rel), "same_letter": f"{letters[True]}/{sum(letters.values())}", "mean_depth_vs_poznik": round(sum(depth_gain) / max(len(depth_gain), 1), 2), "different_lineage_examples": examples}
    OUT.write_text(json.dumps(result, indent=1))
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
