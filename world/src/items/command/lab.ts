import * as THREE from "three";
import { ASIDE, DESK_HEIGHT, diningChair, seatExtra } from "../furniture";
import { C, G, M, block, group, mat, plantBlob, put } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { arcShell, clearGlass, glowMat, hash, many, merged, screenMat, type Inst } from "./parts";
import { TONES } from "../../scene/theme";

export const CABIN = { height: 2.12, base: 0.08, opening: 0.8, ringY: 1.84, screenY: 1.52 };
export const HELIX = { from: 0.3, to: 1.86, radius: 0.16, turns: 2.6, steps: 30, spin: 0.35, tubeR: 0.29, capY: 2.0 };
export const OBSIDIAN = { radius: 0.7, top: 0.05, chairGap: 0.17 };
export const SOFA = { seat: 0.42, back: 0.82, arm: 0.62 };

export const ARC_PROXY = { chord: 0.1, thick: 0.02 };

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
  put(g, G.cyl(r - 0.01, r, K.base, 32), M.shell(), [0, K.base / 2, 0], { name: "cabin.base" });
  put(g, G.cyl(r - 0.1, r - 0.1, 0.008, 32), M.shade(), [0, K.base + 0.004, 0], { name: "cabin.pad" });
  put(g, G.torus(r - 0.1, 0.01, 32), glowMat(C.glow), [0, K.base + 0.006, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.pad" });
  const wallR = r - 0.03;
  const h = K.height - K.base;
  const y = K.base + h / 2;
  put(g, arcShell(wallR, h, Math.PI / 2, Math.PI), mat(TONES.lab.shell, { rough: 0.25, opacity: 0.55, side: THREE.DoubleSide }), [0, y, 0], { name: "cabin.shell" }).userData.boxes = arcProxy(wallR, h, Math.PI / 2, Math.PI);
  many(
    g,
    G.box(0.05, h, 0.03),
    M.shell(),
    [0.75, 1.0, 1.25].map((t) => {
      const a = Math.PI * t;
      return { p: [Math.sin(a) * wallR, y, Math.cos(a) * wallR] as [number, number, number], r: [0, a, 0] as [number, number, number] };
    }),
    "cabin.rib",
  );
  put(g, G.cyl(0.018, 0.018, h - 0.3, 10), glowMat(C.glow), [Math.sin(Math.PI) * (wallR - 0.03), y, Math.cos(Math.PI) * (wallR - 0.03)], { name: "glow.strip" });
  const o = K.opening;
  put(g, arcShell(wallR, h, o, Math.PI / 2 - o), clearGlass(), [0, y, 0], { name: "cabin.glass" }).userData.boxes = arcProxy(wallR, h, o, Math.PI / 2 - o);
  put(g, arcShell(wallR, h, (3 * Math.PI) / 2, Math.PI / 2 - o), clearGlass(), [0, y, 0], { name: "cabin.glass" }).userData.boxes = arcProxy(wallR, h, (3 * Math.PI) / 2, Math.PI / 2 - o);
  many(
    g,
    G.cyl(0.024, 0.024, h, 12),
    M.steel(),
    [o, -o, Math.PI / 2, -Math.PI / 2].map((a) => ({ p: [Math.sin(a) * wallR, y, Math.cos(a) * wallR] as [number, number, number] })),
    "cabin.post",
  );
  put(g, G.cyl(r, r - 0.01, 0.12, 32), M.shell(), [0, K.height + 0.06, 0], { name: "cabin.top" });
  put(g, G.circle(wallR - 0.06, 32), glowMat(C.glowSoft), [0, K.height - 0.001, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.top" });
  put(g, G.torus(wallR - 0.05, 0.014, 32), glowMat(C.glow), [0, K.ringY, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.scan" });
  put(g, G.torus(wallR - 0.02, 0.012, 32), M.steel(), [0, K.height - 0.02, 0], { rot: [Math.PI / 2, 0, 0], name: "cabin.rim" });
  const sx = s.w / 2 - 0.12;
  const sz = s.d / 2 - 0.08;
  put(g, G.cyl(0.018, 0.018, K.screenY, 12), M.steel(), [sx + 0.05, K.screenY / 2, sz - 0.03], { name: "cabin.screen.post" });
  put(g, G.cyl(0.07, 0.07, 0.015, 20), M.shade(), [sx + 0.05, 0.0075, sz - 0.03], { name: "cabin.screen.foot" });
  block(g, 0.22, 0.16, 0.025, M.dark(), [sx, K.screenY - 0.08, sz], { r: 0.012, name: "cabin.screen.bezel" });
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
  const strand = (phase: number) => () => Array.from({ length: H.steps }, (_, k) => new THREE.IcosahedronGeometry(0.03, 1).translate(...at(k, phase).toArray()));
  const a = merged(`helix.a:${key}`, strand(0));
  const b = merged(`helix.b:${key}`, strand(Math.PI));
  const rungs = merged(`helix.r:${key}`, () =>
    Array.from({ length: H.steps }, (_, k) => {
      const p = at(k, 0);
      const ang = Math.atan2(p.x, p.z);
      const c = new THREE.CylinderGeometry(0.008, 0.008, H.radius * 2 - 0.05, 8);
      c.rotateZ(Math.PI / 2);
      c.rotateY(ang - Math.PI / 2);
      c.translate(0, p.y, 0);
      return c;
    }),
  );
  return { a, b, rungs };
}

function dnaHelix(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "dna_helix";
  const H = HELIX;
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  put(g, G.cyl(r - 0.02, r, 0.12, 32), M.shell(), [0, 0.06, 0], { name: "helix.base" });
  put(g, G.cyl(H.tubeR + 0.03, H.tubeR + 0.05, 0.05, 32), M.shade(), [0, 0.145, 0], { name: "helix.collar" });
  put(g, G.torus(r - 0.07, 0.009, 32), glowMat(C.glow), [0, 0.122, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.base" });
  put(g, G.cyl(H.tubeR, H.tubeR, H.capY - 0.17, 32, true), clearGlass(), [0, 0.17 + (H.capY - 0.17) / 2, 0], { name: "helix.glass" }).userData.boxes = arcProxy(H.tubeR, H.capY - 0.17, 0, Math.PI * 2);
  put(g, G.cyl(H.tubeR + 0.03, H.tubeR + 0.03, 0.08, 32), M.shell(), [0, H.capY + 0.04, 0], { name: "helix.cap" });
  put(g, G.circle(H.tubeR - 0.02, 32), glowMat(C.glowSoft), [0, H.capY - 0.001, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.cap" });
  const parts = helixParts();
  const strandA = put(g, parts.a, glowMat(C.glow), [0, 0, 0], { name: "helix.strand" });
  const strandB = put(g, parts.b, glowMat(C.violet), [0, 0, 0], { name: "helix.strand" });
  const rungs = put(g, parts.rungs, mat(TONES.lab.rungs, { rough: 0.4, glow: 0.35 }), [0, 0, 0], { name: "helix.rung" });
  for (const m of [strandA, strandB, rungs]) m.userData.spin = H.spin;
  const con = group(g, [0, 0.12, r - 0.08]);
  block(con, 0.26, 0.6, 0.09, M.shell(), [0, 0, 0], { r: 0.02, name: "helix.console" });
  const head = group(con, [0, 0.6, 0.0]);
  head.rotation.x = -0.55;
  block(head, 0.3, 0.2, 0.03, M.dark(), [0, 0, 0], { r: 0.012, name: "helix.bezel" });
  put(head, G.plane(0.26, 0.16), screenMat(), [0, 0.1, 0.016], { name: "screen.dna" });
  const bars: Inst[] = [];
  for (let k = 0; k < 6; k++) bars.push({ p: [-0.09 + k * 0.036, 0.1 + (hash(k + 2) - 0.5) * 0.06, 0.018], s: [1, 0.4 + hash(k) * 0.6, 1] });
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
  many(g, G.box(0.016, 0.12, 0.016), M.chrome(), handles, "lab.handle");
  block(g, s.w - 0.1, 0.006, 0.004, glowMat(C.glow), [0, top - 0.06, halfD - 0.015], { name: "glow.edge" });

  const mx = -halfW + 0.45;
  block(g, 0.18, 0.03, 0.22, M.shell(), [mx, top, 0.02], { r: 0.012, name: "scope.foot" });
  block(g, 0.05, 0.3, 0.05, M.shell(), [mx, top + 0.03, -0.06], { r: 0.012, name: "scope.arm" });
  block(g, 0.12, 0.015, 0.12, M.dark(), [mx, top + 0.12, 0.03], { name: "scope.stage" });
  const tube = group(g, [mx, top + 0.3, 0.0]);
  tube.rotation.x = 0.45;
  put(tube, G.cyl(0.024, 0.028, 0.2, 16), M.dark(), [0, 0, 0], { name: "scope.tube" });
  put(tube, G.cyl(0.016, 0.016, 0.06, 12), M.ink(), [0, 0.12, 0], { name: "scope.eyepiece" });
  put(g, G.cyl(0.026, 0.02, 0.08, 16), M.steel(), [mx, top + 0.18, 0.04], { name: "scope.lens" });

  const beakers: Inst[] = [];
  const liquids: Record<string, Inst[]> = {};
  const colors = [C.glow, C.lime, C.violet];
  for (let k = 0; k < 3; k++) {
    const x = -halfW + 0.95 + k * 0.14;
    const h = 0.14 + (k % 2) * 0.05;
    beakers.push({ p: [x, top + h / 2, 0.05 + (k % 2) * 0.08], s: [1, h / 0.2, 1] });
    (liquids[colors[k]] ??= []).push({ p: [x, top + h * 0.3, 0.05 + (k % 2) * 0.08], s: [1, (h * 0.55) / 0.2, 1] });
  }
  many(g, G.cyl(0.045, 0.045, 0.2, 20, true), clearGlass(), beakers, "lab.beaker");
  for (const [c, list] of Object.entries(liquids)) many(g, G.cyl(0.04, 0.04, 0.2, 20), mat(c, { glow: 0.7, opacity: 0.75, rough: 0.2 }), list, "lab.liquid");

  const rx = -halfW + 1.65;
  block(g, 0.34, 0.07, 0.12, M.shell(), [rx, top, 0.02], { r: 0.01, name: "rack.base" });
  block(g, 0.34, 0.015, 0.12, M.shade(), [rx, top + 0.11, 0.02], { name: "rack.top" });
  const tubes: Inst[] = [];
  const caps: Record<string, Inst[]> = {};
  const capColors = [C.coral, C.glow, C.lime, C.yellow, C.violet, C.rose, C.sky, C.green];
  for (let k = 0; k < 8; k++) {
    const x = rx - 0.14 + k * 0.04;
    tubes.push({ p: [x, top + 0.1, 0.02] });
    (caps[capColors[k]] ??= []).push({ p: [x, top + 0.185, 0.02] });
  }
  many(g, G.cyl(0.013, 0.013, 0.16, 12), mat(TONES.lab.tube, { opacity: 0.55, rough: 0.1 }), tubes, "rack.tube");
  for (const [c, list] of Object.entries(caps)) many(g, G.cyl(0.015, 0.015, 0.02, 12), mat(c, { rough: 0.4 }), list, "rack.cap");

  const sx = halfW - 0.62;
  block(g, 0.18, 0.012, 0.12, M.shade(), [sx, top, -0.12], { r: 0.01, name: "monitor.foot" });
  block(g, 0.04, 0.22, 0.03, M.shade(), [sx, top + 0.01, -0.14], { name: "monitor.neck" });
  block(g, 0.5, 0.32, 0.03, M.dark(), [sx, top + 0.18, -0.12], { r: 0.012, name: "monitor.bezel" });
  put(g, G.plane(0.46, 0.28), screenMat(), [sx, top + 0.34, -0.104], { name: "screen.lab" });
  const plot: Inst[] = [];
  for (let k = 0; k < 10; k++) plot.push({ p: [sx - 0.18 + k * 0.04, top + 0.3 + (hash(k + 5) - 0.3) * 0.08, -0.102], s: [1, 0.5 + hash(k * 3) * 1.5, 1] });
  many(g, G.box(0.022, 0.06, 0.002), glowMat(C.lime), plot, "glow.plot");
  const cx = halfW - 0.2;
  put(g, G.cyl(0.13, 0.14, 0.16, 28), M.shell(), [cx, top + 0.08, 0.02], { name: "centrifuge.body" });
  put(g, G.cyl(0.115, 0.115, 0.02, 28), mat(TONES.lab.dish, { opacity: 0.6, rough: 0.1 }), [cx, top + 0.17, 0.02], { name: "centrifuge.lid" });
  put(g, G.torus(0.13, 0.006, 28), glowMat(C.glow), [cx, top + 0.12, 0.02], { rot: [Math.PI / 2, 0, 0], name: "glow.centrifuge" });
  return g;
}

function obsidianTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "obsidian_table";
  const O = OBSIDIAN;
  const r = Math.min(s.w, s.d) / 2 - 0.01;
  const black = mat(C.obsidian, { rough: 0.12, metal: 0.35 });
  put(g, G.cyl(r, r - 0.02, O.top, 32), black, [0, DESK_HEIGHT - O.top / 2, 0], { name: "table.top" });
  put(g, G.torus(r - 0.005, 0.008, 32), mat(TONES.lab.ring, { rough: 0.3, metal: 0.5 }), [0, DESK_HEIGHT - 0.004, 0], { rot: [Math.PI / 2, 0, 0], name: "table.rim" });
  put(g, G.cyl(0.13, 0.17, DESK_HEIGHT - O.top - 0.04, 24), black, [0, (DESK_HEIGHT - O.top + 0.04) / 2, 0], { name: "table.column" });
  put(g, G.cyl(0.4, 0.42, 0.04, 32), black, [0, 0.02, 0], { name: "table.foot" });
  put(g, G.torus(0.36, 0.006, 32), glowMat(C.glow), [0, 0.041, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.foot" });
  const slots: Inst[] = [];
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) * Math.PI) / 4;
    slots.push({ p: [Math.sin(a) * (r - 0.08), DESK_HEIGHT + 0.001, Math.cos(a) * (r - 0.08)], r: [0, a, 0] });
  }
  many(g, G.box(0.1, 0.003, 0.035), glowMat(C.glow), slots, "glow.slot");
  put(g, G.ring(r - 0.25, r - 0.24, 48), glowMat(C.violet), [0, DESK_HEIGHT + 0.0015, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.ripple" });
  put(g, G.sphere(0.05, 16, 10), mat(TONES.lab.knob, { rough: 0.3, metal: 0.2 }), [0.22, DESK_HEIGHT + 0.022, -0.14], { scale: [1.15, 0.5, 0.9], name: "table.stone" });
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
  many(g, G.cyl(0.025, 0.02, 0.05, 12), M.dark(), legs, "sofa.leg");
  block(g, s.w - 0.02, 0.2, s.d - 0.02, M.shell(), [0, 0.05, 0], { r: 0.04, name: "sofa.base" });
  for (const sx of [-1, 1]) block(g, 0.16, S.arm - 0.05, s.d, M.shell(), [sx * (halfW - 0.08), 0.05, 0], { r: 0.05, name: "sofa.arm" });
  block(g, s.w - 0.32, S.back - 0.25, 0.18, M.shell(), [0, 0.25, -halfD + 0.09], { r: 0.05, name: "sofa.back" });
  const fabric = mat(TONES.lab.fabric, { rough: 0.9 });
  const n = 3;
  const cw = (s.w - 0.34) / n;
  for (let k = 0; k < n; k++) {
    const x = -halfW + 0.17 + cw * (k + 0.5);
    block(g, cw - 0.02, S.seat - 0.25, s.d - 0.24, fabric, [x, 0.25, 0.1], { r: 0.05, name: "sofa.cushion" });
    block(g, cw - 0.04, 0.38, 0.13, mat(TONES.lab.back, { rough: 0.9 }), [x, S.seat, -halfD + 0.25], { r: 0.06, name: "sofa.backcushion" });
  }
  return g;
}

function lowTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "sehpa";
  const h = 0.4;
  block(g, s.w, 0.035, s.d, M.shell(), [0, h - 0.035, 0], { r: 0.03, name: "sehpa.top" });
  const legs: Inst[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) legs.push({ p: [sx * (s.w / 2 - 0.06), (h - 0.035) / 2, sz * (s.d / 2 - 0.06)] });
  many(g, G.cyl(0.016, 0.013, h - 0.035, 12), M.steel(), legs, "sehpa.leg");
  block(g, s.w - 0.14, 0.02, s.d - 0.12, M.shade(), [0, 0.12, 0], { name: "sehpa.shelf" });
  block(g, 0.26, 0.03, 0.18, mat(C.cushionDeep, { rough: 0.7 }), [-0.22, h, 0.0], { r: 0.008, name: "sehpa.book" });
  block(g, 0.22, 0.02, 0.15, mat(C.warmFabric, { rough: 0.7 }), [-0.22, h + 0.03, 0.0], { r: 0.008, name: "sehpa.book" });
  put(g, G.cyl(0.05, 0.04, 0.09, 18), M.white(), [0.3, h + 0.045, 0.02], { name: "sehpa.cup" });
  return g;
}

function plantPartition(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "bitki bolmesi";
  const h = 0.42;
  block(g, s.w, h, s.d, M.shell(), [0, 0, 0], { r: 0.04, name: "planter.box" });
  block(g, s.w - 0.05, 0.02, s.d - 0.05, mat(C.soil, { rough: 0.95 }), [0, h - 0.015, 0], { name: "planter.soil" });
  const n = Math.max(2, Math.round(s.d / 0.27));
  const step = (s.d - 0.2) / (n - 1);
  const size = Math.min(0.16, s.w * 0.46);
  const blades: Inst[] = [];
  for (let k = 0; k < n; k++) {
    const z = -s.d / 2 + 0.1 + k * step;
    plantBlob(g, [0, h + 0.07, z], size, k * 1.3);
    if (k % 2 === 0) blades.push({ p: [0, h + 0.28, z + step / 2 > s.d / 2 - 0.08 ? z : z + step / 2], s: [1, 0.9 + hash(k) * 0.3, 1] });
  }
  many(g, G.cone(0.055, 0.56, 10), M.leafDeep(), blades, "plant.blade");
  return g;
}

export const LAB_ITEMS: Record<string, ModelSpec> = {
  scan_cabin: { build: scanCabin },
  dna_helix: { build: dnaHelix },
  obsidian_table: {
    build: obsidianTable,
    extras: (p) => {
      const z = p.d / 2 + OBSIDIAN.chairGap;
      const chair = () => diningChair(TONES.lab.chair);
      return [seatExtra(p, "command.chair.obsidian", ASIDE, z, Math.PI, chair), seatExtra(p, "command.chair.obsidian", -ASIDE, -z, 0, chair)];
    },
  },
};

export const LAB_DECOR: Record<string, ModelSpec> = {
  "lab tezgahi": { build: labBench, front: "wall" },
  kanepe: { build: sofa, front: "wall" },
  sehpa: { build: lowTable, front: "none" },
  "bitki bolmesi": { build: plantPartition, front: "none" },
};
