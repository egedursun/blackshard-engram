import * as THREE from "three";
import type { Vec3 } from "../character/pose";
import { rootMatrix, type Held, type Solved } from "../anim/frame";
import { PALM } from "../anim/ik";
import { cloneMaterials, fade } from "./glow";
import { buildProp } from "./props";
import { NIGHT } from "./night";
import { setGeometry } from "../scene/geometry";

export const PALM_SIDE = 0.035;
export const PALM_DOWN = 0.01;
export const HELD_NO_SHADOW = /capsule|holo|orb|glow|mist/;

export function palmWorld(s: Solved, side: "L" | "R"): THREE.Vector3 {
  const local = new THREE.Vector3(side === "L" ? -PALM_SIDE : PALM_SIDE, -PALM - PALM_DOWN, 0.01).applyMatrix4(s.skeleton[`hand.${side}`]);
  return local.applyMatrix4(rootMatrix(s.x, s.y, s.heading, s.rootY));
}

export function heldMatrix(s: Solved, h: Held): THREE.Matrix4 {
  const pos = h.at ? new THREE.Vector3(h.at[0], h.at[1], h.at[2]) : h.hand ? palmWorld(s, h.hand) : new THREE.Vector3(s.x, 1, s.y);
  const r: Vec3 = h.rot ?? [0, 0, 0];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], s.heading + r[1], r[2], "YXZ"));
  const k = h.scale ?? 1;
  return new THREE.Matrix4().compose(pos, q, new THREE.Vector3(k, k * (h.stretch ?? 1), k));
}

export const HELD_CLOTH = "prop.cloth";

function tint(o: THREE.Object3D, color: string | null): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || m.name !== HELD_CLOTH) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (m.userData.cloth === undefined) m.userData.cloth = `#${mat.color.getHexString()}`;
    const want = color ?? (m.userData.cloth as string);
    if (m.userData.tint !== want) {
      mat.color.set(want);
      // A liquid lit a little by its own colour (`userData.selfLit`), so it keeps its colour deep in its vessel's
      // shadow and behind glass.
      if (typeof m.userData.selfLit === "number") {
        mat.emissive.set(want);
        mat.emissiveIntensity = m.userData.selfLit;
      }
      m.userData.tint = want;
    }
  });
}

// ---- a vessel between two of its levels ---------------------------------------------------------------------------
// A drink going down (or up) between two stepped level props is two held entries cross-faded (`Held.blend`). Drawn
// as two props, the cup came out see-through and two drink surfaces showed mid-step. They are drawn as one vessel:
// the entry weighted more draws the vessel whole, at the pair's full opacity, with its drink morphed vertex by vertex
// toward the other's (the two drinks share their topology: the same lathe, cylinder or disc at another height), and
// what rides on the drink (ice, the head) moves with its surface. The other draws only what a full vessel alone has
// (the head, the garnish), at its own weight, on that same surface. The two swap at equal weight, where the drink
// lies halfway between both levels and the vessels are the same, so nothing jumps.

const DRINK = "prop.fill";
const RIDES = /^prop\.(top|ice)$/;
const FULL_ONLY = /^prop\.(top|garnish)$/;

type Part = { mesh: THREE.Mesh; toRoot: THREE.Matrix4 };
type Drink = Part & { base: Float32Array; top: number };
type Vessel = { drinks: Drink[]; rides: { mesh: THREE.Mesh; y: number }[]; touched: boolean };

function toRoot(root: THREE.Object3D, o: THREE.Object3D): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  for (let q: THREE.Object3D | null = o; q && q !== root; q = q.parent) {
    q.updateMatrix();
    m.premultiply(q.matrix);
  }
  return m;
}

function vesselOf(o: THREE.Object3D): Vessel {
  if (o.userData.vessel) return o.userData.vessel as Vessel;
  const v: Vessel = { drinks: [], rides: [], touched: false };
  const p = new THREE.Vector3();
  o.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.name === DRINK) {
      // Its own copy of the (shared) geometry, to morph.
      setGeometry(mesh, mesh.geometry.clone());
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const m = toRoot(o, mesh);
      let top = -Infinity;
      for (let i = 0; i < pos.count; i++) top = Math.max(top, p.fromBufferAttribute(pos, i).applyMatrix4(m).y);
      v.drinks.push({ mesh, toRoot: m, base: Float32Array.from(pos.array as Float32Array), top });
    } else if (RIDES.test(mesh.name)) v.rides.push({ mesh, y: mesh.position.y });
  });
  o.userData.vessel = v;
  return v;
}

// Back to the prop as built: its drink, what rides on it and every part shown.
function settle(o: THREE.Object3D): void {
  const v = o.userData.vessel as Vessel | undefined;
  if (!v?.touched) return;
  for (const d of v.drinks) {
    const pos = d.mesh.geometry.attributes.position as THREE.BufferAttribute;
    (pos.array as Float32Array).set(d.base);
    pos.needsUpdate = true;
    d.mesh.geometry.computeBoundingSphere();
  }
  for (const r of v.rides) r.mesh.position.y = r.y;
  o.traverse((c) => (c.visible = true));
  v.touched = false;
}

// The drink of `o` morphed `w` of the way to the drink of `to`; returns the height (in the prop) of its surface.
function morph(o: THREE.Object3D, to: THREE.Object3D, w: number): number | null {
  const a = vesselOf(o);
  const b = vesselOf(to);
  if (!a.drinks.length || a.drinks.length !== b.drinks.length || a.drinks.some((d, i) => d.base.length !== b.drinks[i].base.length)) return null;
  a.touched = true;
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  a.drinks.forEach((d, i) => {
    const e = b.drinks[i];
    const back = d.toRoot.clone().invert();
    const pos = d.mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < d.base.length; k += 3)
      pa.fromArray(d.base, k)
        .applyMatrix4(d.toRoot)
        .lerp(pb.fromArray(e.base, k).applyMatrix4(e.toRoot), w)
        .applyMatrix4(back)
        .toArray(pos.array as Float32Array, k);
    pos.needsUpdate = true;
    d.mesh.geometry.computeBoundingSphere();
  });
  return a.drinks[0].top + (b.drinks[0].top - a.drinks[0].top) * w;
}

// What rides on the drink of `o` (a vessel `morph` found a drink in) moved to the surface at `top` (in the prop).
function ride(o: THREE.Object3D, top: number): void {
  const v = vesselOf(o);
  v.touched = true;
  for (const r of v.rides) r.mesh.position.y = r.y + top - v.drinks[0].top;
}

// ---- a move's props built ahead -------------------------------------------------------------------------------------
// The layer builds a prop the first time a frame holds more of its kind than it has, and keeps it. A move whose props
// grow as it goes on (Never have I ever's row of the owner's glasses: one more empty glass for every shot, a new row
// of full ones every sixth) built props all game long, each with its own materials, a frame's work in the middle of
// play. Such a move names the most of each kind it ever holds at once (`heldPool`), and the layer builds them as the
// move starts, a few a frame (HELD_POOL.perFrame), so the rest of the play builds nothing.

export const HELD_POOL = { perFrame: 6 };

const POOLS = new Map<string, () => Record<string, number>>();
const POOLED = new Map<string, Record<string, number>>();

export function heldPool(move: string, most: () => Record<string, number>): void {
  POOLS.set(move, most);
  POOLED.delete(move);
}

export function poolOf(move: string): Record<string, number> | null {
  const hit = POOLED.get(move);
  if (hit) return hit;
  const most = POOLS.get(move);
  if (!most) return null;
  const counts = most();
  POOLED.set(move, counts);
  return counts;
}

export type HeldLayer = { group: THREE.Group; update(s: (Solved & { move?: string | null }) | null): void; shown(): { kind: string; opacity: number; position: THREE.Vector3 }[] };

export function heldLayer(): HeldLayer {
  const group = new THREE.Group();
  group.name = "held";
  const pool = new Map<string, THREE.Object3D[]>();
  let current: { kind: string; opacity: number; position: THREE.Vector3 }[] = [];
  // The pooled move last seen, and what of its pool is still to build.
  let pooled: string | null = null;
  let due: [string, number][] = [];
  const get = (kind: string, n: number): THREE.Object3D => {
    const list = pool.get(kind) ?? [];
    while (list.length <= n) {
      const o = buildProp(kind);
      cloneMaterials(o);
      o.matrixAutoUpdate = false;
      o.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          c.castShadow = !HELD_NO_SHADOW.test(kind);
          c.receiveShadow = true;
        }
      });
      group.add(o);
      list.push(o);
    }
    pool.set(kind, list);
    return list[n];
  };
  const reserve = (move: string | null | undefined) => {
    if (move && move !== pooled) {
      pooled = move;
      const most = poolOf(move);
      due = most ? Object.entries(most) : [];
    }
    let built = 0;
    while (due.length > 0 && built < HELD_POOL.perFrame) {
      const [kind, n] = due[0];
      const have = pool.get(kind)?.length ?? 0;
      if (have >= n) {
        due.shift();
        continue;
      }
      get(kind, have);
      built++;
    }
  };
  return {
    group,
    update(s) {
      // Built before everything is hidden below, so a prop built ahead stays hidden until a frame holds it.
      if (s) reserve(s.move);
      for (const list of pool.values()) for (const o of list) o.visible = false;
      current = [];
      if (!s) return;
      const count = new Map<string, number>();
      const objects = s.held.map((h) => {
        const n = count.get(h.kind) ?? 0;
        count.set(h.kind, n + 1);
        return get(h.kind, n);
      });
      s.held.forEach((h, i) => {
        const o = objects[i];
        settle(o);
        o.matrix.copy(heldMatrix(s, h));
        if (o.userData.states) o.children.forEach((c, i) => (c.visible = i === Math.round(h.pose ?? 0)));
        o.matrixWorldNeedsUpdate = true;
        // A light a prop casts only at night (the tablet's screen on the face) follows the night.
        const k = s.opacity * (o.userData.night ? NIGHT.k : 1);
        const opacity = Math.min(1, h.opacity) * k;
        tint(o, h.tint ?? null);
        const j = h.blend ? s.held.findIndex((x) => x.kind === h.blend!.kind && x.blend?.kind === h.kind) : -1;
        if (j < 0) fade(o, opacity);
        else {
          const other = s.held[j];
          const whole = h.opacity > other.opacity || (h.opacity === other.opacity && h.kind < other.kind);
          const top = whole ? morph(o, objects[j], h.blend!.w) : morph(objects[j], o, other.blend!.w);
          if (top === null) fade(o, opacity);
          else {
            ride(o, top);
            fade(o, whole ? Math.min(1, h.opacity + other.opacity) * k : opacity);
            o.traverse((c) => {
              if (whole) FULL_ONLY.test(c.name) && fade(c, opacity);
              else if ((c as THREE.Mesh).isMesh && !FULL_ONLY.test(c.name)) c.visible = false;
            });
          }
        }
        current.push({ kind: h.kind, opacity, position: new THREE.Vector3().setFromMatrixPosition(o.matrix) });
      });
    },
    shown: () => current,
  };
}
