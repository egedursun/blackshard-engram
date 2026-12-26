import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export function facet(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geo.index ? geo.toNonIndexed() : geo.clone();
  flat.deleteAttribute("normal");
  flat.computeVertexNormals();
  return flat;
}

export function prism(sides: number, r0: number, r1: number, len: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1);
  g.rotateY(Math.PI / sides);
  return facet(g);
}

export function lathe(profile: [number, number][], sides: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    sides,
  );
  return facet(g);
}

export type Quad = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];

export function hull(bottom: THREE.Vector3[], top: THREE.Vector3[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const n = bottom.length;
  for (let i = 1; i + 1 < n; i++) {
    tri(top[0], top[i], top[i + 1]);
    tri(bottom[0], bottom[i + 1], bottom[i]);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tri(bottom[i], bottom[j], top[j]);
    tri(bottom[i], top[j], top[i]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const centre = new THREE.Vector3();
  for (const p of [...bottom, ...top]) centre.add(p);
  centre.multiplyScalar(1 / (2 * n));
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i);
    const b = new THREE.Vector3().fromBufferAttribute(p, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const nrm = b.clone().sub(a).cross(c.clone().sub(a));
    const mid = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    if (nrm.dot(mid.sub(centre)) < 0) {
      p.setXYZ(i + 1, c.x, c.y, c.z);
      p.setXYZ(i + 2, b.x, b.y, b.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

type Part = { geo: THREE.BufferGeometry; matrix: THREE.Matrix4; color: THREE.Color | null };

export class Parts {
  private byMat = new Map<THREE.Material, Part[]>();

  add(geo: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], color: string | null = null): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1));
    this.addMatrix(geo, material, m, color);
  }

  addMatrix(geo: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4, color: string | null = null): void {
    const list = this.byMat.get(material) ?? [];
    list.push({ geo, matrix, color: color ? new THREE.Color(color) : null });
    this.byMat.set(material, list);
  }

  build(name: string, shadow: { cast: boolean; receive: boolean } = { cast: false, receive: true }): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [material, list] of this.byMat) {
      const geos = list.map((p) => {
        const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone()).applyMatrix4(p.matrix);
        for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
        if (!g.getAttribute("normal")) g.computeVertexNormals();
        if ((material as THREE.MeshStandardMaterial).vertexColors) {
          const c = p.color ?? new THREE.Color(1, 1, 1);
          const n = g.getAttribute("position").count;
          const arr = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
          g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
        }
        return g;
      });
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      merged.name = `${name}:${material.name}`;
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = `${name}.${material.name}`;
      mesh.castShadow = shadow.cast;
      mesh.receiveShadow = shadow.receive;
      group.add(mesh);
    }
    return group;
  }
}
