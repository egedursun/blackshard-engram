import * as THREE from "three";
import { G, group, put } from "../kit";
import type { Size } from "../spec";
import { P, filterCartridge } from "./models";

export const TECH_WALL = { h: 2.6, back: 0.03, rib: 0.05, every: 1.2, kick: [0.1, 0.25] as [number, number], pipes: [1.98, 2.1] as [number, number], pipe: 0.045, tray: 2.36, panel: [0.36, 1.86] as [number, number] };

export function techWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const W = TECH_WALL;
  const len = s.w;
  const bz = -s.d / 2 + W.back / 2;
  const face = -s.d / 2 + W.back;
  put(g, G.bev(len, W.h, W.back), P.shellDeep(), [0, W.h / 2, bz], { name: "techwall.back" });
  put(g, G.bev(len - 0.01, W.kick[1] - W.kick[0], 0.012), P.graphite(), [0, (W.kick[0] + W.kick[1]) / 2, face + 0.008], { name: "techwall.kick" });
  for (let x = -len / 2 + 0.25; x < len / 2 - 0.2; x += 0.5) put(g, G.bev(0.18, 0.04, 0.004), P.safety(), [x, W.kick[1] - 0.05, face + 0.0145], { name: "techwall.stripe", shadow: false });
  const n = Math.max(1, Math.round(len / W.every));
  const pitch = len / n;
  for (let k = 0; k <= n; k++) {
    const x = Math.min(len / 2 - W.rib / 2, Math.max(-len / 2 + W.rib / 2, -len / 2 + k * pitch));
    put(g, G.bev(W.rib, W.h - 0.02, s.d - W.back - 0.004), P.steelDeep(), [x, (W.h - 0.02) / 2, face + (s.d - W.back - 0.004) / 2 + 0.001], { name: "techwall.rib" });
  }
  for (let k = 0; k < n; k++) {
    const cx = -len / 2 + (k + 0.5) * pitch;
    const pw = pitch - W.rib - 0.06;
    if (pw < 0.15) continue;
    put(g, G.bev(pw, W.panel[1] - W.panel[0], 0.014, 0.004), P.shell(), [cx, (W.panel[0] + W.panel[1]) / 2, face + 0.008], { name: "techwall.panel" });
    for (let r = 0; r < 3; r++) put(g, G.bev(pw * 0.7, 0.012, 0.003), P.shellDeep(), [cx, W.panel[0] + 0.35 + r * 0.45, face + 0.0165], { name: "techwall.seam", shadow: false });
  }
  const runs: [number, THREE.Material][] = [
    [W.pipes[0], P.water()],
    [W.pipes[1], P.oxygen()],
  ];
  for (const [y, m] of runs) put(g, G.bev(len - 0.02, W.pipe, W.pipe), m, [0, y, face + 0.035], { name: "techwall.pipe" });
  put(g, G.bev(len - 0.02, 0.05, 0.06), P.steelDeep(), [0, W.tray, face + 0.033], { name: "techwall.tray" });
  put(g, G.bev(len - 0.04, 0.022, 0.022), P.cable(), [0, W.tray + 0.036, face + 0.022], { name: "techwall.cable" });
  put(g, G.bev(len - 0.04, 0.022, 0.022), P.solar(), [0, W.tray + 0.036, face + 0.048], { name: "techwall.cable" });
  return g;
}

export function pumpSkid(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.04, 0.1, s.d - 0.04), P.graphiteDeep(), [0, 0.05, 0], { name: "pump.skid" });
  put(g, G.bev(s.w, 0.02, 0.05), P.safety(), [0, 0.091, s.d / 2 - 0.03], { name: "pump.edge", shadow: false });
  put(g, G.bev(0.4, 0.34, 0.46, 0.02), P.graphite(), [0, 0.27, 0.22], { name: "pump.motor" });
  for (let k = 0; k < 5; k++) put(g, G.bev(0.42, 0.012, 0.36), P.steelDeep(), [0, 0.16 + k * 0.05, 0.22], { name: "pump.fin" });
  put(g, G.bev(0.3, 0.16, 0.14), P.safety(), [0, 0.24, -0.06], { name: "pump.guard" });
  put(g, G.bev(0.34, 0.34, 0.3, 0.03), P.water(), [0, 0.28, -0.3], { name: "pump.volute" });
  put(g, G.bev(0.08, 2.0, 0.08), P.water(), [0.12, 1.2, -0.48], { name: "pump.riser" });
  put(g, G.bev(0.12, 0.05, 0.12), P.steelDeep(), [0.12, 0.6, -0.48], { name: "pump.flange" });
  put(g, G.bev(0.12, 0.05, 0.12), P.steelDeep(), [0.12, 1.6, -0.48], { name: "pump.flange" });
  put(g, G.bev(s.w * 0.5, 0.07, 0.07), P.water(), [-s.w * 0.25, 0.3, -0.48], { name: "pump.pipe" });
  put(g, G.bev(0.16, 0.1, 0.03), P.screen(), [0, 0.37, 0.46], { name: "pump.screen" });
  return g;
}

export function manifold(s: Size): THREE.Group {
  const g = new THREE.Group();
  const len = s.w;
  for (const x of [-len / 2 + 0.06, 0, len / 2 - 0.06]) {
    put(g, G.bev(0.06, 0.9, s.d - 0.06), P.steelDeep(), [x, 0.45, -0.01], { name: "manifold.stand" });
    put(g, G.bev(0.16, 0.03, s.d - 0.04), P.graphiteDeep(), [x, 0.015, -0.01], { name: "manifold.foot" });
  }
  const pipes: [number, THREE.Material][] = [
    [0.32, P.water()],
    [0.54, P.oxygen()],
    [0.76, P.power()],
  ];
  pipes.forEach(([y, m], k) => {
    put(g, G.bev(len - 0.02, 0.07, 0.07), m, [0, y, 0.04], { name: "manifold.pipe" });
    for (const x of [-len / 3, len / 3]) put(g, G.bev(0.1, 0.1, 0.1), P.steelDeep(), [x + k * 0.12, y, 0.04], { name: "manifold.flange" });
    put(g, G.bev(0.04, 0.04, 0.06), P.steel(), [k * 0.4 - 0.4, y, 0.11], { name: "manifold.valve" });
    put(g, G.bev(0.16, 0.024, 0.024), P.cableRed(), [k * 0.4 - 0.4, y, 0.152], { name: "manifold.handle" });
  });
  return g;
}

export function solarFeed(s: Size): THREE.Group {
  const g = new THREE.Group();
  for (const x of [-s.w / 2 + 0.06, s.w / 2 - 0.06]) put(g, G.bev(0.05, 1.9, 0.05), P.steelDeep(), [x, 0.95, -s.d / 2 + 0.04], { name: "feed.strut" });
  put(g, G.bev(s.w - 0.04, 0.04, 0.05), P.steelDeep(), [0, 0.9, -s.d / 2 + 0.04], { name: "feed.rail" });
  put(g, G.bev(s.w - 0.2, 0.8, s.d - 0.08, 0.012), P.graphite(), [0, 1.4, 0], { name: "feed.box" });
  const front = (s.d - 0.08) / 2;
  put(g, G.bev(s.w - 0.2, 0.06, 0.006), P.solar(), [0, 1.74, front + 0.004], { name: "feed.band", shadow: false });
  put(g, G.bev(0.7, 0.22, 0.006), P.face(), [-0.05, 1.42, front + 0.004], { name: "feed.window", shadow: false });
  for (let k = 0; k < 6; k++) put(g, G.bev(0.07, 0.14, 0.012), P.solar(), [-0.3 + k * 0.1, 1.42, front + 0.013], { name: "feed.fuse" });
  put(g, G.bev(0.12, 0.12, 0.06, 0.01), P.cableRed(), [0.4, 1.18, front + 0.031], { name: "feed.isolator" });
  put(g, G.bev(0.12, 2.6 - 1.8, 0.12), P.steelDeep(), [0.3, 1.8 + 0.4, -s.d / 2 + 0.12], { name: "feed.conduit" });
  put(g, G.bev(0.1, 0.9, 0.1), P.solar(), [-0.3, 0.45, -s.d / 2 + 0.1], { name: "feed.drop" });
  return g;
}

export function fireCabinet(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.02, 1.1, s.d - 0.04, 0.01), P.fire(), [0, 0.55, -0.02], { name: "fire.body" });
  const f = -0.02 + (s.d - 0.04) / 2;
  put(g, G.bev(s.w - 0.1, 0.62, 0.006), P.fireDeep(), [0, 0.62, f + 0.004], { name: "fire.door", shadow: false });
  put(g, G.bev(0.18, 0.36, 0.004), P.shell(), [0, 0.64, f + 0.009], { name: "fire.sign", shadow: false });
  put(g, G.bev(0.06, 0.2, 0.0035), P.fire(), [0, 0.64, f + 0.0128], { name: "fire.mark", shadow: false });
  put(g, G.bev(0.03, 0.12, 0.03), P.steel(), [s.w / 2 - 0.08, 0.62, f + 0.02], { name: "fire.handle" });
  put(g, G.bev(s.w - 0.02, 0.04, s.d - 0.02), P.fireDeep(), [0, 1.12, -0.01], { name: "fire.lid" });
  return g;
}

export function stool(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  put(g, G.bev(w * 0.9, 0.03, w * 0.9), P.graphiteDeep(), [0, 0.015, 0], { name: "stool.base" });
  put(g, G.bev(0.06, 0.6, 0.06), P.steel(), [0, 0.33, 0], { name: "stool.column" });
  for (const [a, b, x, z] of [
    [w * 0.7, 0.02, 0, w * 0.34],
    [w * 0.7, 0.02, 0, -w * 0.34],
    [0.02, w * 0.66, w * 0.34, 0],
    [0.02, w * 0.66, -w * 0.34, 0],
  ] as [number, number, number, number][])
    put(g, G.bev(a, 0.02, b), P.steelDeep(), [x, 0.26, z], { name: "stool.ring" });
  for (const r of [0, Math.PI / 2]) {
    const strut = put(g, G.bev(w * 0.68, 0.02, 0.02), P.steelDeep(), [0, 0.26, 0], { name: "stool.strut" });
    strut.rotation.y = r;
  }
  put(g, G.bev(w, 0.07, w, 0.02), P.graphite(), [0, 0.665, 0], { name: "stool.seat" });
  return g;
}

export function filterRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const h = 1.4;
  for (const x of [-s.w / 2 + 0.02, s.w / 2 - 0.02]) for (const z of [-s.d / 2 + 0.02, s.d / 2 - 0.02]) put(g, G.bev(0.03, h, 0.03), P.steelDeep(), [x, h / 2, z], { name: "rack.post" });
  const shelves = [0.06, 0.5, 0.94, 1.38];
  for (const y of shelves) put(g, G.bev(s.w - 0.07, 0.025, s.d - 0.07), P.steel(), [0, y, 0], { name: "rack.shelf" });
  put(g, G.bev(s.w - 0.12, 0.34, s.d - 0.12, 0.01), P.graphite(), [0, 0.075 + 0.17, 0], { name: "rack.bin" });
  put(g, G.bev(s.w - 0.1, 0.05, 0.006), P.safety(), [0, 0.34, (s.d - 0.12) / 2 + 0.004], { name: "rack.bin.band", shadow: false });
  for (const [k, y] of [0.5, 0.94].entries()) {
    const c = filterCartridge(g, `rack.filter${k}`, false);
    c.scale.setScalar(0.52);
    c.position.set(0, y + 0.0125 + 0.002 + 0.16, s.d / 2 - 0.05);
  }
  return g;
}

export function workbench(s: Size): THREE.Group {
  const g = new THREE.Group();
  const top = 0.9;
  const back = -s.d / 2;
  put(g, G.bev(s.w * 0.46, top - 0.05, s.d - 0.06, 0.01), P.graphite(), [-s.w * 0.26, (top - 0.05) / 2, 0], { name: "bench.cabinet" });
  for (let k = 0; k < 4; k++) {
    put(g, G.bev(s.w * 0.42, 0.17, 0.006), P.graphiteDeep(), [-s.w * 0.26, 0.12 + k * 0.2, s.d / 2 - 0.026], { name: "bench.drawer", shadow: false });
    put(g, G.bev(0.14, 0.02, 0.02), P.steel(), [-s.w * 0.26, 0.17 + k * 0.2, s.d / 2 - 0.013], { name: "bench.pull" });
  }
  for (const z of [-s.d / 2 + 0.06, s.d / 2 - 0.06]) put(g, G.bev(0.05, top - 0.05, 0.05), P.steelDeep(), [s.w / 2 - 0.06, (top - 0.05) / 2, z], { name: "bench.leg" });
  put(g, G.bev(s.w * 0.5, 0.025, s.d - 0.1), P.steel(), [s.w * 0.22, 0.18, 0], { name: "bench.shelf" });
  put(g, G.bev(0.4, 0.22, 0.3, 0.01), P.safety(), [s.w * 0.25, 0.3, 0], { name: "bench.toolbox" });
  put(g, G.bev(s.w, 0.05, s.d, 0.006), P.steel(), [0, top - 0.025, 0], { name: "bench.top" });
  put(g, G.bev(s.w - 0.04, 1.0, 0.03), P.shellDeep(), [0, top + 0.52, back + 0.04], { name: "bench.board" });
  const tools: [number, number, number, number, THREE.Material][] = [
    [-0.8, 1.6, 0.04, 0.3, P.steel()],
    [-0.7, 1.58, 0.04, 0.26, P.steel()],
    [-0.6, 1.62, 0.04, 0.34, P.steel()],
    [-0.35, 1.5, 0.22, 0.05, P.cableRed()],
    [-0.35, 1.62, 0.2, 0.05, P.safety()],
    [0.0, 1.55, 0.05, 0.36, P.graphite()],
    [0.12, 1.55, 0.05, 0.3, P.graphite()],
    [0.24, 1.55, 0.05, 0.24, P.graphite()],
    [0.55, 1.6, 0.3, 0.2, P.water()],
    [0.85, 1.48, 0.12, 0.12, P.oxygen()],
  ];
  for (const [x, y, w, h, m] of tools) put(g, G.bev(w * Math.min(1, s.w / 2.1), h, 0.02), m, [x * Math.min(1, s.w / 2.1), y, back + 0.066], { name: "bench.tool" });
  put(g, G.bev(0.16, 0.12, 0.18, 0.01), P.steelDeep(), [-s.w / 2 + 0.2, top + 0.06, 0.1], { name: "bench.vice" });
  put(g, G.bev(0.3, 0.012, 0.22), P.graphite(), [0.25, top + 0.006, 0.08], { name: "bench.tablet" });
  put(g, G.bev(0.26, 0.004, 0.18), P.screen(), [0.25, top + 0.014, 0.08], { name: "bench.tablet.screen" });
  const c = filterCartridge(g, "bench.filter", true);
  c.scale.setScalar(0.5);
  c.rotation.x = -Math.PI / 2;
  c.position.set(-0.3, top + 0.15, 0.02);
  return g;
}

export function wallBench(s: Size): THREE.Group {
  const g = new THREE.Group();
  for (const x of [-s.w / 2 + 0.08, s.w / 2 - 0.08]) put(g, G.bev(0.05, 0.42, s.d - 0.08), P.steelDeep(), [x, 0.21, 0], { name: "wallbench.leg" });
  put(g, G.bev(s.w - 0.08, 0.03, s.d - 0.1), P.steel(), [0, 0.12, 0], { name: "wallbench.shelf" });
  put(g, G.bev(s.w, 0.06, s.d - 0.04, 0.012), P.graphite(), [0, 0.45, 0.01], { name: "wallbench.seat" });
  put(g, G.bev(s.w, 0.34, 0.05, 0.01), P.graphite(), [0, 0.78, -s.d / 2 + 0.04], { name: "wallbench.back" });
  put(g, G.bev(s.w - 0.1, 0.03, 0.006), P.oxygen(), [0, 0.86, -s.d / 2 + 0.069], { name: "wallbench.stripe", shadow: false });
  const helmet = group(g, [s.w / 2 - 0.25, 0.48, 0.02], 0.4, "wallbench.case");
  put(helmet, G.bev(0.3, 0.16, 0.22, 0.02), P.safety(), [0, 0.08, 0], { name: "wallbench.case.body" });
  put(helmet, G.bev(0.1, 0.02, 0.03), P.graphite(), [0, 0.17, 0], { name: "wallbench.case.grip" });
  return g;
}

export function toolCart(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.06;
  const d = s.d - 0.08;
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) for (const z of [-d / 2 + 0.05, d / 2 - 0.05]) put(g, G.bev(0.06, 0.08, 0.06), P.rubber(), [x, 0.04, z], { name: "cart.caster" });
  put(g, G.bev(w, 0.66, d, 0.012), P.fire(), [0, 0.08 + 0.33, 0], { name: "cart.body" });
  for (let k = 0; k < 3; k++) {
    put(g, G.bev(w - 0.06, 0.17, 0.006), P.fireDeep(), [0, 0.2 + k * 0.2, d / 2 + 0.004], { name: "cart.drawer", shadow: false });
    put(g, G.bev(w * 0.5, 0.02, 0.02), P.steel(), [0, 0.26 + k * 0.2, d / 2 + 0.012], { name: "cart.pull" });
  }
  put(g, G.bev(w + 0.02, 0.05, d + 0.02), P.graphite(), [0, 0.765, 0], { name: "cart.top" });
  for (const z of [-d / 2 + 0.02, d / 2 - 0.02]) put(g, G.bev(0.03, 0.12, 0.03), P.steel(), [-w / 2 - 0.0, 0.85, z * 0.7], { name: "cart.handle.post" });
  put(g, G.bev(0.03, 0.03, d * 0.7 + 0.03), P.steel(), [-w / 2, 0.92, 0], { name: "cart.handle" });
  put(g, G.bev(0.16, 0.07, 0.12, 0.01), P.safety(), [0.1, 0.825, -0.04], { name: "cart.meter" });
  put(g, G.bev(0.24, 0.03, 0.05), P.steelDeep(), [-0.06, 0.805, 0.12], { name: "cart.wrench" });
  return g;
}

export function bufferTank(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  put(g, G.bev(w, 0.08, w, 0.01), P.graphiteDeep(), [0, 0.04, 0], { name: "buffer.base" });
  put(g, G.bev(w - 0.1, 1.5, w - 0.1, 0.08), P.oxygen(), [0, 0.08 + 0.75 - 0.002, 0], { name: "buffer.body" });
  put(g, G.bev(w - 0.3, 0.12, w - 0.3, 0.03), P.oxygen(), [0, 1.64, 0], { name: "buffer.dome" });
  for (const y of [0.45, 1.25]) put(g, G.bev(w - 0.08, 0.05, w - 0.08, 0.01), P.steel(), [0, y, 0], { name: "buffer.band" });
  put(g, G.bev(0.36, 0.14, 0.006), P.shell(), [0, 1.0, (w - 0.1) / 2 + 0.004], { name: "buffer.label", shadow: false });
  put(g, G.bev(0.1, 0.1, 0.006), P.oxygen(), [-0.1, 1.0, (w - 0.1) / 2 + 0.008], { name: "buffer.label.mark", shadow: false });
  put(g, G.bev(0.08, 0.2, 0.08), P.steelDeep(), [0, 1.8, 0], { name: "buffer.valve" });
  put(g, G.bev(0.2, 0.03, 0.03), P.cableRed(), [0, 1.92, 0], { name: "buffer.handle" });
  const gauge = group(g, [0.12, 1.3, (w - 0.1) / 2 + 0.03], 0, "buffer.gauge");
  put(gauge, G.bev(0.14, 0.14, 0.03, 0.006), P.graphite(), [0, 0, 0], { name: "buffer.gauge.body" });
  put(gauge, G.bev(0.1, 0.1, 0.004), P.face(), [0, 0, 0.017], { name: "buffer.gauge.face", shadow: false });
  put(gauge, G.bev(0.008, 0.05, 0.003), P.safety(), [0.01, 0.01, 0.0205], { name: "buffer.gauge.needle", shadow: false, rot: [0, 0, -0.6] });
  return g;
}

export function valveStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(s.w - 0.04, 0.06, s.d - 0.04, 0.01), P.graphiteDeep(), [0, 0.03, 0], { name: "valves.base" });
  put(g, G.bev(s.w - 0.2, 0.86, s.d - 0.3, 0.02), P.shell(), [0, 0.06 + 0.43 - 0.002, -0.05], { name: "valves.pedestal" });
  put(g, G.bev(s.w - 0.12, 0.05, s.d - 0.2, 0.01), P.steel(), [0, 0.93, -0.03], { name: "valves.top" });
  const pipes: [number, THREE.Material][] = [
    [-0.16, P.water()],
    [0, P.oxygen()],
    [0.16, P.power()],
  ];
  for (const [x, m] of pipes) {
    put(g, G.bev(0.07, 0.4, 0.07), m, [x, 1.16, -0.1], { name: "valves.riser" });
    put(g, G.bev(0.1, 0.08, 0.1), P.steelDeep(), [x, 1.02, -0.1], { name: "valves.flange" });
    put(g, G.bev(0.05, 0.05, 0.08), P.steel(), [x, 1.2, -0.03], { name: "valves.stem" });
    put(g, G.bev(0.14, 0.022, 0.022), P.cableRed(), [x, 1.2, 0.02], { name: "valves.handle" });
    put(g, G.bev(0.1, 0.05, 0.006), m, [x, 0.75, (s.d - 0.3) / 2 - 0.05 + 0.004], { name: "valves.tag", shadow: false });
  }
  put(g, G.bev(0.5, 0.06, 0.08), P.steelDeep(), [0, 1.38, -0.1], { name: "valves.header" });
  return g;
}
