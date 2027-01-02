import * as THREE from "three";
import type { Box } from "../house";
import { CEILING, Collector, ceilingMaterials, dress, type CeilingStyle } from "../scene/ceilings";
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

const DOME = {
  // Rings of the faceted dome: inset from the hull's edge as a share of its half-size, and height.
  rings: [
    [0, STATION.far.height],
    [0.14, 12.5],
    [0.3, 16.5],
    [0.46, 18.6],
  ] as [number, number][],
  rib: 0.12,
  bays: 6,
  opacity: 0.07,
};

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
    dress(c, inner, ceil, S.style, S.accent);
    const fill = (b: Box, from: number) => c.box("solid", b, from + 0.002, ceil, T.wall);
    for (const w of v.walls) {
      if (w.height === "full") continue;
      if (w.height === "glass") {
        fill(w.box, S.full);
        continue;
      }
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
// it runs up to the roof beam like the far sides.
function pavilions(c: Collector): void {
  const Pv = STATION.pavilion;
  for (const v of station.venues as Venue[]) {
    if (v.kind !== "pavilion") continue;
    const [x0, z0, x1, z1] = [v.box[0] + Pv.inset, v.box[1] + Pv.inset, v.box[2] - Pv.inset, v.box[3] - Pv.inset];
    const y0 = Pv.rail + 0.003;
    const y1 = Pv.height - Pv.beam - 0.003;
    const gaps = v.gates.map((g) => g.box);
    const cuts = gaps.filter((b) => b[1] <= z1 + 1 && b[3] >= z1 - 1).map((b) => [b[0] - 0.3, b[2] + 0.3] as const);
    let at = x0;
    const run = (a: number, b: number) => {
      if (b - a < 0.05) return;
      c.box("glass", [a, z1 - 0.01, b, z1 + 0.01], y0, y1, T.glass);
      c.box("solid", [a, z1 - Pv.mullion / 2, b, z1 + Pv.mullion / 2], Pv.transom - Pv.mullion, Pv.transom, T.rib);
    };
    for (const [c0, c1] of [...cuts].sort((p, q) => p[0] - q[0])) {
      if (c0 > at) run(at, c0);
      at = Math.max(at, c1);
    }
    if (at < x1) run(at, x1);
    c.box("glass", [x1 - 0.01, z0, x1 + 0.01, z1], y0, y1, T.glass);
    c.box("solid", [x1 - Pv.mullion / 2, z0, x1 + Pv.mullion / 2, z1], Pv.transom - Pv.mullion, Pv.transom, T.rib);
  }
}

// The dome: glass curtains on the two low sides of the hull, up to the height of the tall glazed far sides, and a
// faceted glass vault over the whole station (house included) in flat rings, ribbed at every hip and bay.
function dome(c: Collector): void {
  const [x0, z0, x1, z1] = station.hull;
  const F = STATION.far;
  const rim = F.height;
  // Curtains on the east and south edges, just inside the hull's line.
  c.box("glass", [x1 - 0.03, z0 + 0.2, x1 - 0.01, z1 - 0.01], 0, rim, T.glass);
  c.box("glass", [x0 + 0.2, z1 - 0.03, x1 - 0.03, z1 - 0.01], 0, rim, T.glass);
  const n = Math.max(2, Math.round((z1 - z0) / F.step / 2));
  for (let i = 0; i <= n; i++) {
    const z = z0 + 0.2 + ((z1 - z0 - 0.21) * i) / n;
    c.box("solid", [x1 - 0.1, z - F.post / 2, x1 + 0.02, z + F.post / 2], 0, rim, T.rib);
  }
  const m = Math.max(2, Math.round((x1 - x0) / F.step / 2));
  for (let i = 0; i <= m; i++) {
    const x = x0 + 0.2 + ((x1 - x0 - 0.23) * i) / m;
    c.box("solid", [x - F.post / 2, z1 - 0.1, x + F.post / 2, z1 + 0.02], 0, rim, T.rib);
  }
  c.box("solid", [x1 - 0.1, z0 + 0.2, x1 + 0.02, z1 + 0.02], rim, rim + F.rail, T.rib);
  c.box("solid", [x0 + 0.2, z1 - 0.1, x1 - 0.1, z1 + 0.02], rim, rim + F.rail, T.rib);
  // The vault.
  const hx = (x1 - x0) / 2;
  const hz = (z1 - z0) / 2;
  const ring = ([k, y]: [number, number]) => [
    new THREE.Vector3(x0 + hx * k, y + F.rail, z0 + hz * k),
    new THREE.Vector3(x1 - hx * k, y + F.rail, z0 + hz * k),
    new THREE.Vector3(x1 - hx * k, y + F.rail, z1 - hz * k),
    new THREE.Vector3(x0 + hx * k, y + F.rail, z1 - hz * k),
  ];
  const rings = DOME.rings.map(ring);
  for (let r = 0; r + 1 < rings.length; r++) {
    const lo = rings[r];
    const hi = rings[r + 1];
    for (let s = 0; s < 4; s++) {
      const a = lo[s];
      const b = lo[(s + 1) % 4];
      const p = hi[(s + 1) % 4];
      const q = hi[s];
      c.polygon("glass", [a, b, p, q], T.glass);
      c.beam("solid", a, q, DOME.rib, T.rib);
      c.beam("solid", q, p, DOME.rib * 0.8, T.rib);
      for (let i = 1; i < DOME.bays; i++) {
        const t = i / DOME.bays;
        c.beam("solid", a.clone().lerp(b, t), q.clone().lerp(p, t), DOME.rib * 0.6, T.rib);
      }
    }
  }
  const top = rings[rings.length - 1];
  c.polygon("glass", top, T.glass);
  c.beam("solid", top[0], top[2], DOME.rib * 0.6, T.rib);
  c.beam("solid", top[1], top[3], DOME.rib * 0.6, T.rib);
}

export function buildStationCeilings(): THREE.Group {
  const group = new THREE.Group();
  group.name = "ceilings.station";
  const c = new Collector();
  buildings(c);
  pavilions(c);
  dome(c);
  const mats = ceilingMaterials();
  (mats.glass as THREE.MeshStandardMaterial).opacity = DOME.opacity * 2;
  for (const m of c.meshes("ceilings.station", mats)) group.add(m);
  return group;
}
