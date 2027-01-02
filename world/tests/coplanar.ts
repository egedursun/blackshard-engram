import * as THREE from "three";

export const COPLANAR = { gap: 3e-4, area: 4e-6, normal: 1e-3, down: -0.995, range: 0.008, shaded: 0.5 };

export type Face = { mesh: string; part: number; material: THREE.Material; look: string; n: THREE.Vector3; d: number; pts: THREE.Vector3[]; both: boolean };

export type Clash = { a: string; b: string; area: number; gap: number; at: THREE.Vector3; n: THREE.Vector3 };

function shown(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

function drawn(m: THREE.Material): boolean {
  return m.visible && m.colorWrite !== false && m.depthTest !== false && !(m.transparent && m.opacity <= 0);
}

// colours: tell apart faces of one merged mesh by their vertex or instance colour, as the station's merged floors and
// kerbs carry many surfaces in one mesh that z-fight with each other just like separate meshes would.
export function facesOf(roots: THREE.Object3D[], opts: { colours?: boolean } = {}): Face[] {
  const out: Face[] = [];
  let part = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !shown(mesh)) return;
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
      if (!pos) return;
      const index = mesh.geometry.index;
      const count = index ? index.count : pos.count;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const groups = Array.isArray(mesh.material) && mesh.geometry.groups.length ? mesh.geometry.groups : [{ start: 0, count, materialIndex: 0 }];
      const inst = mesh as THREE.InstancedMesh;
      const matrices: THREE.Matrix4[] = [];
      if (inst.isInstancedMesh) {
        const mi = new THREE.Matrix4();
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, mi);
          matrices.push(mesh.matrixWorld.clone().multiply(mi));
        }
      } else matrices.push(mesh.matrixWorld);
      const name = mesh.name || `${mesh.parent?.name || "mesh"}/${mesh.geometry.name || mesh.geometry.type}`;
      // A merged, vertex-coloured mesh is told apart by colour (and glow) when colours are on: two of them drawing the
      // same colour with the same material on one plane look the same whichever wins the depth test.
      const paint = mesh.geometry.attributes.color && !opts.colours ? `${mesh.uuid}` : "";
      const tone = JSON.stringify([mesh.userData.tints ?? null, mesh.userData.season ?? null, paint]);
      const colour = opts.colours ? (mesh.geometry.attributes.color as THREE.BufferAttribute | undefined) : undefined;
      const glow = opts.colours ? (mesh.geometry.attributes.glow as THREE.BufferAttribute | undefined) : undefined;
      const tinted = opts.colours && inst.isInstancedMesh && inst.instanceColor ? inst.instanceColor : null;
      for (const [mi, m] of matrices.entries()) {
        part++;
        const own = tinted ? `#${[tinted.getX(mi), tinted.getY(mi), tinted.getZ(mi)].map((v) => v.toFixed(3)).join(",")}` : "";
        const flip = m.determinant() < 0;
        for (const gr of groups) {
          const material = mats[gr.materialIndex ?? 0];
          if (!material || !drawn(material)) continue;
          const end = Math.min(count, gr.start + gr.count);
          for (let t = gr.start; t + 2 < end; t += 3) {
            const at = (k: number) => (index ? index.getX(t + k) : t + k);
            a.fromBufferAttribute(pos, at(0)).applyMatrix4(m);
            b.fromBufferAttribute(pos, at(1)).applyMatrix4(m);
            c.fromBufferAttribute(pos, at(2)).applyMatrix4(m);
            const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
            const len = n.length();
            if (len < 1e-10) continue;
            n.divideScalar(len);
            if (flip) n.negate();
            if (material.side === THREE.BackSide) n.negate();
            const both = material.side === THREE.DoubleSide;
            if (!both && n.y < COPLANAR.down) continue;
            const vc = colour ? `#${[colour.getX(at(0)), colour.getY(at(0)), colour.getZ(at(0)), glow ? glow.getX(at(0)) : 0].map((v) => v.toFixed(3)).join(",")}` : "";
            out.push({ mesh: name, part, material, look: `${material.uuid}|${tone}${own}${vc}`, n, d: n.dot(a), pts: [a.clone(), b.clone(), c.clone()], both });
          }
        }
      }
    });
  }
  return out;
}

export function flat(f: Face, axis: number): [number, number][] {
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const p = f.pts.map((q) => [q.getComponent(u), q.getComponent(v)] as [number, number]);
  const s = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
  return s < 0 ? [p[0], p[2], p[1]] : p;
}

export function clip(subject: [number, number][], by: [number, number][]): [number, number][] {
  let out = subject;
  for (let i = 0; i < by.length && out.length; i++) {
    const [ax, ay] = by[i];
    const [bx, by2] = by[(i + 1) % by.length];
    const side = (p: [number, number]) => (bx - ax) * (p[1] - ay) - (by2 - ay) * (p[0] - ax);
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const p = input[k];
      const q = input[(k + 1) % input.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  return out;
}

export function area(poly: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
}

export function overlapArea(f: Face, g: Face): number {
  const n = f.n;
  const ax = Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 0 : Math.abs(n.y) >= Math.abs(n.z) ? 1 : 2;
  const scale = 1 / Math.abs(n.getComponent(ax));
  return area(clip(flat(f, ax), flat(g, ax))) * scale;
}

function facing(f: Face, g: Face): number {
  const dot = f.n.dot(g.n);
  if (dot > 1 - COPLANAR.normal) return 1;
  if ((f.both || g.both) && dot < -1 + COPLANAR.normal) return -1;
  return 0;
}

const CELL = 0.02;

function cell(n: THREE.Vector3): [number, number, number] {
  return [Math.round(n.x / CELL), Math.round(n.y / CELL), Math.round(n.z / CELL)];
}

function near([x, y, z]: [number, number, number]): string[] {
  const out: string[] = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) out.push(`${x + i},${y + j},${z + k}`);
  return out;
}

export function clashes(faces: Face[], gap = COPLANAR.gap): Clash[] {
  const buckets = new Map<string, Face[]>();
  for (const f of faces) {
    const k = cell(f.n).join(",");
    const list = buckets.get(k) ?? [];
    list.push(f);
    buckets.set(k, list);
  }
  const found = new Map<string, Clash>();
  const done = new Set<string>();
  const box = (f: Face) => new THREE.Box3().setFromPoints(f.pts).expandByScalar(gap);
  for (const [k, own] of buckets) {
    const s = own[0].n;
    const other = [...near(cell(s)), ...near(cell(s.clone().negate()))];
    for (const o of new Set(other)) {
      const theirs = buckets.get(o);
      if (!theirs) continue;
      const pair = [k, o].sort().join("|");
      if (done.has(pair)) continue;
      done.add(pair);
      const self = o === k;
      const list = self ? own.map((f) => ({ f, side: 0 })) : [...own.map((f) => ({ f, side: 0 })), ...theirs.map((f) => ({ f, side: 1 }))];
      const along = (f: Face) => f.d * (f.n.dot(s) < 0 ? -1 : 1);
      list.sort((p, q) => along(p.f) - along(q.f));
      const ds = list.map((e) => along(e.f));
      const boxes = list.map((e) => box(e.f));
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length && ds[j] - ds[i] < gap; j++) {
          if (!self && list[i].side === list[j].side) continue;
          const f = list[i].f;
          const g = list[j].f;
          if (!facing(f, g)) continue;
          if (f.look === g.look) continue;
          if (!boxes[i].intersectsBox(boxes[j])) continue;
          const ar = overlapArea(f, g);
          if (ar < COPLANAR.area) continue;
          const names = [f.mesh, g.mesh].sort();
          const id = `${names[0]}|${names[1]}`;
          const prev = found.get(id);
          if (prev) {
            prev.area += ar;
            continue;
          }
          found.set(id, { a: names[0], b: names[1], area: ar, gap: Math.abs(ds[j] - ds[i]), at: f.pts[0].clone(), n: f.n.clone() });
        }
    }
  }
  return [...found.values()];
}
