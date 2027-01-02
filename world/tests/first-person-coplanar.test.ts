import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house, type Box } from "../src/house";
import { PARTITIONS, loadLateItems, pieces, placements } from "../src/items/catalog";
import { WINDOW_HEAD, WINDOW_SILL } from "../src/layout";
import { FIRST_PERSON_DOOR_HEAD, WALL_T, buildBuilding, doorInfos, uniqueWalls } from "../src/scene/building";
import { CASING, CEILING, buildHouseCeilings, doorDress } from "../src/scene/ceilings";
import { ISO } from "../src/scene/camera";
import { buildBatches } from "../src/scene/instancer";
import { viewPlans } from "../src/scene/views";
import { loadStation } from "../src/station";
import { buildStationCeilings } from "../src/station/ceilings";
import { station } from "../src/station/layout";
import { STATION } from "../src/station/rules";
import { COPLANAR, area, clip, flat, overlapArea, type Face } from "./coplanar";
import { drawables, type Drawable } from "./scene-faces";
import { useStation } from "./station-setup";

// The z-fighting and phantom-surface gate for first person (scene/first-person-view.ts). The scene-coplanar gate scans
// the scene as the top-down camera sees it; this one turns first person's drawing on (the house's ceilings, raised
// walls, window infill, partitions and lintels, the door leaves at door height with their casings, saddles, mouldings
// and pulls, the station's venue ceilings, its pavilion glass and its dome) and scans it against everything else the
// screen draws (the building, the furniture in its real batches, the station's layer), from every side, since the eye
// in first person looks every way. Faces pressed flat against an opaque face turned the other way, and faces looking
// down at floor level, are never seen and are left out.
//
// Three checks:
// - no face of first person's layer lies on one plane with another face it overlaps that looks different (material,
//   vertex colour, instance colour), in any orientation: walls, slabs, caps, ceilings, the dome's slanted panes;
//   and no face of the house's walls turned away from the top-down camera (which the scene-coplanar gate drops) lies
//   on one plane with another wall face that looks different: the house's corners and joins seen from the walkway;
// - no solid piece of it stands in a door, window or view-frame opening of the layout (house and station);
// - no solid piece of it reaching lower than the lowest light (1.9 m) stands anywhere but on a real wall's, door's or
//   partition's footprint: a raised wall is the wall under it, never a slab across a room.
//
// Every finding prints where it is and what it is.

// The corridors' wall dress (scene/corridor-walls.ts, "hall.walls") is part of first person's layer.
const FP = /ceilings\.|hall\.walls|door\.leaf|door\.line|door\.dress/;
// The house's walls (scene/building.ts): their bodies, skins and caps.
const WALLS = /^building > wall(\.top)?$/;
// A face's plane, bucketed: its normal in cells of 0.02 and its distance in millimetres. Two faces closer than the
// coplanar gap fall in the same or a neighbouring distance bucket.
const CELL = 0.02;
const MM = 1e-3;

type Tri = { d: Drawable; a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; n: THREE.Vector3; look: string; both: boolean };

function* triangles(d: Drawable): Generator<Tri> {
  const geo = d.mesh.geometry;
  const pos = geo.attributes.position;
  const index = geo.index;
  const col = geo.attributes.color as THREE.BufferAttribute | undefined;
  const glow = geo.attributes.glow as THREE.BufferAttribute | undefined;
  const m = d.mesh.material as THREE.Material;
  const flip = d.matrix.determinant() < 0;
  const tone = JSON.stringify([d.mesh.userData.tints ?? null, d.mesh.userData.season ?? null]);
  const both = m.side === THREE.DoubleSide;
  for (let t = d.start; t + 2 < d.start + d.count; t += 3) {
    const at = (k: number) => (index ? index.getX(t + k) : t + k);
    const a = new THREE.Vector3().fromBufferAttribute(pos, at(0)).applyMatrix4(d.matrix);
    const b = new THREE.Vector3().fromBufferAttribute(pos, at(1)).applyMatrix4(d.matrix);
    const c = new THREE.Vector3().fromBufferAttribute(pos, at(2)).applyMatrix4(d.matrix);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const len = n.length();
    if (len < 1e-10) continue;
    n.divideScalar(len);
    if (flip) n.negate();
    if (m.side === THREE.BackSide) n.negate();
    const vc = col ? [col.getX(at(0)), col.getY(at(0)), col.getZ(at(0))].map((v) => v.toFixed(3)).join(",") : "";
    const gl = glow ? glow.getX(at(0)).toFixed(2) : "";
    yield { d, a, b, c, n, look: `${m.uuid}|${tone}|${vc}|${gl}|${d.colour}`, both };
  }
}

const cellOf = (v: number) => Math.round(v / CELL);
const keyOf = (n: THREE.Vector3, dist: number) => `${cellOf(n.x)},${cellOf(n.y)},${cellOf(n.z)}|${Math.round(dist / MM)}`;

// The normal cells a normal may share with a neighbour's: its own, and the next cell over on any axis it lies close to
// the edge of.
function cellsNear(n: THREE.Vector3): THREE.Vector3[] {
  const opts = [n.x, n.y, n.z].map((v) => {
    const c = v / CELL;
    const f = c - Math.round(c);
    return Math.abs(f) > 0.3 ? [v, v + Math.sign(f) * CELL] : [v];
  });
  const out: THREE.Vector3[] = [];
  for (const x of opts[0]) for (const y of opts[1]) for (const z of opts[2]) out.push(new THREE.Vector3(x, y, z));
  return out;
}

function toFace(t: Tri): Face {
  return { mesh: t.d.name, part: 0, material: t.d.mesh.material as THREE.Material, look: t.look, n: t.n, d: t.n.dot(t.a), pts: [t.a, t.b, t.c], both: t.both };
}

// A face's plane with its normal turned to a canonical side (the first clearly non-zero component positive), so two
// faces on one plane facing opposite ways share it.
function canonical(n: THREE.Vector3, dist: number): [THREE.Vector3, number] {
  const lead = Math.abs(n.x) > 1e-3 ? n.x : Math.abs(n.y) > 1e-3 ? n.y : n.z;
  return lead < 0 ? [n.clone().negate(), -dist] : [n, dist];
}

function facing(f: Face, g: Face): boolean {
  const dot = f.n.dot(g.n);
  return dot > 1 - COPLANAR.normal || ((f.both || g.both) && dot < -1 + COPLANAR.normal);
}

// The findings of the coplanar check: first person's faces against every face of the scene lying on one of their
// planes, each with where the two overlap.
export function firstPersonClashes(roots: THREE.Object3D[]): string[] {
  const list = drawables(roots);
  const buckets = new Map<string, { f: Face; wide: boolean; box: THREE.Box3 }[]>();
  // wide: the face is scanned against every face on its plane (first person's layer); otherwise only against the
  // house's walls.
  const add = (t: Tri, wide: boolean) => {
    const f = toFace(t);
    const [n, dist] = canonical(f.n, f.d);
    const k = keyOf(n, dist);
    const l = buckets.get(k);
    const e = { f, wide, box: new THREE.Box3().setFromPoints(f.pts).expandByScalar(COPLANAR.gap) };
    if (l) l.push(e);
    else buckets.set(k, [e]);
    return e;
  };
  const mine: ReturnType<typeof add>[] = [];
  const planes = new Set<string>();
  const check = (t: Tri, wide: boolean) => {
    const e = add(t, wide);
    mine.push(e);
    const [n, dist] = canonical(e.f.n, e.f.d);
    for (const c of cellsNear(n)) for (const k of [-1, 0, 1]) planes.add(keyOf(c, dist + k * MM));
  };
  for (const d of list.filter((q) => FP.test(q.name))) for (const t of triangles(d)) check(t, true);
  // The house's walls are checked here too, where the top-down gate (scene-coplanar) cannot see them: it drops every
  // one-sided face turned away from its camera (ISO), the outer faces of the house's north and west walls among them,
  // which first person sees as soon as the eye walks round the house on the station walkway. Two faces on one plane
  // facing one way are both turned away or neither, so each such pair is scanned by exactly one of the two gates. These
  // faces are scanned against the house's walls themselves (corners, joins, skins); FP_CULLED=all scans every face
  // turned away from ISO against everything, for an audit (slow: the whole station).
  const all = process.env.FP_CULLED === "all";
  const rest: Tri[] = [];
  for (const d of list.filter((q) => !FP.test(q.name)))
    for (const t of triangles(d)) {
      const culled = !t.both && t.n.dot(ISO) <= 1e-3;
      // A face looking down at floor level is never seen (hidden, below).
      if (culled && (all || WALLS.test(d.name)) && !(t.n.y < COPLANAR.down && Math.max(t.a.y, t.b.y, t.c.y) <= 0.01)) check(t, all);
      else rest.push(t);
    }
  for (const t of rest) {
    const [n, dist] = canonical(t.n, t.n.dot(t.a));
    if (planes.has(keyOf(n, dist))) add(t, false);
  }
  type Entry = { f: Face; wide: boolean; box: THREE.Box3 };
  const near = (f: Face): Entry[] => {
    const [n, dist] = canonical(f.n, f.d);
    const out: Entry[] = [];
    for (const c of cellsNear(n)) for (const k of [-1, 0, 1]) out.push(...(buckets.get(keyOf(c, dist + k * MM)) ?? []));
    return out;
  };
  // Where two faces overlap, the overlap is never seen if it is pressed flat against opaque faces turned the other way
  // (a wall's end against another wall's side, a strip's back against the wall it is fixed to), or if it looks down at
  // floor level. Such an overlap cannot flicker.
  const hidden = (e: Entry, o: Entry): boolean => {
    const f = e.f;
    if (f.n.y < COPLANAR.down && Math.max(...f.pts.map((q) => q.y)) <= 0.01) return true;
    const n = f.n;
    const ax = Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 0 : Math.abs(n.y) >= Math.abs(n.z) ? 1 : 2;
    const poly = clip(flat(f, ax), flat(o.f, ax));
    const whole = area(poly);
    if (whole <= 0) return true;
    let covered = 0;
    for (const q of near(f)) {
      if (q === e || q === o || q.f.material.transparent || q.f.n.dot(n) > -1 + COPLANAR.normal || Math.abs(q.f.d + f.d) > COPLANAR.gap || !q.box.intersectsBox(e.box) || !q.box.intersectsBox(o.box)) continue;
      covered += area(clip(poly, flat(q.f, ax)));
      if (covered >= whole * 0.98) return true;
    }
    return false;
  };
  // FP_DEBUG=x,y,z[,r] lists every face on a first-person plane within r (3 cm) of that point, to see what a finding is.
  const dbg = process.env.FP_DEBUG?.split(",").map(Number);
  if (dbg) {
    const p = new THREE.Vector3(dbg[0], dbg[1], dbg[2]);
    for (const l of buckets.values()) for (const e of l) if (e.box.distanceToPoint(p) < (dbg[3] ?? 0.03)) console.log("DBG", e.f.mesh, e.f.n.toArray().map((v) => v.toFixed(2)).join(","), e.f.pts.map((q) => q.toArray().map((v) => v.toFixed(3)).join(",")).join(" | "));
  }
  const found = new Map<string, string>();
  for (const e of mine) {
    const [n, dist] = canonical(e.f.n, e.f.d);
    for (const c of cellsNear(n))
      for (const k of [-1, 0, 1]) {
        const key = keyOf(c, dist + k * MM);
        for (const o of buckets.get(key) ?? []) {
          if (o === e || (!e.wide && !WALLS.test(o.f.mesh))) continue;
          if (o.f.look === e.f.look || !facing(e.f, o.f) || !e.box.intersectsBox(o.box)) continue;
          if (Math.abs(canonical(o.f.n, o.f.d)[1] - dist) > COPLANAR.gap) continue;
          const size = overlapArea(e.f, o.f);
          if (size < COPLANAR.area || hidden(e, o)) continue;
          const at = e.box.clone().intersect(o.box).getCenter(new THREE.Vector3());
          const names = [e.f.mesh, o.f.mesh].map((s) => s.replace(/#\d+$/, "#"));
          const id = `${names.sort().join("|")}|${Math.round(at.x)},${Math.round(at.y * 10)},${Math.round(at.z)}`;
          if (found.has(id)) continue;
          found.set(id, `${e.f.mesh} | ${o.f.mesh} at (${at.x.toFixed(2)}, ${at.y.toFixed(3)}, ${at.z.toFixed(2)}) facing (${e.f.n.x.toFixed(2)}, ${e.f.n.y.toFixed(2)}, ${e.f.n.z.toFixed(2)}) ${(size * 1e4).toFixed(1)} cm²`);
        }
      }
  }
  return [...found.values()].sort();
}

// Opening volumes of the layout, in world coordinates: no solid piece of first person's layer may enter one.
type Opening = { what: string; box: THREE.Box3 };

function band(horizontal: boolean, a: number, b: number, line: number, half: number, y0: number, y1: number): THREE.Box3 {
  return horizontal ? new THREE.Box3(new THREE.Vector3(a, y0, line - half), new THREE.Vector3(b, y1, line + half)) : new THREE.Box3(new THREE.Vector3(line - half, y0, a), new THREE.Vector3(line + half, y1, b));
}

export function openings(): Opening[] {
  const out: Opening[] = [];
  // Inset 5 mm from every edge: a lintel or a jamb may touch the opening, never enter it.
  const m = 0.005;
  // From just over the saddle (CASING.saddle) up to the door head.
  const sill = 0.004 + CASING.saddle.h + m;
  for (const d of doorInfos()) out.push({ what: `door ${d.room} ${d.side} ${d.a}–${d.b}`, box: band(d.horizontal, d.a + m, d.b - m, d.line, WALL_T / 2 - m, sill, FIRST_PERSON_DOOR_HEAD - m) });
  for (const w of uniqueWalls()) {
    if (!w.outer) continue;
    const hz = w.outer === "top" || w.outer === "bottom";
    const line = hz ? (w.box[1] + w.box[3]) / 2 : (w.box[0] + w.box[2]) / 2;
    const a0 = hz ? w.box[0] : w.box[1];
    const a1 = hz ? w.box[2] : w.box[3];
    // Inside the window's frame (0.05 m round the edge), where only glass may be.
    for (const o of house.windows) if (o.side === w.outer && o.b > a0 && o.a < a1) out.push({ what: `window ${o.side} ${o.a}–${o.b}`, box: band(hz, Math.max(o.a, a0) + 0.06, Math.min(o.b, a1) - 0.06, line, WALL_T / 2 - m, WINDOW_SILL + 0.06, WINDOW_HEAD - 0.06) });
  }
  for (const p of viewPlans()) {
    const line = (p.back + p.face) / 2;
    out.push({ what: `view frame ${p.room} ${p.wa}–${p.wb}`, box: band(p.along, p.wa + 0.02, p.wb - 0.02, line, Math.abs(p.face - p.back) / 2 - m, p.sill + 0.02, p.head - 0.02) });
  }
  type Feature = { kind: string; name: string; box: Box };
  for (const f of (station as unknown as { features: Feature[] }).features) {
    if (f.kind !== "door" && f.kind !== "pass") continue;
    const b = f.box;
    out.push({ what: `station ${f.kind} ${f.name}`, box: new THREE.Box3(new THREE.Vector3(b[0] + m, m, b[1] + m), new THREE.Vector3(b[2] - m, f.kind === "door" ? 2.0 : 1.0, b[3] - m)) });
  }
  return out;
}

// The plan footprints a solid piece low in the room may stand on: the house's walls and partitions, the station's walls.
function footprints(): Box[] {
  const grow = (b: Box, g: number): Box => [b[0] - g, b[1] - g, b[2] + g, b[3] + g];
  type Feature = { kind: string; box: Box };
  // A door's band with its casings and saddle, which stand proud of the wall's faces.
  const across = WALL_T / 2 + Math.max(CASING.proud, CASING.saddle.over);
  const doors = doorInfos().map((d): Box => (d.horizontal ? [d.a - CASING.w, d.line - across, d.b + CASING.w, d.line + across] : [d.line - across, d.a - CASING.w, d.line + across, d.b + CASING.w]));
  const stationDoors = (station as unknown as { features: Feature[] }).features.filter((f) => f.kind === "door" || f.kind === "pass").map((f) => f.box);
  // The pavilions' glazed sides: their frame lines, a post's half-width either side.
  const Pv = STATION.pavilion;
  const pavilions = (station.venues as { kind: string; box: Box }[])
    .filter((v) => v.kind === "pavilion")
    .flatMap((v): Box[] => {
      const [x0, z0, x1, z1] = [v.box[0] + Pv.inset, v.box[1] + Pv.inset, v.box[2] - Pv.inset, v.box[3] - Pv.inset];
      const h = Pv.post / 2;
      return [
        [x0 - h, z0 - h, x1 + h, z0 + h],
        [x0 - h, z1 - h, x1 + h, z1 + h],
        [x0 - h, z0 - h, x0 + h, z1 + h],
        [x1 - h, z0 - h, x1 + h, z1 + h],
      ];
    });
  // Grown by what a window's raised sill stands past the wall it encloses (CEILING.enclose), and a millimetre more.
  const slack = Math.max(0.005, CEILING.enclose + 0.001);
  return [...uniqueWalls().map((w) => w.box), ...doors, ...house.obstacles.filter((o) => PARTITIONS[o.name]).map((o) => o.box), ...station.walls.map((w) => w.box), ...stationDoors, ...pavilions].map((b) => grow(b, slack));
}

// No light of the ceilings comes lower than this (CEILING.pendant.low, 1.95 m, less its lamp): a solid piece of first
// person's layer reaching below it is a wall, a casing or a post.
const LOW = 1.9;

export function phantoms(roots: THREE.Object3D[]): string[] {
  const list = drawables(roots).filter((d) => /ceilings\..*\.solid/.test(d.name));
  const holes = openings();
  const feet = footprints();
  const out = new Map<string, string>();
  const tb = new THREE.Box3();
  const hull = station.hull as Box;
  for (const d of list)
    for (const t of triangles(d)) {
      tb.makeEmpty().expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
      for (const h of holes) {
        if (!tb.intersectsBox(h.box)) continue;
        const i = tb.clone().intersect(h.box);
        const s = i.getSize(new THREE.Vector3());
        // A face touching the opening's skin only (a jamb's face on the inset line) is not inside it.
        if (Math.min(s.x, s.y, s.z) < 1e-4 && [s.x, s.y, s.z].filter((v) => v < 1e-4).length > 1) continue;
        const k = `${d.name}|${h.what}`;
        if (!out.has(k)) out.set(k, `${d.name} stands in the ${h.what} at (${i.min.x.toFixed(2)}, ${i.min.y.toFixed(2)}, ${i.min.z.toFixed(2)})–(${i.max.x.toFixed(2)}, ${i.max.y.toFixed(2)}, ${i.max.z.toFixed(2)})`);
      }
      if (tb.min.y >= LOW) continue;
      // The dome's curtain posts stand on the hull's edge.
      const onHull = tb.min.x > hull[2] - 0.2 || tb.min.z > hull[3] - 0.2;
      if (onHull) continue;
      const inside = feet.some((f) => tb.min.x >= f[0] && tb.max.x <= f[2] && tb.min.z >= f[1] && tb.max.z <= f[3]);
      if (inside) continue;
      const k = `${d.name}|floor ${Math.floor(tb.min.x)},${Math.floor(tb.min.z)}`;
      if (!out.has(k)) out.set(k, `${d.name} stands on no wall at (${tb.min.x.toFixed(2)}, ${tb.min.y.toFixed(2)}, ${tb.min.z.toFixed(2)})–(${tb.max.x.toFixed(2)}, ${tb.max.y.toFixed(2)}, ${tb.max.z.toFixed(2)})`);
    }
  return [...out.values()].sort();
}

// The scene with first person's drawing on, as the screen has it once the owner has entered the world.
async function firstPersonScene(): Promise<THREE.Object3D[]> {
  await loadLateItems();
  const layer = loadStation();
  layer.setNight(1);
  const building = buildBuilding();
  await building.ready;
  building.setSolid(true);
  building.dressDoors(doorDress);
  const batches = buildBatches([...pieces(placements()), ...layer.pieces]);
  return [building.group, batches.group, layer.group, buildHouseCeilings(), buildStationCeilings()];
}

describe("first person's ceilings, raised walls and dome", () => {
  useStation();

  it("lie on no plane with another face that looks different, stand in no opening and raise no phantom wall", async () => {
    const roots = await firstPersonScene();
    const found = [...firstPersonClashes(roots), ...phantoms(roots)];
    if (found.length) console.log(`first person: ${found.length} findings\n${found.join("\n")}`);
    expect(found).toEqual([]);
  });

  it("catches a raised panel in a door, a raised wall flush with a real wall's face and a block across a room", () => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.16), new THREE.MeshStandardMaterial({ color: "#f3f5f8" }));
    wall.name = "wall";
    wall.position.set(2, 1.5, 0);
    const d = doorInfos()[0];
    const fpMat = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#808080" });
    // A first-person panel on the real wall's face, and one across the first door.
    const flush = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.16), fpMat);
    flush.name = "ceilings.test.solid";
    flush.position.set(2, 1.4, 0);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(d.horizontal ? d.b - d.a : 0.16, 2, d.horizontal ? 0.16 : d.b - d.a), fpMat);
    slab.name = "ceilings.door.solid";
    slab.position.set(d.center.x, 1.2, d.center.y);
    const g = new THREE.Group();
    g.add(wall, flush, slab);
    expect(firstPersonClashes([g]).length).toBeGreaterThan(0);
    expect(phantoms([g]).some((s) => s.includes(`door ${d.room}`))).toBe(true);
    flush.position.z = 0.5;
    expect(firstPersonClashes([g])).toEqual([]);
    // A raised block across the middle of a room, the #706 bedroom case.
    const r = house.rooms.yatak;
    const block = new THREE.Mesh(new THREE.BoxGeometry(r.w - 1, 2.6, r.h - 1), fpMat);
    block.name = "ceilings.block.solid";
    block.position.set(r.x + r.w / 2, 0.35 + 1.3, r.y + r.h / 2);
    expect(phantoms([block]).some((s) => s.includes("stands on no wall"))).toBe(true);
  });

  it("catches two house walls of different finish both running to the outer corner on a side the top-down camera never sees", () => {
    // The house's north-west corner before the mitre: the front wall (plain) and the side wall (self-lit) both reach
    // the corner, so the front wall's end lies on the side wall's outer face (facing -x) and the other way round.
    const building = new THREE.Group();
    building.name = "building";
    const front = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.16), new THREE.MeshStandardMaterial({ color: "#f3f5f8" }));
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3, 4), new THREE.MeshStandardMaterial({ color: "#f3f5f8", emissive: "#f3f5f8", emissiveIntensity: 0.5 }));
    front.name = side.name = "wall";
    front.position.set(-0.16 + 2, 1.5, -0.08);
    side.position.set(-0.08, 1.5, -0.16 + 2);
    building.add(front, side);
    expect(firstPersonClashes([building]).some((s) => s.includes("facing (-1.00, 0.00, 0.00)") || s.includes("facing (0.00, 0.00, -1.00)"))).toBe(true);
    // Butted: the side wall stops at the front wall's inner face.
    side.geometry = new THREE.BoxGeometry(0.16, 3, 3.84);
    side.position.z = 1.92;
    expect(firstPersonClashes([building])).toEqual([]);
  });
});
