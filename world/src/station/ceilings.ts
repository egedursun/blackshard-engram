import * as THREE from "three";
import type { Box } from "../house";
import { CEILING, CEILING_TONES, Collector, ceilingMaterials, dress, type CeilingStyle } from "../scene/ceilings";
import { minusBoxes } from "../scene/building";
import { domeGlass } from "./dome-glass";
import { station, type Venue } from "./layout";
import { STATION } from "./rules";
import { STATION_TONES as T } from "./theme";
import { SHELL as KAFE } from "./kafe/scene";
import { RESTORAN_SHELL as RESTORAN } from "./restoran/scene";
import { BAR_SHELL as BAR } from "./barsokak/scene";
import { GALERI_SHELL as GALERI } from "./galeri/scene";

// The station's first-person layer (human-scratchpad/DUNYAYA-GIRIS.md, "Tavan": "İstasyonda kubbe ve cam pavyonlar
// görünür"): a ceiling over every venue building (the café, the restaurant, the bar, the gallery hall) with the walls the
// top-down view cuts raised to it, the pavilions' camera-side glass run up to their roofs, and a faceted glass dome
// over the whole station. Built once, lazily, the first time first person starts with the station loaded.

type BuildingWall = { box: Box; kind: string; height: "full" | "cut" | "glass"; side: string; venue?: string; part?: string };

// Per venue building: the height of its full walls, how far their cap stands above it (the ceiling sits on the cap),
// the top of what each kind of cut wall draws, and the ceiling's dress.
type Shell = { full: number; cap: number; front: number; partition: number; pass: number; back: number; style: CeilingStyle; accent: string };

export const STATION_SHELLS: Record<string, Shell> = {
  kafe: { full: KAFE.full, cap: 0.04, front: KAFE.fascia + 0.03, partition: KAFE.partition + 0.04, pass: KAFE.partition + 0.67, back: KAFE.partition + 0.04, style: "wood", accent: "#ffe2ad" },
  restoran: { full: RESTORAN.full, cap: 0.04, front: RESTORAN.fascia + 0.03, partition: RESTORAN.partition + 0.04, pass: RESTORAN.partition + 0.75, back: RESTORAN.parapet + 0.05, style: "wood", accent: "#ffd9a0" },
  bar: { full: BAR.full, cap: 0.04, front: BAR.fascia + 0.03, partition: BAR.full, pass: BAR.full, back: BAR.full, style: "acoustic", accent: "#5eead4" },
  galeri: { full: GALERI.full, cap: 0.05, front: GALERI.full, partition: GALERI.cut + 0.05, pass: GALERI.cut + 0.05, back: GALERI.cut + 0.05, style: "panel", accent: "#f5f4fb" },
};

const TABLES = new Set(["cafe_table", "restoran_table", "bar_high_table"]);

function horizontal(b: Box): boolean {
  return b[2] - b[0] >= b[3] - b[1];
}

function venueBuildings(): { id: string; box: Box; shell: Shell; walls: BuildingWall[] }[] {
  const by = new Map<string, BuildingWall[]>();
  for (const w of station.walls as unknown as BuildingWall[]) {
    if (w.kind !== "building") continue;
    const id = w.part ?? w.venue ?? "";
    by.set(id, [...(by.get(id) ?? []), w]);
  }
  const out: { id: string; box: Box; shell: Shell; walls: BuildingWall[] }[] = [];
  for (const [id, walls] of by) {
    const shell = STATION_SHELLS[id];
    if (!shell) continue;
    const box = walls.reduce<Box>((b, w) => [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    out.push({ id, box, shell, walls });
  }
  return out;
}

function buildings(c: Collector): void {
  const features = (station as unknown as { features: unknown }).features as { kind: string; name: string; box: Box }[];
  const passes = features.filter((f) => f.kind === "pass").map((f) => f.box);
  const doors = features.filter((f) => f.kind === "door");
  for (const v of venueBuildings()) {
    const S = v.shell;
    const ceil = S.full + S.cap;
    c.box("solid", v.box, ceil, ceil + CEILING.slab, T.wall);
    const inner: Box = [v.box[0] + 0.16, v.box[1] + 0.16, v.box[2] - 0.16, v.box[3] - 0.16];
    // The ceiling's skin in the venue's style, under the slab inside the walls.
    c.box("solid", inner, ceil - CEILING.skin, ceil, CEILING_TONES[S.style].skin);
    // Lights over the venue's tables inside the building.
    const anchors = (station.items as { item: string; box: Box }[]).filter((i) => TABLES.has(i.item) && i.box[0] >= inner[0] && i.box[2] <= inner[2] && i.box[1] >= inner[1] && i.box[3] <= inner[3]).map((i) => ({ box: i.box, low: CEILING.pendant.low }));
    dress(c, inner, ceil - CEILING.skin, S.style, S.accent, [], anchors);
    // A fill stops at the faces of the building's full walls it runs into (the layout lets a cut wall's end reach into
    // the corner of a full one), so it never doubles their faces or their cap.
    const fulls = v.walls.filter((w) => w.height === "full").map((w) => w.box);
    const fill = (b: Box, from: number) => {
      for (const p of minusBoxes(b, fulls)) c.box("solid", p, from + 0.002, ceil, T.wall);
    };
    for (const w of v.walls) {
      if (w.height === "full") continue;
      // A glass wall (the gallery's) already carries its stone cap up to the ceiling's height in every view.
      if (w.height === "glass") continue;
      if (w.side === "partition") {
        const along = horizontal(w.box);
        const a0 = along ? w.box[0] : w.box[1];
        const a1 = along ? w.box[2] : w.box[3];
        const span = (s: number, e: number): Box => (along ? [s, w.box[1], e, w.box[3]] : [w.box[0], s, w.box[2], e]);
        let at = a0;
        for (const p of passes.filter((p) => along && p[1] >= w.box[1] - 0.01 && p[3] <= w.box[3] + 0.01 && p[2] > a0 && p[0] < a1).sort((p, q) => p[0] - q[0])) {
          if (p[0] > at) fill(span(at, p[0]), S.partition);
          fill(span(Math.max(at, p[0]), Math.min(a1, p[2])), S.pass + 0.05);
          at = Math.min(a1, p[2]);
        }
        if (a1 > at) fill(span(at, a1), S.partition);
        continue;
      }
      fill(w.box, w.side === "back" ? S.back : S.front);
    }
    // Over the doors: the shopfront's fascia line, or a lintel over an inner door.
    for (const d of doors) {
      const b = d.box;
      if (b[0] < v.box[0] - 0.01 || b[2] > v.box[2] + 0.01 || b[1] < v.box[1] - 0.01 || b[3] > v.box[3] + 0.01) continue;
      const onEdge = Math.abs(b[1] - v.box[1]) < 0.2 || Math.abs(b[3] - v.box[3]) < 0.2 || Math.abs(b[0] - v.box[0]) < 0.2 || Math.abs(b[2] - v.box[2]) < 0.2;
      fill(b, onEdge ? S.front : 2.1 + 0.05);
    }
  }
}

// The pavilions (the park, the camp) keep their camera-side glass at rail height in the top-down view; in first person
// it runs up to the roof beam like the far sides. Each run stops at the faces of the corner posts and, where it is
// broken for a gate, at a mullion of its own, so no end of glass or transom lies on another face; the pane stands in the
// roof beam.
function pavilions(c: Collector): void {
  const Pv = STATION.pavilion;
  const half = Pv.post / 2;
  const m = Pv.mullion;
  for (const v of station.venues as Venue[]) {
    if (v.kind !== "pavilion") continue;
    const [x0, z0, x1, z1] = [v.box[0] + Pv.inset, v.box[1] + Pv.inset, v.box[2] - Pv.inset, v.box[3] - Pv.inset];
    const y0 = Pv.rail + 0.003;
    const y1 = Pv.height - Pv.beam;
    const gaps = v.gates.map((g) => g.box);
    const cuts = gaps.filter((b) => b[1] <= z1 + 1 && b[3] >= z1 - 1).map((b) => [b[0] - 0.3, b[2] + 0.3] as const);
    // A run along one side from a to b (along x on the z1 side, along z on the x1 side); `openA`/`openB`: that end is
    // at a gate, not at a post.
    const run = (alongX: boolean, line: number, a: number, b: number, openA: boolean, openB: boolean) => {
      const box = (s: number, e: number, w: number): Box => (alongX ? [s, line - w, e, line + w] : [line - w, s, line + w, e]);
      // The mullion stands deeper in the roof beam than the pane, so their tops never meet on one plane.
      if (openA) c.box("solid", box(a, a + m, m / 2), Pv.rail, y1 + 2 * CEILING.bury, T.rib);
      if (openB) c.box("solid", box(b - m, b, m / 2), Pv.rail, y1 + 2 * CEILING.bury, T.rib);
      const s = openA ? a + m : a;
      const e = openB ? b - m : b;
      if (e - s < 0.05) return;
      // The pane's ends stand inside the post or mullion it meets; the transom meets their faces.
      c.box("glass", box(s - CEILING.bury, e + CEILING.bury, 0.01), y0, y1 + CEILING.bury, T.glass);
      c.box("solid", box(s, e, m / 2), Pv.transom - m, Pv.transom, T.rib);
    };
    let at = x0 + half;
    let open = false;
    for (const [c0, c1] of [...cuts].sort((p, q) => p[0] - q[0])) {
      if (c0 > at) run(true, z1, at, c0, open, true);
      at = Math.max(at, c1);
      open = true;
    }
    if (at < x1 - half) run(true, z1, at, x1 - half, open, false);
    run(false, x1, z0 + half, z1 - half, false, false);
  }
}

// The dome over the whole station (house included). The two low sides of the hull get glass curtains up to the height
// of the tall glazed far sides: over the near rails the curtain stands on the rail's cap, elsewhere (the house's deck)
// on the floor, in the rail's line either way. A rim rail runs round all four sides on the far walls' rails and the
// curtains' heads, and the faceted vault stands on it in flat rings: tinted panes that catch the sky and brighten at a
// grazing look (domeGlass), few deep ribs with a cap over the glass and a web under it, and a hub where the crown's
// ribs meet.
export const DOME = {
  // Rings of the faceted dome: inset from the hull's edge as a share of its half-size, and height.
  rings: [
    [0, STATION.far.height],
    [0.14, 12.5],
    [0.3, 16.5],
    [0.46, 18.6],
  ] as [number, number][],
  // Ribs: cap width over the glass, web width and depth under it, per rank.
  hip: { cap: 0.7, web: 0.26, depth: 0.62 },
  ring: { cap: 0.6, web: 0.22, depth: 0.5 },
  bay: { cap: 0.44, web: 0.18, depth: 0.4 },
  cap: 0.09,
  bays: 3,
  hub: { r: 2.4, h: 0.7, ring: 0.36 },
  rib: "#6f8197",
  curtain: { post: 0.16, across: 0.12, step: 6.4 },
  tint: "#8fc7ea",
  sky: "#35507a",
  base: 0.07,
  edge: 0.32,
};

type Wall = { box: Box; kind: string; side: string };

// A rib along a→b on a glass surface whose outward normal there is n: a cap over the glass and a web under it, the web's
// top inside the cap, the glass running through the web, so none of their faces lies on the glass.
function rib(c: Collector, a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3, r: { cap: number; web: number; depth: number }): void {
  const len = a.distanceTo(b);
  if (len < 1e-3) return;
  const z = b.clone().sub(a).normalize();
  const y = n.clone().sub(z.clone().multiplyScalar(n.dot(z))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const basis = new THREE.Matrix4().makeBasis(x, y, z);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const piece = (w: number, lo: number, hi: number) => {
    const m = basis.clone().setPosition(mid.clone().add(y.clone().multiplyScalar((lo + hi) / 2)));
    c.oriented("solid", m, w, hi - lo, len, DOME.rib);
  };
  piece(r.cap, 0.012, 0.012 + DOME.cap);
  piece(r.web, -r.depth, 0.012 + DOME.cap / 2);
}

function dome(c: Collector): void {
  const [x0, z0, x1, z1] = station.hull as Box;
  const F = STATION.far;
  const rim = F.height;
  const walls = station.walls as unknown as Wall[];
  const top = walls.find((w) => w.kind === "far" && w.side === "top")!.box;
  const left = walls.find((w) => w.kind === "far" && w.side === "left")!.box;
  const nearRight = walls.find((w) => w.kind === "near" && w.side === "right")!.box;
  const nearBottom = walls.find((w) => w.kind === "near" && w.side === "bottom")!.box;
  const near = STATION.near;
  const C = DOME.curtain;
  // The curtains' lines: the near rails' middles, carried on along the house's deck.
  const xe = (nearRight[0] + nearRight[2]) / 2;
  const zs = (nearBottom[1] + nearBottom[3]) / 2;
  const innerTop = top[3] + 0.03;
  const innerLeft = left[2] + 0.03;
  // A curtain along one low side from a to b: posts from a (the far wall's inner face) to b, standing on the near rail's
  // cap over [r0, r1] and on the floor past it; glass from `from` (inside the far wall) into the last post, on the
  // rail's cap up to the rail's end post and on the floor from inside that post on. Every end of glass stands inside
  // an opaque piece, and the glass's and the posts' feet lie at different depths inside the cap.
  const curtain = (alongX: boolean, line: number, from: number, a: number, b: number, r0: number, r1: number) => {
    const box = (s: number, e: number, w: number): Box => (alongX ? [s, line - w, e, line + w] : [line - w, s, line + w, e]);
    const split = r1 - 0.05;
    c.box("glass", box(from, split, 0.01), near.height - 0.02, rim + CEILING.bury, T.glass);
    c.box("glass", box(split, b - CEILING.bury, 0.01), 0, rim + CEILING.bury, T.glass);
    const n = Math.max(2, Math.round((b - a) / C.step));
    for (let i = 0; i <= n; i++) {
      const p = Math.min(b - C.post / 2, Math.max(a + C.post / 2, a + ((b - a) * i) / n));
      c.box("solid", box(p - C.post / 2, p + C.post / 2, C.across / 2), p >= r0 && p <= r1 ? near.height - 0.035 : 0, rim + 0.002, T.rib);
    }
  };
  // The first post stands 4 cm off the far wall's inner face, clear of its posts' and rails' overhang (3 cm).
  curtain(false, xe, (top[1] + top[3]) / 2, top[3] + 0.04, zs - C.across / 2 - 0.07, nearRight[1], nearRight[3]);
  curtain(true, zs, (left[0] + left[2]) / 2, left[2] + 0.04, x1, nearBottom[0], nearBottom[2]);
  // The rim rail on all four sides; each run stops against the one it meets.
  const R = F.rail;
  c.box("solid", [x0, top[1] - 0.03, x1, innerTop], rim, rim + R, T.rib);
  c.box("solid", [left[0] - 0.03, innerTop, innerLeft, z1], rim, rim + R, T.rib);
  c.box("solid", [xe - 0.07, innerTop, xe + 0.07, zs - 0.07], rim, rim + R, T.rib);
  c.box("solid", [innerLeft, zs - 0.07, x1, zs + 0.07], rim, rim + R, T.rib);
  // The vault.
  const hx = (x1 - x0) / 2;
  const hz = (z1 - z0) / 2;
  const ring = ([k, y]: [number, number]) => [
    new THREE.Vector3(x0 + hx * k, y + R, z0 + hz * k),
    new THREE.Vector3(x1 - hx * k, y + R, z0 + hz * k),
    new THREE.Vector3(x1 - hx * k, y + R, z1 - hz * k),
    new THREE.Vector3(x0 + hx * k, y + R, z1 - hz * k),
  ];
  const rings = DOME.rings.map(ring);
  const centre = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
  // The outward normal of the panel a-b-p-q.
  const normal = (a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3) => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(p, a)).normalize();
    const out = a.clone().add(p).multiplyScalar(0.5).sub(centre);
    return n.dot(out) < 0 ? n.negate() : n;
  };
  for (let r = 0; r + 1 < rings.length; r++) {
    const lo = rings[r];
    const hi = rings[r + 1];
    const up = r + 2 < rings.length ? rings[r + 2] : null;
    for (let s = 0; s < 4; s++) {
      const a = lo[s];
      const b = lo[(s + 1) % 4];
      const p = hi[(s + 1) % 4];
      const q = hi[s];
      const n = normal(a, b, p);
      c.polygon("dome", [a, b, p, q], DOME.tint);
      // The hip between this side and the one before it, on the mean of their two normals.
      const prev = normal(lo[(s + 3) % 4], a, q);
      rib(c, a, q, n.clone().add(prev).normalize(), DOME.hip);
      // The ring beam at the top of the band, on the mean of this band's and the next one's normals.
      const next = up ? normal(q, p, up[(s + 1) % 4]) : new THREE.Vector3(0, 1, 0);
      rib(c, q, p, n.clone().add(next).normalize(), DOME.ring);
      for (let i = 1; i < DOME.bays; i++) {
        const t = i / DOME.bays;
        rib(c, a.clone().lerp(b, t), q.clone().lerp(p, t), n, DOME.bay);
      }
    }
  }
  // The crown: a flat pane crossed by two ribs that meet in a hub.
  const crown = rings[rings.length - 1];
  c.polygon("dome", crown, DOME.tint);
  const up = new THREE.Vector3(0, 1, 0);
  const mid = crown[0].clone().add(crown[2]).multiplyScalar(0.5);
  const H = DOME.hub;
  for (const k of [0, 1]) {
    const from = crown[k];
    const to = crown[k + 2];
    const d = to.clone().sub(from).normalize();
    rib(c, from, mid.clone().sub(d.clone().multiplyScalar(H.r)), up, DOME.ring);
    rib(c, mid.clone().add(d.clone().multiplyScalar(H.r)), to, up, DOME.ring);
  }
  // The hub: an octagon of two crossed squares, its bottom under the ribs' webs, its top over their caps, and a ring
  // round it.
  const hub = (turn: number, r: number, lo: number, hi: number) => {
    const m = new THREE.Matrix4().makeRotationY(turn).setPosition(mid.x, mid.y + (lo + hi) / 2, mid.z);
    c.oriented("solid", m, r * 2, hi - lo, r * 2, DOME.rib);
  };
  hub(0, H.r * 0.82, -H.h, 0.012 + DOME.cap + 0.04);
  hub(Math.PI / 4, H.r * 0.82 - 0.004, -H.h - 0.03, 0.012 + DOME.cap + 0.02);
  hub(0, H.r, -DOME.ring.depth + 0.02, -DOME.ring.depth + 0.02 + H.ring);
}

export function buildStationCeilings(): THREE.Group {
  const group = new THREE.Group();
  group.name = "ceilings.station";
  const c = new Collector();
  buildings(c);
  pavilions(c);
  dome(c);
  const mats = ceilingMaterials();
  mats.glass.opacity = 0.14;
  mats.dome = domeGlass(DOME);
  for (const m of c.meshes("ceilings.station", mats)) group.add(m);
  return group;
}
