import gzip
import json
from collections import defaultdict
from pathlib import Path


class Tree:
    def __init__(self, tree_path, positions_path):
        self.parent, self.depth = {}, {}
        root = json.load(open(tree_path))
        stack = [(root, None, 0)]
        while stack:
            node, parent, depth = stack.pop()
            nid = node["id"]
            self.parent[nid], self.depth[nid] = parent, depth
            for child in node.get("children", []):
                stack.append((child, nid, depth + 1))
        self.sites = defaultdict(list)
        with open(positions_path) as f:
            for line in f:
                q = line.rstrip("\n").split("\t")
                if len(q) >= 7 and q[3].isdigit() and q[2] in self.parent and len(q[5]) == 1 and len(q[6]) == 1:
                    self.sites[q[2]].append((int(q[3]), q[5], q[6], q[1]))

    def positions(self):
        return {p for sites in self.sites.values() for p, _, _, _ in sites}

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
            for pos, anc, der, _ in sites:
                x = alleles.get(pos)
                d += x == der
                a += x == anc
            if d or a:
                score[nid] = (d, a)
        best, key = None, None
        for nid, (d, a) in score.items():
            if d == 0 or a > d:
                continue
            path = self.ancestors(nid)
            pd = sum(score.get(p, (0, 0))[0] for p in path)
            pa = sum(score.get(p, (0, 0))[1] for p in path)
            if pd / (pd + pa) < 0.9:
                continue
            k = (pd - 2 * pa, self.depth[nid])
            if key is None or k > key:
                best, key = nid, k
        if best is None:
            return None
        markers = [name for pos, anc, der, name in self.sites[best] if alleles.get(pos) == der]
        path = self.ancestors(best)
        return {"haplogroup": best, "depth": self.depth[best], "derived_on_path": sum(score.get(p, (0, 0))[0] for p in path), "ancestral_on_path": sum(score.get(p, (0, 0))[1] for p in path), "defining_markers_seen": markers[:20], "lineage": [p for p in reversed(path) if p and p != "ROOT"]}


def reference(fasta):
    with gzip.open(fasta, "rt") as f:
        header = f.readline()
        start = 1
        fields = header.split()
        for field in fields:
            if field.startswith("chromosome:"):
                parts = field.split(":")
                if len(parts) >= 4 and parts[3].isdigit():
                    start = int(parts[3])
        return start, "".join(line.strip() for line in f)


def call(pack, genome):
    if genome.sex != "male":
        return None
    if genome.kind == "wgs":
        build = genome.build
        tree = Tree(pack["ytree"], pack[f"ypositions_{build}"])
        alleles = dict(genome.y_native)
        if genome.absent_is_reference:
            start, seq = reference(pack[f"y_reference_{build}"])
            for pos in tree.positions():
                if pos not in alleles:
                    i = pos - start
                    if 0 <= i < len(seq) and seq[i].upper() in "ACGT":
                        alleles[pos] = seq[i].upper()
    else:
        tree = Tree(pack["ytree"], pack["ypositions_37"])
        alleles = {p: g[0] for (c, p), g in genome.calls.items() if c == "Y" and g and len(set(g)) == 1}
    result = tree.call(alleles)
    if result:
        result["sites_read"] = len(alleles)
    return result
