import * as THREE from "three";
import type { Vec3 } from "../character/pose";
import { rootMatrix, type Held, type Solved } from "../anim/frame";
import { PALM } from "../anim/ik";
import { cloneMaterials, fade } from "./glow";
import { buildProp } from "./props";
import { NIGHT } from "./night";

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

export type HeldLayer = { group: THREE.Group; update(s: Solved | null): void; shown(): { kind: string; opacity: number; position: THREE.Vector3 }[] };

export function heldLayer(): HeldLayer {
  const group = new THREE.Group();
  group.name = "held";
  const pool = new Map<string, THREE.Object3D[]>();
  let current: { kind: string; opacity: number; position: THREE.Vector3 }[] = [];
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
  return {
    group,
    update(s) {
      for (const list of pool.values()) for (const o of list) o.visible = false;
      current = [];
      if (!s) return;
      const count = new Map<string, number>();
      for (const h of s.held) {
        const n = count.get(h.kind) ?? 0;
        count.set(h.kind, n + 1);
        const o = get(h.kind, n);
        o.matrix.copy(heldMatrix(s, h));
        if (o.userData.states) o.children.forEach((c, i) => (c.visible = i === Math.round(h.pose ?? 0)));
        o.matrixWorldNeedsUpdate = true;
        // A light a prop casts only at night (the tablet's screen on the face) follows the night.
        const opacity = Math.min(1, h.opacity) * s.opacity * (o.userData.night ? NIGHT.k : 1);
        tint(o, h.tint ?? null);
        fade(o, opacity);
        current.push({ kind: h.kind, opacity, position: new THREE.Vector3().setFromMatrixPosition(o.matrix) });
      }
    },
    shown: () => current,
  };
}
