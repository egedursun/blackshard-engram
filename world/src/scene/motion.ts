import * as THREE from "three";

export const MOTION = { body: { y: 0.9, r: 1.6 }, pad: 0.3 };

export type Seen = (box: THREE.Box3 | THREE.Sphere) => boolean;

export type Moving = { moving(seen: Seen): boolean };

export type Watched = { key: object; root: THREE.Object3D[]; bounds: () => THREE.Box3 | THREE.Sphere };

function mix(h: number, v: number): number {
  return (Math.imul(h ^ Math.round(v * 1e6), 0x01000193) + (v === v ? 0 : 7)) | 0;
}

function colour(h: number, c: THREE.Color): number {
  return mix(mix(mix(h, c.r), c.g), c.b);
}

function uniforms(h: number, u: Record<string, THREE.IUniform>): number {
  for (const k in u) {
    const v = u[k].value as unknown;
    if (typeof v === "number") h = mix(h, v);
    else if (v instanceof THREE.Color) h = colour(h, v);
    else if (v instanceof THREE.Vector2 || v instanceof THREE.Vector3 || v instanceof THREE.Vector4) for (const x of v.toArray()) h = mix(h, x);
  }
  return h;
}

export function signature(roots: THREE.Object3D[]): number {
  let h = 0x811c9dc5;
  const visit = (o: THREE.Object3D) => {
    h = mix(h, o.visible ? 1 : 0);
    if (!o.visible) return;
    const p = o.position;
    const q = o.quaternion;
    const s = o.scale;
    h = mix(mix(mix(h, p.x), p.y), p.z);
    h = mix(mix(mix(mix(h, q.x), q.y), q.z), q.w);
    h = mix(mix(mix(h, s.x), s.y), s.z);
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      h = mix(mix(h, mesh.geometry.id), mesh.renderOrder);
      const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of ms) {
        h = mix(mix(mix(h, m.id), m.opacity), m.version);
        const std = m as THREE.MeshStandardMaterial;
        if (std.color) h = colour(h, std.color);
        if (std.emissive) h = mix(colour(h, std.emissive), std.emissiveIntensity);
        const sh = m as THREE.ShaderMaterial;
        if (sh.isShaderMaterial) h = uniforms(h, sh.uniforms);
      }
      const inst = o as THREE.InstancedMesh;
      if (inst.isInstancedMesh) h = mix(mix(h, inst.count), inst.instanceMatrix.version);
    }
    for (const c of o.children) visit(c);
  };
  for (const r of roots) visit(r);
  return h;
}

export class Motion {
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly last = new WeakMap<object, { sig: number; seen: boolean }>();
  private keys = new Set<object>();
  private readonly box = new THREE.Box3();
  private readonly sphere = new THREE.Sphere();
  private camera = 0;

  readonly seen: Seen = (b) => {
    if (b instanceof THREE.Sphere) return this.frustum.intersectsSphere(this.sphere.copy(b).set(b.center, b.radius + MOTION.pad));
    return this.frustum.intersectsBox(this.box.copy(b).expandByScalar(MOTION.pad));
  };

  view(camera: THREE.OrthographicCamera): boolean {
    camera.updateMatrixWorld();
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    let h = 0x811c9dc5;
    for (const v of [...this.m.elements, camera.zoom]) h = mix(h, v);
    const moved = h !== this.camera;
    this.camera = h;
    return moved;
  }

  changed(w: Watched): boolean {
    const sig = signature(w.root);
    const seen = this.seen(w.bounds());
    const prev = this.last.get(w.key);
    this.last.set(w.key, { sig, seen });
    return !prev || (prev.sig !== sig && (seen || prev.seen));
  }

  step(camera: THREE.OrthographicCamera, watched: Iterable<Watched>, parts: Moving[]): boolean {
    let moved = this.view(camera);
    const keys = new Set<object>();
    for (const w of watched) {
      keys.add(w.key);
      if (this.changed(w)) moved = true;
    }
    for (const k of this.keys) if (!keys.has(k)) moved = true;
    this.keys = keys;
    for (const p of parts) if (p.moving(this.seen)) moved = true;
    return moved;
  }
}

export function bodyBounds(at: { x: number; y: number; rootY: number } | null): THREE.Sphere {
  return new THREE.Sphere(new THREE.Vector3(at?.x ?? 0, (at?.rootY ?? 0) + MOTION.body.y, at?.y ?? 0), at ? MOTION.body.r : Infinity);
}
