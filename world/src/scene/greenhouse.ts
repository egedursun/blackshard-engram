import * as THREE from "three";
import { DOOR_SIDE, house, type Box, type HouseRoom, type Side } from "../house";
import { STANDOFF, TONES } from "./theme";
import { GREENHOUSE_ROOM } from "./building";
import * as Facet from "../items/facet";
import { mergeSafe } from "./geometry";

export { GREENHOUSE_ROOM };

const T = TONES.greenhouse;


export const SHELL = {
  wallT: 0.16,
  knee: 0.35,
  eave: 2.6,
  ridge: 4.1,
  bay: 1.2,
  roofBay: 2.0,
  transom: 1.7,
  doorHead: 2.25,
  post: 0.045,
  bar: 0.022,
  sill: 0.07,
  glass: 0.08,
  roofGlass: 0.06,
  rafter: 0.04,
  purlins: 0,
  vents: [0.3, 0.7] as [number, number],
  ventLift: 0.32,
  ventLen: 1.2,
  finial: { every: 2.0, r: 0.035, h: 0.16 },
  // A pane's edges stand this far inside the bar or ridge that holds them, so no face of the glass lies on the frame's.
  bury: 0.01,
  // How far under the knee the sill rests: on the low wall's body, under its cap.
  rest: 0.002,
  facet: { side: 4, turn: Math.PI / 4, corner: Math.SQRT2, leaf: [4, 2] as [number, number] },
  path: { w: 1.6, brick: [0.2, 0.1] as [number, number], joint: 0.008, edge: 0.06, lip: 0.012, y: 0.004 },
  gravel: { y: 0.002, inset: 0.02, stones: 260, r: [0.012, 0.03] as [number, number] },
  vines: { every: 1.2, leaves: 70, leaf: 0.055, spread: 0.32, top: [1.9, 2.5] as [number, number] },
  baskets: { at: [[0.3, 0.5], [0.7, 0.5], [0.5, 0.28], [0.5, 0.72]] as [number, number][], drop: 0.28, r: 0.17, chain: 0.004 },
};

type Opening = { side: Side; a: number; b: number };

function piece(w: number, h: number, d: number, x: number, y: number, z: number, rot?: THREE.Euler): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
  g.translate(x, y, z);
  return g;
}

function between(a: THREE.Vector3, b: THREE.Vector3, w: number, t: number): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const g = new THREE.BoxGeometry(w, len, t);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return g;
}

function tinted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute("uv");
  out.computeVertexNormals();
  const n = out.getAttribute("position").count;
  out.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return out;
}

export function greenhouseOpenings(room = GREENHOUSE_ROOM): Opening[] {
  return house.doors.filter((d) => d.room === room).map((d) => ({ side: DOOR_SIDE[d.side], a: d.a, b: d.b }));
}

function spans(lo: number, hi: number, cuts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let at = lo;
  for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (a > at + 0.02) out.push([at, Math.min(a, hi)]);
    at = Math.max(at, b);
  }
  if (hi > at + 0.02) out.push([at, hi]);
  return out;
}

function roofY(r: HouseRoom, z: number): number {
  const mid = r.y + r.h / 2;
  const k = 1 - Math.min(1, Math.abs(z - mid) / (r.h / 2 + SHELL.wallT / 2));
  return SHELL.eave + (SHELL.ridge - SHELL.eave) * k;
}

function walls(r: HouseRoom, openings: Opening[], frame: THREE.BufferGeometry[], glass: THREE.BufferGeometry[]): void {
  const S = SHELL;
  const half = S.wallT / 2;
  const x0 = r.x - half;
  const x1 = r.x + r.w + half;
  const z0 = r.y - half;
  const z1 = r.y + r.h + half;
  const sides: { side: Side; lo: number; hi: number; line: number; hz: boolean }[] = [
    { side: "top", lo: x0, hi: x1, line: z0, hz: true },
    { side: "bottom", lo: x0, hi: x1, line: z1, hz: true },
    { side: "left", lo: z0, hi: z1, line: x0, hz: false },
    { side: "right", lo: z0, hi: z1, line: x1, hz: false },
  ];
  for (const sd of sides) {
    const cuts = openings.filter((o) => o.side === sd.side).map((o): [number, number] => [o.a, o.b]);
    const at = (u: number, y: number): [number, number, number] => (sd.hz ? [u, y, sd.line] : [sd.line, y, u]);
    const bar = (u0: number, u1: number, y0: number, y1: number, t: number) => {
      const [cx, cy, cz] = at((u0 + u1) / 2, (y0 + y1) / 2);
      frame.push(sd.hz ? piece(u1 - u0, y1 - y0, t, cx, cy, cz) : piece(t, y1 - y0, u1 - u0, cx, cy, cz));
    };
    for (const [a, b] of spans(sd.lo, sd.hi, cuts)) {
      // The pane stands in the sill under it, the eave bar over it and the posts at its ends.
      const [g0, g1] = [S.knee + S.bury, S.eave - S.bury];
      const [cx, cy, cz] = at((a + b) / 2, (g0 + g1) / 2);
      const len = b - a - 2 * S.bury;
      glass.push(sd.hz ? piece(len, g1 - g0, 0.012, cx, cy, cz) : piece(0.012, g1 - g0, len, cx, cy, cz));
      // The sill rests on the low wall's body (2 mm under its cap, like the raised walls), so its underside lies on no
      // cap's or window frame's underside.
      bar(a, b, S.knee - S.rest, S.knee + S.sill, S.wallT + 0.02);
      bar(a, b, S.transom - S.bar / 2, S.transom + S.bar / 2, S.bar * 1.6);
      bar(a, b, S.eave - S.bar * 2, S.eave, S.wallT * 0.7);
      const n = Math.max(1, Math.round((b - a) / S.bay));
      for (let k = 0; k <= n; k++) {
        const u = a + ((b - a) * k) / n;
        const p = k === 0 || k === n ? S.post : S.bar;
        bar(u - p / 2, u + p / 2, S.knee, S.eave, p * 1.4);
      }
    }
    for (const [a, b] of cuts) {
      // The jambs run to the floor past the end of the low wall under the glazing: each stands STANDOFF out of that
      // wall's end into the opening, so its face and the wall's never share a plane.
      bar(a - S.post, a + STANDOFF, 0, S.eave, S.post * 1.6);
      bar(b - STANDOFF, b + S.post, 0, S.eave, S.post * 1.6);
      bar(a - S.post, b + S.post, S.doorHead, S.doorHead + S.post, S.post * 1.6);
      const [g0, g1] = [S.doorHead + S.post - S.bury, S.eave - S.bury];
      const [gx, gy, gz] = at((a + b) / 2, (g0 + g1) / 2);
      glass.push(sd.hz ? piece(b - a, g1 - g0, 0.012, gx, gy, gz) : piece(0.012, g1 - g0, b - a, gx, gy, gz));
    }
  }
}

function roof(r: HouseRoom, frame: THREE.BufferGeometry[], glass: THREE.BufferGeometry[]): void {
  const S = SHELL;
  const half = S.wallT / 2;
  const x0 = r.x - half;
  const x1 = r.x + r.w + half;
  const z0 = r.y - half;
  const z1 = r.y + r.h + half;
  const mid = r.y + r.h / 2;
  const eaveN = new THREE.Vector3(0, S.eave, z0);
  const ridge = new THREE.Vector3(0, S.ridge, mid);
  const eaveS = new THREE.Vector3(0, S.eave, z1);
  for (const [a, b] of [[eaveN, ridge], [ridge, eaveS]] as const) {
    // Each slope stops S.bury short of the eave and the ridge, its ends inside the eave bar and the ridge piece.
    const len = a.distanceTo(b) - 2 * S.bury;
    const tilt = Math.atan2(b.y - a.y, b.z - a.z);
    // Across, the slope stops S.bury inside the gable rafters, so its ends lie on no eave bar's end.
    const g = new THREE.BoxGeometry(x1 - x0 - 2 * S.bury, 0.01, len);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(-tilt));
    g.translate((x0 + x1) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    glass.push(g);
  }
  const n = Math.max(2, Math.round((x1 - x0) / S.roofBay));
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n;
    frame.push(between(new THREE.Vector3(x, S.eave, z0), new THREE.Vector3(x, S.ridge, mid), S.rafter, S.rafter * 1.6));
    frame.push(between(new THREE.Vector3(x, S.ridge, mid), new THREE.Vector3(x, S.eave, z1), S.rafter, S.rafter * 1.6));
  }
  frame.push(piece(x1 - x0 + 0.08, 0.07, 0.08, (x0 + x1) / 2, S.ridge + 0.02, mid));
  for (let p = 1; p <= S.purlins; p++)
    for (const z of [z0 + ((mid - z0) * p) / (S.purlins + 1), mid + ((z1 - mid) * p) / (S.purlins + 1)]) frame.push(piece(x1 - x0, S.rafter, S.rafter, (x0 + x1) / 2, roofY(r, z) - 0.03, z));
  for (const zz of [z0, z1]) frame.push(between(new THREE.Vector3(x0, S.eave, zz), new THREE.Vector3(x0, S.ridge, mid), S.post, S.post));
  for (const zz of [z0, z1]) frame.push(between(new THREE.Vector3(x1, S.eave, zz), new THREE.Vector3(x1, S.ridge, mid), S.post, S.post));
  for (const gx of [x0, x1]) {
    const shape = new THREE.Shape([new THREE.Vector2(z0, S.eave), new THREE.Vector2(mid, S.ridge), new THREE.Vector2(z1, S.eave)]);
    const g = new THREE.ShapeGeometry(shape);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    g.translate(gx, 0, 0);
    glass.push(g);
  }
  for (let x = x0 + S.finial.every / 2; x < x1; x += S.finial.every) {
    const f = Facet.cone(S.finial.r * S.facet.corner, S.finial.h, S.facet.side);
    f.rotateY(S.facet.turn);
    f.translate(x, S.ridge + 0.06 + S.finial.h / 2, mid);
    frame.push(f);
    const s = new THREE.BoxGeometry(S.finial.r * 1.4, S.finial.r * 1.4, S.finial.r * 1.4);
    s.translate(x, S.ridge + 0.06 + S.finial.h, mid);
    frame.push(s);
  }
  for (const v of S.vents) {
    const x = x0 + (x1 - x0) * v;
    const w = S.bay * 1.6;
    const len = S.ventLen;
    const tilt = Math.atan2(ridge.y - eaveN.y, ridge.z - eaveN.z) - S.ventLift;
    const hinge = new THREE.Vector3(x, S.ridge - 0.02, mid - 0.05);
    // The vent's pane stops S.bury inside its edge bar's ends.
    const pane = new THREE.BoxGeometry(w - 2 * S.bury, 0.012, len);
    pane.translate(0, 0, -len / 2);
    pane.applyMatrix4(new THREE.Matrix4().makeRotationX(-tilt));
    pane.translate(hinge.x, hinge.y, hinge.z);
    glass.push(pane);
    const edge = new THREE.BoxGeometry(w, 0.03, 0.03);
    edge.translate(0, 0, -len);
    edge.applyMatrix4(new THREE.Matrix4().makeRotationX(-tilt));
    edge.translate(hinge.x, hinge.y, hinge.z);
    frame.push(edge);
  }
}

function floor(r: HouseRoom): THREE.BufferGeometry {
  const S = SHELL;
  const out: THREE.BufferGeometry[] = [];
  const cx = r.x + r.w / 2;
  const cz = r.y + r.h / 2;
  const hw = S.path.w / 2;
  out.push(tinted(piece(r.w - 2 * S.gravel.inset, 0.002, r.h - 2 * S.gravel.inset, cx, S.gravel.y, cz), T.gravel));
  const arms: Box[] = [
    [r.x, cz - hw, r.x + r.w, cz + hw],
    [cx - hw, r.y, cx + hw, r.y + r.h],
  ];
  let k = 0;
  arms.forEach(([a0, b0, a1, b1], n) => {
    const along = n === 0;
    out.push(tinted(piece(a1 - a0, 0.003, b1 - b0, (a0 + a1) / 2, S.path.y - 0.001, (b0 + b1) / 2), T.brickDeep));
    const [bl, bw] = S.path.brick;
    const len = along ? a1 - a0 : b1 - b0;
    const wid = along ? b1 - b0 : a1 - a0;
    const rows = Math.floor(wid / bw);
    const pad = (wid - rows * bw) / 2;
    for (let i = 0; i < Math.floor(len / bl); i++)
      for (let j = 0; j < rows; j++) {
        const u = i * bl + (j % 2 ? bl / 2 : 0) + bl / 2;
        if (u + bl / 2 > len) continue;
        const v = pad + j * bw + bw / 2;
        const x = along ? a0 + u : a0 + v;
        const z = along ? b0 + v : b0 + u;
        if (!along && Math.abs(z - cz) < hw + bl / 2) continue;
        const g = along ? piece(bl - S.path.joint, 0.004, bw - S.path.joint, x, S.path.y + 0.001, z) : piece(bw - S.path.joint, 0.004, bl - S.path.joint, x, S.path.y + 0.001, z);
        out.push(tinted(g, (k++ * 7) % 5 === 0 ? T.brickDeep : T.brick));
      }
    const e = S.path.edge;
    const segs: [number, number][] = along ? [[r.x, cx - hw - e], [cx + hw + e, r.x + r.w]] : [[r.y, cz - hw - e], [cz + hw + e, r.y + r.h]];
    for (const s of [-1, 1])
      for (const [p0, p1] of segs) {
        const g = along ? piece(p1 - p0, S.path.lip, e, (p0 + p1) / 2, S.path.lip / 2, cz + s * (hw + e / 2)) : piece(e, S.path.lip, p1 - p0, cx + s * (hw + e / 2), S.path.lip / 2, (p0 + p1) / 2);
        out.push(tinted(g, T.cedarDeep));
      }
  });
  for (let i = 0; i < S.gravel.stones; i++) {
    const hx = Math.sin(i * 12.9898) * 43758.5453;
    const hz = Math.sin(i * 78.233) * 12345.678;
    const x = r.x + 0.1 + (hx - Math.floor(hx)) * (r.w - 0.2);
    const z = r.y + 0.1 + (hz - Math.floor(hz)) * (r.h - 0.2);
    if (Math.abs(x - cx) < hw + 0.08 || Math.abs(z - cz) < hw + 0.08) continue;
    const s = S.gravel.r[0] + (S.gravel.r[1] - S.gravel.r[0]) * ((hx * 3) % 1 < 0 ? 0 : (hx * 3) % 1);
    const g = Facet.gem(s);
    g.scale(1, 0.4, 1);
    g.translate(x, S.gravel.y + s * 0.2, z);
    out.push(tinted(g, i % 3 ? T.gravel : T.steel));
  }
  return mergeSafe(out.map((g) => (g.index ? g.toNonIndexed() : g)));
}

function baskets(r: HouseRoom, frame: THREE.BufferGeometry[]): { pots: THREE.BufferGeometry; leaves: THREE.BufferGeometry } {
  const S = SHELL.baskets;
  const pots: THREE.BufferGeometry[] = [];
  const leaves: THREE.BufferGeometry[] = [];
  S.at.forEach(([u, v], n) => {
    const x = r.x + r.w * u;
    const z = r.y + r.h * v;
    const top = roofY(r, z) - 0.05;
    const y = SHELL.eave - S.drop;
    const F = SHELL.facet;
    for (let c = 0; c < 4; c++) {
      const a = (c / 4) * Math.PI * 2 + F.turn;
      frame.push(between(new THREE.Vector3(x, top, z), new THREE.Vector3(x + Math.cos(a) * S.r * F.corner * 0.95, y + 0.12, z + Math.sin(a) * S.r * F.corner * 0.95), S.chain, S.chain));
    }
    const bowl = Facet.cylinder(S.r * F.corner, S.r * 0.55 * F.corner, S.r * 0.8, F.side, 1);
    bowl.rotateY(F.turn);
    bowl.translate(x, y + 0.12 - S.r * 0.4, z);
    pots.push(bowl);
    const bar = 0.024;
    for (const sd of [-1, 1]) {
      pots.push(new THREE.BoxGeometry(2 * S.r + bar, bar, bar).translate(x, y + 0.12, z + sd * S.r));
      pots.push(new THREE.BoxGeometry(bar, bar, 2 * S.r - bar).translate(x + sd * S.r, y + 0.12, z));
    }
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2 + n;
      const hang = 0.12 + 0.28 * Math.abs(Math.sin(k * 1.7 + n));
      for (let s = 0; s < 4; s++) {
        const f = s / 3;
        const leaf = Facet.stone(0.035, SHELL.facet.leaf[0], SHELL.facet.leaf[1]);
        leaf.scale(1, 0.35, 0.7);
        leaf.translate(x + Math.cos(a) * (S.r * (0.85 + 0.15 * f)), y + 0.13 - hang * f, z + Math.sin(a) * (S.r * (0.85 + 0.15 * f)));
        leaves.push(tinted(leaf, (k + s) % 3 ? T.leaf : T.leafDeep));
      }
    }
    // The blobs overlap: each stands a little higher than the last, so no two of their tops lie on one plane.
    for (let k = 0; k < 6; k++) {
      const blob = new THREE.BoxGeometry(0.1, 0.088, 0.1);
      blob.rotateY(Math.round(k * 1.7) * 0.13);
      blob.translate(x + Math.cos(k) * 0.07, y + 0.15 + k * STANDOFF, z + Math.sin(k) * 0.07);
      leaves.push(tinted(blob, k % 2 ? T.leafLight : T.leaf));
    }
  });
  return { pots: mergeSafe(pots.map((g) => (g.index ? g.toNonIndexed() : g))), leaves: mergeSafe(leaves.map((g) => (g.index ? g.toNonIndexed() : g))) };
}

function climbers(r: HouseRoom, openings: Opening[]): THREE.BufferGeometry {
  const S = SHELL;
  const C = S.vines;
  const out: THREE.BufferGeometry[] = [];
  const half = S.wallT / 2 + 0.06;
  const runs: { side: Side; lo: number; hi: number }[] = [
    { side: "top", lo: r.x, hi: r.x + r.w },
    { side: "left", lo: r.y, hi: r.y + r.h },
  ];
  let k = 0;
  for (const run of runs) {
    const cuts = openings.filter((o) => o.side === run.side).map((o): [number, number] => [o.a - 0.3, o.b + 0.3]);
    for (const [a, b] of spans(run.lo, run.hi, cuts)) {
      for (let u = a + C.every / 2; u < b - 0.2; u += C.every) {
        const top = C.top[0] + (C.top[1] - C.top[0]) * Math.abs(Math.sin(u * 3.1));
        for (let s = 0; s < C.leaves; s++) {
          const h1 = Math.sin((u * 17.3 + s * 3.7) * 12.9898) * 43758.5453;
          const h2 = Math.sin((u * 7.1 + s * 5.3) * 78.233) * 12345.678;
          const a = h1 - Math.floor(h1);
          const b = h2 - Math.floor(h2);
          const f = Math.pow(s / C.leaves, 0.85);
          const y = 0.4 + (top - 0.4) * f;
          const reach = C.spread * (1 - 0.6 * f) * (0.4 + 0.6 * a);
          const sway = (b - 0.5) * 2 * reach + Math.sin(f * 5 + u) * 0.05;
          const x = run.side === "top" ? u + sway : r.x + half + a * 0.05;
          const z = run.side === "top" ? r.y + half + a * 0.05 : u + sway;
          const size = C.leaf * (0.7 + 0.6 * b);
          const leaf = Facet.stone(size, SHELL.facet.leaf[0], SHELL.facet.leaf[1]);
          leaf.scale(1, 0.3, 0.72);
          leaf.rotateX((a - 0.5) * 1.2);
          leaf.rotateY(b * 6.28);
          leaf.translate(x, y, z);
          out.push(tinted(leaf, (s + k) % 4 === 0 ? T.leafLight : (s + k) % 3 ? T.leaf : T.leafDeep));
          if (s % 11 === 5) {
            const bloom = new THREE.BoxGeometry(size * 0.6, size * 0.6, size * 0.6);
            bloom.translate(x + 0.02, y + 0.02, z + 0.02);
            out.push(tinted(bloom, T.blossom));
          }
        }
        k++;
      }
    }
  }
  return mergeSafe(out.map((g) => (g.index ? g.toNonIndexed() : g)));
}

export function greenhouseShell(room: HouseRoom, openings: Opening[] = greenhouseOpenings()): THREE.Group {
  const group = new THREE.Group();
  group.name = "greenhouse.shell";
  const frame: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const roofGlass: THREE.BufferGeometry[] = [];
  const rafters: THREE.BufferGeometry[] = [];
  walls(room, openings, frame, glass);
  roof(room, rafters, roofGlass);
  const hang = baskets(room, rafters);
  const vines = climbers(room, openings);
  const frameMat = new THREE.MeshStandardMaterial({ color: T.frame, roughness: 0.35, metalness: 0.25 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.04, metalness: 0, transparent: true, opacity: SHELL.glass, depthWrite: false });
  const roofMat = new THREE.MeshPhysicalMaterial({ color: T.glass, roughness: 0.04, metalness: 0, transparent: true, opacity: SHELL.roofGlass, depthWrite: false, side: THREE.DoubleSide });
  const terracotta = new THREE.MeshStandardMaterial({ color: T.terracotta, roughness: 0.75 });
  const painted = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  const flat = (geos: THREE.BufferGeometry[]) => mergeSafe(geos.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute("uv"); return n; }));
  const add = (name: string, g: THREE.BufferGeometry, m: THREE.Material, shadow: boolean, order = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = !m.transparent;
    mesh.renderOrder = order;
    group.add(mesh);
  };
  add("greenhouse.frame", flat(frame), frameMat, true);
  add("greenhouse.rafters", flat(rafters), frameMat, false);
  add("greenhouse.vines", vines, painted, true);
  add("greenhouse.glass", flat(glass), glassMat, false, 3);
  add("greenhouse.roof", flat(roofGlass), roofMat, false, 3);
  add("greenhouse.floor", floor(room), painted, false);
  add("greenhouse.baskets", hang.pots, terracotta, true);
  add("greenhouse.trailing", hang.leaves, painted, true);
  return group;
}
