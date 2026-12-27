import * as THREE from "three";
import { FLUSH, G, group, mat, put, type V3 } from "../kit";
import { diningChair, seatExtra } from "../furniture";
import type { Extra, Placement, Size } from "../spec";
import { HOBBY_DIMS as D, HOBBY_TONES as T } from "./rules";
import { H, oct, table, yarnBall } from "./parts";
import { HOBBY_THEME as HT } from "../../scene/theme-hobby";

export const CRAFT = {
  work: [0, D.table + D.mat + FLUSH, 0.18] as V3,
  basket: [-0.66, D.table, -0.12] as V3,
  spools: [0.58, D.table, -0.24] as V3,
  beads: [0.66, D.table, -0.02] as V3,
  ink: [0.43, D.table, 0.32] as V3,
  dish: [0.37, D.table, 0.24] as V3,
  papers: [-0.44, D.table, 0.25] as V3,
  tint: { work: HT.detail.craftWork, accent: HT.detail.craftAccent, ink: HT.detail.craftInk },
  sheet: [0.34, 0.24] as [number, number],
  strokes: { rows: 3, cols: 6 },
  cloth: [0.3, 0.2] as [number, number],
  stitches: 12,
  beadsOn: 13,
  necklace: { rx: 0.12, rz: 0.09 },
  folds: 4,
};

export const CRAFT_WORK = {
  sheet: (): V3 => [CRAFT.work[0] - 0.02, CRAFT.work[1], CRAFT.work[2] + 0.08],
  stroke: (k: number): V3 => {
    const S = CRAFT.strokes;
    const [sw, sh] = CRAFT.sheet;
    const c = k % S.cols;
    const r = Math.floor(k / S.cols);
    const [x0, y0, z0] = CRAFT_WORK.sheet();
    return [x0 - sw / 2 + 0.05 + c * ((sw - 0.1) / (S.cols - 1)), y0 + 0.003, z0 - sh / 2 + 0.06 + r * ((sh - 0.12) / (S.rows - 1))];
  },
  cloth: (): V3 => [CRAFT.work[0], CRAFT.work[1], CRAFT.work[2] + 0.02],
  stitch: (k: number): V3 => {
    const [x0, y0, z0] = CRAFT_WORK.cloth();
    const [cw] = CRAFT.cloth;
    return [x0 - cw / 2 + 0.04 + (k * (cw - 0.08)) / (CRAFT.stitches - 1), y0 + 0.004, z0 + 0.02];
  },
  bead: (k: number): V3 => {
    const N = CRAFT.necklace;
    const a = Math.PI * (0.1 + (0.8 * k) / (CRAFT.beadsOn - 1));
    return [CRAFT.work[0] - Math.cos(a) * N.rx, CRAFT.work[1] + 0.012, CRAFT.work[2] - 0.04 + Math.sin(a) * N.rz];
  },
  fold: (k: number): V3 => [CRAFT.work[0] + 0.12 + k * 0.05, CRAFT.work[1], CRAFT.work[2] + 0.12],
};

function craftTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "craft_table";
  const top = table(g, s.w, s.d, D.table, H.oak(), H.walnut(), "craft");
  const [mw, md] = D.craft.mat;
  put(g, G.bev(mw, D.mat, md), H.felt(), [CRAFT.work[0], top + D.mat / 2, CRAFT.work[2]], { name: "craft.mat" });
  const b = group(g, CRAFT.basket, 0, "craft.basket");
  const [bw, bh, bd] = D.craft.basket;
  put(b, G.bev(bw - 0.026, 0.012, bd - 0.026), H.walnut(), [0, 0.007, 0], { name: "basket.floor" });
  for (const sz of [-1, 1]) put(b, G.bev(bw, bh, 0.012), H.oakDeep(), [0, bh / 2, (sz * (bd - 0.012)) / 2], { name: "basket.side" });
  for (const sx of [-1, 1]) put(b, G.bev(0.012, bh, bd - 0.024), H.oakDeep(), [(sx * (bw - 0.012)) / 2, bh / 2, 0], { name: "basket.side" });
  T.yarn.slice(0, 4).forEach((c, k) => yarnBall(b, 0.045, H.tone(c, 0.95), [-0.09 + (k % 2) * 0.1 + (k > 1 ? 0.05 : 0), 0.05 + (k > 1 ? 0.05 : 0), k % 2 ? 0.04 : -0.04], "craft.yarn.ball"));
  const sp = group(g, CRAFT.spools, 0, "craft.spools");
  put(sp, G.bev(0.26, 0.02, 0.1, 0.004), H.walnut(), [0, 0.01, 0], { name: "spool.rack" });
  T.yarn.forEach((c, k) => {
    const x = -0.1 + k * 0.05;
    oct(sp, 0.016, 0.05, H.tone(c, 0.8), [x, 0.045, 0], "spool.thread");
    oct(sp, 0.021, 0.006, H.oakDeep(), [x, 0.023, 0], "spool.rim");
    oct(sp, 0.021, 0.006, H.oakDeep(), [x, 0.073, 0], "spool.rim");
  });
  const bd2 = group(g, CRAFT.beads, 0, "craft.beads");
  put(bd2, G.bev(0.22, 0.02, 0.16, 0.004), H.oakDeep(), [0, 0.01, 0], { name: "beads.tray" });
  for (let i = 0; i < 6; i++) {
    const x = -0.07 + (i % 3) * 0.07;
    const z = i < 3 ? -0.035 : 0.035;
    put(bd2, G.bev(0.05, 0.004, 0.05), H.tone(T.yarn[i % T.yarn.length], 0.4), [x, 0.022, z], { name: "beads.bead" });
  }
  const ink = group(g, CRAFT.ink, 0, "craft.ink");
  oct(ink, 0.03, 0.05, H.ink(), [0, 0.025, 0], "ink.pot");
  put(ink, G.bev(0.09, 0.012, 0.03), H.walnut(), [0.08, 0.006, 0], { name: "ink.rest" });
  put(ink, G.bev(0.13, 0.008, 0.008), H.ink(), [0.08, 0.017, 0], { name: "ink.brush.rest", rot: [0, 0.2, 0] });
  const dish = group(g, CRAFT.dish, 0, "craft.dish");
  put(dish, G.bev(0.1, 0.016, 0.08, 0.004), H.tone(HT.detail.dish, 0.4), [0, 0.008, 0], { name: "dish.body" });
  for (let i = 0; i < 5; i++) put(dish, G.bev(0.012, 0.012, 0.012), H.tone(T.yarn[i % T.yarn.length], 0.35), [-0.03 + i * 0.015, 0.022, (i % 2) * 0.016 - 0.008], { name: "dish.bead" });
  const work = mat(CRAFT.tint.work, { rough: 0.85 });
  const accent = mat(CRAFT.tint.accent, { rough: 0.6 });
  const ink2 = mat(CRAFT.tint.ink, { rough: 0.4 });
  const [sw, sh] = CRAFT.sheet;
  const sheet = put(g, G.bev(sw, 0.002, sh), H.paper(), [CRAFT_WORK.sheet()[0], CRAFT_WORK.sheet()[1] + 0.001, CRAFT_WORK.sheet()[2]], { name: "craft.sheet" });
  sheet.visible = false;
  for (let k = 0; k < CRAFT.strokes.rows * CRAFT.strokes.cols; k++) {
    const m = put(g, G.bev(0.026, 0.0012, 0.04), ink2, CRAFT_WORK.stroke(k), { name: `craft.stroke.${k}`, rot: [0, ((k * 37) % 7) * 0.06 - 0.18, 0] });
    m.visible = false;
  }
  const [cw, cd] = CRAFT.cloth;
  const cloth = put(g, G.bev(cw, 0.003, cd), work, [CRAFT_WORK.cloth()[0], CRAFT_WORK.cloth()[1] + 0.0015, CRAFT_WORK.cloth()[2]], { name: "craft.cloth" });
  cloth.visible = false;
  for (let k = 0; k < CRAFT.stitches; k++) {
    const m = put(g, G.bev(0.014, 0.0012, 0.004), accent, CRAFT_WORK.stitch(k), { name: `craft.stitch.${k}` });
    m.visible = false;
  }
  const wire = group(g, [0, 0, 0], 0, "craft.wire");
  const seg = 16;
  for (let k = 0; k < seg; k++) {
    const a = CRAFT_WORK.bead((k / (seg - 1)) * (CRAFT.beadsOn - 1));
    const b = CRAFT_WORK.bead(((k + 1) / (seg - 1)) * (CRAFT.beadsOn - 1));
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (k < seg - 1) put(wire, G.bev(len + 0.002, 0.002, 0.0025), H.tone(HT.detail.wire, 0.3), [(a[0] + b[0]) / 2, CRAFT.work[1] + 0.001, (a[2] + b[2]) / 2], { name: "wire.seg", rot: [0, Math.atan2(b[0] - a[0], b[2] - a[2]) + Math.PI / 2, 0] });
  }
  wire.visible = false;
  for (let k = 0; k < CRAFT.beadsOn; k++) {
    const m = put(g, G.sphere(0.012), k % 3 === 1 ? accent : work, CRAFT_WORK.bead(k), { name: `craft.bead.${k}` });
    m.visible = false;
  }
  for (let k = 0; k < CRAFT.folds; k++) {
    const f = group(g, CRAFT_WORK.fold(k), 0.3 * k, `craft.fold.${k}`);
    put(f, G.facetPrism("craft-fold", [[-0.018, 0], [0.018, 0], [0, 0.03]], 0.024), work, [0, 0, 0], { name: "fold.body" });
    put(f, G.facetPrism("craft-fold-wing", [[0, 0], [0.024, 0.0], [-0.008, 0.026]], 0.003), accent, [0, 0.012, 0.0], { name: "fold.wing", rot: [-0.6, 0, 0] });
    f.visible = false;
  }
  const pp = group(g, CRAFT.papers, 0, "craft.papers");
  T.paperStack.forEach((c, k) => put(pp, G.bev(0.15, 0.004, 0.15), H.tone(c, 0.8), [0, 0.002 + k * 0.004, 0], { name: "papers.sheet", rot: [0, k * 0.09, 0] }));
  return g;
}

function craftChair(p: Placement): Extra[] {
  return [seatExtra(p, "hobby.chair.craft", 0, p.d / 2 + D.craft.chairGap, Math.PI, () => diningChair(T.indigo))];
}

export const CRAFT_STATIONS = { craft_table: { build: craftTable, extras: craftChair } };
