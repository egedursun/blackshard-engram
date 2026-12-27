import * as THREE from "three";
import { FLUSH, G, group, put, type V3 } from "../kit";
import { SEAT_HEIGHT, diningChair, seatExtra, stool, tuckedZ } from "../furniture";
import type { Extra, Placement, Size } from "../spec";
import { HOBBY_DIMS as D, HOBBY_TONES as T } from "./rules";
import { H, oct, table } from "./parts";

export const BENCH = {
  model: [-0.18, D.table + D.bench.top - D.top + FLUSH, 0.06] as V3,
  carve: [0.26, D.table + D.bench.top - D.top + FLUSH, 0.08] as V3,
};

function workbench(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "workbench";
  const B = D.bench;
  const h = D.table + B.top - D.top;
  put(g, G.bev(s.w, B.top, s.d, 0.012), H.oakDeep(), [0, h - B.top / 2, 0], { name: "bench.top" });
  for (let k = 0; k < 6; k++) put(g, G.box(s.w - 0.002, 0.002, 0.004), H.walnut(), [0, h + 0.0005, -s.d / 2 + 0.07 + k * 0.13], { name: "bench.seam" });
  const l = 0.07;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.bev(l, h - B.top, l, 0.008), H.walnut(), [sx * (s.w / 2 - 0.09), (h - B.top) / 2, sz * (s.d / 2 - 0.09)], { name: "bench.leg" });
  for (const sx of [-1, 1]) put(g, G.bev(0.05, 0.05, s.d - 0.24, 0.006), H.walnut(), [sx * (s.w / 2 - 0.09), 0.16, 0], { name: "bench.stretcher" });
  put(g, G.bev(s.w - 0.24, 0.05, 0.05, 0.006), H.walnut(), [0, 0.16, -(s.d / 2 - 0.09)], { name: "bench.stretcher" });
  put(g, G.bev(s.w - 0.26, 0.02, s.d - 0.3, 0.004), H.oak(), [0, 0.2, 0], { name: "bench.shelf" });
  const vise = group(g, [s.w / 2 - 0.16, h, s.d / 2 - 0.06], 0, "bench.vise");
  const [vw, vh, vd] = B.vise;
  put(vise, G.bev(vw, vh, vd, 0.01), H.iron(), [0, vh / 2, 0], { name: "vise.body" });
  put(vise, G.bev(vw, vh * 0.8, 0.03, 0.006), H.iron(), [0, vh * 0.4, vd / 2 + 0.03], { name: "vise.jaw" });
  put(vise, G.box(0.012, 0.012, 0.18), H.steel(), [0, vh * 0.4, vd / 2 + 0.11], { name: "vise.screw" });
  put(vise, G.box(0.14, 0.012, 0.012), H.steel(), [0, vh * 0.4, vd / 2 + 0.2], { name: "vise.bar" });
  const rack = group(g, [0, h, -s.d / 2 + 0.08], 0, "bench.rack");
  put(rack, G.bev(0.9, 0.06, 0.08, 0.006), H.walnut(), [0, 0.03, 0], { name: "rack.block" });
  for (let k = 0; k < 7; k++) {
    const x = -0.36 + k * 0.12;
    put(rack, G.bev(0.022, 0.1, 0.022, 0.004), k % 2 ? H.oak() : H.frame(), [x, 0.11, 0], { name: "rack.handle" });
    put(rack, G.box(0.012, 0.05, 0.004), H.steel(), [x, 0.185, 0], { name: "rack.blade" });
  }
  const pots = group(g, [-s.w / 2 + 0.2, h, -s.d / 2 + 0.12], 0, "bench.paints");
  T.yarn.forEach((c, k) => {
    oct(pots, 0.022, 0.04, H.tone("#e8e4dc", 0.4), [(k % 3) * 0.055, 0.02, Math.floor(k / 3) * 0.055], "paints.jar");
    oct(pots, 0.023, 0.012, H.tone(c, 0.5), [(k % 3) * 0.055, 0.046, Math.floor(k / 3) * 0.055], "paints.lid");
  });
  const model = group(g, BENCH.model, 0, "bench.model");
  put(model, G.box(0.3, 0.004, 0.2), H.tone("#3c5a48", 0.9), [0, 0.002, 0], { name: "model.mat" });
  for (let k = 0; k < 8; k++) put(model, G.bev(0.05, 0.03, 0.05, 0.006), H.tone("#d9d3c6", 0.6), [0, 0, 0], { name: `model.part.${k}` }).visible = false;
  const carve = group(g, BENCH.carve, 0, "bench.carve");
  put(carve, G.box(0.22, 0.004, 0.18), H.tone("#3c5a48", 0.9), [0, 0.002, 0], { name: "carve.mat" });
  for (let k = 0; k < 4; k++) put(carve, G.bev(0.07, 0.05, 0.05, 0.008), H.tone("#d8b98d", 0.75), [0, 0, 0], { name: `carve.part.${k}` }).visible = false;
  for (let k = 0; k < 10; k++) put(carve, G.box(0.014, 0.003, 0.008), H.tone("#e3c79b", 0.9), [0, 0, 0], { name: `carve.chip.${k}` }).visible = false;
  const lamp = group(g, [s.w / 2 - 0.36, h, -s.d / 2 + 0.14], 0, "bench.lamp");
  oct(lamp, 0.06, 0.02, H.iron(), [0, 0.01, 0], "lamp.base");
  put(lamp, G.box(0.016, 0.36, 0.016), H.iron(), [0, 0.2, 0], { name: "lamp.arm", rot: [0.3, 0, 0] });
  put(lamp, G.box(0.016, 0.24, 0.016), H.iron(), [0, 0.42, 0.14], { name: "lamp.arm", rot: [-1.0, 0, 0] });
  put(lamp, G.facet(0.04, 0.075, 0.08, 8), H.iron(), [0, 0.47, 0.25], { name: "lamp.head" });
  put(lamp, G.facetDisc(0.068, 8), H.glow(), [0, 0.428, 0.25], { name: "glow.lamp.diffuser", rot: [Math.PI / 2, 0, 0] });
  return g;
}

function benchStool(p: Placement): Extra[] {
  return [seatExtra(p, "hobby.stool.bench", 0, p.d / 2 + D.stoolGap, Math.PI, () => stool(SEAT_HEIGHT, T.indigo))];
}

export const EASEL = {
  ledge: D.easel.ledge,
  canvas: D.easel.canvas,
  tilt: D.easel.tilt,
  center: (): V3 => {
    const [, ch] = D.easel.canvas;
    const y = D.easel.ledge + 0.03 + (ch / 2) * Math.cos(D.easel.tilt);
    return [0, y, 0.06 - (ch / 2) * Math.sin(D.easel.tilt)];
  },
};

function easel(_s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "easel";
  const E = D.easel;
  const top = 1.78;
  const lean = E.tilt;
  const legLen = top / Math.cos(lean);
  for (const sx of [-1, 1]) put(g, G.bev(0.035, legLen, 0.035, 0.006), H.oak(), [sx * 0.22, top / 2, 0.07 - (top / 2) * Math.tan(lean)], { name: "easel.leg", rot: [lean, 0, sx * 0.09] });
  put(g, G.bev(0.035, legLen * 1.02, 0.035, 0.006), H.oak(), [0, top / 2 - 0.02, -0.18 + (top / 2) * Math.tan(0.18)], { name: "easel.back", rot: [-0.18, 0, 0] });
  put(g, G.bev(0.5, 0.04, 0.07, 0.006), H.oakDeep(), [0, E.ledge, 0.08], { name: "easel.ledge" });
  put(g, G.bev(0.4, 0.035, 0.04, 0.006), H.oakDeep(), [0, 0.42, 0.13 - 0.42 * Math.tan(lean)], { name: "easel.brace" });
  const c = group(g, [0, E.ledge + 0.02, 0.06], 0, "easel.board");
  c.rotation.x = -lean;
  const [cw, ch, cd] = E.canvas;
  put(c, G.box(cw, ch, cd), H.oakDeep(), [0, ch / 2, -cd / 2], { name: "easel.stretcher" });
  put(c, G.box(cw - 0.012, ch - 0.012, 0.002), H.canvas(), [0, ch / 2, 0.001], { name: "easel.canvas" });
  const paint = group(c, [0, ch / 2, 0.002 + FLUSH], 0, "easel.paint");
  for (let k = 0; k < E.strokes; k++) put(paint, G.box(0.1, 0.06, 0.0015), H.tone("#888888", 0.7), [0, 0, 0], { name: `easel.paint.${k}` }).visible = false;
  put(g, G.bev(0.6, 0.04, 0.05, 0.006), H.oakDeep(), [0, E.ledge + 0.03 + ch * Math.cos(lean) + 0.03, 0.06 - ch * Math.sin(lean)], { name: "easel.clamp" });
  return g;
}

export const TRAIN = {
  track: (u: number, w: number, d: number): { x: number; z: number; yaw: number } => {
    const [hx, hz] = [w / 2 - D.train.loop[0] * 0 - 0.34, d / 2 - 0.22];
    const c = 0.24;
    const pts: [number, number][] = [
      [-hx + c, -hz], [hx - c, -hz], [hx, -hz + c], [hx, hz - c], [hx - c, hz], [-hx + c, hz], [-hx, hz - c], [-hx, -hz + c],
    ];
    const seg = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      return { p, q, len: Math.hypot(q[0] - p[0], q[1] - p[1]) };
    });
    const total = seg.reduce((a, s) => a + s.len, 0);
    let left = (((u % 1) + 1) % 1) * total;
    for (const s of seg) {
      if (left <= s.len) {
        const k = left / s.len;
        return { x: s.p[0] + (s.q[0] - s.p[0]) * k, z: s.p[1] + (s.q[1] - s.p[1]) * k, yaw: Math.atan2(s.q[0] - s.p[0], s.q[1] - s.p[1]) };
      }
      left -= s.len;
    }
    return { x: pts[0][0], z: pts[0][1], yaw: Math.PI / 2 };
  },
  controller: [0.46, 0, 0.56] as V3,
};

function trainTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "train_table";
  const h = D.train.h;
  put(g, G.bev(s.w, 0.05, s.d, 0.012), H.walnut(), [0, h - 0.025, 0], { name: "train.frame" });
  put(g, G.box(s.w - 0.08, 0.008, s.d - 0.08), H.felt(), [0, h + 0.004, 0], { name: "train.grass" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(g, G.bev(0.07, h - 0.05, 0.07, 0.008), H.walnut(), [sx * (s.w / 2 - 0.1), (h - 0.05) / 2, sz * (s.d / 2 - 0.1)], { name: "train.leg" });
  put(g, G.bev(s.w - 0.3, 0.02, s.d - 0.3, 0.004), H.oakDeep(), [0, 0.18, 0], { name: "train.shelf" });
  const y = h + 0.008;
  const n = 96;
  for (let k = 0; k < n; k++) {
    const a = TRAIN.track(k / n, s.w, s.d);
    put(g, G.box(0.07, 0.006, 0.014), H.walnut(), [a.x, y + 0.003, a.z], { name: "train.tie", rot: [0, a.yaw + Math.PI / 2, 0] });
  }
  for (let k = 0; k < 8; k++) {
    const a = TRAIN.track((k + 0.5) / 8, s.w, s.d);
    const b0 = TRAIN.track(k / 8 + 0.001, s.w, s.d);
    const b1 = TRAIN.track((k + 1) / 8 - 0.001, s.w, s.d);
    const len = Math.hypot(b1.x - b0.x, b1.z - b0.z);
    for (const side of [-1, 1]) {
      const ox = Math.cos(a.yaw) * 0.022 * side;
      const oz = -Math.sin(a.yaw) * 0.022 * side;
      put(g, G.box(0.006, 0.008, len + 0.006), H.steel(), [a.x + ox, y + 0.01, a.z + oz], { name: "train.rail", rot: [0, a.yaw, 0] });
    }
  }
  const hill = group(g, [-s.w / 2 + 0.4, y, 0], 0, "train.hill");
  put(hill, G.bev(0.44, 0.22, 0.62, 0.03), H.tone("#7f9a6e", 0.95), [0, 0.11, 0], { name: "hill.body" });
  put(hill, G.bev(0.3, 0.12, 0.44, 0.03), H.tone("#93ad80", 0.95), [0.02, 0.27, 0], { name: "hill.top" });
  put(hill, G.bev(0.12, 0.11, 0.02, 0.006), H.tone("#2c2b30", 0.8), [0.1, 0.055, 0.312], { name: "hill.tunnel" });
  const station = group(g, [0.25, y, -s.d / 2 + 0.11], 0, "train.station");
  put(station, G.bev(0.5, 0.03, 0.09, 0.006), H.tone("#c9c1b2", 0.8), [0, 0.015, 0], { name: "station.platform" });
  put(station, G.bev(0.2, 0.09, 0.06, 0.006), H.tone("#d2694e", 0.7), [0, 0.075, -0.01], { name: "station.house" });
  put(station, G.bev(0.24, 0.02, 0.09, 0.004), H.frame(), [0, 0.13, -0.01], { name: "station.roof" });
  for (const [tx, tz] of [[0.95, 0.45], [1.1, -0.3], [-0.5, 0.48], [0.05, 0.42]] as [number, number][]) {
    oct(g, 0.012, 0.06, H.walnut(), [tx, y + 0.03, tz], "train.tree.trunk");
    put(g, G.facet(0.0, 0.06, 0.16, 6), H.tone("#4e7a4d", 0.9), [tx, y + 0.13, tz], { name: "train.tree.crown" });
  }
  const set = group(g, [0, y + 0.016, 0], 0, "train.set");
  const colours = ["#2f3d63", "#c8453c", "#d1a23a"];
  for (let k = 0; k < D.train.cars; k++) {
    const car = group(set, [0, 0, 0], 0, `train.car.${k}`);
    put(car, G.bev(0.1, 0.05, 0.05, 0.006), H.tone(colours[k], 0.5), [0, 0.03, 0], { name: "car.body" });
    put(car, G.box(0.11, 0.008, 0.056), H.frame(), [0, 0.004, 0], { name: "car.chassis" });
    if (k === 0) {
      oct(car, 0.014, 0.03, H.frame(), [0.035, 0.07, 0], "car.stack");
      put(car, G.bev(0.04, 0.03, 0.052, 0.004), H.frame(), [-0.03, 0.07, 0], { name: "car.cab" });
    }
  }
  const ctl = group(g, [TRAIN.controller[0], h, s.d / 2 - 0.08], 0, "train.controller");
  put(ctl, G.bev(0.16, 0.05, 0.1, 0.01), H.frame(), [0, 0.025, 0], { name: "controller.box" });
  oct(ctl, 0.022, 0.02, H.tone("#c8453c", 0.4), [0.03, 0.06, 0], "controller.knob");
  put(ctl, G.box(0.03, 0.01, 0.016), H.tone("#d1a23a", 0.4), [-0.04, 0.054, 0], { name: "controller.switch" });
  return g;
}

export const PUZZLE = {
  board: [-0.12, D.table + FLUSH, 0.12] as V3,
  loose: [0.32, D.table, 0.22] as V3,
  bin: [0.34, D.table, -0.28] as V3,
  build: [0.06, D.table + FLUSH, -0.12] as V3,
};

function puzzleTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "puzzle_table";
  const top = table(g, s.w, s.d, D.table, H.oak(), H.walnut(), "puzzle");
  const P = D.puzzle;
  const [bw, bd] = P.board;
  const b = group(g, [PUZZLE.board[0], top, PUZZLE.board[2]], 0, "puzzle.board");
  put(b, G.box(bw, 0.008, bd), H.tone("#3c4a5c", 0.85), [0, 0.004, 0], { name: "board.base" });
  for (let k = 0; k < P.cols * P.rows; k++) {
    const i = k % P.cols;
    const j = Math.floor(k / P.cols);
    put(b, G.box(bw / P.cols - 0.004, 0.004, bd / P.rows - 0.004), H.tone("#888888", 0.7), [-bw / 2 + (i + 0.5) * (bw / P.cols), 0.010 + FLUSH, -bd / 2 + (j + 0.5) * (bd / P.rows)], { name: `puzzle.piece.${k}` }).visible = false;
  }
  const loose = group(g, PUZZLE.loose, 0, "puzzle.loose");
  for (let k = 0; k < 10; k++) put(loose, G.box(0.088, 0.004, 0.1), H.tone("#a6b4bf", 0.7), [((k * 37) % 11) / 55 - 0.09, 0.002 + (k % 3) * 0.0045, ((k * 53) % 13) / 65 - 0.09], { name: `puzzle.loose.${k}`, rot: [0, k * 0.7, 0] });
  const bin = group(g, PUZZLE.bin, 0, "blocks.bin");
  put(bin, G.box(0.26, 0.012, 0.2), H.tone("#3d6fb6", 0.6), [0, 0.006, 0], { name: "bin.floor" });
  for (const sz of [-1, 1]) put(bin, G.box(0.26, 0.08, 0.012), H.tone("#3d6fb6", 0.6), [0, 0.04, (sz * (0.2 - 0.012)) / 2], { name: "bin.side" });
  for (const sx of [-1, 1]) put(bin, G.box(0.012, 0.08, 0.176), H.tone("#3d6fb6", 0.6), [(sx * (0.26 - 0.012)) / 2, 0.04, 0], { name: "bin.side" });
  T.bricks.forEach((c, k) => put(bin, G.bev(0.06, 0.03, 0.03, 0.004), H.tone(c, 0.45), [-0.07 + (k % 3) * 0.07, 0.03 + Math.floor(k / 3) * 0.03, k % 2 ? 0.04 : -0.04], { name: "bin.brick", rot: [0, k * 0.4, 0] }));
  const build = group(g, [PUZZLE.build[0], top, PUZZLE.build[2]], 0, "blocks.build");
  put(build, G.box(0.24, 0.006, 0.24), H.tone("#4e9a5e", 0.7), [0, 0.003, 0], { name: "build.plate" });
  for (let k = 0; k < P.bricks; k++) put(build, G.bev(0.064, 0.032, 0.032, 0.004), H.tone("#888888", 0.45), [0, 0, 0], { name: `blocks.brick.${k}` }).visible = false;
  return g;
}

function puzzleChair(p: Placement): Extra[] {
  return [seatExtra(p, "hobby.chair.puzzle", 0, tuckedZ(p), Math.PI, () => diningChair(T.sage))];
}

export const BENCH_STATIONS = {
  workbench: { build: workbench, extras: benchStool },
  easel: { build: easel },
  train_table: { build: trainTable },
  puzzle_table: { build: puzzleTable, extras: puzzleChair },
};
