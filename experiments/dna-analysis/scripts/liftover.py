import bisect
import gzip
from collections import defaultdict


class Chain:
    def __init__(self, path):
        blocks = defaultdict(list)
        with gzip.open(path, "rt") as f:
            header = None
            t = q = 0
            for line in f:
                parts = line.split()
                if not parts:
                    continue
                if parts[0] == "chain":
                    header = parts
                    t, q = int(parts[5]), int(parts[10])
                    score, tname, qname, qstrand, qsize = int(parts[1]), parts[2], parts[7], parts[9], int(parts[8])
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
        while i >= 0 and items[i][0] <= zero:
            start, end, q, qname, strand, qsize, score = items[i]
            if zero < end and (best is None or score > best[2]):
                offset = q + zero - start
                best = (qname, offset + 1 if strand == "+" else qsize - offset, score, strand)
            if start < zero - 10_000_000:
                break
            i -= 1
        return None if best is None else (best[0], best[1], best[3])
