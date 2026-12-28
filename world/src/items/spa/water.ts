import * as THREE from "three";
import { roomBox } from "../../house";
import { itemPlacements, matrixOf } from "../catalog";
import type { Placement } from "../spec";
import type { Quality } from "../../scene/theme";
import { POOL, SPA_ROOM, SPA_TONES as T, TUB, WATER_FX } from "./dims";

export type SpaLayer = {
  group: THREE.Group;
  update(time: number): void;
  moving(seen: (b: THREE.Box3) => boolean): boolean;
  stats(): { surfaces: number; textures: number };
};

const TAU = Math.PI * 2;

function wave(u: number, v: number): number {
  return (
    Math.sin(TAU * (u * 2 + v * 1)) * 0.5 +
    Math.sin(TAU * (u * -1 + v * 3) + 1.3) * 0.35 +
    Math.sin(TAU * (u * 4 - v * 2) + 2.1) * 0.2 +
    Math.sin(TAU * (u * 3 + v * 5) + 0.7) * 0.12
  );
}

export function normalTexture(n: number): THREE.DataTexture {
  const data = new Uint8Array(n * n * 4);
  const e = 1 / n;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const v = j / n;
      const dx = (wave(u + e, v) - wave(u - e, v)) / (2 * e);
      const dy = (wave(u, v + e) - wave(u, v - e)) / (2 * e);
      const k = 0.06;
      const len = Math.hypot(dx * k, dy * k, 1);
      const o = (j * n + i) * 4;
      data[o] = Math.round(((-dx * k) / len) * 127 + 128);
      data[o + 1] = Math.round(((-dy * k) / len) * 127 + 128);
      data[o + 2] = Math.round((1 / len) * 127 + 128);
      data[o + 3] = 255;
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function causticTexture(n: number): THREE.DataTexture {
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const v = j / n;
      const a = Math.abs(Math.sin(TAU * (u * 3 + Math.sin(TAU * v * 2) * 0.18)));
      const b = Math.abs(Math.sin(TAU * (v * 3 + Math.sin(TAU * u * 2 + 1.1) * 0.18)));
      const c = Math.abs(Math.sin(TAU * ((u + v) * 2 + Math.sin(TAU * (u - v)) * 0.2)));
      const line = Math.max(0, 1 - Math.min(a, b, c) * 5.5);
      const level = Math.round(Math.pow(line, 1.6) * 255);
      const o = (j * n + i) * 4;
      data[o] = level;
      data[o + 1] = level;
      data[o + 2] = level;
      data[o + 3] = 255;
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function waterMaterial(color: string, normal: THREE.Texture, repeat: [number, number], opacity: number): THREE.MeshPhysicalMaterial {
  const a = normal.clone();
  a.repeat.set(repeat[0], repeat[1]);
  a.needsUpdate = true;
  const b = normal.clone();
  b.repeat.set(repeat[0] * 1.37, repeat[1] * 1.37);
  b.needsUpdate = true;
  const m = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.05,
    metalness: 0.05,
    transparent: true,
    opacity,
    depthWrite: false,
    normalMap: a,
    normalScale: new THREE.Vector2(0.55, 0.55),
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    clearcoatNormalMap: b,
    clearcoatNormalScale: new THREE.Vector2(0.4, 0.4),
    envMapIntensity: 1.3,
    side: THREE.DoubleSide,
  });
  m.name = "spa.water";
  return m;
}

function plane(w: number, d: number, m: THREE.Material, p: Placement, lx: number, y: number, lz: number, name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
  mesh.name = name;
  mesh.rotation.x = -Math.PI / 2;
  const at = new THREE.Vector3(lx, y, lz).applyMatrix4(matrixOf(p.x, p.z, p.yaw));
  mesh.position.copy(at);
  mesh.rotation.z = p.yaw;
  mesh.renderOrder = 2;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

export function spaLayer(reduced = false, quality: Quality = "high"): SpaLayer {
  const group = new THREE.Group();
  group.name = "spa.water";
  const places = itemPlacements();
  const pool = places.find((p) => p.kind === POOL.item) ?? null;
  const tub = places.find((p) => p.kind === TUB.item) ?? null;
  const normal = normalTexture(WATER_FX.tex);
  const caustic = causticTexture(WATER_FX.tex);
  const scrolled: { tex: THREE.Texture; v: [number, number] }[] = [];
  let surfaces = 0;
  if (pool) {
    const hx = pool.w - 2 * POOL.inset;
    const hz = pool.d - 2 * POOL.inset;
    const m = waterMaterial(T.water, normal, [hx / WATER_FX.scale, hz / WATER_FX.scale], WATER_FX.opacity);
    group.add(plane(hx, hz, m, pool, 0, POOL.water, 0, "fx.pool.water"));
    scrolled.push({ tex: m.normalMap!, v: WATER_FX.scroll }, { tex: m.clearcoatNormalMap!, v: WATER_FX.scroll2 });
    surfaces += 1;
  }
  if (pool && quality !== "low") {
    const hx = pool.w - 2 * POOL.inset;
    const hz = pool.d - 2 * POOL.inset;
    const cm = new THREE.MeshBasicMaterial({ color: T.caustic, map: caustic.clone(), transparent: true, opacity: WATER_FX.caustic, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    cm.name = "spa.caustic";
    cm.map!.repeat.set(hx / 1.6, hz / 1.6);
    cm.map!.needsUpdate = true;
    group.add(plane(hx, hz, cm, pool, 0, POOL.floor + 0.012, 0, "fx.pool.caustic"));
    scrolled.push({ tex: cm.map!, v: [WATER_FX.scroll[0] * 0.6, -WATER_FX.scroll[1] * 0.8] });
    surfaces += 1;
  }
  if (tub) {
    const [x0, x1] = TUB.shell.x;
    const [z0, z1] = TUB.shell.z;
    const w = x1 - x0 - 2 * TUB.coping - 0.04;
    const d = z1 - z0 - 2 * TUB.coping - 0.04;
    const m = waterMaterial(T.mosaicLight, normal, [w / 0.6, d / 0.6], WATER_FX.opacity);
    group.add(plane(w, d, m, tub, (x0 + x1) / 2, TUB.water, (z0 + z1) / 2, "fx.tub.water"));
    scrolled.push({ tex: m.normalMap!, v: [WATER_FX.scroll[0] * 1.6, WATER_FX.scroll[1] * 1.6] }, { tex: m.clearcoatNormalMap!, v: [WATER_FX.scroll2[0] * 1.6, WATER_FX.scroll2[1] * 1.6] });
    surfaces += 1;
  }
  const r = roomBox(SPA_ROOM);
  const bounds = new THREE.Box3(new THREE.Vector3(r[0], POOL.floor, r[1]), new THREE.Vector3(r[2], 2.4, r[3]));
  let last = Number.NaN;
  let moved = false;
  return {
    group,
    update(time) {
      moved = !reduced && time !== last;
      last = time;
      const t = reduced ? 0 : time;
      for (const s of scrolled) s.tex.offset.set((s.v[0] * t) % 1, (s.v[1] * t) % 1);
    },
    moving(seen) {
      return moved && group.visible && seen(bounds);
    },
    stats: () => ({ surfaces, textures: 2 }),
  };
}
