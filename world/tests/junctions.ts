import * as THREE from "three";
import { FIRST_PERSON } from "../src/owner/first-person";
import { COPLANAR, area, clip } from "./coplanar";
import { drawables, type Drawable } from "./scene-faces";

// The wall-junction checker (wall-junctions.test.ts): where two pieces of the house's structure meet (walls, raised
// walls, partitions, caps, lintels, casings, the wall skins and their skirting, panels and strips, the corridors' wall
// dress, the door leaves and their dress, the ceilings, the greenhouse's and the terrace's shells, the hull and its
// deck), no two faces facing one way may lie on one plane and look different, and none may lie so close to another
// in front of or behind it that first person's depth buffer cannot tell them apart from eye height. Every face of the
// house is scanned from every side (first person looks every way), faces of the furniture too where they meet the
// structure.
//
// How close is too close: first person's camera (owner/first-person.ts, FIRST_PERSON) draws with a near plane of
// 5 cm into a 24-bit (or float) depth buffer, so at d metres it tells depths apart only about d²/(near·2²⁴) apart
// (depthStep). Two parallel faces a gap g apart, looked at from d metres by an eye standing p metres out from their
// plane, lie g·d/p apart along the view: they flicker once that drops under the step (with a safety factor,
// DEPTH.steps), so when g < steps·step(d)·p/d. The worst view is the farthest one straight on that still shows the
// overlap at least a pixel wide (DEPTH.pixel), within the reach of a look across the house (DEPTH.reach), from where an
// eye can stand: no farther out from the plane than the room in front of it (a ray along its normal to the first
// face), and for a floor or a ceiling no farther than a standing or sitting eye (0.8 to 1.8 m) is from it. Two faces on
// one plane (closer than COPLANAR.gap) that look different clash wherever they are seen, the top-down view included.
//
// A pair is not a clash where it cannot be seen: an overlap looking down at floor level, one inside the house's opaque
// solids (counted along the three axes through it: every face ahead turned away is a way out of a solid, every face
// turned back a way in), or one so closely faced by an opaque face along every view of it (straight on and tilted
// DEPTH.tilt off its normal) that no eye fits between. A face closer in front than the pair's own fight gap does not
// hide it: it fights with it too. The sky round the house is a backdrop, no solid.
//
// JUNCTION_DEBUG=x,y,z prints how a finding there was judged; JUNCTION_HIDDEN=1 lists every pair found but judged out
// of sight.
export const DEPTH = {
  near: FIRST_PERSON.near,
  bits: 24,
  // How many depth steps two faces must stand apart to be told apart for certain.
  steps: 4,
  // The farthest a junction is looked at from eye height: a room's length and the corridor beside it.
  reach: 30,
  // One pixel's angle at first person's field of view on a 1600-pixel-high screen.
  pixel: (2 * Math.tan(((FIRST_PERSON.fov / 2) * Math.PI) / 180)) / 1600,
  // An opaque face this close in front of an overlap (measured along its normal) leaves no room for an eye between.
  cover: 0.3,
  // The views an overlap is looked at along: its normal and four tilted this far off it.
  tilt: (60 * Math.PI) / 180,
  // The eye's heights, sitting and standing.
  eye: [0.8, 1.8] as [number, number],
};

// The depth step at distance d: two faces closer than this along the view are one to the depth buffer.
export function depthStep(d: number): number {
  return (d * d) / (DEPTH.near * 2 ** DEPTH.bits);
}

// The gap under which two faces whose overlap is w wide, with room for the eye p metres out in front of them, can
// flicker somewhere within reach.
export function fightGap(w: number, p = Infinity): number {
  const d = Math.min(DEPTH.reach, w / DEPTH.pixel);
  return Math.max(COPLANAR.gap, DEPTH.steps * depthStep(d) * (Math.min(p, d) / d || 0));
}

// The most any pair's gap can be and still clash (a wide overlap straight on at full reach).
export const MAX_GAP = fightGap(Infinity);

type Tri = { id: number; d: Drawable; q: number; a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; n: THREE.Vector3; h: number; look: string; both: boolean; clear: boolean; mine: boolean; box: THREE.Box3 };

function* triangles(d: Drawable, mine: boolean, start: { id: number }): Generator<Tri> {
  const geo = d.mesh.geometry;
  const pos = geo.attributes.position;
  const index = geo.index;
  const col = geo.attributes.color as THREE.BufferAttribute | undefined;
  const glow = geo.attributes.glow as THREE.BufferAttribute | undefined;
  const m = d.mesh.material as THREE.Material;
  const flip = d.matrix.determinant() < 0;
  const tone = JSON.stringify([d.mesh.userData.tints ?? null, d.mesh.userData.season ?? null]);
  const both = m.side === THREE.DoubleSide;
  const clear = m.transparent;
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
    yield { id: start.id++, d, q: Math.floor((t - d.start) / 6), a, b, c, n, h: n.dot(a), look: `${m.uuid}|${tone}|${vc}|${gl}|${d.colour}`, both, clear, mine, box: new THREE.Box3().setFromPoints([a, b, c]) };
  }
}

// The plane's normal turned to a canonical side (the first clearly non-zero component positive), so faces on one
// plane facing either way share a bucket.
function canonical(n: THREE.Vector3, h: number): [THREE.Vector3, number] {
  const lead = Math.abs(n.x) > 1e-3 ? n.x : Math.abs(n.y) > 1e-3 ? n.y : n.z;
  return lead < 0 ? [n.clone().negate(), -h] : [n, h];
}

const CELL = 0.02;

function cellsNear(n: THREE.Vector3): string[] {
  const opts = [n.x, n.y, n.z].map((v) => {
    const c = v / CELL;
    const f = c - Math.round(c);
    return Math.abs(f) > 0.3 ? [Math.round(c), Math.round(c) + Math.sign(f)] : [Math.round(c)];
  });
  const out: string[] = [];
  for (const x of opts[0]) for (const y of opts[1]) for (const z of opts[2]) out.push(`${x},${y},${z}`);
  return out;
}

const normalKey = (n: THREE.Vector3) => `${Math.round(n.x / CELL)},${Math.round(n.y / CELL)},${Math.round(n.z / CELL)}`;

// The dominant axis of a normal and the 2D points of a triangle on the plane across it, counter-clockwise.
function axisOf(n: THREE.Vector3): number {
  return Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 0 : Math.abs(n.y) >= Math.abs(n.z) ? 1 : 2;
}

function flat2(t: Tri, axis: number): [number, number][] {
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const p = [t.a, t.b, t.c].map((q) => [q.getComponent(u), q.getComponent(v)] as [number, number]);
  const s = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
  return s < 0 ? [p[0], p[2], p[1]] : p;
}

// A uniform grid over the triangles' boxes in plan, for the occlusion rays.
class Grid {
  private cells = new Map<string, Tri[]>();
  constructor(
    list: Tri[],
    private size = 0.5,
  ) {
    for (const t of list) {
      const [i0, i1, k0, k1] = [Math.floor(t.box.min.x / size), Math.floor(t.box.max.x / size), Math.floor(t.box.min.z / size), Math.floor(t.box.max.z / size)];
      for (let i = i0; i <= i1; i++)
        for (let k = k0; k <= k1; k++) {
          const key = `${i},${k}`;
          const l = this.cells.get(key);
          if (l) l.push(t);
          else this.cells.set(key, [t]);
        }
    }
  }
  // The triangles in the cells a segment from a along dir for len passes through.
  along(a: THREE.Vector3, dir: THREE.Vector3, len: number): Set<Tri> {
    const out = new Set<Tri>();
    const keys = new Set<string>();
    const step = this.size / 4;
    for (let s = 0; s <= len + step; s += step) {
      const x = a.x + dir.x * Math.min(s, len);
      const z = a.z + dir.z * Math.min(s, len);
      keys.add(`${Math.floor(x / this.size)},${Math.floor(z / this.size)}`);
    }
    for (const k of keys) for (const t of this.cells.get(k) ?? []) out.add(t);
    return out;
  }
}

// For each axis, the opaque triangles not lying along it, in cells of the plane across it: a line along the axis
// through a point meets only the triangles of that point's cell.
class Lines {
  private cells: Map<string, Tri[]>[] = [new Map(), new Map(), new Map()];
  constructor(
    list: Tri[],
    private size = 0.25,
  ) {
    for (const t of list)
      for (let ax = 0; ax < 3; ax++) {
        if (Math.abs(t.n.getComponent(ax)) < 1e-6) continue;
        const [u, v] = [(ax + 1) % 3, (ax + 2) % 3];
        const [i0, i1, k0, k1] = [t.box.min.getComponent(u), t.box.max.getComponent(u), t.box.min.getComponent(v), t.box.max.getComponent(v)].map((q) => Math.floor(q / size));
        for (let i = i0; i <= i1; i++)
          for (let k = k0; k <= k1; k++) {
            const key = `${i},${k}`;
            const l = this.cells[ax].get(key);
            if (l) l.push(t);
            else this.cells[ax].set(key, [t]);
          }
      }
  }
  // Where the line along axis ax through p meets the triangles, each with its signed distance from p along the axis
  // and the axis component of its normal.
  *meet(p: THREE.Vector3, ax: number): Generator<{ t: Tri; at: number }> {
    const [u, v] = [(ax + 1) % 3, (ax + 2) % 3];
    const pu = p.getComponent(u);
    const pv = p.getComponent(v);
    for (const t of this.cells[ax].get(`${Math.floor(pu / this.size)},${Math.floor(pv / this.size)}`) ?? []) {
      // Inside the triangle's shadow on the plane across the axis (barycentric, edges included)?
      const [au, av, bu, bv, cu, cv] = [t.a.getComponent(u), t.a.getComponent(v), t.b.getComponent(u), t.b.getComponent(v), t.c.getComponent(u), t.c.getComponent(v)];
      const d = (bv - cv) * (au - cu) + (cu - bu) * (av - cv);
      if (Math.abs(d) < 1e-14) continue;
      const l1 = ((bv - cv) * (pu - cu) + (cu - bu) * (pv - cv)) / d;
      const l2 = ((cv - av) * (pu - cu) + (au - cu) * (pv - cv)) / d;
      if (l1 < -1e-9 || l2 < -1e-9 || l1 + l2 > 1 + 1e-9) continue;
      const na = t.n.getComponent(ax);
      const x = (t.h - t.n.getComponent(u) * pu - t.n.getComponent(v) * pv) / na;
      yield { t, at: x - p.getComponent(ax) };
    }
  }
  // How many closed solids hold p, counted along the axis toward +dir: every face ahead turned on along the ray is a
  // way out of one, every face turned back a way into one.
  winding(p: THREE.Vector3, ax: number, dir: 1 | -1, skip: Set<Tri>): number {
    let w = 0;
    for (const { t, at } of this.meet(p, ax)) if (!skip.has(t) && at * dir > 1e-7) w += Math.sign(t.n.getComponent(ax)) * dir;
    return w;
  }
}

const ray = new THREE.Ray();
const hit = new THREE.Vector3();

// The first opaque face along dir from p, past the band (measured along n) where the pair's own neighbours lie, up
// to max: how far it is, and whether it faces on along dir (p is inside a solid, or behind a face turned to an eye
// beyond it) or back toward p (open room in between).
function firstHit(grid: Grid, p: THREE.Vector3, dir: THREE.Vector3, n: THREE.Vector3, band: number, max: number, skip: Set<Tri>): { s: number; on: boolean } | null {
  ray.set(p, dir);
  const k = dir.dot(n);
  let best: { s: number; on: boolean } | null = null;
  for (const t of grid.along(p, dir, max)) {
    if (skip.has(t)) continue;
    if (!ray.intersectTriangle(t.a, t.b, t.c, false, hit)) continue;
    const s = hit.distanceTo(p);
    const on = t.both || t.n.dot(dir) > 0;
    if (s * k <= band || s > max || (best && s >= best.s)) continue;
    best = { s, on };
  }
  return best;
}

// Whether an eye looking back along dir cannot see p in open air: an opaque face stands so close in front of it
// (DEPTH.cover, along n) that no eye fits between.
function covered(grid: Grid, p: THREE.Vector3, dir: THREE.Vector3, n: THREE.Vector3, band: number, skip: Set<Tri>): boolean {
  return !!firstHit(grid, p, dir, n, band, DEPTH.cover / dir.dot(n), skip);
}

// Whether p lies inside the opaque solids, counted along the three axes (a face that is not part of a closed solid, a
// lid or a strip, can miscount one of them): most of them say so.
function inside(lines: Lines, p: THREE.Vector3, skip: Set<Tri>): boolean {
  let votes = 0;
  for (let ax = 0; ax < 3; ax++) for (const dir of [1, -1] as const) if (lines.winding(p, ax, dir, skip) > 0) votes++;
  return votes >= 4;
}

// The views along which an overlap facing n is looked at: n itself and four tilted DEPTH.tilt off it.
function views(n: THREE.Vector3): THREE.Vector3[] {
  const u = new THREE.Vector3(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize();
  const v = n.clone().cross(u);
  const c = Math.cos(DEPTH.tilt);
  const s = Math.sin(DEPTH.tilt);
  return [n.clone(), ...[u, u.clone().negate(), v, v.clone().negate()].map((w) => n.clone().multiplyScalar(c).addScaledVector(w, s).normalize())];
}

export type Junction = { a: string; b: string; at: THREE.Vector3; n: THREE.Vector3; gap: number; area: number; width: number; limit: number };

export type JunctionOptions = {
  // Which drawables are the house's structure: every pair with at least one face of it is checked.
  structure: (name: string) => boolean;
};

// Every pair of faces with a face of the structure that faces one way, overlaps, looks different and lies closer than
// the depth buffer can tell apart (fightGap), where it can be seen.
export function junctionClashes(roots: THREE.Object3D[], opts: JunctionOptions): Junction[] {
  // The sky round the house (scene/space.ts) is a backdrop far out: no junction, and no solid to stand in.
  const list = drawables(roots).filter((d) => !/(^|> )space( >|$)/.test(d.name));
  const counter = { id: 0 };
  const all: Tri[] = [];
  for (const d of list) {
    const mine = opts.structure(d.name);
    for (const t of triangles(d, mine, counter)) all.push(t);
  }
  // Buckets: a face's normal cell and each 1 m cell its box (grown by MAX_GAP) reaches.
  const S = 1;
  const buckets = new Map<string, Tri[]>();
  const cellsOf = (t: Tri) => {
    const lo = t.box.min.clone().subScalar(MAX_GAP).divideScalar(S).floor();
    const hi = t.box.max.clone().addScalar(MAX_GAP).divideScalar(S).floor();
    return { lo, hi };
  };
  for (const t of all) {
    const k = normalKey(canonical(t.n, t.h)[0]);
    const { lo, hi } = cellsOf(t);
    for (let i = lo.x; i <= hi.x; i++)
      for (let j = lo.y; j <= hi.y; j++)
        for (let l = lo.z; l <= hi.z; l++) {
          const key = `${k}|${i},${j},${l}`;
          const list = buckets.get(key);
          if (list) list.push(t);
          else buckets.set(key, [t]);
        }
  }
  const opaque = all.filter((t) => !t.clear);
  const grid = new Grid(opaque);
  const lines = new Lines(opaque);
  type Group = { a: Tri; b: Tri; area: number; min: [number, number]; max: [number, number]; poly: [number, number][]; big: number; gap: number };
  const groups = new Map<string, Group>();
  const grown = new THREE.Box3();
  const meet = new THREE.Box3();
  for (const [key, own] of buckets) {
    const mineHere = own.filter((e) => e.mine);
    if (!mineHere.length) continue;
    const [nk, ck] = key.split("|");
    const [ci, cj, cl] = ck.split(",").map(Number);
    const [nx, ny, nz] = nk.split(",").map(Number);
    const near = new Set(cellsNear(new THREE.Vector3(nx * CELL, ny * CELL, nz * CELL)));
    for (const k2 of near) {
      const theirs = buckets.get(`${k2}|${ck}`);
      if (!theirs) continue;
      for (const e of mineHere) {
        grown.copy(e.box).expandByScalar(MAX_GAP);
        const [, eh] = canonical(e.n, e.h);
        for (const o of theirs) {
          if (o === e || o.look === e.look || (o.mine && o.id < e.id)) continue;
          const [, oh] = canonical(o.n, o.h);
          const gap = Math.abs(oh - eh);
          if (gap > MAX_GAP || !grown.intersectsBox(o.box)) continue;
          // Each pair once: in the cell holding the low corner of where the two boxes meet.
          meet.copy(grown).intersect(o.box.clone().expandByScalar(MAX_GAP));
          if (Math.floor(meet.min.x / S) !== ci || Math.floor(meet.min.y / S) !== cj || Math.floor(meet.min.z / S) !== cl) continue;
          const dot = e.n.dot(o.n);
          if (!(dot > 1 - COPLANAR.normal || ((e.both || o.both) && dot < -1 + COPLANAR.normal))) continue;
          const ax = axisOf(e.n);
          const poly = clip(flat2(e, ax), flat2(o, ax));
          const ar = area(poly) / Math.abs(e.n.getComponent(ax));
          if (ar < 1e-7) continue;
          const gk = `${e.d.name}#${e.q}|${o.d.name}#${o.q}|${nk}`;
          const g = groups.get(gk);
          const xs = poly.map((p) => p[0]);
          const ys = poly.map((p) => p[1]);
          if (g) {
            g.area += ar;
            g.min = [Math.min(g.min[0], ...xs), Math.min(g.min[1], ...ys)];
            g.max = [Math.max(g.max[0], ...xs), Math.max(g.max[1], ...ys)];
            g.gap = Math.min(g.gap, gap);
            if (ar > g.big) {
              g.big = ar;
              g.poly = poly;
              g.a = e;
              g.b = o;
            }
          } else groups.set(gk, { a: e, b: o, area: ar, min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)], poly, big: ar, gap });
        }
      }
    }
  }
  const dv = process.env.JUNCTION_DEBUG?.split(",").map(Number);
  const dbg = dv ? new THREE.Vector3(dv[0], dv[1], dv[2]) : null;
  const out: Junction[] = [];
  for (const g of groups.values()) {
    if (g.area < COPLANAR.area) continue;
    const width = Math.min(g.max[0] - g.min[0], g.max[1] - g.min[1]) / Math.abs(g.a.n.getComponent(axisOf(g.a.n)));
    if (g.gap > fightGap(width)) continue;
    // Where it is: the largest overlap's centre and points toward its corners, on the front face of the two.
    const ax = axisOf(g.a.n);
    const [u, v] = [(ax + 1) % 3, (ax + 2) % 3];
    const front = g.a.h >= g.b.h ? g.a : g.b;
    const samples = [g.poly.reduce((s, p) => [s[0] + p[0] / g.poly.length, s[1] + p[1] / g.poly.length], [0, 0])];
    for (const p of g.poly) samples.push([samples[0][0] * 0.3 + p[0] * 0.7, samples[0][1] * 0.3 + p[1] * 0.7]);
    const n = front.n;
    const onFront = ([x, y]: [number, number]) => {
      const p = new THREE.Vector3();
      p.setComponent(u, x);
      p.setComponent(v, y);
      p.setComponent(ax, (front.h - n.getComponent(u) * x - n.getComponent(v) * y) / n.getComponent(ax));
      return p;
    };
    const pts = samples.map(onFront);
    // A face looking down at floor level is never seen.
    if (n.y < COPLANAR.down && Math.max(g.a.box.max.y, g.b.box.max.y) <= 0.01) continue;
    const skip = new Set([g.a, g.b]);
    const lift = (p: THREE.Vector3) => p.clone().addScaledVector(n, 2e-5);
    // Room for the eye in front: the room along the normal, and for a floor or a ceiling the eye's heights.
    let room = DEPTH.reach;
    const y = pts[0].y;
    if (n.y > 0.5) room = Math.max(0, DEPTH.eye[1] - y) / n.y;
    else if (n.y < -0.5) room = Math.max(0, y - DEPTH.eye[0]) / -n.y;
    let limit = fightGap(width, room);
    if (g.gap > limit) continue;
    if (g.gap > COPLANAR.gap) {
      // The eye stands in front of the first opaque face out along the normal, past the decoration close on the face
      // (DEPTH.near: no eye comes closer than its near plane).
      const h = firstHit(grid, lift(pts[0]), n, n, Math.max(limit, DEPTH.near), room, skip);
      if (h) room = Math.min(room, h.s);
      limit = fightGap(width, room);
      if (g.gap > limit) continue;
    }
    const dirs = views(n);
    if (dbg && pts[0].distanceTo(dbg) < 0.05) console.log("JDBG", g.a.d.name, "|", g.b.d.name, "windings +x -x +y -y +z -z", JSON.stringify(pts.map((p) => [0, 1, 2].flatMap((ax) => [1, -1].map((dr) => lines.winding(lift(p), ax, dr as 1 | -1, skip))))), "room", room.toFixed(2), "limit", limit);
    // Seen if some point of it is in open air and some view of it there is open.
    if (!pts.some((p) => !inside(lines, lift(p), skip) && dirs.some((dir) => !covered(grid, lift(p), dir, n, limit, skip)))) {
      // JUNCTION_HIDDEN=1 lists the pairs found but judged out of sight, to audit that judgement.
      if (process.env.JUNCTION_HIDDEN) console.log("HIDDEN", g.a.d.name, "|", g.b.d.name, pts[0].toArray().map((v) => v.toFixed(2)).join(","), n.toArray().map((v) => v.toFixed(2)).join(","), `${(g.gap * 1e3).toFixed(2)}mm`, `${(g.area * 1e4).toFixed(1)}cm2`, pts.map((p) => (inside(lines, lift(p), skip) ? "in" : "cov")).join(""));
      continue;
    }
    out.push({ a: g.a.d.name, b: g.b.d.name, at: pts[0], n: n.clone(), gap: g.gap, area: g.area, width, limit });
  }
  return out;
}

// One line per clash, deduplicated by the pair of pieces and where they meet (to the decimetre).
export function describe(found: Junction[]): string[] {
  const lines = new Map<string, string>();
  for (const j of found.sort((p, q) => q.area - p.area)) {
    const names = [j.a, j.b].map((s) => s.replace(/#\d+$/, "#"));
    const id = `${names.sort().join("|")}|${Math.round(j.at.x * 10)},${Math.round(j.at.y * 10)},${Math.round(j.at.z * 10)}`;
    if (lines.has(id)) continue;
    lines.set(id, `${j.a} | ${j.b} at (${j.at.x.toFixed(2)}, ${j.at.y.toFixed(3)}, ${j.at.z.toFixed(2)}) facing (${j.n.x.toFixed(2)}, ${j.n.y.toFixed(2)}, ${j.n.z.toFixed(2)}) gap ${(j.gap * 1e3).toFixed(2)} mm (limit ${(j.limit * 1e3).toFixed(2)}) ${(j.area * 1e4).toFixed(1)} cm² ${(j.width * 100).toFixed(1)} cm wide`);
  }
  return [...lines.values()];
}
