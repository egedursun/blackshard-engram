import * as THREE from "three";
import { FLUSH, G, group, put, type V3 } from "../kit";
import { diningChair, seatExtra, tuckedZ } from "../furniture";
import type { Extra, Placement, Size } from "../spec";
import { HOBBY_DIMS as D, HOBBY_TONES as T } from "./rules";
import { H, oct, table, yarnBall } from "./parts";

export const CRAFT = {
  work: [0, D.table + D.mat + FLUSH, 0.1] as V3,
  basket: [-0.66, D.table, -0.12] as V3,
  spools: [0.58, D.table, -0.24] as V3,
  beads: [0.62, D.table, 0.02] as V3,
  ink: [0.38, D.table, -0.2] as V3,
  papers: [-0.3, D.table, -0.24] as V3,
};

function craftTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "craft_table";
  const top = table(g, s.w, s.d, D.table, H.oak(), H.walnut(), "craft");
  const [mw, md] = D.craft.mat;
  put(g, G.box(mw, D.mat, md), H.felt(), [CRAFT.work[0], top + D.mat / 2, CRAFT.work[2]], { name: "craft.mat" });
  const b = group(g, CRAFT.basket, 0, "craft.basket");
  const [bw, bh, bd] = D.craft.basket;
  put(b, G.box(bw, 0.012, bd), H.walnut(), [0, 0.006, 0], { name: "basket.floor" });
  for (const sz of [-1, 1]) put(b, G.box(bw, bh, 0.012), H.oakDeep(), [0, bh / 2, (sz * (bd - 0.012)) / 2], { name: "basket.side" });
  for (const sx of [-1, 1]) put(b, G.box(0.012, bh, bd - 0.024), H.oakDeep(), [(sx * (bw - 0.012)) / 2, bh / 2, 0], { name: "basket.side" });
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
    put(bd2, G.box(0.05, 0.004, 0.05), H.tone(T.yarn[i % T.yarn.length], 0.4), [x, 0.022, z], { name: "beads.bead" });
  }
  const ink = group(g, CRAFT.ink, 0, "craft.ink");
  oct(ink, 0.03, 0.05, H.ink(), [0, 0.025, 0], "ink.pot");
  put(ink, G.box(0.09, 0.012, 0.03), H.walnut(), [0.08, 0.006, 0], { name: "ink.rest" });
  put(ink, G.box(0.13, 0.008, 0.008), H.ink(), [0.08, 0.017, 0], { name: "ink.brush.rest", rot: [0, 0.2, 0] });
  const pp = group(g, CRAFT.papers, 0, "craft.papers");
  T.paperStack.forEach((c, k) => put(pp, G.box(0.15, 0.004, 0.15), H.tone(c, 0.8), [0, 0.002 + k * 0.004, 0], { name: "papers.sheet", rot: [0, k * 0.09, 0] }));
  return g;
}

function craftChair(p: Placement): Extra[] {
  return [seatExtra(p, "hobby.chair.craft", 0, tuckedZ(p), Math.PI, () => diningChair(T.indigo))];
}

export const CRAFT_STATIONS = { craft_table: { build: craftTable, extras: craftChair } };
