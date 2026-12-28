import * as THREE from "three";
import { G, group, planterPot, put, tree, mat } from "../kit";
import type { Size } from "../spec";
import { STUDIO_TONES as T } from "./dims";
import { P, squareCone } from "./models";

export function cornerPlant(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  const top = planterPot(g, w, 0.42, w, P.graphite(), { rim: P.oak(), name: "studio.plant.pot" });
  tree(g, [0, top, 0], 1.75, 0.5, 3);
  return g;
}

const POSTER = { w: 0.62, h: 0.86, y: 1.72, frame: 0.025 };

function figure(parent: THREE.Object3D, kind: number, tone: THREE.Material): void {
  const blocks: [number, number, number, number, number][][] = [
    [
      [0, 0.12, 0.05, 0.06, 0],
      [0, 0.0, 0.08, 0.2, 0],
      [-0.02, -0.17, 0.035, 0.18, 0.15],
      [0.11, -0.04, 0.2, 0.03, -0.25],
      [-0.08, 0.12, 0.13, 0.025, 0.6],
      [0.08, 0.12, 0.13, 0.025, -0.6],
    ],
    [
      [0, 0.13, 0.06, 0.06, 0],
      [0, 0.0, 0.1, 0.2, 0.1],
      [-0.06, -0.18, 0.04, 0.17, -0.3],
      [0.07, -0.18, 0.04, 0.17, 0.4],
      [-0.1, 0.06, 0.12, 0.03, -0.9],
      [0.12, 0.1, 0.14, 0.03, 0.5],
    ],
    [
      [-0.06, 0.13, 0.05, 0.06, 0],
      [0.06, 0.12, 0.05, 0.06, 0],
      [-0.06, 0.0, 0.08, 0.2, 0.08],
      [0.06, -0.01, 0.08, 0.2, -0.1],
      [0, 0.08, 0.12, 0.025, 0],
      [-0.1, -0.18, 0.035, 0.18, 0.3],
      [0.1, -0.18, 0.035, 0.18, -0.2],
    ],
  ];
  for (const [x, y, w, h, r] of blocks[kind % blocks.length]) put(parent, G.box(w, h, 0.006), tone, [x, y, 0.004], { name: "studio.poster.figure", rot: [0, 0, r], shadow: false });
}

export function studioWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  const len = s.w;
  const back = -s.d / 2;
  const h = 2.6;
  put(g, G.bev(len, h, 0.03), mat(T.mapleDeep, { rough: 0.7 }), [0, h / 2, back + 0.015], { name: "studio.wall.back" });
  for (let x = -len / 2 + 0.15; x < len / 2; x += 0.3) put(g, G.box(0.012, h - 0.3, 0.01), P.oak(), [x, h / 2, back + 0.035], { name: "studio.wall.slat", shadow: false });
  put(g, G.bev(len, 0.1, 0.04), P.graphite(), [0, 0.05, back + 0.04], { name: "studio.wall.kick" });
  const tones = [T.poster1, T.poster2, T.poster3];
  const accents = [P.neon(0.7), P.cyan(0.7), P.amber(0.7)];
  const n = 3;
  for (let k = 0; k < n; k++) {
    const x = -len / 2 + 0.42 + k * 0.78;
    if (x + POSTER.w / 2 > len / 2 - 0.05) break;
    const p = group(g, [x, POSTER.y, back + 0.05], 0, "studio.poster");
    put(p, G.bev(POSTER.w + 2 * POSTER.frame, POSTER.h + 2 * POSTER.frame, 0.02, 0.004), P.black(), [0, 0, 0], { name: "studio.poster.frame" });
    put(p, G.box(POSTER.w, POSTER.h, 0.004), mat(tones[k], { rough: 0.6 }), [0, 0, 0.011], { name: "studio.poster.paper", shadow: false });
    const fig = group(p, [0, 0.06, 0.013], 0, "studio.poster.art");
    figure(fig, k, accents[k]);
    put(p, G.box(POSTER.w * 0.7, 0.04, 0.004), accents[k], [0, -POSTER.h / 2 + 0.08, 0.014], { name: "studio.poster.title", shadow: false });
  }
  const shelfY = 1.12;
  const sx = len / 2 - 0.62;
  put(g, G.bev(1.0, 0.03, 0.2, 0.006), P.oak(), [sx, shelfY, back + 0.13], { name: "studio.shelf" });
  for (const x of [sx - 0.42, sx + 0.42]) put(g, G.bev(0.03, 0.1, 0.15), P.steelDeep(), [x, shelfY - 0.065, back + 0.125], { name: "studio.shelf.bracket" });
  const trophy = group(g, [sx - 0.3, shelfY + 0.015, back + 0.13], 0, "studio.trophy");
  put(trophy, G.bev(0.1, 0.04, 0.1, 0.006), P.black(), [0, 0.02, 0], { name: "studio.trophy.base" });
  put(trophy, G.bev(0.03, 0.12, 0.03, 0.004), P.gold(), [0, 0.1, 0], { name: "studio.trophy.stem" });
  put(trophy, G.bev(0.09, 0.07, 0.09, 0.008), P.gold(), [0, 0.19, 0], { name: "studio.trophy.cup" });
  const sp = group(g, [sx + 0.05, shelfY + 0.015, back + 0.13], 0, "studio.shelf.speaker");
  put(sp, G.bev(0.16, 0.22, 0.14, 0.01), P.black(), [0, 0.11, 0], { name: "studio.shelf.speaker.box" });
  squareCone(sp, [0, 0.1, 0.075], 0.11, "studio.shelf.speaker.cone");
  for (let k = 0; k < 3; k++) put(g, G.bev(0.22, 0.035, 0.16, 0.008), P.cloth([T.towelWhite, T.towelPink, T.towelBlue][k]), [sx + 0.32, shelfY + 0.033 + k * 0.036, back + 0.13], { name: "studio.shelf.towel" });
  const clip = group(g, [sx, 0.9 - 0.32, back + 0.05], 0, "studio.clipboard");
  put(clip, G.bev(0.24, 0.32, 0.012, 0.004), P.oakDeep(), [0, 0, 0], { name: "studio.clipboard.board" });
  put(clip, G.box(0.2, 0.26, 0.004), mat(T.towelWhite, { rough: 0.8 }), [0, -0.01, 0.008], { name: "studio.clipboard.sheet", shadow: false });
  for (let r = 0; r < 6; r++) put(clip, G.box(0.04 + ((r * 23) % 5) * 0.025, 0.008, 0.003), P.graphite(), [-0.06 + ((r * 13) % 3) * 0.015, 0.08 - r * 0.035, 0.011], { name: "studio.clipboard.count", shadow: false });
  put(clip, G.bev(0.08, 0.03, 0.02, 0.004), P.steel(), [0, 0.16, 0.01], { name: "studio.clipboard.clip" });
  return g;
}

export function waterStation(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  const d = s.d;
  put(g, G.bev(w - 0.04, 0.9, d - 0.06, 0.012), mat(T.foam, { rough: 0.4 }), [0, 0.45, 0], { name: "studio.water.body" });
  put(g, G.bev(w - 0.1, 0.02, 0.16, 0.004), P.steelDeep(), [0, 0.5, d / 2 - 0.08], { name: "studio.water.tray" });
  for (const [x, c] of [
    [-0.08, P.cyan(1.0)],
    [0.08, P.neon(1.0)],
  ] as [number, THREE.Material][])
    put(g, G.bev(0.05, 0.05, 0.03, 0.006), c, [x, 0.66, d / 2 - 0.02], { name: "studio.water.tap" });
  put(g, G.bev(0.26, 0.38, 0.26, 0.03), P.water(), [0, 1.09, 0], { name: "studio.water.jug" });
  put(g, G.bev(0.12, 0.04, 0.12, 0.008), P.waterDeep(), [0, 0.92, 0], { name: "studio.water.neck" });
  const rack = group(g, [0, 0, -d / 2 + 0.06], 0, "studio.bottles");
  const colors = [T.matPink, T.matBlue, T.matTeal, T.amber];
  for (const x of [-w / 2 + 0.035, w / 2 - 0.035]) put(rack, G.bev(0.03, 0.82, 0.03, 0.004), P.steel(), [x, 0.9 + 0.41, 0.0], { name: "studio.bottles.post" });
  put(rack, G.bev(w - 0.06, 0.03, 0.03, 0.004), P.steel(), [0, 1.72, 0.0], { name: "studio.bottles.top" });
  for (let r = 0; r < 2; r++) {
    put(rack, G.bev(w - 0.06, 0.02, 0.12, 0.004), P.steelDeep(), [0, 1.36 + r * 0.24, 0.04], { name: "studio.bottles.shelf" });
    for (let k = 0; k < 4; k++) {
      const x = -w / 2 + 0.1 + (k * (w - 0.2)) / 3;
      put(rack, G.bev(0.07, 0.18, 0.07, 0.012), mat(colors[(k + r) % 4], { rough: 0.4 }), [x, 1.46 + r * 0.24, 0.04], { name: "studio.bottles.bottle" });
    }
  }
  return g;
}

export function towelRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  const back = -s.d / 2;
  const len = w;
  for (const x of [-len / 2 + 0.04, len / 2 - 0.04]) {
    put(g, G.bev(0.04, 1.4, 0.04), P.steel(), [x, 0.7, back + 0.08], { name: "studio.towels.post" });
    put(g, G.bev(0.06, 0.03, s.d - 0.02), P.steelDeep(), [x, 0.015, 0], { name: "studio.towels.foot" });
  }
  for (const y of [1.36, 0.98]) put(g, G.bev(len - 0.04, 0.03, 0.03, 0.006), P.steel(), [0, y, back + 0.08], { name: "studio.towels.bar" });
  const tones = [T.towelWhite, T.towelPink, T.towelBlue];
  for (let k = 0; k < 3; k++) {
    const x = -len / 2 + 0.14 + k * ((len - 0.28) / 2);
    const y = k === 1 ? 0.98 : 1.36;
    put(g, G.bev(0.2, 0.44, 0.04, 0.008), P.cloth(tones[k]), [x, y - 0.2, back + 0.09], { name: "studio.towels.towel" });
    put(g, G.box(0.206, 0.02, 0.046), P.cloth(T.matGrey), [x, y - 0.36, back + 0.09], { name: "studio.towels.band", shadow: false });
  }
  return g;
}

export function towerSpeaker(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.06;
  const h = 1.12;
  put(g, G.bev(w + 0.04, 0.04, w + 0.04, 0.008), P.black(), [0, 0.02, 0], { name: "studio.tower.plinth" });
  put(g, G.bev(w, h, w, 0.014), P.black(), [0, 0.04 + h / 2, 0], { name: "studio.tower.box" });
  put(g, G.bev(w - 0.04, h - 0.06, 0.008), P.graphite(), [0, 0.04 + h / 2, w / 2 + 0.002], { name: "studio.tower.baffle" });
  for (const [y, sz] of [
    [0.3, 0.2],
    [0.6, 0.2],
    [0.92, 0.1],
  ] as [number, number][])
    squareCone(g, [0, y, w / 2 + 0.008], sz, "studio.tower.driver");
  put(g, G.box(0.03, 0.01, 0.004), P.cyan(1.4), [w / 2 - 0.05, h - 0.02, w / 2 + 0.008], { name: "studio.tower.led", shadow: false });
  return g;
}

export function stretchMats(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  const d = s.d;
  const mw = (w - 0.12) / 2;
  const tones = [T.matPink, T.matBlue];
  for (let k = 0; k < 2; k++) {
    const x = -w / 2 + 0.04 + mw / 2 + k * (mw + 0.04);
    put(g, G.bev(mw, 0.022, d - 0.04, 0.004), mat(tones[k], { rough: 0.85 }), [x, 0.011, 0], { name: "studio.mat" });
  }
  const roll = put(g, G.facet(0.07, 0.07, mw * 0.9, 8), mat(T.foam, { rough: 0.9 }), [-w / 2 + 0.04 + mw / 2, 0.092, -d / 2 + 0.25], { name: "studio.roller" });
  roll.rotation.z = Math.PI / 2;
  for (const [x, z, c] of [
    [w / 2 - 0.25, d / 2 - 0.25, T.matTeal],
    [w / 2 - 0.42, d / 2 - 0.25, T.matTeal],
  ] as [number, number, string][])
    put(g, G.bev(0.14, 0.09, 0.22, 0.012), mat(c, { rough: 0.8 }), [x, 0.067, z], { name: "studio.block" });
  put(g, G.bev(0.3, 0.012, 0.06, 0.004), P.neon(0.5), [w / 2 - 0.3, 0.028, -d / 2 + 0.3], { name: "studio.band" });
  return g;
}

export function matRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w;
  const d = s.d;
  put(g, G.bev(w, 0.04, d, 0.008), P.oakDeep(), [0, 0.02, 0], { name: "studio.rack.base" });
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) put(g, G.bev(0.04, 0.7, d - 0.04), P.oak(), [x, 0.39, 0], { name: "studio.rack.side" });
  put(g, G.bev(w - 0.06, 0.03, 0.04), P.oak(), [0, 0.6, 0], { name: "studio.rack.rail" });
  const tones = [T.matPink, T.matBlue, T.matTeal, T.matGrey, T.matPink];
  for (let k = 0; k < 5; k++) {
    const x = -w / 2 + 0.1 + (k * (w - 0.2)) / 4;
    put(g, G.facet(0.055, 0.055, 0.62, 8), mat(tones[k], { rough: 0.85 }), [x, 0.35, -0.04 + (k % 2) * 0.06], { name: "studio.rack.mat" });
  }
  return g;
}

export function studioStool(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(s.w, s.d) - 0.04;
  const h = 0.5;
  for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, G.bev(0.04, h - 0.05, 0.04, 0.006), P.steel(), [(x * (w - 0.08)) / 2, (h - 0.05) / 2, (z * (w - 0.08)) / 2], { name: "studio.stool.leg" });
  for (const r of [0, Math.PI / 2]) put(g, G.bev(w - 0.06, 0.02, 0.02, 0.004), P.steelDeep(), [0, 0.18, 0], { name: "studio.stool.rung", rot: [0, r, 0] });
  put(g, G.bev(w, 0.06, w, 0.016), P.cushion(), [0, h - 0.03, 0], { name: "studio.stool.seat" });
  return g;
}

export function stretchCorner(s: Size): THREE.Group {
  const root = new THREE.Group();
  const w = s.w;
  const d = s.d;
  const floor = 0.02;
  put(root, G.bev(w - 0.02, floor, d - 0.02, 0.004), mat(T.matGrey, { rough: 0.95 }), [0, floor / 2, 0], { name: "studio.corner.floor" });
  const g = group(root, [0, floor, 0], 0, "studio.corner");
  const crate = group(g, [-w / 2 + 0.32, 0, -d / 2 + 0.3], 0, "studio.crate");
  put(crate, G.bev(0.56, 0.36, 0.46, 0.01), P.oak(), [0, 0.18, 0], { name: "studio.crate.box" });
  for (let k = 0; k < 4; k++) put(crate, G.box(0.58, 0.02, 0.012), P.oakDeep(), [0, 0.06 + k * 0.08, 0.232], { name: "studio.crate.slat", shadow: false });
  for (let k = 0; k < 3; k++) {
    const r = put(crate, G.facet(0.065, 0.065, 0.5, 8), mat([T.foam, T.matBlue, T.matPink][k], { rough: 0.9 }), [0, 0.4, -0.13 + k * 0.13], { name: "studio.crate.roller" });
    r.rotation.z = Math.PI / 2;
  }
  const tones = [T.matGrey, T.matTeal, T.matPink, T.matBlue];
  for (let k = 0; k < 4; k++) put(g, G.bev(0.62, 0.03, 0.5, 0.006), mat(tones[k], { rough: 0.85 }), [w / 2 - 0.4, 0.015 + k * 0.032, -d / 2 + 0.32], { name: "studio.stack.mat" });
  for (const [x, z] of [
    [-w / 2 + 0.3, d / 2 - 0.3],
    [-w / 2 + 0.66, d / 2 - 0.34],
  ] as [number, number][])
    put(g, G.bev(0.3, 0.06, 0.22, 0.014), mat(T.matTeal, { rough: 0.8 }), [x, 0.03, z], { name: "studio.pad" });
  const bell = group(g, [w / 2 - 0.36, 0, d / 2 - 0.3], 0, "studio.kettlebell");
  put(bell, G.bev(0.18, 0.16, 0.18, 0.02), P.black(), [0, 0.08, 0], { name: "studio.kettlebell.body" });
  put(bell, G.bev(0.14, 0.03, 0.03, 0.006), P.black(), [0, 0.2, 0], { name: "studio.kettlebell.grip" });
  for (const x of [-0.06, 0.06]) put(bell, G.bev(0.03, 0.06, 0.03, 0.006), P.black(), [x, 0.175, 0], { name: "studio.kettlebell.horn" });
  return root;
}
