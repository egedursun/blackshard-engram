import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LIGHTS } from "../../../scene/theme";

export type Part = { material: THREE.Material; geometry: THREE.BufferGeometry };

export function parts(root: THREE.Object3D, name: string, relativeTo?: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const inv = relativeTo ? relativeTo.matrixWorld.clone().invert() : new THREE.Matrix4();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || !m.visible) return;
    let hidden = false;
    for (let p: THREE.Object3D | null = m; p && p !== root; p = p.parent) if (!p.visible) hidden = true;
    if (hidden) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    byMat.set(m.material, [...(byMat.get(m.material) ?? []), g]);
  });
  const out: Part[] = [];
  for (const [material, list] of byMat) {
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    merged.name = `bev:${name}`;
    out.push({ material, geometry: merged });
  }
  return out;
}

export function flatten(root: THREE.Object3D, name: string, o: { shadow?: boolean; receive?: boolean } = {}): THREE.Group {
  const out = new THREE.Group();
  out.name = name;
  for (const p of parts(root, name, root)) {
    const mesh = new THREE.Mesh(p.geometry, p.material);
    mesh.name = `${name}.part`;
    mesh.castShadow = o.shadow ?? false;
    mesh.receiveShadow = o.receive ?? true;
    out.add(mesh);
  }
  return out;
}

export function geometriesOf(g: THREE.Object3D): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry.name.startsWith("bev:")) out.push(m.geometry);
  });
  return out;
}

export function lights(scene: THREE.Scene, key: [number, number, number], strength = 1, shadow = false): THREE.DirectionalLight {
  scene.add(new THREE.HemisphereLight(LIGHTS.hemiSky, LIGHTS.hemiGround, LIGHTS.hemi * strength));
  const sun = new THREE.DirectionalLight(LIGHTS.key, LIGHTS.keyIntensity * 0.75 * strength);
  sun.position.set(...key);
  sun.castShadow = shadow;
  if (shadow) {
    sun.shadow.mapSize.set(1024, 1024);
    const c = sun.shadow.camera;
    c.left = -12;
    c.right = 12;
    c.top = 12;
    c.bottom = -12;
    c.near = 1;
    c.far = 160;
  }
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(LIGHTS.fill, LIGHTS.fillIntensity * strength);
  fill.position.set(-key[0], key[1] * 0.6, -key[2]);
  scene.add(fill);
  return sun;
}

export function gradient(top: string, bottom: string, mid?: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const x = c.getContext("2d");
  if (x) {
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, top);
    if (mid) g.addColorStop(0.62, mid);
    g.addColorStop(1, bottom);
    x.fillStyle = g;
    x.fillRect(0, 0, 4, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function sector(r0: number, r1: number, a0: number, span: number, steps = 6): THREE.BufferGeometry {
  const pos: number[] = [];
  const p = (r: number, t: number) => [r * Math.sin(t), r * Math.cos(t), 0];
  for (let i = 0; i < steps; i++) {
    const a = a0 + (span * i) / steps;
    const b = a0 + (span * (i + 1)) / steps;
    pos.push(...p(r0, a), ...p(r1, b), ...p(r1, a), ...p(r0, a), ...p(r0, b), ...p(r1, b));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length);
  for (let i = 2; i < n.length; i += 3) n[i] = 1;
  g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
  return g;
}

export function disc(r0: number, r1: number, steps = 64): THREE.BufferGeometry {
  return sector(r0, r1, 0, Math.PI * 2, steps);
}

export function labelTexture(draw: (x: CanvasRenderingContext2D, size: number) => void, size = 1024): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const x = c.getContext("2d");
  if (x) draw(x, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export type Pool = { mesh: THREE.InstancedMesh[]; set(i: number, m: THREE.Matrix4 | null, tone?: THREE.Color): void; count: number };

export function instanced(proto: THREE.Object3D, toneMaterial: (m: THREE.Material) => boolean, count: number, name: string): Pool {
  const list = parts(proto, name, proto);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const mesh = list.map((p) => {
    const im = new THREE.InstancedMesh(p.geometry, p.material, count);
    im.name = `${name}.${toneMaterial(p.material) ? "tone" : "part"}`;
    im.castShadow = false;
    im.receiveShadow = false;
    im.frustumCulled = false;
    for (let i = 0; i < count; i++) im.setMatrixAt(i, hidden);
    if (toneMaterial(p.material)) {
      const white = new THREE.Color(1, 1, 1);
      for (let i = 0; i < count; i++) im.setColorAt(i, white);
    }
    return im;
  });
  return {
    mesh,
    count,
    set(i, m, tone) {
      for (const im of mesh) {
        im.setMatrixAt(i, m ?? hidden);
        im.instanceMatrix.needsUpdate = true;
        if (tone && im.instanceColor) {
          im.setColorAt(i, tone);
          im.instanceColor.needsUpdate = true;
        }
      }
    },
  };
}
