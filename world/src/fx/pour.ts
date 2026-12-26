import * as THREE from "three";
import type { Vec3 } from "../character/pose";
import type { Solved } from "../anim/frame";
import type { Live } from "../anim/kits/types";
import { heldMatrix } from "./held";
import * as Facet from "../items/facet";

export const STREAM = { r: 0.005, sides: 8, rough: 0.3 };

export type Stream = { mesh: THREE.Mesh; set(from: THREE.Vector3 | null, toY: number, k: number): void };

export function pourStream(live: Live, name: string, color: string): Stream {
  const mesh = new THREE.Mesh(Facet.cylinder(STREAM.r, STREAM.r, 1, STREAM.sides), new THREE.MeshStandardMaterial({ color, roughness: STREAM.rough }));
  mesh.name = name;
  mesh.castShadow = false;
  mesh.visible = false;
  live.overlay.add(mesh);
  const p = new THREE.Vector3();
  return {
    mesh,
    set(from, toY, k) {
      mesh.visible = !!from && k > 0.02 && from.y > toY;
      if (!mesh.visible || !from) return;
      live.root.updateMatrixWorld(true);
      p.copy(from);
      live.overlay.worldToLocal(p);
      const len = from.y - toY;
      mesh.scale.set(k, len, k);
      mesh.position.set(p.x, p.y - len / 2, p.z);
    },
  };
}

export type Spout = { at: THREE.Vector3; tilt: number };

const UP = new THREE.Vector3(0, 1, 0);

export function heldSpout(s: Solved | null, kind: string | RegExp, mouth: Vec3): Spout | null {
  const h = s?.held.find((x) => (typeof kind === "string" ? x.kind === kind : kind.test(x.kind)) && x.opacity > 0.5);
  if (!s || !h) return null;
  const m = heldMatrix(s, h);
  return { at: new THREE.Vector3(...mouth).applyMatrix4(m), tilt: new THREE.Vector3(0, 1, 0).transformDirection(m).angleTo(UP) };
}

export function flowOf(tilt: number, from: number, full: number): number {
  return THREE.MathUtils.smoothstep(tilt, from, full);
}
