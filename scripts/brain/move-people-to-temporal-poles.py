import array
import heapq
import math
import sys
from collections import defaultdict
from pathlib import Path

NV, NF = 47616, 95160
SCALE = 0.042
RING = 0.18
PEOPLE, VOICE, FACE, VIDEOS, AUDIO = 18, 3, 4, 19, 20
GROW = {False: 120, True: 175}
DONOR_BLOCK = {PEOPLE, VOICE, FACE, VIDEOS, AUDIO}


def load(path):
    raw = Path(path).read_bytes()
    base = NV * 6 + NF * 6 + NV * 2
    ncat = (len(raw) - base) // NV
    qv = array.array("h")
    qv.frombytes(raw[: NV * 6])
    faces = array.array("H")
    faces.frombytes(raw[NV * 6 : NV * 6 + NF * 6])
    kind = raw[NV * 6 + NF * 6 + NV : base]
    sd = [array.array("b", raw[base + j * NV : base + (j + 1) * NV]) for j in range(ncat)]
    points = [(qv[i * 3] / 1e4, qv[i * 3 + 1] / 1e4, qv[i * 3 + 2] / 1e4) for i in range(NV)]
    return raw[:base], faces, kind, sd, points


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


def flood(seeds, allowed, adj, points):
    dist = {i: 0.0 for i in seeds}
    heap = [(0.0, i) for i in seeds]
    order = []
    while heap:
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        order.append(i)
        for n in adj[i]:
            if not allowed(n):
                continue
            nd = d + math.dist(points[i], points[n])
            if nd < dist.get(n, math.inf):
                dist[n] = nd
                heapq.heappush(heap, (nd, n))
    return order


def signed_distance(inside, adj, points, near, margin):
    dist = [math.inf] * NV
    for i in near:
        for n in adj[i]:
            if inside[i] != inside[n]:
                mi, mn = margin(i), margin(n)
                part = abs(mi) / (abs(mi) + abs(mn)) if (mi > 0) != (mn > 0) and mi != mn else 0.5
                dist[i] = min(dist[i], part * math.dist(points[i], points[n]))
    heap = [(d, i) for i, d in enumerate(dist) if d < math.inf]
    heapq.heapify(heap)
    while heap:
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        for n in adj[i]:
            if n in near:
                nd = d + math.dist(points[i], points[n])
                if nd < dist[n]:
                    dist[n] = nd
                    heapq.heappush(heap, (nd, n))
    return dist


def to_sd(distance):
    return max(-127, min(127, round(127 * math.tanh(distance / SCALE))))


def main(path):
    head, faces, kind, sd, points = load(path)
    adj = neighbours(faces)
    label = labels(sd)
    parts = components(label, PEOPLE, adj)
    frontal = [p for p in parts if len(p) > 100 and sum(points[i][2] for i in p) / len(p) > -0.2]
    if not frontal:
        sys.exit("the People region has no frontal piece; nothing to move")
    moved = set(frontal[0])
    new = list(label)

    owner_of = {}
    seeds = []
    for i in moved:
        for n in adj[i]:
            if n not in moved and label[n] >= 0 and label[n] != PEOPLE:
                owner_of[n] = label[n]
                seeds.append(n)
    dist = {i: 0.0 for i in seeds}
    heap = [(0.0, i) for i in seeds]
    while heap:
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        for n in adj[i]:
            if n in moved:
                nd = d + math.dist(points[i], points[n])
                if nd < dist.get(n, math.inf):
                    dist[n] = nd
                    owner_of[n] = owner_of[i]
                    heapq.heappush(heap, (nd, n))
    for i in moved:
        new[i] = owner_of.get(i, -1)

    poles = [p for p in parts if p is not frontal[0]]
    for right in (False, True):
        side = [i for p in poles for i in p if (points[i][0] > 0) == right]

        def allowed(n, right=right):
            x, y, z = points[n]
            return kind[n] != 2 and (x > 0) == right and abs(x) > 0.12 and y > 0.05 and z < 0.0 and label[n] not in DONOR_BLOCK

        grown = [i for i in flood(side, allowed, adj, points) if label[i] != PEOPLE][: GROW[right]]
        for i in grown:
            new[i] = PEOPLE

    changed = {i for i in range(NV) if new[i] != label[i]}
    affected = {label[i] for i in changed} | {new[i] for i in changed}
    affected.discard(-1)
    near = set(changed)
    frontier = list(changed)
    reach = {i: 0.0 for i in changed}
    heap = [(0.0, i) for i in frontier]
    while heap:
        d, i = heapq.heappop(heap)
        if d > reach[i]:
            continue
        for n in adj[i]:
            nd = d + math.dist(points[i], points[n])
            if nd <= RING and nd < reach.get(n, math.inf):
                reach[n] = nd
                near.add(n)
                heapq.heappush(heap, (nd, n))
    before = {i: [sd[j][i] for j in range(len(sd))] for i in near | {n for i in near for n in adj[i]}}

    def margin_for(k):
        def margin(i):
            if i in changed:
                return 4.0 if new[i] == k else -4.0
            values = before[i]
            return float(values[k] - max(v for j, v in enumerate(values) if j != k))
        return margin

    for k in affected:
        inside = [new[i] == k for i in range(NV)]
        dist = signed_distance(inside, adj, points, near, margin_for(k))
        channel = sd[k]
        for i in near:
            d = dist[i] if dist[i] < math.inf else RING
            channel[i] = to_sd(d if inside[i] else -d)
    out = bytearray(head)
    for channel in sd:
        out += channel.tobytes()
    Path(path).write_bytes(bytes(out))
    print("moved", len(moved), "grown", sum(1 for i in changed if new[i] == PEOPLE), "affected", sorted(affected))


if __name__ == "__main__":
    main(sys.argv[1])
