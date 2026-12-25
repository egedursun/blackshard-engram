import * as THREE from "three";
import { kitOf } from "../anim/moves";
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

export function emptyFx(time = 0): FxState {
  return { move: null, phase: "idle", t: 0, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time, robot: false };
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
  const grown = () => {
    let n = 0;
    overlay.traverse(() => n++);
    for (const e of extras) e.traverse(() => n++);
    return n;
  };
  const index = () => {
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
  const own: FxUpdate | null = kit?.fx ? kit.fx(live) : null;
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
    own?.(s);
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
