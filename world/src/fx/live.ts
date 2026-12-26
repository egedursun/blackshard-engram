import * as THREE from "three";
import { restFx } from "../anim/actor";
import { hasMove, kitOf, move } from "../anim/moves";
import type { FxState, FxUpdate, Live } from "../anim/kits/types";
import { buildModel, extrasOf, placedExtra } from "../items/catalog";
import type { Placement } from "../items/spec";
import { cloneMaterials, halo } from "./glow";
import { CUES } from "../scene/theme";

export const LIT_GAIN = 1.6;
export const LIT_FLOOR = 0.3;
export const FLASH_RED = new THREE.Color(CUES.alert);
export const LIT_COLOR = CUES.lit;
export const HALO_PAD = 0.9;

type Glowing = { mat: THREE.MeshStandardMaterial; base: number; color: THREE.Color };

const touched = new WeakMap<Live, Set<THREE.Object3D>>();

export function touchedBy(live: Live): ReadonlySet<THREE.Object3D> {
  return touched.get(live) ?? new Set();
}

function watching<T>(root: THREE.Object3D, seen: Set<THREE.Object3D>, inner: () => boolean, run: () => T): T {
  let hush = 0;
  const quiet = () => hush > 0 || inner();
  const before = new Set<THREE.Object3D>();
  const lists: [THREE.Object3D, THREE.Object3D[]][] = [];
  root.traverse((o) => void before.add(o));
  for (const o of before) {
    const own = o.children;
    lists.push([o, own]);
    o.children = new Proxy(own, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key) && !quiet()) {
          const c = target[Number(key)];
          if (c) seen.add(c);
        }
        return Reflect.get(target, key, receiver);
      },
    });
  }
  const proto = THREE.Object3D.prototype;
  const traverse = proto.traverse;
  const byProperty = proto.getObjectByProperty;
  const matrices = proto.updateMatrixWorld;
  const worldMatrix = proto.updateWorldMatrix;
  proto.updateMatrixWorld = function (this: THREE.Object3D, force?: boolean) {
    hush++;
    try {
      matrices.call(this, force);
    } finally {
      hush--;
    }
  };
  proto.updateWorldMatrix = function (this: THREE.Object3D, parents: boolean, children: boolean) {
    hush++;
    try {
      worldMatrix.call(this, parents, children);
    } finally {
      hush--;
    }
  };
  proto.traverse = function (this: THREE.Object3D, cb: (o: THREE.Object3D) => void) {
    if (quiet()) return traverse.call(this, cb);
    return traverse.call(this, (o) => {
      seen.add(o);
      cb(o);
    });
  };
  proto.getObjectByProperty = function (this: THREE.Object3D, name: string, value: unknown) {
    if (!quiet()) seen.add(this);
    return byProperty.call(this, name, value);
  } as typeof byProperty;
  try {
    return run();
  } finally {
    proto.traverse = traverse;
    proto.getObjectByProperty = byProperty;
    proto.updateMatrixWorld = matrices;
    proto.updateWorldMatrix = worldMatrix;
    for (const [o, own] of lists) o.children = own;
    root.traverse((o) => {
      if (!before.has(o)) seen.add(o);
    });
  }
}

export function drives(id: string | null, kind: string): boolean {
  if (!id || !hasMove(id)) return false;
  const m = move(id);
  const of = (k: string) => k.replace(/\.alt$/, "") === kind;
  return (m.item !== null && of(m.item)) || (m.stops ?? []).some(of);
}

export function stillFor(s: FxState, kind: string): FxState {
  if (drives(s.move, kind)) return s;
  return { ...emptyFx(s.time), seats: s.seats, tv: s.tv, lit: s.lit, flash: s.flash, lock: s.lock, robot: s.robot };
}

export function emptyFx(time = 0): FxState {
  return restFx(time);
}

export function buildLive(place: Placement): Live {
  const kit = kitOf(place.kind);
  const custom = kit?.build?.(place) ?? null;
  const root = new THREE.Group();
  root.name = `live.${place.id}`;
  const holder = new THREE.Group();
  holder.position.set(place.x, 0, place.z);
  holder.rotation.y = place.yaw;
  root.add(holder);
  const model = custom ? custom.model : buildModel(place);
  holder.add(model);
  const overlay = new THREE.Group();
  overlay.name = "fx.overlay";
  holder.add(overlay);
  const extras = custom ? custom.extras : extrasOf(place).map((e, k) => placedExtra(e, `${place.id}.extra${k}`));
  for (const e of extras) root.add(e);
  const mats = cloneMaterials(root);
  applyTints(root, place.index);
  const glowing: Glowing[] = mats.filter((m) => m.emissiveIntensity > 0 && m.emissive.getHex() !== 0).map((m) => ({ mat: m, base: m.emissiveIntensity, color: m.emissive.clone() }));
  const w = place.box[2] - place.box[0];
  const d = place.box[3] - place.box[1];
  const floor = halo(LIT_COLOR);
  floor.name = "glow.lit";
  floor.scale.set(w + HALO_PAD * 2, d + HALO_PAD * 2, 1);
  floor.position.set(place.x, 0.006, place.z);
  root.add(floor);
  const byName = new Map<string, THREE.Object3D[]>();
  let seen = -1;
  let quiet = 0;
  const grown = () => {
    let n = 0;
    overlay.traverse(() => n++);
    for (const e of extras) e.traverse(() => n++);
    return n;
  };
  const index = () => {
    quiet++;
    try {
      reindex();
    } finally {
      quiet--;
    }
  };
  const reindex = () => {
    const n = grown();
    if (n === seen) return;
    seen = n;
    byName.clear();
    root.traverse((o) => {
      if (!o.name) return;
      const list = byName.get(o.name) ?? [];
      list.push(o);
      byName.set(o.name, list);
    });
  };
  index();
  const find = (prefix: string) => [...byName.entries()].filter(([n]) => n.startsWith(prefix)).flatMap(([, l]) => l);
  const live: Live = {
    id: place.id,
    kind: place.kind,
    place,
    root,
    model,
    overlay,
    extras,
    owners: [place.id, ...(custom?.owners ?? [])],
    part: (name) => {
      if (!byName.has(name)) index();
      return byName.get(name)?.[0] ?? null;
    },
    parts: (prefix) => {
      const hit = find(prefix);
      if (hit.length) return hit;
      index();
      return find(prefix);
    },
    update: () => {},
  };
  const used = new Set<THREE.Object3D>();
  const part = live.part;
  const parts = live.parts;
  live.part = (name) => {
    const o = part(name);
    if (o) used.add(o);
    return o;
  };
  live.parts = (prefix) => {
    const list = parts(prefix);
    for (const o of list) used.add(o);
    return list;
  };
  const own: FxUpdate | null = kit?.fx ? watching(root, used, () => quiet > 0, () => kit.fx!(live)) : null;
  touched.set(live, used);
  quietShadows(root, overlay);
  live.update = (s: FxState) => {
    const lit = Math.max(s.lit, 0);
    for (const g of glowing) {
      g.mat.emissiveIntensity = g.base * (1 + LIT_GAIN * lit) + s.flash * 1.2;
      g.mat.emissive.copy(g.color).lerp(FLASH_RED, Math.min(1, s.flash));
    }
    const u = (floor.material as THREE.ShaderMaterial).uniforms;
    u.uStrength.value = LIT_FLOOR * lit + 0.55 * s.flash;
    (u.uColor.value as THREE.Color).set(LIT_COLOR).lerp(FLASH_RED, Math.min(1, s.flash));
    own?.(stillFor(s, place.kind));
  };
  return live;
}

export function castsNoShadow(o: THREE.Object3D, overlay: THREE.Object3D | null): boolean {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || Array.isArray(mesh.material)) return false;
  if (/^(fx\.|glow\.|holo\.(beam|light|glow|ring)|screen\.)/.test(mesh.name)) return true;
  for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (p === overlay) return true;
  const m = mesh.material as THREE.MeshStandardMaterial;
  return m.transparent || m.opacity < 1 || !!(m as unknown as THREE.ShaderMaterial).isShaderMaterial;
}

export function quietShadows(root: THREE.Object3D, overlay: THREE.Object3D | null): void {
  root.traverse((o) => {
    if (castsNoShadow(o, overlay)) {
      o.castShadow = false;
      o.userData.baseShadow = false;
    }
  });
}

export function applyTints(root: THREE.Object3D, index: number): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const tints = mesh.userData?.tints as string[] | undefined;
    if (!mesh.isMesh || !Array.isArray(tints) || !tints.length || Array.isArray(mesh.material)) return;
    const m = (mesh.material as THREE.MeshStandardMaterial).clone();
    m.color.set(tints[index % tints.length]);
    mesh.material = m;
  });
}
