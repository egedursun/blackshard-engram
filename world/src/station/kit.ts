import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "../house";
import { G } from "../items/kit";
import { materialClass } from "../scene/instancer";
import { STATION } from "./rules";

export type Fader = { set(tag: string, alpha: number): void };

export class Kit {
  private lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private tags = new Map<THREE.BufferGeometry, string>();
  private current: string | null = null;
  private ranges: { mesh: THREE.Mesh; tag: string; start: number; count: number }[] = [];
  tagged(tag: string | null): void {
    this.current = tag;
  }
  add(material: THREE.Material, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rotY = 0): void {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()) as THREE.BufferGeometry;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    const cls = materialClass(material);
    if (cls) {
      const c = (material as THREE.MeshStandardMaterial).color;
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    const key = cls ?? material;
    if (this.current) this.tags.set(g, this.current);
    const list = this.lists.get(key) ?? [];
    list.push(g);
    this.lists.set(key, list);
  }
  box(material: THREE.Material, b: Box, y0: number, y1: number): void {
    this.add(material, new THREE.BoxGeometry(b[2] - b[0], y1 - y0, b[3] - b[1]), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  bevel(material: THREE.Material, b: Box, y0: number, y1: number, r?: number): void {
    this.add(material, G.bev(b[2] - b[0], y1 - y0, b[3] - b[1], r), (b[0] + b[2]) / 2, (y0 + y1) / 2, (b[1] + b[3]) / 2);
  }
  meshes(name: string, shadow = true): THREE.Mesh[] {
    return [...this.lists.entries()].map(([m, list]) => {
      const fades = list.some((g) => this.tags.has(g));
      if (fades) for (const g of list) alphaColors(g);
      const mesh = new THREE.Mesh(mergeGeometries(list, false)!, fades ? fadeable(m) : m);
      if (fades) {
        let at = 0;
        for (const g of list) {
          const n = g.attributes.position.count;
          const tag = this.tags.get(g);
          if (tag) this.ranges.push({ mesh, tag, start: at, count: n });
          at += n;
        }
      }
      mesh.name = name;
      const glow = (m as THREE.MeshStandardMaterial).emissiveIntensity > 0;
      mesh.castShadow = shadow && !m.transparent && !glow;
      mesh.receiveShadow = !m.transparent;
      return mesh;
    });
  }
  fader(): Fader {
    const ranges = this.ranges;
    const alphas = new Map<string, number>();
    return {
      set(tag, alpha) {
        if (alphas.get(tag) === alpha) return;
        alphas.set(tag, alpha);
        const meshes = new Set<THREE.Mesh>();
        for (const r of ranges) {
          if (r.tag !== tag) continue;
          const col = r.mesh.geometry.attributes.color as THREE.BufferAttribute;
          for (let i = r.start; i < r.start + r.count; i++) col.setW(i, alpha);
          col.needsUpdate = true;
          meshes.add(r.mesh);
        }
        for (const mesh of meshes) {
          const m = mesh.material as THREE.MeshStandardMaterial;
          const ghost = ranges.some((r) => r.mesh === mesh && (alphas.get(r.tag) ?? 1) < 1);
          const want = ghost || m.userData.glass === true;
          if (m.transparent !== want) {
            m.transparent = want;
            m.depthWrite = !want;
            m.needsUpdate = true;
          }
        }
      },
    };
  }
}

function alphaColors(g: THREE.BufferGeometry): void {
  const n = g.attributes.position.count;
  const old = g.attributes.color as THREE.BufferAttribute | undefined;
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set(old ? [old.getX(i), old.getY(i), old.getZ(i), 1] : [1, 1, 1, 1], i * 4);
  g.setAttribute("color", new THREE.BufferAttribute(col, 4));
}

function fadeable(m: THREE.Material): THREE.Material {
  const c = m.clone() as THREE.MeshStandardMaterial;
  c.userData.glass = m.transparent;
  c.vertexColors = true;
  c.alphaTest = STATION.fade.cut;
  return c;
}
