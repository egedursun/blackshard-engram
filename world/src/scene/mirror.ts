import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { house, type Box } from "../house";
import { DANCE } from "../dance/rules";
import { MIRROR, STUDIO_TONES } from "../items/dans/dims";
import type { Piece } from "./instancer";
import { FLOORS, STRUCTURE } from "./theme";

export const MIRROR_RULES = {
  stencil: 2,
  order: { glass: 1000, reset: 1001, reflected: 1002, sheen: 1003 },
  lift: 0.001,
  wall: 3.0,
  plank: { w: 0.12, l: 0.96, t: 0.01 },
  sheen: 0.1,
  streaks: [
    [0.18, 0.05, 0.3],
    [0.24, 0.025, 0.36],
    [0.62, 0.04, 0.28],
  ] as [number, number, number][],
  door: { a: 1.0, b: 2.4, h: 2.2 },
};

export type MirrorPlan = { glass: Box; plane: number; bottom: number; top: number; room: Box };

export function mirrorPlan(): MirrorPlan | null {
  const o = house.obstacles.find((x) => x.name === DANCE.mirror);
  const r = house.rooms[DANCE.room];
  if (!o || !r) return null;
  const plane = o.box[1] + MIRROR.back + MIRROR.glass;
  return { glass: [o.box[0] + MIRROR.edge, plane, o.box[2] - MIRROR.edge, plane], plane, bottom: MIRROR.bottom, top: MIRROR.top, room: [r.x, r.y, r.x + r.w, r.y + r.h] };
}

export function reflectAcross(z: number): THREE.Matrix4 {
  return new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 2 * z, 0, 0, 0, 1);
}

function stencilled<M extends THREE.Material>(m: M, func: THREE.StencilFunc, op: THREE.StencilOp = THREE.KeepStencilOp): M {
  m.stencilWrite = true;
  m.stencilRef = MIRROR_RULES.stencil;
  m.stencilFunc = func;
  m.stencilFail = THREE.KeepStencilOp;
  m.stencilZFail = THREE.KeepStencilOp;
  m.stencilZPass = op;
  return m;
}

const reflectedMats = new Map<string, THREE.Material>();

export function reflectedMaterial(src: THREE.Material): THREE.Material {
  let m = reflectedMats.get(src.uuid);
  if (!m) {
    m = stencilled(src.clone(), THREE.EqualStencilFunc);
    m.shadowSide = null;
    reflectedMats.set(src.uuid, m);
  }
  if (m.opacity !== src.opacity) m.opacity = src.opacity;
  if (m.transparent !== src.transparent) {
    m.transparent = src.transparent;
    m.needsUpdate = true;
  }
  m.visible = src.visible;
  return m;
}

function inside(room: Box, x: number, z: number, pad = 0): boolean {
  return x >= room[0] - pad && x <= room[2] + pad && z >= room[1] - pad && z <= room[3] + pad;
}

function shellGeometry(plan: MirrorPlan): { floor: THREE.BufferGeometry[]; alt: THREE.BufferGeometry[]; wall: THREE.BufferGeometry[]; trim: THREE.BufferGeometry[] } {
  const [x0, z0, x1, z1] = plan.room;
  const P = MIRROR_RULES.plank;
  const floor: THREE.BufferGeometry[] = [];
  const alt: THREE.BufferGeometry[] = [];
  let row = 0;
  for (let z = z0; z < z1 - 1e-6; z += P.w, row++) {
    const off = (row % 3) * (P.l / 3);
    for (let x = x0 - off; x < x1 - 1e-6; x += P.l) {
      const a = Math.max(x0, x);
      const b = Math.min(x1, x + P.l);
      if (b - a < 0.02) continue;
      const g = new THREE.BoxGeometry(b - a - 0.004, P.t, Math.min(P.w, z1 - z) - 0.004);
      g.translate((a + b) / 2, -P.t / 2, z + Math.min(P.w, z1 - z) / 2);
      ((Math.round((a - x0) / P.l) + row) % 2 ? alt : floor).push(g);
    }
  }
  const H = MIRROR_RULES.wall;
  const t = 0.1;
  const wall: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return g;
  };
  wall.push(box(t, H, z1 - z0, x0 - t / 2, H / 2, (z0 + z1) / 2));
  wall.push(box(t, H, z1 - z0, x1 + t / 2, H / 2, (z0 + z1) / 2));
  const D = MIRROR_RULES.door;
  wall.push(box(D.a, H, t, x0 + D.a / 2, H / 2, z1 + t / 2));
  wall.push(box(x1 - x0 - D.b, H, t, x0 + D.b + (x1 - x0 - D.b) / 2, H / 2, z1 + t / 2));
  wall.push(box(D.b - D.a, H - D.h, t, x0 + (D.a + D.b) / 2, D.h + (H - D.h) / 2, z1 + t / 2));
  const trim: THREE.BufferGeometry[] = [box(x1 - x0, 0.1, 0.02, (x0 + x1) / 2, 0.05, z1 - 0.01), box(0.02, 0.1, z1 - z0, x0 + 0.01, 0.05, (z0 + z1) / 2), box(0.02, 0.1, z1 - z0, x1 - 0.01, 0.05, (z0 + z1) / 2)];
  trim.push(box(D.b - D.a, D.h, 0.02, x0 + (D.a + D.b) / 2, D.h / 2, z1 + t + 0.01));
  return { floor, alt, wall, trim };
}

export type Mirror = {
  group: THREE.Group;
  plan: MirrorPlan;
  reflect: THREE.Matrix4;
  addPieces(list: Piece[], proto: (key: string) => THREE.Object3D): void;
  update(roots: Iterable<THREE.Object3D>, camera: THREE.Camera): void;
  reflected(): number;
};

type Proxy = { src: THREE.Mesh; proxy: THREE.Mesh; skinned: boolean };

export function buildMirror(): Mirror | null {
  const plan = mirrorPlan();
  if (!plan) return null;
  const group = new THREE.Group();
  group.name = "mirror";
  const R = reflectAcross(plan.plane);
  const [gx0, , gx1] = plan.glass;
  const gw = gx1 - gx0;
  const gh = plan.top - plan.bottom;
  const z = plan.plane + MIRROR_RULES.lift;
  const quad = new THREE.PlaneGeometry(gw, gh);
  quad.translate((gx0 + gx1) / 2, plan.bottom + gh / 2, z);
  const glassMat = stencilled(new THREE.MeshStandardMaterial({ color: STUDIO_TONES.glassDeep, roughness: 0.15, metalness: 0.5 }), THREE.AlwaysStencilFunc, THREE.ReplaceStencilOp);
  const glass = new THREE.Mesh(quad, glassMat);
  glass.name = "mirror.mask";
  glass.renderOrder = MIRROR_RULES.order.glass;
  const resetMat = stencilled(
    new THREE.ShaderMaterial({
      vertexShader: "void main() { vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = vec4(p.xy, p.w, p.w); }",
      fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
      depthFunc: THREE.AlwaysDepth,
      depthWrite: true,
    }),
    THREE.EqualStencilFunc,
  );
  resetMat.colorWrite = false;
  const reset = new THREE.Mesh(quad, resetMat);
  reset.name = "mirror.reset";
  reset.renderOrder = MIRROR_RULES.order.reset;
  const sheenMat = stencilled(new THREE.MeshBasicMaterial({ color: STUDIO_TONES.glass, transparent: true, opacity: MIRROR_RULES.sheen, depthWrite: false }), THREE.EqualStencilFunc);
  const sheen = new THREE.Mesh(quad, sheenMat);
  sheen.name = "mirror.sheen";
  sheen.renderOrder = MIRROR_RULES.order.sheen;
  const streakMat = stencilled(new THREE.MeshBasicMaterial({ color: STUDIO_TONES.glassStreak, transparent: true, opacity: 0.07, depthWrite: false }), THREE.EqualStencilFunc);
  for (const [at, w, tilt] of MIRROR_RULES.streaks) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w * gw * 0.2 + 0.08, gh * 1.15), streakMat);
    s.position.set(gx0 + at * gw, plan.bottom + gh / 2, z + 0.0005);
    s.rotation.z = tilt;
    s.renderOrder = MIRROR_RULES.order.sheen;
    s.name = "mirror.streak";
    group.add(s);
  }
  for (const o of [glass, reset, sheen]) {
    o.frustumCulled = false;
    group.add(o);
  }
  const statics = new THREE.Group();
  statics.name = "mirror.room";
  statics.matrixAutoUpdate = false;
  statics.matrix.copy(R);
  group.add(statics);
  const shell = shellGeometry(plan);
  const plank = (alt: boolean) => new THREE.MeshStandardMaterial({ color: alt ? STUDIO_TONES.mapleDeep : FLOORS[DANCE.room] ?? STUDIO_TONES.maple, roughness: 0.6 });
  const addMerged = (list: THREE.BufferGeometry[], m: THREE.Material, name: string) => {
    if (!list.length) return;
    const merged = mergeGeometries(list.map((g) => g.toNonIndexed()), false);
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, stencilled(m, THREE.EqualStencilFunc));
    mesh.name = name;
    mesh.renderOrder = MIRROR_RULES.order.reflected;
    mesh.frustumCulled = false;
    statics.add(mesh);
  };
  addMerged(shell.floor, plank(false), "mirror.room.floor");
  addMerged(shell.alt, plank(true), "mirror.room.floor");
  addMerged(shell.wall, new THREE.MeshStandardMaterial({ color: STRUCTURE.wall, roughness: 0.82 }), "mirror.room.wall");
  addMerged(shell.trim, new THREE.MeshStandardMaterial({ color: STRUCTURE.base, roughness: 0.7 }), "mirror.room.trim");
  const proxies = new Map<THREE.Mesh, Proxy>();
  const seen = new Set<THREE.Mesh>();
  const tmp = new THREE.Vector3();
  const box = new THREE.Box3(new THREE.Vector3(plan.room[0], 0, plan.room[1]), new THREE.Vector3(plan.room[2], MIRROR_RULES.wall, plan.room[3]));
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  let pieceCount = 0;
  const visibleChain = (o: THREE.Object3D | null): boolean => {
    for (let q = o; q; q = q.parent) if (!q.visible) return false;
    return true;
  };
  return {
    group,
    plan,
    reflect: R,
    addPieces(list, proto) {
      const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
      for (const p of list) {
        const at = tmp.setFromMatrixPosition(p.matrix);
        if (!inside(plan.room, at.x, at.z)) continue;
        if (p.owner.startsWith(DANCE.mirror)) continue;
        const root = proto(p.key);
        root.updateMatrixWorld(true);
        root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || !mesh.visible || Array.isArray(mesh.material)) return;
          const g = mesh.geometry.clone();
          g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(p.matrix, mesh.matrixWorld));
          for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
          const key = mesh.material as THREE.Material;
          const bucket = byMat.get(key) ?? [];
          bucket.push(g.index ? g.toNonIndexed() : g);
          byMat.set(key, bucket);
        });
        pieceCount++;
      }
      for (const [m, list] of byMat) {
        const merged = mergeGeometries(list, false);
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, reflectedMaterial(m));
        mesh.name = "mirror.room.piece";
        mesh.renderOrder = MIRROR_RULES.order.reflected;
        mesh.frustumCulled = false;
        statics.add(mesh);
      }
    },
    update(roots, camera) {
      view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(view);
      group.visible = frustum.intersectsBox(box);
      if (!group.visible) return;
      seen.clear();
      for (const root of roots) {
        root.updateMatrixWorld(true);
        const at = tmp.setFromMatrixPosition(root.matrixWorld);
        const near = inside(plan.room, at.x, at.z, 0.2) && visibleChain(root);
        root.traverse((o) => {
          const src = o as THREE.Mesh;
          if (!src.isMesh || Array.isArray(src.material)) return;
          seen.add(src);
          let p = proxies.get(src);
          if (!p) {
            const skinned = (src as THREE.SkinnedMesh).isSkinnedMesh === true;
            const proxy = skinned ? new THREE.SkinnedMesh(src.geometry, reflectedMaterial(src.material as THREE.Material)) : new THREE.Mesh(src.geometry, reflectedMaterial(src.material as THREE.Material));
            if (skinned) {
              const s = src as THREE.SkinnedMesh;
              const q = proxy as THREE.SkinnedMesh;
              q.skeleton = s.skeleton;
              q.bindMatrix.copy(s.bindMatrix);
              q.updateMatrixWorld = () => undefined;
            }
            proxy.name = `mirror.actor.${src.name}`;
            proxy.matrixAutoUpdate = false;
            proxy.matrixWorldAutoUpdate = false;
            proxy.frustumCulled = false;
            proxy.castShadow = false;
            proxy.receiveShadow = false;
            proxy.renderOrder = MIRROR_RULES.order.reflected;
            group.add(proxy);
            p = { src, proxy, skinned };
            proxies.set(src, p);
          }
          p.proxy.visible = near && visibleChain(src);
          if (!p.proxy.visible) return;
          p.proxy.material = reflectedMaterial(src.material as THREE.Material);
          p.proxy.matrixWorld.multiplyMatrices(R, src.matrixWorld);
          if (p.skinned) {
            const s = src as THREE.SkinnedMesh;
            const q = p.proxy as THREE.SkinnedMesh;
            q.bindMatrix.copy(s.bindMatrix);
            q.bindMatrixInverse.copy(s.bindMatrixInverse);
          }
        });
      }
      for (const [src, p] of proxies)
        if (!seen.has(src)) {
          group.remove(p.proxy);
          proxies.delete(src);
        }
    },
    reflected() {
      let n = 0;
      for (const p of proxies.values()) if (p.proxy.visible) n++;
      return n + pieceCount;
    },
  };
}
