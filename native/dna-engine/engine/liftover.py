import bisect
import gzip
from collections import defaultdict

COMPLEMENT = str.maketrans("ACGT", "TGCA")


class Chain:
    def __init__(self, path):
        blocks = defaultdict(list)
        with gzip.open(path, "rt") as f:
            t = q = 0
            score = 0
            qname = qstrand = ""
            qsize = 0
            tname = ""
            for line in f:
                parts = line.split()
                if not parts:
                    continue
                if parts[0] == "chain":
                    score, tname = int(parts[1]), parts[2]
                    t, qname, qsize, qstrand, q = int(parts[5]), parts[7], int(parts[8]), parts[9], int(parts[10])
                    continue
                size = int(parts[0])
                blocks[tname].append((t, t + size, q, qname, qstrand, qsize, score))
                if len(parts) == 3:
                    t += size + int(parts[1])
                    q += size + int(parts[2])
        self.blocks = {}
        self.starts = {}
        for name, items in blocks.items():
            items.sort()
            self.blocks[name] = items
            self.starts[name] = [b[0] for b in items]

    def point(self, chrom, pos):
        items = self.blocks.get(chrom)
        if not items:
            return None
        zero = pos - 1
        i = bisect.bisect_right(self.starts[chrom], zero) - 1
        best = None
        while i >= 0:
            start, end, q, qname, strand, qsize, score = items[i]
            if start < zero - 20_000_000:
                break
            if zero < end and (best is None or score > best[3]):
                offset = q + zero - start
                best = (qname, offset + 1 if strand == "+" else qsize - offset, strand, score)
            i -= 1
        return None if best is None else best[:3]


def flip(allele, strand):
    return allele.translate(COMPLEMENT) if strand == "-" else allele
