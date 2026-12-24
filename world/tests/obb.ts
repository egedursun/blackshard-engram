import * as THREE from "three";

export type OBB = { center: THREE.Vector3; axes: THREE.Vector3[]; half: number[] };

export function obbOf(mesh: THREE.Mesh): OBB {
  return obbFrom(mesh.geometry, mesh.matrixWorld);
}

export function partsOf(mesh: THREE.Mesh): OBB[] {
  const boxes = mesh.userData.boxes as number[][] | undefined;
  if (!Array.isArray(boxes)) return [obbOf(mesh)];
  return boxes.map((b) => {
    const g = new THREE.BufferGeometry();
    g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
    return obbFrom(g, mesh.matrixWorld);
  });
}

export function obbFrom(g: THREE.BufferGeometry, m: THREE.Matrix4): OBB {
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox!;
  const local = bb.getCenter(new THREE.Vector3());
  const size = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const ax = new THREE.Vector3();
  const ay = new THREE.Vector3();
  const az = new THREE.Vector3();
  m.extractBasis(ax, ay, az);
  const lens = [ax.length(), ay.length(), az.length()];
  return {
    center: local.applyMatrix4(m),
    axes: [ax.normalize(), ay.normalize(), az.normalize()],
    half: [size.x * lens[0], size.y * lens[1], size.z * lens[2]],
  };
}

export function corners(o: OBB): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1])
        out.push(
          o.center
            .clone()
            .addScaledVector(o.axes[0], sx * o.half[0])
            .addScaledVector(o.axes[1], sy * o.half[1])
            .addScaledVector(o.axes[2], sz * o.half[2]),
        );
  return out;
}

function radius(o: OBB, axis: THREE.Vector3): number {
  return o.half[0] * Math.abs(o.axes[0].dot(axis)) + o.half[1] * Math.abs(o.axes[1].dot(axis)) + o.half[2] * Math.abs(o.axes[2].dot(axis));
}

export function intersects(a: OBB, b: OBB): boolean {
  const d = b.center.clone().sub(a.center);
  const tests: THREE.Vector3[] = [...a.axes, ...b.axes];
  for (const u of a.axes) for (const v of b.axes) {
    const c = u.clone().cross(v);
    if (c.lengthSq() > 1e-10) tests.push(c.normalize());
  }
  for (const axis of tests) {
    if (Math.abs(d.dot(axis)) > radius(a, axis) + radius(b, axis)) return false;
  }
  return true;
}

export function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

export type Solid = { name: string; obbs: () => OBB[] };

export function solids(root: THREE.Object3D, skip: (name: string) => boolean = (n) => n.startsWith("glow.")): Solid[] {
  const out: Solid[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || skip(mesh.name)) return;
    const inst = o as THREE.InstancedMesh;
    const name = mesh.name || mesh.parent?.name || "mesh";
    if (inst.isInstancedMesh) {
      out.push({
        name,
        obbs: () => {
          const list: OBB[] = [];
          const mi = new THREE.Matrix4();
          for (let i = 0; i < inst.count; i++) {
            inst.getMatrixAt(i, mi);
            list.push(obbFrom(inst.geometry, inst.matrixWorld.clone().multiply(mi)));
          }
          return list;
        },
      });
    } else if (Array.isArray(mesh.userData.boxes)) {
      const boxes = (mesh.userData.boxes as number[][]).map((b) => {
        const g = new THREE.BufferGeometry();
        g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
        return g;
      });
      out.push({ name, obbs: () => boxes.map((g) => obbFrom(g, mesh.matrixWorld)) });
    } else out.push({ name, obbs: () => [obbOf(mesh)] });
  });
  return out;
}
