import * as THREE from "three";
import { G, M, block, mat, put } from "../kit";
import type { ModelSpec, Size } from "../spec";
import { TONES } from "../../scene/theme";
import { CARE_PROPS, clipper, compact, makeupBrush, perfumeBottle, polishBottle } from "../../fx/props/care";

const T = TONES.care;

export const VANITY = {
  top: 0.77,
  slab: 0.032,
  depth: 0.42,
  width: 0.96,
  wall: 0.012,
  apron: 0.082,
  leg: 0.016,
  inset: 0.065,
  rug: 0.32,
  tray: { h: 0.008, sit: 0.009 },
  stool: { r: 0.16, h: 0.47, back: 0.175, legs: 0.36 },
  mirror: { w: 0.6, h: 0.66, rise: 0.1, back: 0.06, frame: 0.024, t: 0.022, step: 0.12, stepW: 0.62, bulbs: 4, bulb: 0.018 },
  spots: {
    cup: [0.0, 0.09] as [number, number],
    perfume: [-0.282, 0.24] as [number, number],
    polish: [-0.141, 0.22] as [number, number],
    clipper: [-0.424, 0.08] as [number, number],
    compact: [0.184, 0.1] as [number, number],
    vase: [0.41, 0.32] as [number, number],
    dish: [0.38, 0.22] as [number, number],
  },
};

export type VanityGeo = { width: number; mirror: number; back: number; front: number; stool: number; spot(name: keyof typeof VANITY.spots): [number, number] };

export function vanityGeo(w: number, d: number): VanityGeo {
  const width = Math.min(VANITY.width, w - 0.02);
  const back = d / 2 - VANITY.wall;
  const front = back - VANITY.depth;
  const stool = -d / 2 + VANITY.stool.back;
  const scale = width / VANITY.width;
  return {
    width,
    mirror: Math.min(VANITY.mirror.w, width - 0.16),
    back,
    front,
    stool,
    spot(name) {
      const [x, z] = VANITY.spots[name];
      return [x * scale, front + z];
    },
  };
}

function table(g: THREE.Group, geo: VanityGeo): void {
  const V = VANITY;
  const lacquer = mat(T.lacquer, { rough: 0.32 });
  const brassM = mat(T.brass, { rough: 0.32, metal: 0.4 });
  const z = (geo.back + geo.front) / 2;
  const W = geo.width;
  block(g, W, V.slab, V.depth, mat(T.marble, { rough: 0.18 }), [0, V.top - V.slab, z], { name: "dresser.top" });
  block(g, W + 0.004, 0.006, V.depth + 0.004, brassM, [0, V.top - V.slab - 0.006, z], { sharp: true, name: "dresser.edge" });
  for (const [x, w] of [
    [-0.25 * W, 0.012],
    [0.08 * W, 0.008],
    [0.3 * W, 0.01],
  ] as [number, number][])
    put(g, G.box(w, 0.001, V.depth * 0.9), mat(T.vein, { rough: 0.2 }), [x, V.top + 0.0005, z], { rot: [0, 0.35 + x, 0], name: "dresser.vein", shadow: false });
  const apronY = V.top - V.slab - 0.006 - V.apron;
  block(g, W - 0.03, V.apron, V.depth - 0.04, lacquer, [0, apronY, z + 0.01], { name: "dresser.apron" });
  const dw = (W - 0.08) / 2;
  for (const sx of [-1, 1]) {
    block(g, dw - 0.012, V.apron - 0.018, 0.01, lacquer, [sx * (dw / 2 + 0.006), apronY + 0.009, geo.front + 0.012], { name: "dresser.drawer" });
    block(g, 0.07, 0.012, 0.012, brassM, [sx * (dw / 2 + 0.006), apronY + V.apron / 2 - 0.006, geo.front + 0.004], { name: "dresser.pull" });
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const lz = sz < 0 ? geo.front + V.inset : geo.back - 0.03;
      const x = sx * (W / 2 - V.inset);
      block(g, V.leg * 2, apronY - 0.012, V.leg * 2, brassM, [x, 0.012, lz], { name: "dresser.leg" });
      block(g, V.leg * 2.4, 0.012, V.leg * 2.4, M.dark(), [x, 0, lz], { name: "dresser.foot" });
    }
  block(g, W - 0.2, 0.01, 0.012, M.glow(T.bulb, 0.6), [0, apronY - 0.012, geo.front + 0.03], { name: "glow.dresser" });
}

function mirror(g: THREE.Group, geo: VanityGeo): void {
  const V = VANITY;
  const Mi = { ...V.mirror, w: geo.mirror };
  const brassM = mat(T.brass, { rough: 0.32, metal: 0.4 });
  const glass = mat(T.mirror, { rough: 0.05, metal: 0.55, opacity: 0.3, side: THREE.DoubleSide });
  const pivot = new THREE.Group();
  pivot.position.set(0, V.top + Mi.rise, geo.back - Mi.back);
  pivot.rotation.x = -0.06;
  pivot.name = "dresser.mirror";
  g.add(pivot);
  const f = Mi.frame;
  const tw = Mi.w * Mi.stepW;
  const frame = (w: number, h: number, y: number) => {
    for (const sx of [-1, 1]) put(pivot, G.bev(f, h, Mi.t, 0.004), brassM, [sx * (w / 2 + f / 2), y + h / 2, 0], { name: "dresser.mirror.frame" });
    put(pivot, G.bev(w + 2 * f, f, Mi.t, 0.004), brassM, [0, y + h + f / 2, 0], { name: "dresser.mirror.frame" });
  };
  put(pivot, G.bev(Mi.w + 2 * f, f, Mi.t, 0.004), brassM, [0, -f / 2, 0], { name: "dresser.mirror.frame" });
  frame(Mi.w, Mi.h, 0);
  frame(tw, Mi.step, Mi.h + f);
  put(pivot, G.box(Mi.w - 0.002, Mi.h - 0.002, 0.004), glass, [0, Mi.h / 2, -Mi.t / 2 + 0.004], { name: "dresser.mirror.glass" });
  put(pivot, G.box(tw - 0.002, Mi.step + f - 0.002, 0.004), glass, [0, Mi.h + (Mi.step + f) / 2, -Mi.t / 2 + 0.004], { name: "dresser.mirror.glass" });
  const glint = mat(T.glint, { rough: 0.1, glow: 0.25, opacity: 0.3 });
  put(pivot, G.plane(0.05, Mi.h * 0.6), glint, [-Mi.w * 0.22, Mi.h * 0.42, -Mi.t / 2 - 0.0005], { rot: [0, Math.PI, 0.45], name: "dresser.mirror.glint", shadow: false });
  put(pivot, G.plane(0.022, Mi.h * 0.45), glint, [-Mi.w * 0.08, Mi.h * 0.4, -Mi.t / 2 - 0.0005], { rot: [0, Math.PI, 0.45], name: "dresser.mirror.glint", shadow: false });
  const bulb = M.glow(T.bulb, 1.5);
  const bz = -Mi.t / 2 - 0.006;
  for (const sx of [-1, 1])
    for (let k = 0; k < Mi.bulbs; k++) put(pivot, G.sphere(Mi.bulb, 12, 8), bulb, [sx * (Mi.w / 2 + f / 2), ((k + 0.5) / Mi.bulbs) * Mi.h, bz], { name: "glow.dresser.bulb", shadow: false });
  for (const sx of [-1, 0, 1]) put(pivot, G.sphere(Mi.bulb, 12, 8), bulb, [sx * tw * 0.35, Mi.h + f + Mi.step + f / 2, bz], { name: "glow.dresser.bulb", shadow: false });
  for (const sx of [-1, 1]) {
    block(g, 0.018, Mi.rise + 0.02, 0.018, brassM, [sx * (Mi.w / 2 - 0.04), V.top, geo.back - Mi.back], { name: "dresser.mirror.post" });
    block(g, 0.06, 0.008, 0.06, brassM, [sx * (Mi.w / 2 - 0.04), V.top, geo.back - Mi.back], { name: "dresser.mirror.foot" });
  }
}

function stool(g: THREE.Group, geo: VanityGeo): void {
  const S = VANITY.stool;
  const velvet = mat(T.velvet, { rough: 0.88 });
  const deep = mat(T.velvetDeep, { rough: 0.9 });
  const brassM = mat(T.brass, { rough: 0.32, metal: 0.4 });
  const at = geo.stool;
  const side = 2 * S.r;
  const seatH = S.h - S.legs;
  block(g, side, seatH * 0.6, side, deep, [0, S.legs, at], { name: "dresser.stool.base" });
  block(g, side - 0.008, seatH * 0.4, side - 0.008, velvet, [0, S.legs + seatH * 0.6, at], { r: 0.02, name: "dresser.stool.seat" });
  block(g, side - 0.04, 0.014, side - 0.04, velvet, [0, S.h - 0.006, at], { r: 0.01, name: "dresser.stool.cushion" });
  block(g, side + 0.004, 0.008, side + 0.004, brassM, [0, S.legs, at], { sharp: true, name: "dresser.stool.ring" });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) block(g, 0.024, S.legs, 0.024, brassM, [sx * (S.r - 0.03), 0, at + sz * (S.r - 0.03)], { name: "dresser.stool.leg" });
}

function props(g: THREE.Group, geo: VanityGeo): void {
  const V = VANITY;
  const top = V.top;
  const brassM = mat(T.brass, { rough: 0.32, metal: 0.4 });
  const place = (o: THREE.Object3D, name: keyof typeof V.spots, y = top, yaw = 0, part = "") => {
    const [x, z] = geo.spot(name);
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    o.name = part || `dresser.${name}`;
    g.add(o);
    return o;
  };
  const [tx, tz] = geo.spot("perfume");
  const [ux, uz] = geo.spot("polish");
  const trayW = Math.abs(ux - tx) + 0.09;
  const trayX = (tx + ux) / 2;
  const trayZ = (tz + uz) / 2;
  block(g, trayW, V.tray.h, 0.1, mat(T.mirror, { rough: 0.06, metal: 0.6 }), [trayX, top, trayZ], { name: "dresser.tray" });
  block(g, trayW + 0.004, 0.004, 0.104, brassM, [trayX, top, trayZ], { sharp: true, name: "dresser.tray" });
  place(perfumeBottle("dresser.perfume"), "perfume", top + V.tray.sit, 0.25);
  place(polishBottle("dresser.polish"), "polish", top + V.tray.sit, -0.2);
  place(clipper("dresser.clipper"), "clipper", top + CARE_PROPS.clipper.t * 0.6, 0.9);
  const [cx, cz] = geo.spot("cup");
  block(g, 0.064, 0.1, 0.064, mat(T.lacquer, { rough: 0.25 }), [cx, top, cz], { name: "dresser.cup" });
  block(g, 0.068, 0.006, 0.068, brassM, [cx, top + 0.1, cz], { sharp: true, name: "dresser.cup" });
  const tilt = [
    [0.014, 0.0, 0.28, -0.1],
    [-0.012, 0.01, -0.22, 0.12],
    [0.0, -0.012, 0.05, -0.25],
  ];
  tilt.forEach(([dx, dz, rz, rx], i) => {
    const b = makeupBrush(i === 0 ? "dresser.brush.mine" : "dresser.brush", false);
    b.position.set(cx + dx, top + 0.085, cz + dz);
    b.rotation.set(-Math.PI / 2 + rx, 0, rz);
    b.name = i === 0 ? "dresser.brush.mine" : "dresser.brush";
    g.add(b);
  });
  place(compact("dresser.compact"), "compact", top, Math.PI + 0.3);
  const [vx, vz] = geo.spot("vase");
  block(g, 0.05, 0.12, 0.05, mat(T.glassPink, { rough: 0.1, opacity: 0.7 }), [vx, top, vz], { name: "dresser.vase" });
  for (const [dx, h, lean] of [
    [0, 0.2, 0.05],
    [0.012, 0.17, -0.2],
    [-0.01, 0.15, 0.3],
  ] as [number, number, number][]) {
    put(g, G.box(0.004, h, 0.004), mat(T.stem, { rough: 0.7 }), [vx + dx + Math.sin(lean) * h * 0.25, top + 0.1 + h / 2, vz], { rot: [0, 0, -lean], name: "dresser.flower" });
    put(g, G.bev(0.03, 0.026, 0.03, 0.006), mat(T.flower, { rough: 0.7 }), [vx + dx + Math.sin(lean) * h * 0.55, top + 0.1 + h, vz], { rot: [0, 0.6, 0], name: "dresser.flower" });
  }
  const [dx, dz] = geo.spot("dish");
  block(g, 0.1, 0.014, 0.08, brassM, [dx, top, dz], { name: "dresser.dish" });
  block(g, 0.07, 0.004, 0.05, mat(T.velvetDeep, { rough: 0.9 }), [dx, top + 0.012, dz], { sharp: true, name: "dresser.dish" });
  put(g, G.sphere(0.006, 10, 8), mat(T.pearl, { rough: 0.15, metal: 0.3 }), [dx + 0.018, top + 0.022, dz + 0.01], { name: "dresser.dish.pearl" });
  put(g, G.sphere(0.006, 10, 8), mat(T.pearl, { rough: 0.15, metal: 0.3 }), [dx - 0.012, top + 0.022, dz - 0.008], { name: "dresser.dish.pearl" });
}

function vanity(s: Size): THREE.Group {
  const g = new THREE.Group();
  const geo = vanityGeo(s.w, s.d);
  table(g, geo);
  mirror(g, geo);
  stool(g, geo);
  props(g, geo);
  put(g, G.box(VANITY.rug * 2, 0.004, VANITY.rug * 2), mat(T.velvetDeep, { rough: 0.95, opacity: 0.35 }), [0, 0.002, geo.stool + 0.16], { name: "rug.vanity", shadow: false });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  vanity: { build: vanity },
};

export const DECOR: Record<string, ModelSpec> = {};
