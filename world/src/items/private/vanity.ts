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
  stool: { r: 0.17, h: 0.47, back: 0.175, legs: 0.36 },
  mirror: { w: 0.6, h: 0.8, rise: 0.1, back: 0.06, frame: 0.022, t: 0.022, bulbs: 13, bulb: 0.018 },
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

function archPath<T extends THREE.Path>(p: T, w: number, h: number, y = 0): T {
  const r = w / 2;
  p.moveTo(-r, y);
  p.lineTo(r, y);
  p.lineTo(r, y + h - r);
  p.absarc(0, y + h - r, r, 0, Math.PI, false);
  p.lineTo(-r, y);
  return p;
}

function archShape(w: number, h: number): THREE.Shape {
  return archPath(new THREE.Shape(), w, h);
}

function archRing(w: number, h: number, band: number): THREE.Shape {
  const s = archPath(new THREE.Shape(), w + 2 * band, h + band, -band);
  s.holes.push(archPath(new THREE.Path(), w, h));
  return s;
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
    put(g, G.cyl(0.006, 0.006, 0.07, 12), brassM, [sx * (dw / 2 + 0.006), apronY + V.apron / 2, geo.front + 0.004], { rot: [0, 0, Math.PI / 2], name: "dresser.pull" });
  }
  const legH = apronY;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const lz = sz < 0 ? geo.front + V.inset : geo.back - 0.03;
      put(g, G.cyl(V.leg, V.leg * 0.55, legH, 14), brassM, [sx * (W / 2 - V.inset), legH / 2, lz], { name: "dresser.leg" });
      put(g, G.cyl(V.leg * 0.75, V.leg * 0.75, 0.01, 12), M.dark(), [sx * (W / 2 - V.inset), 0.005, lz], { name: "dresser.foot" });
    }
  block(g, W - 0.2, 0.01, 0.012, M.glow(T.bulb, 0.6), [0, apronY - 0.012, geo.front + 0.03], { name: "glow.dresser" });
}

function mirror(g: THREE.Group, geo: VanityGeo): void {
  const V = VANITY;
  const Mi = { ...V.mirror, w: geo.mirror };
  const brassM = mat(T.brass, { rough: 0.32, metal: 0.4 });
  const pivot = new THREE.Group();
  pivot.position.set(0, V.top + Mi.rise, geo.back - Mi.back);
  pivot.rotation.x = -0.06;
  pivot.name = "dresser.mirror";
  g.add(pivot);
  put(pivot, G.extrude(`care.arch.frame.${Mi.w}`, () => archRing(Mi.w, Mi.h, Mi.frame), Mi.t), brassM, [0, 0, 0], { name: "dresser.mirror.frame" });
  put(pivot, G.extrude(`care.arch.back.${Mi.w}`, () => archShape(Mi.w + 0.004, Mi.h + 0.002), Mi.t * 0.6), mat(T.mirror, { rough: 0.06, metal: 0.3, opacity: 0.28, side: THREE.DoubleSide }), [0, 0, Mi.t * 0.15], { name: "dresser.mirror.back" });
  const face = G.extrude(`care.arch.face.${Mi.w}`, () => archShape(Mi.w, Mi.h - Mi.frame * 0.2), 0.004);
  put(pivot, face, mat(T.mirror, { rough: 0.05, metal: 0.55, opacity: 0.3, side: THREE.DoubleSide }), [0, 0, -Mi.t / 2 - 0.002], { name: "dresser.mirror.glass" });
  const glint = mat(T.glint, { rough: 0.1, glow: 0.25, opacity: 0.3 });
  put(pivot, G.plane(0.05, Mi.h * 0.6), glint, [-Mi.w * 0.22, Mi.h * 0.42, -Mi.t / 2 - 0.0045], { rot: [0, Math.PI, 0.45], name: "dresser.mirror.glint", shadow: false });
  put(pivot, G.plane(0.022, Mi.h * 0.45), glint, [-Mi.w * 0.08, Mi.h * 0.4, -Mi.t / 2 - 0.0045], { rot: [0, Math.PI, 0.45], name: "dresser.mirror.glint", shadow: false });
  const bulb = M.glow(T.bulb, 1.5);
  const r = Mi.w / 2 + Mi.frame * 0.5;
  const straight = Mi.h - Mi.w / 2;
  const n = Mi.bulbs;
  const total = 2 * straight + Math.PI * r;
  for (let k = 0; k < n; k++) {
    const s = ((k + 0.5) / n) * total;
    let x: number;
    let y: number;
    if (s < straight) {
      x = r;
      y = s;
    } else if (s < straight + Math.PI * r) {
      const a = (s - straight) / r;
      x = Math.cos(a) * r;
      y = straight + Math.sin(a) * r;
    } else {
      x = -r;
      y = straight - (s - straight - Math.PI * r);
    }
    put(pivot, G.sphere(Mi.bulb, 12, 8), bulb, [x, y + 0.01, -Mi.t / 2 - 0.006], { name: "glow.dresser.bulb", shadow: false });
  }
  for (const sx of [-1, 1]) {
    put(g, G.cyl(0.009, 0.011, Mi.rise + 0.02, 12), brassM, [sx * (Mi.w / 2 - 0.04), V.top + (Mi.rise + 0.02) / 2, geo.back - Mi.back], { name: "dresser.mirror.post" });
    put(g, G.cyl(0.03, 0.034, 0.008, 18), brassM, [sx * (Mi.w / 2 - 0.04), V.top + 0.004, geo.back - Mi.back], { name: "dresser.mirror.foot" });
  }
}

function stool(g: THREE.Group, geo: VanityGeo): void {
  const S = VANITY.stool;
  const velvet = mat(T.velvet, { rough: 0.88 });
  const deep = mat(T.velvetDeep, { rough: 0.9 });
  const brassM = mat(T.brass, { rough: 0.32, metal: 0.4 });
  const at = geo.stool;
  const seatH = S.h - S.legs;
  put(g, G.cyl(S.r, S.r * 0.96, seatH * 0.62, 32), deep, [0, S.legs + seatH * 0.31, at], { name: "dresser.stool.base" });
  put(g, G.cyl(S.r - 0.004, S.r, seatH * 0.4, 32), velvet, [0, S.legs + seatH * 0.62 + seatH * 0.2 - 0.004, at], { name: "dresser.stool.seat" });
  put(g, G.sphere(S.r - 0.01, 28, 10), velvet, [0, S.h - 0.026, at], { scale: [1, 0.16, 1], name: "dresser.stool.cushion" });
  put(g, G.torus(S.r + 0.001, 0.004, 40), brassM, [0, S.legs + 0.004, at], { rot: [Math.PI / 2, 0, 0], name: "dresser.stool.ring" });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    put(g, G.sphere(0.006, 8, 6), brassM, [Math.cos(a) * S.r * 0.5, S.h - 0.01, at + Math.sin(a) * S.r * 0.5], { name: "dresser.stool.tuft", shadow: false });
  }
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k / 4) * Math.PI * 2;
    const x = Math.cos(a) * S.r * 0.66;
    const z = at + Math.sin(a) * S.r * 0.66;
    const leg = put(g, G.cyl(0.011, 0.007, S.legs + 0.01, 12), brassM, [x * 1.04, S.legs / 2, z + (z - at) * 0.04], { name: "dresser.stool.leg" });
    leg.rotation.set(Math.sin(a) * 0.06, 0, -Math.cos(a) * 0.06);
  }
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
  put(g, G.rbox(trayW, 0.008, 0.1, 0.004), mat(T.mirror, { rough: 0.06, metal: 0.6 }), [trayX, top + 0.004, trayZ], { name: "dresser.tray" });
  put(g, G.rbox(trayW + 0.004, 0.004, 0.104, 0.002), brassM, [trayX, top + 0.002, trayZ], { name: "dresser.tray" });
  place(perfumeBottle("dresser.perfume"), "perfume", top + 0.008, 0.25);
  place(polishBottle("dresser.polish"), "polish", top + 0.008, -0.2);
  const clip = clipper("dresser.clipper");
  clip.rotation.set(0, 0.9, 0);
  place(clip, "clipper", top + CARE_PROPS.clipper.t * 0.6, 0.9);
  const [cx, cz] = geo.spot("cup");
  put(g, G.lathe("care.brushcup", [[0, 0], [0.032, 0], [0.034, 0.01], [0.036, 0.1], [0.032, 0.1], [0.03, 0.012], [0, 0.012]], 24), mat(T.lacquer, { rough: 0.25 }), [cx, top, cz], { name: "dresser.cup" });
  put(g, G.torus(0.035, 0.0025, 24), brassM, [cx, top + 0.1, cz], { rot: [Math.PI / 2, 0, 0], name: "dresser.cup" });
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
  put(g, G.lathe("care.vase", [[0, 0], [0.026, 0], [0.03, 0.04], [0.018, 0.1], [0.012, 0.12], [0.016, 0.13], [0, 0.13]], 20), mat(T.glassPink, { rough: 0.1, opacity: 0.7 }), [vx, top, vz], { name: "dresser.vase" });
  for (const [dx, h, lean] of [
    [0, 0.2, 0.05],
    [0.012, 0.17, -0.2],
    [-0.01, 0.15, 0.3],
  ] as [number, number, number][]) {
    put(g, G.cyl(0.0018, 0.0018, h, 6), mat(T.stem, { rough: 0.7 }), [vx + dx + Math.sin(lean) * h * 0.25, top + 0.1 + h / 2, vz], { rot: [0, 0, -lean], name: "dresser.flower" });
    put(g, G.sphere(0.017, 12, 8), mat(T.flower, { rough: 0.7 }), [vx + dx + Math.sin(lean) * h * 0.55, top + 0.1 + h, vz], { name: "dresser.flower" });
  }
  const [dx, dz] = geo.spot("dish");
  put(g, G.lathe("care.dish", [[0, 0], [0.04, 0], [0.055, 0.014], [0.05, 0.016], [0.036, 0.004], [0, 0.004]], 24), brassM, [dx, top, dz], { name: "dresser.dish" });
  put(g, G.torus(0.014, 0.003, 14), mat(T.pearl, { rough: 0.2, metal: 0.4 }), [dx - 0.01, top + 0.007, dz], { rot: [Math.PI / 2, 0, 0], name: "dresser.dish" });
  put(g, G.sphere(0.006, 10, 8), mat(T.pearl, { rough: 0.15, metal: 0.3 }), [dx + 0.018, top + 0.009, dz + 0.01], { name: "dresser.dish" });
}

function vanity(s: Size): THREE.Group {
  const g = new THREE.Group();
  const geo = vanityGeo(s.w, s.d);
  table(g, geo);
  mirror(g, geo);
  stool(g, geo);
  props(g, geo);
  put(g, G.circle(VANITY.rug, 48), mat(T.velvetDeep, { rough: 0.95, opacity: 0.35 }), [0, 0.003, geo.stool + 0.16], { rot: [-Math.PI / 2, 0, 0], name: "dresser.rug", shadow: false });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  vanity: { build: vanity },
};

export const DECOR: Record<string, ModelSpec> = {};
