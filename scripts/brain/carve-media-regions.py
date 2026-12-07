import array
import heapq
import math
import sys
from collections import defaultdict
from pathlib import Path

NV, NF = 47616, 95160
OLD_NCAT = 19
SCALE = 0.042
EXPERIENCES, VOICE, PHOTOS = 0, 3, 6
VIDEO_LATERAL = 0.30
VIDEO_FRONT = -0.74
VIDEO_TOP = 0.18
AUDIO_BAND = {False: 0.125, True: 0.07}
AUDIO_LATERAL = 0.3
SLICE = 0.02
SLIVER = 0.035
AUDIO_BACK, AUDIO_FRONT = -0.36, 0.34


def load(path):
    raw = Path(path).read_bytes()
    if len(raw) != NV * 6 + NF * 6 + NV * 2 + OLD_NCAT * NV:
        sys.exit("brain.bin already has more than 19 regions or is not the expected file")
    qv = array.array("h")
    qv.frombytes(raw[: NV * 6])
    faces = array.array("H")
    faces.frombytes(raw[NV * 6 : NV * 6 + NF * 6])
    base = NV * 6 + NF * 6
    kind = raw[base + NV : base + 2 * NV]
    sd_at = base + 2 * NV
    sd = [array.array("b", raw[sd_at + j * NV : sd_at + (j + 1) * NV]) for j in range(OLD_NCAT)]
    points = [(qv[i * 3] / 1e4, qv[i * 3 + 1] / 1e4, qv[i * 3 + 2] / 1e4) for i in range(NV)]
    return raw[:sd_at], faces, kind, sd, points


def neighbours(faces):
    adj = defaultdict(set)
    for t in range(NF):
        a, b, c = faces[t * 3], faces[t * 3 + 1], faces[t * 3 + 2]
        adj[a] |= {b, c}
        adj[b] |= {a, c}
        adj[c] |= {a, b}
    return adj


def to_distance(value):
    v = max(-126.5, min(126.5, value)) / 127
    return SCALE * math.atanh(v)


def to_sd(distance):
    return max(-127, min(127, round(127 * math.tanh(distance / SCALE))))


def signed_distance(field, adj, points):
    dist = [math.inf] * NV
    for i in range(NV):
        for n in adj[i]:
            if (field[i] > 0) != (field[n] > 0):
                f = field[i] / (field[i] - field[n])
                dist[i] = min(dist[i], abs(f) * math.dist(points[i], points[n]))
    heap = [(d, i) for i, d in enumerate(dist) if d < math.inf]
    heapq.heapify(heap)
    while heap:
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        for n in adj[i]:
            nd = d + math.dist(points[i], points[n])
            if nd < dist[n]:
                dist[n] = nd
                heapq.heappush(heap, (nd, n))
    return [d if field[i] > 0 else -d for i, d in enumerate(dist)]


def to_segment(p, a, b):
    ab = [b[d] - a[d] for d in range(3)]
    length = sum(v * v for v in ab)
    t = 0.0 if length == 0 else max(0.0, min(1.0, sum((p[d] - a[d]) * ab[d] for d in range(3)) / length))
    return math.dist(p, [a[d] + t * ab[d] for d in range(3)])


def without_spikes(field, adj):
    field = list(field)
    changed = True
    while changed:
        changed = False
        for i in range(NV):
            if field[i] > 0 and sum(1 for n in adj[i] if field[n] > 0) <= 2:
                field[i] = -abs(field[i]) or -1e-6
                changed = True
    return field


def largest_per_side(field, adj, points):
    seen = [False] * NV
    parts = []
    for start in range(NV):
        if seen[start] or field[start] <= 0:
            continue
        part, stack = [], [start]
        seen[start] = True
        while stack:
            i = stack.pop()
            part.append(i)
            for n in adj[i]:
                if not seen[n] and field[n] > 0:
                    seen[n] = True
                    stack.append(n)
        parts.append((points[start][0] > 0, part))
    biggest = {}
    for side, part in parts:
        biggest[side] = max(biggest.get(side, 0), len(part))
    keep = set(i for side, part in parts if len(part) >= 0.25 * biggest[side] for i in part)
    return [v if v <= 0 or i in keep else -abs(v) for i, v in enumerate(field)]


def without_slivers(dist, sd, donors, adj, points):
    grown = list(dist)
    for i in range(NV):
        if dist[i] <= 0 and any(0 < to_distance(sd[j][i]) and to_distance(sd[j][i]) - dist[i] < SLIVER for j in donors):
            grown[i] = 1e-4
    return signed_distance(grown, adj, points)


def carve(sd, field, donors):
    new = [to_sd(d) for d in field]
    for j in donors:
        channel = sd[j]
        for i in range(NV):
            channel[i] = min(channel[i], -new[i]) if new[i] > -127 else channel[i]
    return array.array("b", new)


def areas(sd, faces, points, ncat):
    total = [0.0] * ncat
    weights = [(1 / 3, 1 / 3, 1 / 3), (2 / 3, 1 / 6, 1 / 6), (1 / 6, 2 / 3, 1 / 6), (1 / 6, 1 / 6, 2 / 3)]
    for t in range(NF):
        ids = faces[t * 3], faces[t * 3 + 1], faces[t * 3 + 2]
        a, b, c = (points[k] for k in ids)
        u = [b[k] - a[k] for k in range(3)]
        w = [c[k] - a[k] for k in range(3)]
        cross = (u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0])
        area = math.sqrt(sum(x * x for x in cross)) / 2 / len(weights)
        for wt in weights:
            best, value, cover = -1, -1e9, 0.0
            for k in range(ncat):
                v = sum(sd[k][ids[q]] * wt[q] for q in range(3))
                cover += v / 254 + 0.5
                if v > value:
                    best, value = k, v
            if cover > 0.5:
                total[best] += area
    return [round(a * 100, 3) for a in total]


def main(path):
    head, faces, kind, sd, points = load(path)
    adj = neighbours(faces)
    owner = []
    for i in range(NV):
        j = max(range(OLD_NCAT), key=lambda k: sd[k][i])
        owner.append(j if sd[j][i] > 0 else -1)

    def video_field(i):
        x, y, z = points[i]
        if kind[i] != 0:
            return -1.0
        geometric = min(abs(x) - VIDEO_LATERAL, y - VIDEO_FRONT, VIDEO_TOP - z)
        return min(to_distance(sd[PHOTOS][i]), geometric)

    video = without_slivers(signed_distance(without_spikes([video_field(i) for i in range(NV)], adj), adj, points), sd, [PHOTOS], adj, points)

    donor_of = {False: EXPERIENCES, True: VOICE}
    temporal = [kind[i] == 0 and abs(points[i][0]) > AUDIO_LATERAL and owner[i] == donor_of[points[i][0] > 0] for i in range(NV)]
    crest = {}
    for i in range(NV):
        y = points[i][1]
        if temporal[i] and AUDIO_BACK <= y <= AUDIO_FRONT:
            key = (points[i][0] > 0, math.floor(y / SLICE))
            if key not in crest or points[i][2] > points[crest[key]][2]:
                crest[key] = i
    lines = {}
    for (right, _), i in sorted(crest.items(), key=lambda kv: points[kv[1]][1]):
        lines.setdefault(right, []).append(points[i])
    for right, line in lines.items():
        lines[right] = [tuple(sum(line[max(0, j - 1) : j + 2][q][d] for q in range(len(line[max(0, j - 1) : j + 2]))) / len(line[max(0, j - 1) : j + 2]) for d in range(3)) for j in range(len(line))]
    reach = [math.inf] * NV
    for i in range(NV):
        if temporal[i]:
            line = lines.get(points[i][0] > 0, [])
            reach[i] = min((to_segment(points[i], line[j], line[j + 1]) for j in range(len(line) - 1)), default=math.inf)

    def audio_field(i):
        if not temporal[i] or reach[i] == math.inf:
            return -1.0
        right = points[i][0] > 0
        return min(AUDIO_BAND[right] - reach[i], to_distance(sd[donor_of[right]][i]))

    audio = without_slivers(signed_distance(without_spikes(largest_per_side([audio_field(i) for i in range(NV)], adj, points), adj), adj, points), sd, [EXPERIENCES], adj, points)

    sd.append(carve(sd, video, [PHOTOS]))
    sd.append(carve(sd, audio, [EXPERIENCES, VOICE]))
    ncat = len(sd)
    out = bytearray(head)
    for channel in sd:
        out += channel.tobytes()
    Path(path).write_bytes(bytes(out))
    print("ncat", ncat)
    print("areas", areas(sd, faces, points, ncat))


if __name__ == "__main__":
    main(sys.argv[1])
