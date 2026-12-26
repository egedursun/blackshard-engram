import * as THREE from "three";
import { ASIDE, DESK_HEIGHT, SEAT_HEIGHT, seatExtra } from "../furniture";
import { C, FLUSH, G, M, blades, block, foliage, group, mat, put, shared } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { arcShell, band, clearGlass, crispLathe, disc, glowMat, hash, many, merged, projectionBack, screenMat, type Inst } from "./parts";
import { TONES } from "../../scene/theme";

export const CABIN = { height: 2.12, base: 0.08, opening: 0.8, ringY: 1.84, screenY: 1.52, wall: 0.035, rim: 0.03 };
export const HELIX = { from: 0.3, to: 1.86, radius: 0.16, turns: 2.6, steps: 30, spin: 0.35, tubeR: 0.29, capY: 2.0 };
export const OBSIDIAN = { radius: 0.7, top: 0.05, chairGap: 0.17 };
export const SOFA = { seat: 0.42, back: 0.82, arm: 0.62 };

export const ARC_PROXY = { chord: 0.1, thick: 0.02 };

export function cabinInner(w: number, d: number): number {
  return Math.min(w, d) / 2 - CABIN.wall - ARC_PROXY.thick / 2;
}

function arcProxy(r: number, h: number, start: number, length: number): number[][] {
  const n = Math.max(1, Math.ceil((r * length) / ARC_PROXY.chord));
  const out: number[][] = [];
  for (let k = 0; k < n; k++) {
    const a0 = start + (length * k) / n;
    const a1 = start + (length * (k + 1)) / n;
    const xs: number[] = [];
    const zs: number[] = [];
    for (const a of [a0, a1])
      for (const rr of [r - ARC_PROXY.thick / 2, r + ARC_PROXY.thick / 2]) {
        xs.push(Math.sin(a) * rr);
        zs.push(Math.cos(a) * rr);
      }
    out.push([Math.min(...xs), -h / 2, Math.min(...zs), Math.max(...xs), h / 2, Math.max(...zs)]);
  }
  return out;
}

function scanCabin(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "scan_cabin";
  const K = CABIN;
  const r = Math.min(s.w, s.d) / 2 - 0.005;
  block(g, r * 2, K.base, r * 2, M.shell(), [0, 0, 0], { name: "cabin.base" });
  put(g, G.cyl(r - 0.1, r - 0.1, 0.008, 40), M.shade(), [0, K.base + 0.004, 0], { name: "cabin.pad" });
  put(g, band(r - 0.1, 0.006, 0.014), glowMat(C.glow), [0, K.base + 0.006, 0], { name: "glow.pad" });
  const wallR = Math.min(s.w, s.d) / 2 - K.wall;
  const h = K.height - K.base;
  const y = K.base + h / 2;
  put(g, arcShell(wallR, h, Math.PI / 2, Math.PI), mat(TONES.parts.smokedGlass, { rough: 0.2, opacity: 0.5, side: THREE.DoubleSide }), [0, y, 0], { name: "cabin.shell" }).userData.boxes = arcProxy(wallR, h, Math.PI / 2, Math.PI);
  many(
    g,
    G.bev(0.05, h - FLUSH, 0.03, 0.006),
    M.shell(),
    [0.75, 1.0, 1.25].map((t) => {
      const a = Math.PI * t;
      return { p: [Math.sin(a) * wallR, y - FLUSH / 2, Math.cos(a) * wallR] as [number, number, number], r: [0, a, 0] as [number, number, number] };
    }),
    "cabin.rib",
  );
  put(g, G.cyl(0.018, 0.018, h - 0.3, 10), glowMat(C.glow), [Math.sin(Math.PI) * (wallR - 0.03), y, Math.cos(Math.PI) * (wallR - 0.03)], { name: "glow.strip" });
  const o = K.opening;
  put(g, arcShell(wallR, h, o, Math.PI / 2 - o), clearGlass(), [0, y, 0], { name: "cabin.glass" }).userData.boxes = arcProxy(wallR, h, o, Math.PI / 2 - o);
  put(g, arcShell(wallR, h, (3 * Math.PI) / 2, Math.PI / 2 - o), clearGlass(), [0, y, 0], { name: "cabin.glass" }).userData.boxes = arcProxy(wallR, h, (3 * Math.PI) / 2, Math.PI / 2 - o);
  many(
    g,
    G.bev(0.044, h, 0.044, 0.006),
    M.steel(),
    [o, -o, Math.PI / 2, -Math.PI / 2].map((a) => ({ p: [Math.sin(a) * wallR, y, Math.cos(a) * wallR] as [number, number, number], r: [0, a, 0] as [number, number, number] })),
    "cabin.post",
  );
  const oct = Math.cos(Math.PI / 8);
  const capR = (wallR + 0.025) / oct;
  const turn: [number, number, number] = [0, Math.PI / 8, 0];
  put(g, disc(capR, 0.07, 0.008, 8), M.shell(), [0, K.height + 0.035, 0], { rot: turn, name: "cabin.top" });
  put(g, disc(capR - 0.09, 0.04, 0.008, 8), M.shade(), [0, K.height + 0.09, 0], { rot: turn, name: "cabin.top.lid" });
  for (let k = 0; k < 8; k += 2) {
    const a = (k * Math.PI) / 4;
    put(g, G.box(capR * 0.6, 0.008, 0.004), glowMat(C.glow), [Math.sin(a) * (wallR + 0.027), K.height + 0.035, Math.cos(a) * (wallR + 0.027)], { rot: [0, a, 0], name: "glow.top.edge" });
  }
  put(g, G.circle(wallR - 0.06, 40), glowMat(C.glowSoft), [0, K.height - 0.001, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.top" });
  put(g, band(wallR - 0.05, 0.022, 0.018), glowMat(C.glow), [0, K.ringY, 0], { name: "glow.scan" });
  for (const [ry, c] of [[K.base + 0.2, C.violet], [K.height - 0.06, C.glow]] as const) put(g, band(wallR - 0.012, 0.01, 0.01), glowMat(c), [0, ry, 0], { name: "glow.cabin.ring" });
  put(g, band(wallR, K.rim, K.rim), M.steel(), [0, K.height - K.rim / 2, 0], { name: "cabin.rim" });
  const sx = s.w / 2 - 0.12;
  const sz = s.d / 2 - 0.08;
  block(g, 0.036, K.screenY - K.base - 0.06, 0.036, M.steel(), [sx + 0.05, K.base, sz - 0.03], { name: "cabin.screen.post" });
  block(g, 0.1, 0.014, 0.1, M.dark(), [sx + 0.05, K.base, sz - 0.03], { name: "cabin.screen.foot" });
  block(g, 0.22, 0.16, 0.025, M.dark(), [sx, K.screenY - 0.08, sz], { name: "cabin.screen.bezel" });
  put(g, G.plane(0.19, 0.13), screenMat(), [sx, K.screenY, sz + 0.0135], { name: "screen.scan" });
  put(g, G.ring(0.025, 0.04, 24), glowMat(C.glow), [sx, K.screenY + 0.01, sz + 0.015], { name: "glow.face" });
  block(g, 0.08, 0.008, 0.002, glowMat(C.glow), [sx, K.screenY - 0.05, sz + 0.015], { name: "glow.face" });
  return g;
}

function helixParts(): { a: THREE.BufferGeometry; b: THREE.BufferGeometry; rungs: THREE.BufferGeometry } {
  const H = HELIX;
  const key = `${H.steps}:${H.turns}:${H.radius}`;
  const at = (k: number, phase: number) => {
    const t = k / (H.steps - 1);
    const a = t * H.turns * Math.PI * 2 + phase;
    return new THREE.Vector3(Math.sin(a) * H.radius, H.from + t * (H.to - H.from), Math.cos(a) * H.radius);
  };
  const strand = (phase: number) => () =>
    Array.from({ length: H.steps }, (_, k) => {
      const p = at(k, phase);
      return G.bev(0.054, 0.054, 0.054, 0.008).clone().rotateY(Math.atan2(p.x, p.z)).translate(p.x, p.y, p.z);
    });
  const a = merged(`helix.cube.a:${key}`, strand(0));
  const b = merged(`helix.cube.b:${key}`, strand(Math.PI));
  const rungs = merged(`helix.bar:${key}`, () =>
    Array.from({ length: H.steps }, (_, k) => {
      const p = at(k, 0);
      const ang = Math.atan2(p.x, p.z);
      return G.bev(H.radius * 2 - 0.05, 0.014, 0.014, 0.002).clone().rotateY(ang - Math.PI / 2).translate(0, p.y, 0);
    }),
  );
  return { a, b, rungs };
}

function dnaHelix(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "dna_helix";
  const H = HELIX;
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  block(g, r * 2, 0.12, r * 2, M.shell(), [0, 0, 0], { name: "helix.base" });
  block(g, H.tubeR * 2 + 0.1, 0.05, H.tubeR * 2 + 0.1, M.shade(), [0, 0.12, 0], { name: "helix.collar" });
  put(g, G.torus(r - 0.07, 0.009, 32), glowMat(C.glow), [0, 0.122, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.base" });
  put(g, G.cyl(H.tubeR, H.tubeR, H.capY - 0.17, 32, true), clearGlass(), [0, 0.17 + (H.capY - 0.17) / 2, 0], { name: "helix.glass" }).userData.boxes = arcProxy(H.tubeR, H.capY - 0.17, 0, Math.PI * 2);
  put(g, G.cyl(H.tubeR - 0.012, H.tubeR - 0.012, H.capY - 0.19, 32, true), projectionBack(), [0, 0.18 + (H.capY - 0.19) / 2, 0], { name: "fx.column" });
  for (const ry of [0.2, H.capY - 0.03]) put(g, band(H.tubeR + 0.004, 0.012, 0.01, 32), glowMat(C.glow), [0, ry, 0], { name: "glow.tube" });
  put(g, G.cyl(H.tubeR + 0.03, H.tubeR + 0.03, 0.08, 32), M.shell(), [0, H.capY + 0.04, 0], { name: "helix.cap" });
  put(g, G.circle(H.tubeR - 0.02, 32), glowMat(C.glowSoft), [0, H.capY - 0.001, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.cap" });

  block(g, H.tubeR * 2 + 0.1, 0.085, H.tubeR * 2 + 0.1, M.shell(), [0, H.capY, 0], { name: "helix.crown" });
  block(g, H.tubeR * 2 - 0.08, 0.04, H.tubeR * 2 - 0.08, M.shade(), [0, H.capY + 0.085, 0], { name: "helix.crown.lid" });
  for (const sz of [-1, 1]) block(g, H.tubeR * 2, 0.008, 0.004, glowMat(C.glow), [0, H.capY + 0.038, sz * (H.tubeR + 0.0505)], { name: "glow.crown" });
  const parts = helixParts();
  const strandA = put(g, parts.a, glowMat(C.glow), [0, 0, 0], { name: "helix.strand" });
  const strandB = put(g, parts.b, glowMat(C.violet), [0, 0, 0], { name: "helix.strand" });
  const rungs = put(g, parts.rungs, mat(C.rose, { rough: 0.4, glow: 0.35 }), [0, 0, 0], { name: "helix.rung" });
  for (const m of [strandA, strandB, rungs]) m.userData.spin = H.spin;
  const con = group(g, [0, 0.12, r - 0.045]);
  block(con, 0.2, 0.012, 0.07, M.shade(), [0, 0, 0], { name: "helix.console.foot" });
  block(con, 0.045, 0.6, 0.045, M.steel(), [0, 0.012, 0], { name: "helix.console" });
  block(con, 0.006, 0.42, 0.004, glowMat(C.violet), [0, 0.1, 0.0235], { name: "glow.console" });
  const head = group(con, [0, 0.62, 0.0]);
  head.rotation.x = -0.4;
  block(head, 0.3 - 2 * FLUSH, 0.18 - 2 * FLUSH, 0.024, clearGlass(), [0, -0.03 + FLUSH, 0], { name: "helix.bezel" });
  for (const y of [-0.03, 0.138]) block(head, 0.3, 0.012, 0.026, M.steel(), [0, y, 0], { name: "helix.bezel" });
  put(head, G.plane(0.26, 0.13), screenMat(), [0, 0.06, 0.0135], { name: "screen.dna" });
  const bars: Inst[] = [];
  for (let k = 0; k < 6; k++) bars.push({ p: [-0.09 + k * 0.036, 0.06 + (hash(k + 2) - 0.5) * 0.05, 0.0155], s: [1, 0.4 + hash(k) * 0.6, 1] });
  many(head, G.box(0.02, 0.06, 0.002), glowMat(C.violet), bars, "glow.dna");
  return g;
}

function labBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "lab tezgahi";
  const halfW = s.w / 2;
  const halfD = s.d / 2;
  const top = 0.9;
  block(g, s.w - 0.06, 0.08, s.d - 0.12, M.dark(), [0, 0, -0.04], { name: "lab.plinth" });
  block(g, s.w, top - 0.12, s.d - 0.04, M.shell(), [0, 0.08, -0.02], { r: 0.01, name: "lab.cabinet" });
  block(g, s.w, 0.04, s.d, mat(TONES.lab.bench, { rough: 0.35 }), [0, top - 0.04, 0], { r: 0.012, name: "lab.worktop" });
  block(g, s.w, 0.14, 0.02, M.shell(), [0, top, -halfD + 0.01], { name: "lab.splash" });
  const doors = Math.round(s.w / 0.58);
  const dw = s.w / doors;
  const seams: Inst[] = [];
  const handles: Inst[] = [];
  for (let k = 0; k < doors; k++) {
    const x = -halfW + dw * (k + 0.5);
    if (k > 0) seams.push({ p: [x - dw / 2, 0.47, halfD - 0.019] });
    handles.push({ p: [x + dw / 2 - 0.08, top - 0.16, halfD - 0.012] });
  }
  many(g, G.box(0.006, 0.7, 0.004), M.trim(), seams, "lab.seam");
  many(g, G.bev(0.016, 0.12, 0.016, 0.004), M.chrome(), handles, "lab.handle");
  block(g, s.w - 0.1, 0.006, 0.004, glowMat(C.glow), [0, top - 0.06, halfD - 0.015], { name: "glow.edge" });

  const mx = -halfW + 0.45;
  block(g, 0.18, 0.03, 0.22, M.shell(), [mx, top, 0.02], { name: "scope.foot" });
  block(g, 0.05, 0.3, 0.05, M.shell(), [mx, top + 0.03, -0.06], { name: "scope.arm" });
  block(g, 0.12, 0.015, 0.12, M.dark(), [mx, top + 0.12, 0.03], { name: "scope.stage" });
  const tube = group(g, [mx, top + 0.3, 0.0]);
  tube.rotation.x = 0.45;
  put(tube, G.cyl(0.024, 0.028, 0.2, 16), M.dark(), [0, 0, 0], { name: "scope.tube" });
  put(tube, G.cyl(0.016, 0.016, 0.06, 12), M.ink(), [0, 0.12, 0], { name: "scope.eyepiece" });
  put(g, G.cyl(0.026, 0.02, 0.08, 16), M.steel(), [mx, top + 0.18, 0.04], { name: "scope.lens" });

  const beakers: Inst[] = [];
  const liquids: Record<string, Inst[]> = {};
  const colors = TONES.lab.liquids;
  for (let k = 0; k < 3; k++) {
    const x = -halfW + 0.95 + k * 0.14;
    const h = 0.14 + (k % 2) * 0.05;
    beakers.push({ p: [x, top + h / 2, 0.05 + (k % 2) * 0.08], s: [1, h / 0.2, 1] });
    (liquids[colors[k]] ??= []).push({ p: [x, top + h * 0.3, 0.05 + (k % 2) * 0.08], s: [1, (h * 0.55) / 0.2, 1] });
  }
  many(g, G.cyl(0.045, 0.045, 0.2, 20, true), clearGlass(), beakers, "lab.beaker");
  for (const [c, list] of Object.entries(liquids)) many(g, G.cyl(0.04, 0.04, 0.2, 20), mat(c, { glow: 0.7, opacity: 0.75, rough: 0.2 }), list, "lab.liquid");

  const rx = -halfW + 1.65;
  block(g, 0.34, 0.07, 0.12, M.shell(), [rx, top, 0.02], { name: "rack.base" });
  block(g, 0.34, 0.015, 0.12, M.shade(), [rx, top + 0.11, 0.02], { name: "rack.top" });
  const tubes: Inst[] = [];
  const caps: Record<string, Inst[]> = {};
  const capColors = TONES.lab.caps;
  for (let k = 0; k < 8; k++) {
    const x = rx - 0.14 + k * 0.04;
    tubes.push({ p: [x, top + 0.1, 0.02] });
    (caps[capColors[k % capColors.length]] ??= []).push({ p: [x, top + 0.185, 0.02] });
  }
  many(g, G.cyl(0.013, 0.013, 0.16, 12), mat(TONES.lab.tube, { opacity: 0.55, rough: 0.1 }), tubes, "rack.tube");
  for (const [c, list] of Object.entries(caps)) many(g, G.cyl(0.015, 0.015, 0.02, 12), mat(c, { rough: 0.4 }), list, "rack.cap");

  const sx = halfW - 0.62;
  block(g, 0.18, 0.012, 0.12, M.shade(), [sx, top, -0.12], { name: "monitor.foot" });
  block(g, 0.04, 0.22, 0.03, M.shade(), [sx, top + 0.01, -0.14], { name: "monitor.neck" });
  block(g, 0.5, 0.32, 0.03, M.dark(), [sx, top + 0.18, -0.12], { name: "monitor.bezel" });
  put(g, G.plane(0.46, 0.28), screenMat(), [sx, top + 0.34, -0.104], { name: "screen.lab" });
  const plot: Inst[] = [];
  for (let k = 0; k < 10; k++) plot.push({ p: [sx - 0.18 + k * 0.04, top + 0.3 + (hash(k + 5) - 0.3) * 0.08, -0.102], s: [1, 0.5 + hash(k * 3) * 1.5, 1] });
  many(g, G.box(0.022, 0.06, 0.002), glowMat(C.glow), plot, "glow.plot");
  const cx = halfW - 0.2;
  put(g, G.cyl(0.13, 0.14, 0.16, 28), M.shell(), [cx, top + 0.08, 0.02], { name: "centrifuge.body" });
  put(g, G.cyl(0.115, 0.115, 0.02, 28), mat(TONES.lab.dish, { opacity: 0.6, rough: 0.1 }), [cx, top + 0.17, 0.02], { name: "centrifuge.lid" });
  put(g, G.torus(0.13, 0.006, 28), glowMat(C.glow), [cx, top + 0.12, 0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.centrifuge" });
  return g;
}

const RING = (n: number) => Array.from({ length: n }, (_, k) => (k * Math.PI * 2) / n);

function polar(r: number, a: number): [number, number] {
  return [Math.sin(a) * r, Math.cos(a) * r];
}

function bar(len: number, w: number, h: number, x: number, y: number, z: number, yaw: number): THREE.BufferGeometry {
  return G.box(len, h, w).clone().rotateY(yaw).translate(x, y, z);
}

function octRing(r: number, w: number, h: number, y: number): THREE.BufferGeometry[] {
  const side = 2 * r * Math.sin(Math.PI / 8);
  const mid = r * Math.cos(Math.PI / 8);
  return RING(8).map((a0) => {
    const a = a0 + Math.PI / 8;
    const [x, z] = polar(mid, a);
    return bar(side + w, w, h, x, y, z, a);
  });
}

function facets(inner: number, outer: number, y: number, pick: (k: number) => boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  RING(8).forEach((a0, k) => {
    const a1 = a0 + Math.PI / 4;
    const [i0x, i0z] = polar(inner, a0);
    const [i1x, i1z] = polar(inner, a1);
    const [o0x, o0z] = polar(outer, a0);
    const [o1x, o1z] = polar(outer, a1);
    const tris = [
      [i0x, i0z, o1x, o1z, o0x, o0z],
      [i0x, i0z, i1x, i1z, o1x, o1z],
    ];
    tris.forEach((t, h) => {
      if (!pick(k * 2 + h)) return;
      const cross = (t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0]);
      const order = cross < 0 ? [0, 2, 4] : [0, 4, 2];
      for (const i of order) pos.push(t[i], y, t[i + 1]);
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export const OBSIDIAN_TOP = { thick: 0.05, bevel: 0.025, drop: 0.016, side: 0.03, undercut: 0.03, well: 0.17, wellDepth: 0.012, web: 0.4, inlay: 0.0016, sheen: -Math.PI / 4 };

export function facetTone(i: number): "body" | "violet" | "cyan" {
  const k = Math.floor(i / 2);
  const a = ((k + (i % 2 === 0 ? 0.35 : 0.65)) * Math.PI) / 4;
  const s = Math.cos(a - OBSIDIAN_TOP.sheen);
  if (s > 0.82) return "violet";
  if (s > 0.3) return i % 2 === 0 ? "cyan" : "violet";
  if (s < -0.9) return "cyan";
  return "body";
}

export const OBSIDIAN_BASE: [number, number][] = [
  [0, 0],
  [0.41, 0],
  [0.42, 0.01],
  [0.42, 0.024],
  [0.412, 0.032],
  [0.34, 0.032],
  [0.34, 0.06],
  [0.2, 0.06],
  [0.17, 0.14],
  [0.11, 0.4],
  [0.13, 0.6],
  [0.2, DESK_HEIGHT - OBSIDIAN_TOP.thick],
];

function columnBoxes(pts: [number, number][]): number[][] {
  const out: number[][] = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const [r0, y0] = pts[k];
    const [r1, y1] = pts[k + 1];
    if (y1 - y0 < 1e-6) continue;
    const r = Math.max(r0, r1);
    out.push([-r, y0, -r, r, y1, r]);
  }
  return out;
}

export const obsidianGloss = (color: string) => mat(color, { rough: 0.35, metal: 0 });
export const obsidianMatte = (color: string) => mat(color, { rough: 0.75, metal: 0 });

function baked(geo: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0, sx = 1, sz = 1): THREE.BufferGeometry {
  return geo.clone().scale(sx, 1, sz).rotateY(yaw).translate(x, y, z);
}

export const OBSIDIAN_STONE = { x: 0.22, z: -0.14, yaw: 0.5, sx: 1.25, sz: 0.9, h: 0.029, r: 0.044 };

function obsidianTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "obsidian_table";
  const O = OBSIDIAN_TOP;
  const T = TONES.obsidian;
  const S = OBSIDIAN_STONE;
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  const top = DESK_HEIGHT;
  const flat = r - O.bevel;
  const lay = top + O.inlay / 2;
  const floor = top - O.wellDepth;
  const slotR = OBSIDIAN.radius - 0.09;
  const key = `${r}`;
  put(g, merged(`obsidian.top:${key}`, () => [
    crispLathe(`obsidian.well:${key}`, [
      [O.well, top],
      [O.well, floor],
      [0, floor],
    ], 8),
    facets(O.well, flat, top, (i) => facetTone(i) === "body"),
  ]), obsidianMatte(T.body), [0, 0, 0], { name: "table.top" });
  for (const tone of ["violet", "cyan"] as const)
    put(g, shared(`obsidian.facet.${tone}:${key}`, () => facets(O.well, flat, top, (i) => facetTone(i) === tone)), obsidianMatte(T[tone]), [0, 0, 0], { name: "table.facet", shadow: false });
  const edge = put(g, crispLathe(`obsidian.edge:${key}`, [
    [0, top - O.thick],
    [r - O.undercut, top - O.thick],
    [r, top - O.side],
    [r, top - O.drop],
  ], 8), obsidianGloss(T.body), [0, 0, 0], { name: "table.edge" });
  edge.userData.boxes = [[-r, top - O.thick, -r, r, top - O.drop, r]];
  const base = put(g, crispLathe("obsidian.base", OBSIDIAN_BASE, 8), obsidianMatte(T.body), [0, 0, 0], { name: "table.column" });
  base.userData.boxes = columnBoxes(OBSIDIAN_BASE);
  const stone = crispLathe("obsidian.stone", [
    [0, 0],
    [S.r - 0.01, 0],
    [S.r, 0.011],
    [S.r - 0.014, 0.025],
    [0, S.h],
  ], 6);
  const rim = put(g, merged(`obsidian.rim:${key}`, () => [
    crispLathe(`obsidian.bevel:${key}`, [
      [r, top - O.drop],
      [flat, top],
    ], 8),
    baked(stone, S.x, top, S.z, S.yaw, S.sx, S.sz),
  ]), obsidianGloss(T.rim), [0, 0, 0], { name: "table.rim" });
  const sx = S.r * S.sx;
  rim.userData.boxes = [[-r, top - O.drop, -r, r, top, r], [S.x - sx, top, S.z - sx, S.x + sx, top + S.h, S.z + sx]];

  put(g, merged(`obsidian.glow.edge:${key}`, () => [
    baked(band(r + 0.002, 0.004, 0.004, 8), 0, top - (O.drop + O.side) / 2, 0),
    baked(band(0.113, 0.008, 0.006, 8), 0, 0.4, 0),
    baked(band(O.well + 0.005, O.inlay, 0.008, 8), 0, lay, 0),
    baked(band(S.r + 0.0005, 0.003, 0.003, 6), S.x, top + 0.011, S.z, S.yaw, S.sx, S.sz),
  ]), glowMat(T.edge), [0, 0, 0], { name: "glow.edge" });
  put(g, merged(`obsidian.glow.web:${key}`, () => [
    baked(band(0.344, 0.006, 0.008, 8), 0, 0.035, 0),
    baked(band(0.1, O.inlay, 0.005, 8), 0, floor + O.inlay / 2, 0),
    ...octRing(O.web, 0.004, O.inlay, lay),
    ...RING(8).map((a0) => {
      const a = a0 + Math.PI / 8;
      const [x, z] = polar(slotR, a);
      return bar(0.09, 0.024, 0.003, x, top + 0.0015, z, a);
    }),
  ]), glowMat(T.web), [0, 0, 0], { name: "glow.ripple" });
  const link = (r0: number, a0: number, r1: number, a1: number, w: number) => {
    const [x0, z0] = polar(r0, a0);
    const [x1, z1] = polar(r1, a1);
    const len = Math.hypot(x1 - x0, z1 - z0);
    return bar(len + w, w, O.inlay, (x0 + x1) / 2, lay + FLUSH, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0));
  };
  put(g, merged(`obsidian.glow.ring:${key}`, () =>
    RING(8).flatMap((a) => [
      link(O.well + 0.012, a, O.web, a, 0.004),
      link(O.web, a, slotR, a + Math.PI / 8, 0.004),
      link(O.web, a, slotR, a - Math.PI / 8, 0.004),
    ]),
  ), glowMat(T.ring), [0, 0, 0], { name: "glow.ring" });
  put(g, merged(`obsidian.glow.node:${key}`, () => [
    baked(disc(0.03, 0.004, 0.0015, 8), 0, floor + 0.002, 0),
    ...RING(8).map((a) => {
      const [x, z] = polar(O.web, a);
      return bar(0.018, 0.018, 0.003, x, top + 0.0015, z, a);
    }),
  ]), glowMat(T.node), [0, 0, 0], { name: "glow.node" });
  return g;
}

function obsidianChair(): THREE.Group {
  const g = new THREE.Group();
  g.name = "chair.dining";
  const T = TONES.obsidian;
  const shell = obsidianGloss(T.body);
  const pad = mat(T.pad, { rough: 0.85 });
  const legH = SEAT_HEIGHT - 0.05;
  const backTop = SEAT_HEIGHT + 0.44;
  put(g, G.bev(0.44, 0.05, 0.42, 0.012), shell, [0, SEAT_HEIGHT - 0.025, 0.01], { name: "chair.seat" });
  put(g, G.bev(0.4, 0.03, 0.38, 0.009), pad, [0, SEAT_HEIGHT + 0.012, 0.015], { name: "chair.cushion" });
  put(g, G.bev(0.42, 0.34, 0.034, 0.012), shell, [0, backTop - 0.17, -0.19], { name: "chair.back" });
  put(g, G.bev(0.36, 0.22, 0.012, 0.004), pad, [0, backTop - 0.15, -0.167], { name: "chair.backpad" });
  const frame: [number, number, number, number, number, number][] = [];
  for (const sx of [-1, 1]) {
    frame.push([0.028, legH, 0.028, sx * 0.18, legH / 2, 0.18]);
    frame.push([0.028, backTop - 0.03, 0.028, sx * 0.18, (backTop - 0.03) / 2, -0.19]);
    frame.push([0.016, 0.016, 0.37, sx * 0.18, 0.16, -0.005]);
  }
  const legs = put(g, merged("obsidian.chair.frame", () => frame.map(([w, h, d, x, y, z]) => baked(G.bev(w, h, d, Math.min(0.004, w * 0.2)), x, y, z))), obsidianGloss(T.rim), [0, 0, 0], { name: "chair.leg" });
  legs.userData.boxes = frame.map(([w, h, d, x, y, z]) => [x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2]);
  put(g, merged("obsidian.chair.glow", () => [baked(G.box(0.34, 0.005, 0.004), 0, backTop - 0.022, -0.1715), baked(G.box(0.4, 0.004, 0.004), 0, SEAT_HEIGHT - 0.03, 0.2215)]), glowMat(T.edge), [0, 0, 0], { name: "glow.chair" });
  return g;
}

function sofa(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "kanepe";
  const S = SOFA;
  const halfW = s.w / 2;
  const halfD = s.d / 2;
  const legs: Inst[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) legs.push({ p: [sx * (halfW - 0.1), 0.025, sz * (halfD - 0.1)] });
  many(g, G.bev(0.05, 0.05, 0.05, 0.006), M.dark(), legs, "sofa.leg");
  block(g, s.w - 0.02, 0.2, s.d - 0.02, M.shell(), [0, 0.05, 0], { name: "sofa.base" });
  for (const sx of [-1, 1]) block(g, 0.16, S.arm - 0.05, s.d, M.shell(), [sx * (halfW - 0.08), 0.05, 0], { name: "sofa.arm" });
  block(g, s.w - 0.32, S.back - 0.25, 0.18, M.shell(), [0, 0.25, -halfD + 0.09], { name: "sofa.back" });
  block(g, s.w - 0.06, 0.012, 0.004, M.trim(), [0, 0.15, halfD - 0.009], { name: "sofa.seam", sharp: true });
  const fabric = mat(TONES.lab.fabric, { rough: 0.9 });
  const n = 3;
  const cw = (s.w - 0.34) / n;
  for (let k = 0; k < n; k++) {
    const x = -halfW + 0.17 + cw * (k + 0.5);
    block(g, cw - 0.02, S.seat - 0.25, s.d - 0.24, fabric, [x, 0.25, 0.1], { r: 0.024, name: "sofa.cushion" });
    block(g, cw - 0.04, 0.38, 0.13, mat(TONES.lab.back, { rough: 0.9 }), [x, S.seat, -halfD + 0.25], { r: 0.024, name: "sofa.backcushion" });
  }
  return g;
}

function lowTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "sehpa";
  const h = 0.4;
  block(g, s.w, 0.035, s.d, M.shell(), [0, h - 0.035, 0], { name: "sehpa.top" });
  const legs: Inst[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) legs.push({ p: [sx * (s.w / 2 - 0.06), (h - 0.035) / 2, sz * (s.d / 2 - 0.06)] });
  many(g, G.bev(0.03, h - 0.035, 0.03, 0.005), M.steel(), legs, "sehpa.leg");
  block(g, s.w - 0.1, 0.02, s.d - 0.1, M.shade(), [0, 0.12, 0], { name: "sehpa.shelf" });
  block(g, 0.26, 0.03, 0.18, mat(C.cushionDeep, { rough: 0.7 }), [-0.22, h, 0.0], { name: "sehpa.book" });
  block(g, 0.22, 0.02, 0.15, mat(C.warmFabric, { rough: 0.7 }), [-0.22, h + 0.03, 0.0], { name: "sehpa.book" });
  put(g, G.cyl(0.045, 0.04, 0.09, 20), M.white(), [0.3, h + 0.045, 0.02], { name: "sehpa.cup" });
  return g;
}

function plantPartition(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "bitki bolmesi";
  const h = 0.42;
  block(g, s.w - 0.04, 0.03, s.d - 0.04, M.dark(), [0, 0, 0], { name: "planter.toe" });
  block(g, s.w - 0.02, h - 0.06, s.d - 0.02, M.shell(), [0, 0.03, 0], { name: "planter.box" });
  block(g, s.w, 0.03, s.d, M.shade(), [0, h - 0.03, 0], { name: "planter.rim" });
  block(g, s.w - 0.07, 0.012, s.d - 0.07, mat(C.soil, { rough: 0.95 }), [0, h - 0.008, 0], { name: "planter.soil" });
  const n = Math.max(2, Math.round(s.d / 0.27));
  const step = (s.d - 0.24) / (n - 1);
  const size = Math.min(0.17, s.w * 0.5);
  for (let k = 0; k < n; k++) {
    const z = -s.d / 2 + 0.12 + k * step;
    if (k % 3 === 1) blades(g, [0, h, z], 0.46, size * 0.9, k);
    else foliage(g, [0, h, z], size, k);
  }
  return g;
}

export const LAB_ITEMS: Record<string, ModelSpec> = {
  scan_cabin: { build: scanCabin },
  dna_helix: { build: dnaHelix },
  obsidian_table: {
    build: obsidianTable,
    extras: (p) => {
      const z = p.d / 2 + OBSIDIAN.chairGap;
      return [seatExtra(p, "command.chair.obsidian", ASIDE, z, Math.PI, obsidianChair), seatExtra(p, "command.chair.obsidian", -ASIDE, -z, 0, obsidianChair)];
    },
  },
};

export const LAB_DECOR: Record<string, ModelSpec> = {
  "lab tezgahi": { build: labBench, front: "wall" },
  kanepe: { build: sofa, front: "wall" },
  sehpa: { build: lowTable, front: "none" },
  "bitki bolmesi": { build: plantPartition, front: "none" },
};
