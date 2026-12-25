import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box } from "../house";
import { G } from "../items/kit";
import { materialClass } from "../scene/instancer";

export class Kit {
  private lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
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
      const mesh = new THREE.Mesh(mergeGeometries(list, false)!, m);
      mesh.name = name;
      const glow = (m as THREE.MeshStandardMaterial).emissiveIntensity > 0;
      mesh.castShadow = shadow && !m.transparent && !glow;
      mesh.receiveShadow = !m.transparent;
      return mesh;
    });
  }
}
