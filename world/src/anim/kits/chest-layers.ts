import * as THREE from "three";
import { dressedEarly, face, meshes, one, put, useChestLayers, type Tailor } from "../../character/clothes";
import { JOINTS, skins, softBox } from "../../character/rig";
import { CUT } from "../../character/wear-rules";
import { geoBox, setGeometry } from "../../scene/geometry";
import { character } from "../../settings/character";

// The chest's accessories in clear layers over the clothes. They are built against the body's chest (clothes.ts and
// accessories.ts); once everything is on, this lays each of them against what is really worn under it, so no face of
// theirs lies on one plane with a face of the clothes or of another accessory, the cause of their flicker. It loads
// with the moves (anim/kits/index.ts), like the seated skirt (skirt-seat.ts); a look dressed before then is drawn again
// once it loads (layChestNow).
//
// sep: the least step between a layer's front face and the next one laid on it, well over the depth the camera can
// tell apart; edge: how far a laid piece's side or end keeps off a side or end of what it overlaps; thin: how deep a
// piece may be and still count as a layer on the front; ring: the room the scarf's ring keeps round a collar and off
// any piece it passes through, more than sep so its rounded corners clear too.
export const LAYER = { sep: 0.0015, edge: 0.001, thin: 0.012, ring: 0.005 };

// The front layers of the torso, back to front. Everything else on a joint (the top's or jacket's own shell and the
// details printed on it: plackets, insets, buttons, pockets, strings, the closed jacket's panel) lies under them all.
// Each layer lies over everything before it: the tie and the necklace on the shirt, the scarf's tails over them, the
// open jacket's lapels over the tails, the shirt's collar points spread over the lapels, the backpack straps over all.
export const CHEST_LAYERS = ["body.tie", "body.necklace", "body.scarf", "body.collar.lapel", "body.collar.point", "body.backpack"] as const;

export type ChestLayer = (typeof CHEST_LAYERS)[number];

type Sized = THREE.BufferGeometry & { parameters?: { width: number; height: number; depth: number; radius?: number } };

/// A piece's box in its joint's space, its turn about the joint included.
export function spanOf(m: THREE.Mesh): THREE.Box3 {
  m.updateMatrix();
  return geoBox(m.geometry).clone().applyMatrix4(m.matrix);
}

function layerOf(name: string): number {
  return (CHEST_LAYERS as readonly string[]).indexOf(name);
}

/// The boxes, in a joint's space, of everything worn on it under the given layer: the shell and every piece on it, a
/// tuck hanging from the joint (the belly's) included, and the pieces of the neighbouring joints asked for (the chest's
/// where it reaches down over the waist, the waist's where it reaches up behind the chest). Hair falls on its own.
export function wornSpans(joint: THREE.Object3D, below: ChestLayer, near: THREE.Object3D[] = []): THREE.Box3[] {
  const cap = layerOf(below);
  const out: THREE.Box3[] = [];
  const visit = (o: THREE.Object3D, to: THREE.Matrix4) => {
    if (!o.visible || o.name.startsWith("body.hair")) return;
    const m = o as THREE.Mesh;
    if (!m.isMesh) {
      if ((JOINTS as readonly string[]).includes(o.name)) return;
      o.updateMatrix();
      const next = to.clone().multiply(o.matrix);
      for (const c of o.children) visit(c, next);
      return;
    }
    if (layerOf(m.name) < cap) out.push(spanOf(m).applyMatrix4(to));
  };
  for (const c of joint.children) visit(c, new THREE.Matrix4());
  if (near.length) {
    joint.updateWorldMatrix(true, false);
    const back = joint.matrixWorld.clone().invert();
    for (const j of near) {
      j.updateWorldMatrix(true, false);
      const to = back.clone().multiply(j.matrixWorld);
      for (const c of j.children) visit(c, to);
    }
  }
  return out;
}

/// The front of what is worn on a joint across a footprint, under the given layer.
export function wornFront(joint: THREE.Object3D, at: THREE.Box3, below: ChestLayer, near: THREE.Object3D[] = []): number {
  let z = -Infinity;
  for (const b of wornSpans(joint, below, near)) if (b.max.x > at.min.x && b.min.x < at.max.x && b.max.y > at.min.y && b.min.y < at.max.y) z = Math.max(z, b.max.z);
  return z;
}

/// Moves one edge of a laid piece (a level on the x or y axis) a clear step off every edge on that axis of what the
/// piece crosses, so a side or an end of it never lies on one plane with a side or an end of a piece it overlaps.
export function clearLevel(spans: THREE.Box3[], at: THREE.Box3, axis: "x" | "y", v: number): number {
  const crossing = spans.filter((b) => b.intersectsBox(at));
  for (let pass = 0; pass < 8; pass++) {
    const hit = crossing.flatMap((b) => [b.min[axis], b.max[axis]]).find((e) => Math.abs(v - e) < LAYER.edge);
    if (hit === undefined) return v;
    v = v >= hit ? hit + LAYER.edge : hit - LAYER.edge;
  }
  return v;
}

/// Lays thin pieces that read as one (a tail's bands, a chain and its pendant) on the front of their joint as one
/// layer: every front face one clear step over the outermost thing worn under the lot.
export function layOn(joint: THREE.Object3D, pieces: THREE.Mesh[], layer: ChestLayer, near: THREE.Object3D[] = []): void {
  if (!pieces.length) return;
  const at = new THREE.Box3();
  for (const m of pieces) at.union(spanOf(m));
  const under = wornFront(joint, at, layer, near);
  if (!Number.isFinite(under)) return;
  for (const m of pieces) m.position.z += under + LAYER.sep - spanOf(m).max.z;
}

function resize(m: THREE.Mesh, x0: number, x1: number, y0: number, y1: number): void {
  const P = (m.geometry as Sized).parameters;
  if (!P) return;
  setGeometry(m, softBox(x1 - x0, y1 - y0, P.depth, P.radius));
  m.position.x = (x0 + x1) / 2;
  m.position.y = (y0 + y1) / 2;
}

/// Lays pieces as one layer, then moves the sides and ends of each square-on piece a clear step off the sides and ends
/// of what it crosses, and lays them again over what their new footprint covers.
function layFlat(joint: THREE.Object3D, pieces: THREE.Mesh[], layer: ChestLayer, near: THREE.Object3D[] = []): void {
  layOn(joint, pieces, layer, near);
  const spans = wornSpans(joint, layer, near);
  for (const m of pieces) {
    if (m.rotation.z !== 0) continue;
    const b = spanOf(m);
    const e = [clearLevel(spans, b, "x", b.min.x), clearLevel(spans, b, "x", b.max.x), clearLevel(spans, b, "y", b.min.y), clearLevel(spans, b, "y", b.max.y)];
    if (e[0] !== b.min.x || e[1] !== b.max.x || e[2] !== b.min.y || e[3] !== b.max.y) resize(m, e[0], e[1], e[2], e[3]);
  }
  layOn(joint, pieces, layer, near);
}

/// Lifts a built piece one clear step over what lies under it, only when it is not out that far already, growing it
/// forward so its back stays rooted where it was built (a lapel moving out over a scarf stays in the jacket).
function liftOver(joint: THREE.Object3D, m: THREE.Mesh, layer: ChestLayer): void {
  const b = spanOf(m);
  const under = wornFront(joint, b, layer);
  const front = under + LAYER.sep;
  if (!Number.isFinite(under) || b.max.z >= front) return;
  const P = (m.geometry as Sized).parameters;
  if (!P) {
    m.position.z += front - b.max.z;
    return;
  }
  setGeometry(m, softBox(P.width, P.height, front - b.min.z, P.radius));
  m.position.z = (front + b.min.z) / 2;
}

// The tie lies on the shirt: its knot and upper blade on the chest, its lower blade and tip on the waist. The upper
// blade reaches `TIE.over` below the chest's bottom, over the top of the lower blade, and the lower blade stops a clear
// step under the chest's bottom, so it lies on the waist's own front (its buttons and placket) all the way: at a table
// it hangs no further out than the shirt there, never a chest's depth out into the table top, and no face of it lies
// level with the chest's.
export const TIE = { over: 0.01 };

/// The lowest bottom of what a joint's pieces (and those of `near`, in its frame) put over a footprint's width.
function bottomOver(joint: THREE.Object3D, at: THREE.Box3, near: THREE.Object3D[]): number {
  const own = near.length ? wornSpans(joint, "body.tie").length : 0;
  const spans = wornSpans(joint, "body.tie", near).slice(own);
  return Math.min(...spans.filter((c) => c.max.x > at.min.x && c.min.x < at.max.x).map((c) => c.min.y));
}

function tie(t: Tailor): void {
  const { chest, spine } = t.joints;
  const high = meshes(chest, "body.tie");
  const low = meshes(spine, "body.tie");
  const upper = high.filter((m) => m.rotation.z === 0).sort((a, b) => spanOf(a).min.y - spanOf(b).min.y)[0];
  const blade = low.find((m) => m.rotation.z === 0);
  if (upper && blade) {
    const u = spanOf(upper);
    const floor = bottomOver(chest, u, []);
    if (Number.isFinite(floor)) resize(upper, u.min.x, u.max.x, Math.min(u.min.y, floor - TIE.over), u.max.y);
    const b = spanOf(blade);
    const roof = bottomOver(spine, b, [chest]);
    if (Number.isFinite(roof) && roof - LAYER.edge > b.min.y) resize(blade, b.min.x, b.max.x, b.min.y, roof - LAYER.edge);
  }
  for (const m of high) layFlat(chest, [m], "body.tie", [spine]);
  layFlat(spine, low, "body.tie");
}

// Fits the scarf's ring round the neck: it wraps every collar it meets (crew, rib, shirt stand, hood rim, shawl roll)
// with room to spare all round, and grows past any other piece it passes through (a hood's back and wings) so none of
// its faces lies level with one of theirs, its rounded corners included.
function fit(ring: THREE.Box3, chest: THREE.Object3D, self: THREE.Mesh): void {
  const clear = LAYER.ring;
  const pieces = chest.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && o.visible && !o.name.startsWith("body.hair") && o !== self && o.name !== "body.scarf");
  for (let pass = 0; pass < 4; pass++) {
    let grown = false;
    const out = (side: "min" | "max", axis: "x" | "y" | "z", to: number) => {
      if (side === "max" ? to > ring.max[axis] + 1e-9 : to < ring.min[axis] - 1e-9) {
        ring[side][axis] = to;
        grown = true;
      }
    };
    const wide = (e: number) => {
      out("max", "x", e);
      out("min", "x", -e);
    };
    for (const m of pieces) {
      const b = spanOf(m);
      if (!b.intersectsBox(ring)) continue;
      if (m.name === "body.collar") {
        wide(Math.max(Math.abs(b.min.x), Math.abs(b.max.x)) + clear);
        out("max", "z", b.max.z + clear);
        out("min", "z", b.min.z - clear);
      }
      for (const e of [b.min.x, b.max.x]) if (Math.abs(Math.abs(e) - ring.max.x) < clear) wide(Math.abs(e) + clear);
      for (const axis of ["y", "z"] as const)
        for (const e of [b.min[axis], b.max[axis]]) {
          if (Math.abs(e - ring.max[axis]) < clear) out("max", axis, e + clear);
          if (Math.abs(e - ring.min[axis]) < clear) out("min", axis, e - clear);
        }
    }
    if (!grown) return;
  }
}

// The scarf's ring fits round the neck, and each tail falls on the front as one layer: over the shirt, the tie and the
// necklace, under an open jacket's lapels and the collar points spread over them, over a closed jacket's front. A tail
// is cut again into flush bands (the plain length, a checked band, the fringe) that meet edge to edge rather than lie
// on one another, each edge kept off the edges of what the tail lies on.
function scarf(t: Tailor): void {
  const chest = t.joints.chest;
  const C = one(chest, "body.chest");
  const all = meshes(chest, "body.scarf");
  if (!C || !all.length) return;
  const front = C.z + C.d / 2;
  const deep = (m: THREE.Mesh) => {
    const b = spanOf(m);
    return b.max.z - b.min.z > LAYER.thin;
  };
  for (const ring of all.filter(deep)) {
    const box = spanOf(ring);
    fit(box, chest, ring);
    const P = (ring.geometry as Sized).parameters;
    const size = box.getSize(new THREE.Vector3());
    setGeometry(ring, softBox(size.x, size.y, size.z, P?.radius));
    box.getCenter(ring.position);
  }
  const d = CUT.scarf.tail.d;
  for (const sx of [1, -1]) {
    const parts = all.filter((m) => !deep(m) && Math.sign(m.position.x) === sx).sort((a, b) => spanOf(b).max.y - spanOf(b).min.y - (spanOf(a).max.y - spanOf(a).min.y));
    if (!parts.length) continue;
    const [length, ...bands] = parts;
    const fringe = bands.pop();
    const band = bands[0];
    const L = spanOf(length);
    const F = fringe ? spanOf(fringe) : null;
    const B = band ? spanOf(band) : null;
    const lowest = F ? F.min.y : L.min.y;
    const fringeTop = F ? F.max.y : lowest;
    const bandTop = B ? fringeTop + (B.max.y - B.min.y) : fringeTop;
    const cut = (edges: number[], x0: number, x1: number) => {
      const [low, ft, bt, top] = edges;
      const piece = (from: number, to: number, src: THREE.Mesh) => put(chest, x1 - x0, to - from, d, src.material as THREE.Material, (x0 + x1) / 2, (from + to) / 2, face(front, d, 0), "body.scarf", (src.geometry as Sized).parameters?.radius ?? 0.002, false);
      const out = [piece(bt, top, length)];
      if (fringe) out.push(piece(low, ft, fringe));
      if (band) out.push(piece(ft, bt, band));
      layOn(chest, out, "body.scarf");
      return out;
    };
    for (const m of parts) m.removeFromParent();
    const edges = [lowest, fringeTop, bandTop, L.max.y];
    const first = cut(edges, L.min.x, L.max.x);
    const spans = wornSpans(chest, "body.scarf");
    const at = new THREE.Box3();
    for (const m of first) at.union(spanOf(m));
    const clear = edges.map((e) => clearLevel(spans, at, "y", e));
    const [x0, x1] = [clearLevel(spans, at, "x", L.min.x), clearLevel(spans, at, "x", L.max.x)];
    for (const m of first) m.removeFromParent();
    cut(clear, x0, x1);
  }
}

/// Lifts the open jacket's lapels and then the collar points spread over them clear of whatever was laid under them.
function lapels(chest: THREE.Object3D, front: number): void {
  for (const layer of ["body.collar.lapel", "body.collar.point"] as const)
    for (const m of meshes(chest, layer)) {
      const b = spanOf(m);
      if (b.max.z - b.min.z <= LAYER.thin && b.max.z > front - LAYER.thin) liftOver(chest, m, layer);
    }
}

// The backpack's front straps lie over everything on the chest; over the shoulder a strap climbs onto a hood lying
// there, from its front edge back, rather than run through it.
function backpack(t: Tailor, front: number, back: number): void {
  const chest = t.joints.chest;
  for (const m of meshes(chest, "body.backpack")) {
    const b = spanOf(m);
    if (b.max.z - b.min.z <= LAYER.thin && b.max.z > front - LAYER.thin) {
      layOn(chest, [m], "body.backpack");
      continue;
    }
    if (b.max.z < front || b.min.z > back) continue;
    const hood = meshes(chest, "body.hood")
      .map(spanOf)
      .filter((h) => h.intersectsBox(b));
    if (!hood.length) continue;
    const edge = Math.max(...hood.map((h) => h.max.z));
    const rise = Math.max(...hood.map((h) => h.max.y)) - 0.001;
    const [w, h] = [b.max.x - b.min.x, b.max.y - b.min.y];
    const mat = m.material as THREE.Material;
    const x = (b.min.x + b.max.x) / 2;
    m.removeFromParent();
    put(chest, w, h, b.max.z - edge, mat, x, (b.min.y + b.max.y) / 2, (edge + b.max.z) / 2, "body.backpack", 0.002, false);
    put(chest, w, h, edge + LAYER.sep - b.min.z, mat, x, rise + h / 2, (b.min.z + edge + LAYER.sep) / 2, "body.backpack", 0.002, false);
  }
}

// A pack lain on (on the lawn: park/calm-pose.ts) is pressed flat against the back. Its solid pieces, the bag and its
// pocket behind the back, go into a group of their own that the rig squashes toward the back by the pose's
// "pack:press" (0 not at all, 1 down to `least` of their depth) each frame (rig.ts setReach); the straps stay put.
export const PACK = { least: 0.15 };

function pressable(chest: THREE.Group, back: number): void {
  const solid = meshes(chest, "body.backpack").filter((m) => spanOf(m).max.z <= back);
  if (!solid.length) return;
  const g = new THREE.Group();
  g.name = "body.backpack.pack";
  chest.add(g);
  for (const m of solid) g.add(m);
  chest.userData.reach = (drape?: Record<string, number>) => {
    const k = Math.min(1, Math.max(0, drape?.["pack:press"] ?? 0)) * (1 - PACK.least);
    g.scale.z = 1 - k;
    g.position.z = back * k;
  };
}

/// Lays the chest's accessories back to front once everything is on.
export function layChest(t: Tailor): void {
  const C = one(t.joints.chest, "body.chest");
  if (!C) return;
  const front = C.z + C.d / 2;
  tie(t);
  layOn(t.joints.chest, meshes(t.joints.chest, "body.necklace"), "body.necklace");
  scarf(t);
  lapels(t.joints.chest, front);
  backpack(t, front, C.z - C.d / 2);
  pressable(t.joints.chest, C.z - C.d / 2);
}

/// Turns the layering on. A look dressed before it loaded (the engram's own, served before the moves arrived) was
/// built without it, and the merged bodies keep that build in their skin cache, so the cache is dropped and every look
/// is drawn again, the way a newly served look is.
export function layChestNow(): void {
  const late = dressedEarly();
  useChestLayers(layChest);
  if (!late) return;
  skins.clear();
  character.redraw();
}

layChestNow();
