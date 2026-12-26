import * as THREE from "three";
import type { Piece } from "./instancer";
import { POOLS } from "./theme";

export type Spot = { x: number; z: number; r: number; tint?: string };

export function poolTexture(size = POOLS.texture, falloff = POOLS.falloff): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const dx = (i + 0.5) / size - 0.5;
      const dy = (j + 0.5) / size - 0.5;
      const r = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
      const a = Math.pow(1 - r, falloff);
      const o = (j * size + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(a * 255);
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export function lampSpots(pieces: readonly Piece[], prototype: (key: string) => THREE.Object3D): Spot[] {
  const names = new Set(POOLS.names);
  const local = new Map<string, { at: THREE.Vector3; r: number | undefined; tint: string | undefined }[]>();
  const out: Spot[] = [];
  const p = new THREE.Vector3();
  for (const piece of pieces) {
    let found = local.get(piece.key);
    if (!found) {
      found = [];
      const proto = prototype(piece.key);
      proto.updateMatrixWorld(true);
      const inv = proto.matrixWorld.clone().invert();
      proto.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && names.has(o.name)) found!.push({ at: o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), r: POOLS.sized[o.name], tint: POOLS.tints[o.name] });
      });
      local.set(piece.key, found);
    }
    for (const { at, r, tint } of found) {
      p.copy(at).applyMatrix4(piece.matrix);
      out.push({ x: p.x, z: p.z, r: r ?? Math.min(POOLS.radius.max, Math.max(POOLS.radius.min, p.y * POOLS.radius.perHeight)), tint });
    }
  }
  return out;
}

export type Pools = { mesh: THREE.InstancedMesh; material: THREE.MeshBasicMaterial; set(amount: number): void };

export function buildPools(spots: readonly Spot[]): Pools {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ color: "#ffffff", map: poolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  material.name = "pools";
  const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, spots.length));
  mesh.name = "pools";
  mesh.count = spots.length;
  const m = new THREE.Matrix4();
  spots.forEach((s, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, POOLS.y, s.z), new THREE.Quaternion(), new THREE.Vector3(s.r * 2, 1, s.r * 2))));
  const tone = new THREE.Color();
  spots.forEach((s, i) => mesh.setColorAt(i, tone.set(s.tint ?? POOLS.color)));
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh,
    material,
    set(amount) {
      material.opacity = Math.max(0, Math.min(1, amount));
    },
  };
}
