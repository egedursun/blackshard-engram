import array
import heapq
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

NV, NF = 47616, 95160
SCALE = 0.042
NEAR = 0.15
RING = 0.18
FRAGMENT = 0.6


def load(path):
    raw = Path(path).read_bytes()
    base = NV * 6 + NF * 6 + NV * 2
    ncat = (len(raw) - base) // NV
    qv = array.array("h")
    qv.frombytes(raw[: NV * 6])
    faces = array.array("H")
    faces.frombytes(raw[NV * 6 : NV * 6 + NF * 6])
    sd = [array.array("b", raw[base + j * NV : base + (j + 1) * NV]) for j in range(ncat)]
    points = [(qv[i * 3] / 1e4, qv[i * 3 + 1] / 1e4, qv[i * 3 + 2] / 1e4) for i in range(NV)]
    return raw[:base], faces, sd, points


def neighbours(faces):
    adj = defaultdict(set)
    for t in range(NF):
        a, b, c = faces[t * 3], faces[t * 3 + 1], faces[t * 3 + 2]
        adj[a] |= {b, c}
        adj[b] |= {a, c}
        adj[c] |= {a, b}
    return adj


def labels(sd):
    out = []
    for i in range(NV):
        k = max(range(len(sd)), key=lambda j: sd[j][i])
        out.append(k if sd[k][i] > 0 else -1)
    return out


def spread(seeds, allowed, adj, points, limit):
    dist = dict(seeds)
    heap = [(d, i) for i, d in seeds.items()]
    heapq.heapify(heap)
    while heap:
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        for n in adj[i]:
            if not allowed(n):
                continue
            nd = d + math.dist(points[i], points[n])
            if nd <= limit and nd < dist.get(n, math.inf):
                dist[n] = nd
                heapq.heappush(heap, (nd, n))
    return dist


def components(label, cat, adj):
    seen, parts = set(), []
    for start in range(NV):
        if label[start] != cat or start in seen:
            continue
        part, stack = [], [start]
        seen.add(start)
        while stack:
            i = stack.pop()
            part.append(i)
            for n in adj[i]:
                if label[n] == cat and n not in seen:
                    seen.add(n)
                    stack.append(n)
        parts.append(part)
    return parts


def to_sd(distance):
    return max(-127, min(127, round(127 * math.tanh(distance / SCALE))))


def main(path, original_path):
    head, faces, sd, points = load(path)
    original = labels(load(original_path)[2])
    adj = neighbours(faces)
    label = labels(sd)
    moved = [i for i in range(NV) if label[i] != original[i]]
    near = spread({i: 0.0 for i in moved}, lambda n: True, adj, points, NEAR)
    cats = {label[i] for i in near} - {-1}
    new = list(label)
    for cat in cats:
        piece_of = {}
        for number, part in enumerate(components(original, cat, adj)):
            for i in part:
                piece_of[i] = (number, len(part))
        largest = {}
        found = []
        for part in components(label, cat, adj):
            sources = Counter(piece_of[i] for i in part if i in piece_of)
            source = sources.most_common(1)[0][0] if sources else None
            found.append((part, source))
            largest[source] = max(largest.get(source, 0), len(part))
        for part, source in found:
            if len(part) == largest[source]:
                continue
            limit = 40 if source is None else FRAGMENT * source[1]
            if len(part) < limit and any(i in near for i in part):
                for i in part:
                    new[i] = -2
    lost = [i for i in range(NV) if new[i] == -2]
    for _ in range(len(lost)):
        pending = [i for i in range(NV) if new[i] == -2]
        if not pending:
            break
        for i in pending:
            votes = Counter(new[n] for n in adj[i] if new[n] not in (-2, label[i]))
            if votes:
                new[i] = votes.most_common(1)[0][0]
    for i in range(NV):
        if new[i] == -2:
            new[i] = label[i]
    changed = {i for i in range(NV) if new[i] != label[i]}
    moved = {i for i in range(NV) if new[i] != original[i]}
    ring = set(spread({i: 0.0 for i in moved}, lambda n: True, adj, points, RING))
    affected = ({new[i] for i in ring} | {original[i] for i in ring}) - {-1}
    margin = {}
    for i in ring:
        values = [sd[j][i] for j in range(len(sd))]
        margin[i] = values

    def margin_of(k, i):
        if i in changed:
            return 4.0 if new[i] == k else -4.0
        values = margin[i] if i in margin else [sd[j][i] for j in range(len(sd))]
        others = max(v for j, v in enumerate(values) if j != k)
        return float(values[k] - others)

    for k in affected:
        inside = [new[i] == k for i in range(NV)]
        seeds = {}
        for i in ring:
            mi = margin_of(k, i)
            for n in adj[i]:
                if inside[i] == inside[n]:
                    continue
                mn = margin_of(k, n)
                if (mi > 0) == (mn > 0) or mi == mn:
                    part = 0.5
                else:
                    part = abs(mi) / (abs(mi) + abs(mn))
                seeds[i] = min(seeds.get(i, math.inf), part * math.dist(points[i], points[n]))
        dist = spread(seeds, lambda n: n in ring, adj, points, RING)
        channel = sd[k]
        for i in ring:
            d = dist.get(i, RING)
            channel[i] = to_sd(d if inside[i] else -d)
    out = bytearray(head)
    for channel in sd:
        out += channel.tobytes()
    Path(path).write_bytes(bytes(out))
    print("reassigned", len(changed), "affected", sorted(affected))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
