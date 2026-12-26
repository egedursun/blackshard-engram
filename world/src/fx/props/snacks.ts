import * as THREE from "three";
import { FLUSH, G, M, mat, put, type V3 } from "../../items/kit";
import { SNACKS, kindOf, coverOf, type Snack } from "../../items/snacks";
import { SNACK_TONES } from "../../scene/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const SNACK_SIZE = {
  pouch: { w: 0.11, h: 0.15, d: 0.045, strip: 0.024 },
  box: { w: 0.13, h: 0.045, d: 0.09, lid: 0.016 },
  bowl: { r: 0.072, h: 0.048, lid: 0.035 },
  punnet: { w: 0.11, h: 0.05, d: 0.08 },
  cup: { top: 0.036, bottom: 0.028, h: 0.068, foil: 0.003 },
  spoon: { len: 0.1, bowl: 0.013 },
  hold: 0.045,
  held: 1.3,
};

export type SnackProp = { grip: V3; open: V3; span: number };

function g(name: string, data: SnackProp = { grip: [0, 0, 0], open: [0, 0, 0], span: 0 }): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  out.userData.snack = data;
  return out;
}

function food(c: string, rough = 0.6, o: { opacity?: number } = {}): THREE.MeshStandardMaterial {
  return mat(c, { rough, opacity: o.opacity });
}

function gloss(c: string): THREE.MeshStandardMaterial {
  return mat(c, { rough: 0.22 });
}

function hue(c: string, k: number): string {
  const col = new THREE.Color(c);
  const h = { h: 0, s: 0, l: 0 };
  col.getHSL(h);
  return `#${new THREE.Color().setHSL((h.h + k * 0.13 + 1) % 1, Math.min(1, h.s + 0.05), h.l).getHexString()}`;
}

function lighter(c: string, k: number): string {
  return `#${new THREE.Color(c).lerp(new THREE.Color("#ffffff"), k).getHexString()}`;
}

function darker(c: string, k: number): string {
  return `#${new THREE.Color(c).lerp(new THREE.Color("#000000"), k).getHexString()}`;
}

function named(tip: boolean, part: "prop.tip" | "prop.handle"): string | undefined {
  return tip ? part : undefined;
}

type PieceOpts = { tip: boolean; k: number };

function ball(o: THREE.Object3D, r: number, m: THREE.Material, p: PieceOpts, scale: V3 = [1, 1, 1]): THREE.Mesh {
  return put(o, G.sphere(r, 14, 10), m, [0, 0, 0], { scale, name: named(p.tip, "prop.tip") });
}

function stickPiece(o: THREE.Object3D, len: number, r: number, front: THREE.Material, back: THREE.Material, p: PieceOpts, sides = 12): void {
  put(o, G.cyl(r, r, len / 2, sides), front, [0, 0, -len / 4], { rot: [Math.PI / 2, 0, 0], name: named(p.tip, "prop.tip") });
  put(o, G.cyl(r, r, len / 2, sides), back, [0, 0, len / 4], { rot: [Math.PI / 2, 0, 0], name: named(p.tip, "prop.handle") });
}

function flat(o: THREE.Object3D, r: number, h: number, m: THREE.Material, p: PieceOpts, sides = 18): THREE.Mesh {
  return put(o, G.cyl(r, r, h, sides), m, [0, 0, 0], { name: named(p.tip, "prop.tip") });
}

const NUTS = ["almond", "cashew", "hazelnut", "walnut", "pistachio", "peanut"];

export function pieceInto(parent: THREE.Object3D, s: Snack, shape: string, p: PieceOpts): THREE.Group {
  const o = new THREE.Group();
  parent.add(o);
  const T = SNACK_TONES;
  const P = s.colour;
  const A = s.accent;
  switch (shape) {
    case "chip": {
      flat(o, 0.022, 0.003, food(P, 0.45), p, 16).rotation.set(0.12, 0, 0.08);
      put(o, G.cyl(0.004, 0.004, 0.0032, 8), food(darker(P, 0.18)), [0.008, 0.0004, -0.006]);
      break;
    }
    case "triangle":
      flat(o, 0.024, 0.003, food(P, 0.5), p, 3);
      put(o, G.sphere(0.002, 6, 4), food(T.salt, 0.9), [0.004, 0.002, 0.003]);
      break;
    case "puff":
      put(o, G.ico(0.011, 1), food(P, 0.8), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      for (let i = 0; i < 3; i++) put(o, G.ico(0.0065, 1), food(i ? P : T.butter, 0.8), [Math.cos(i * 2.1) * 0.008, 0.004, Math.sin(i * 2.1) * 0.008]);
      break;
    case "square":
      put(o, G.box(0.034, 0.004, 0.034), food(P, 0.7), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      for (let i = 0; i < 4; i++) put(o, G.cyl(0.0018, 0.0018, 0.0042, 6), food(darker(P, 0.25)), [((i % 2) - 0.5) * 0.016, 0.0002, (Math.floor(i / 2) - 0.5) * 0.016]);
      break;
    case "knot":
      put(o, G.torus(0.012, 0.004, 16), food(P, 0.45), [-0.005, 0, 0], { rot: [Math.PI / 2, 0, 0], name: named(p.tip, "prop.tip") });
      put(o, G.torus(0.012, 0.004, 16), food(P, 0.45), [0.006, 0.001, 0.003], { rot: [Math.PI / 2, 0, 0.3] });
      for (let i = 0; i < 3; i++) put(o, G.box(0.003, 0.003, 0.003), food(T.salt, 0.9), [(i - 1) * 0.008, 0.005, 0.008]);
      break;
    case "peanut":
      ball(o, 0.0075, food(P, 0.7), p);
      put(o, G.sphere(0.0068, 12, 8), food(P, 0.7), [0, 0, 0.011]);
      break;
    case "almond":
      ball(o, 0.008, food(P, 0.65), p, [1, 0.55, 1.6]);
      break;
    case "walnut":
      put(o, G.ico(0.01, 1), food(P, 0.85), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      put(o, G.box(0.002, 0.012, 0.016), food(darker(P, 0.3)), [0, 0.002, 0]);
      break;
    case "cashew":
      put(o, G.torus(0.007, 0.0045, 12, Math.PI * 1.1), food(P, 0.6), [0, 0, 0], { rot: [Math.PI / 2, 0, 0], name: named(p.tip, "prop.tip") });
      break;
    case "pistachio":
      ball(o, 0.0085, food(T.shell, 0.7), p, [1, 0.72, 1.3]);
      put(o, G.sphere(0.006, 10, 8), food(P, 0.5), [0, 0.004, -0.002], { rot: [0, Math.PI / 8, 0], scale: [1, 0.6, 1.2] });
      break;
    case "hazelnut":
      ball(o, 0.009, gloss(P), p);
      put(o, G.hemi(0.0062), food(darker(P, 0.35), 0.9), [0, 0.006, 0]);
      break;
    case "mixed": {
      const n = NUTS[p.k % NUTS.length];
      const nut = SNACKS.find((x) => x.shape === n);
      return replace(parent, o, nut ? pieceInto(parent, nut, n, p) : o);
    }
    case "seed":
      ball(o, 0.0055, food(P, 0.5), p, [1, 0.45, 1.8]);
      if (s.id === "sunflower_seeds") put(o, G.box(0.0016, 0.0026, 0.016), food(T.seedStripe), [0, 0.0018, 0]);
      break;
    case "pea":
      ball(o, 0.0078, food(P, 0.75), p);
      put(o, G.box(0.0014, 0.009, 0.003), food(darker(P, 0.3)), [0, 0, -0.006]);
      break;
    case "pod":
      stickPiece(o, 0.05, 0.0065, food(P, 0.55), food(P, 0.55), p);
      for (let i = 0; i < 3; i++) put(o, G.sphere(0.0058, 10, 8), food(A, 0.5), [0, 0.002, (i - 1) * 0.014]);
      break;
    case "olive":
      ball(o, 0.0105, gloss(P), p, [1, 1, 1.3]);
      put(o, G.cyl(0.0035, 0.0035, 0.002, 10), food(T.pimento, 0.4), [0, 0, -0.0135], { rot: [Math.PI / 2, 0, 0] });
      break;
    case "pickle":
      stickPiece(o, 0.055, 0.0085, food(P, 0.5), food(darker(P, 0.12), 0.5), p, 9);
      for (let i = 0; i < 4; i++) put(o, G.sphere(0.0022, 6, 4), food(A, 0.5), [0.007, 0.002, (i - 1.5) * 0.012]);
      break;
    case "cube":
      put(o, G.rbox(0.016, 0.016, 0.016, 0.002), food(P, 0.55), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      put(o, G.cyl(0.0012, 0.0012, 0.03, 6), M.wood(), [0, 0.02, 0]);
      break;
    case "strip":
      put(o, G.rbox(0.016, 0.0045, 0.036, 0.0018), food(P, 0.8), [0, 0, -0.018], { name: named(p.tip, "prop.tip") });
      put(o, G.rbox(0.016, 0.0045, 0.036, 0.0018), food(darker(P, 0.1), 0.8), [0, 0, 0.018], { name: named(p.tip, "prop.handle") });
      break;
    case "sheet":
      put(o, G.box(0.034, 0.0018, 0.034), food(P, 0.35), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      for (let i = 0; i < 3; i++) put(o, G.box(0.03, 0.0019, 0.0016), food(lighter(P, 0.18), 0.3), [0, FLUSH / 2, (i - 1) * 0.01]);
      break;
    case "carrot":
      stickPiece(o, 0.06, 0.0055, food(P, 0.55), food(A, 0.55), p, 8);
      break;
    case "cucumber":
      flat(o, 0.016, 0.006, food(P, 0.5), p, 18);
      put(o, G.torus(0.016, 0.0018, 24), food(A, 0.45), [0, 0, 0], { rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 5; i++) put(o, G.sphere(0.0015, 6, 4), food(T.seed, 0.5), [Math.cos(i * 1.26) * 0.006, 0.003, Math.sin(i * 1.26) * 0.006]);
      break;
    case "celery":
      stickPiece(o, 0.06, 0.007, food(P, 0.55), food(P, 0.55), p, 7);
      put(o, G.box(0.008, 0.004, 0.028), food(A, 0.75), [0, 0.004, -0.014 - FLUSH]);
      break;
    case "ring":
      put(o, G.torus(0.015, 0.0055, 18), food(P, 0.85), [0, 0, 0], { rot: [Math.PI / 2, 0, 0], name: named(p.tip, "prop.tip") });
      break;
    case "mozzarella":
      put(o, G.rbox(0.016, 0.016, 0.036, 0.004), food(P, 0.85), [0, 0, -0.018], { name: named(p.tip, "prop.tip") });
      put(o, G.rbox(0.016, 0.016, 0.036, 0.004), food(P, 0.85), [0, 0, 0.018], { name: named(p.tip, "prop.handle") });
      put(o, G.box(0.012, 0.012, 0.002), food(A, 0.6), [0, 0, -0.0362]);
      break;
    case "biscuit":
      flat(o, 0.024, 0.0065, food(P, 0.7), p, 20);
      for (let i = 0; i < 6; i++) put(o, G.cyl(0.0016, 0.0016, 0.007, 6), food(darker(P, 0.25)), [Math.cos(i * 1.05) * 0.013, 0.0002, Math.sin(i * 1.05) * 0.013]);
      break;
    case "macaron": {
      const c = hue(P, p.k);
      flat(o, 0.017, 0.008, food(c, 0.55), p, 20).position.y = -0.006;
      put(o, G.cyl(0.0155, 0.0155, 0.005, 20), food(T.cream, 0.6), [0, 0, 0]);
      put(o, G.cyl(0.017, 0.017, 0.008, 20), food(c, 0.55), [0, 0.006, 0]);
      break;
    }
    case "marshmallow":
      put(o, G.cyl(0.012, 0.012, 0.022, 16), food(p.k % 2 ? P : lighter(A, 0.55), 0.9), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      break;
    case "bear": {
      const c = hue(P, p.k);
      const m = mat(c, { rough: 0.18, opacity: 0.92 });
      put(o, G.sphere(0.008, 12, 8), m, [0, -0.003, 0], { scale: [1, 1.1, 0.8], name: named(p.tip, "prop.tip") });
      put(o, G.sphere(0.0058, 10, 8), m, [0, 0.008, 0]);
      for (const sx of [-1, 1]) put(o, G.sphere(0.0024, 6, 4), m, [sx * 0.0045, 0.0128, 0]);
      break;
    }
    case "caramel":
      put(o, G.rbox(0.017, 0.012, 0.017, 0.003), gloss(P), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      break;
    case "candy":
      ball(o, 0.009, gloss(hue(P, p.k)), p);
      put(o, G.torus(0.0055, 0.0012, 12), food(A, 0.4), [0, 0.0045, 0], { rot: [Math.PI / 2, 0, 0] });
      break;
    case "delight":
      put(o, G.rbox(0.021, 0.018, 0.021, 0.003), mat(P, { rough: 0.35, opacity: 0.95 }), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      put(o, G.rbox(0.0225, 0.0195, 0.0225, 0.0035), mat(T.powder, { rough: 1, opacity: 0.42 }), [0, 0, 0]);
      break;
    case "energy":
      put(o, G.ico(0.013, 2), food(P, 0.85), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      for (let i = 0; i < 5; i++) put(o, G.sphere(0.0018, 6, 4), food(A, 0.7), [Math.cos(i * 1.3) * 0.0115, Math.sin(i * 2.1) * 0.006, Math.sin(i * 1.3) * 0.0115]);
      break;
    case "raisin":
      put(o, G.ico(0.0062, 1), food(P, 0.65), [0, 0, 0], { scale: [1, 0.7, 1.15], name: named(p.tip, "prop.tip") });
      break;
    case "apricot_dried":
      ball(o, 0.013, food(P, 0.55), p, [1, 0.42, 1]);
      break;
    case "date":
      ball(o, 0.009, gloss(P), p, [1, 0.9, 1.8]);
      break;
    case "fig_dried":
      ball(o, 0.013, food(P, 0.75), p, [1, 0.5, 1]);
      put(o, G.cyl(0.007, 0.007, 0.0012, 14), food(T.figSeed, 0.8), [0, 0.0062, 0]);
      break;
    case "crisp":
      flat(o, 0.017, 0.0028, food(P, 0.55), p, 18);
      put(o, G.torus(0.017, 0.0014 + FLUSH, 20), food(A, 0.5), [0, 0, 0], { rot: [Math.PI / 2, 0, 0] });
      break;
    case "orange":
    case "mandarin":
      ball(o, 0.016, food(A, 0.45), p, [0.42, 0.62, 1]);
      put(o, G.box(0.0012, 0.012, 0.02), food(T.pith, 0.8), [0.0068, 0, 0]);
      break;
    case "grape":
      ball(o, 0.01, mat(P, { rough: 0.3 }), p, [1, 1.15, 1]);
      break;
    case "strawberry":
      ball(o, 0.012, gloss(P), p, [1, 1.15, 1]);
      put(o, G.cone(0.0105, 0.012), gloss(P), [0, -0.012, 0], { rot: [Math.PI, 0, 0] });
      for (let i = 0; i < 5; i++) put(o, G.sphere(0.0042, 6, 4), food(A, 0.7), [Math.cos(i * 1.26) * 0.005, 0.013, Math.sin(i * 1.26) * 0.005], { scale: [1.4, 0.3, 0.7] });
      break;
    case "blueberry":
      ball(o, 0.0068, mat(P, { rough: 0.55 }), p);
      put(o, G.torus(0.0022, 0.0008, 8), food(darker(P, 0.4)), [0, 0.0062, 0], { rot: [Math.PI / 2, 0, 0] });
      break;
    case "raspberry":
      put(o, G.ico(0.009, 1), food(P, 0.65), [0, 0, 0], { name: named(p.tip, "prop.tip") });
      for (let i = 0; i < 8; i++) put(o, G.sphere(0.0034, 6, 4), food(lighter(P, 0.08), 0.6), [Math.cos(i * 0.8) * 0.007, ((i % 3) - 1) * 0.005, Math.sin(i * 0.8) * 0.007]);
      break;
    case "cherry":
      ball(o, 0.011, gloss(P), p);
      put(o, G.cyl(0.0009, 0.0009, 0.03, 5), food(A, 0.6), [0.002, 0.024, 0], { rot: [0, 0, -0.2] });
      break;
    case "lychee":
      ball(o, 0.012, mat(P, { rough: 0.2, opacity: 0.94 }), p, [1, 1.1, 1]);
      break;
    default:
      ball(o, 0.01, food(P), p);
      break;
  }
  return o;
}

function replace(parent: THREE.Object3D, old: THREE.Group, next: THREE.Group): THREE.Group {
  parent.remove(old);
  return next;
}

function minis(o: THREE.Object3D, s: Snack, spots: V3[], scale = 1): void {
  spots.forEach((at, k) => {
    const piece = pieceInto(o, s, s.shape, { tip: false, k });
    piece.position.set(at[0], at[1], at[2]);
    piece.rotation.set(k * 0.7, k * 1.3, k * 0.4);
    piece.scale.setScalar(scale);
  });
}

function heap(r: number, y: number, n: number, rise = 0.012): V3[] {
  const out: V3[] = [];
  for (let k = 0; k < n; k++) {
    const a = k * 2.39996;
    const d = r * Math.sqrt((k + 0.5) / n);
    out.push([Math.cos(a) * d, y + rise * (1 - d / r), Math.sin(a) * d]);
  }
  return out;
}

function pouch(s: Snack): THREE.Group {
  const S = SNACK_SIZE.pouch;
  const cx = -S.w / 2;
  const cy = S.h * 0.42;
  const o = g(kindOf(s), { grip: [0, 0, 0], open: [cx, S.h - cy, 0], span: S.w });
  const bag = mat(s.accent, { rough: 0.32, metal: 0.15 });
  put(o, G.rbox(S.w, S.h - S.strip, S.d, 0.012), bag, [cx, (S.h - S.strip) / 2 - cy, 0]);
  put(o, G.rbox(S.w * 0.74, S.h * 0.4, 0.003, 0.001), food(lighter(s.accent, 0.82), 0.5), [cx, S.h * 0.48 - cy, S.d / 2 + 0.0005]);
  put(o, G.box(S.w * 0.74 - 2 * FLUSH, 0.008, 0.0035), mat(SNACK_TONES.foil, { rough: 0.25, metal: 0.6 }), [cx, S.h * 0.27 - cy, S.d / 2 + 0.0006 + FLUSH / 2]);
  const icon = pieceInto(o, s, s.shape, { tip: false, k: 1 });
  icon.position.set(cx, S.h * 0.5 - cy, S.d / 2 + 0.006);
  icon.rotation.set(Math.PI / 2, 0, 0.3);
  icon.scale.setScalar(1.3);
  put(o, G.box(S.w - 0.012, 0.004, S.d - 0.012), food(darker(s.accent, 0.45), 0.7), [cx, S.h - S.strip - cy - 0.001, 0]);
  minis(o, s, heap(S.w * 0.3, S.h - S.strip - cy + 0.004, 6, 0.006), 0.85);
  return o;
}

function pouchStrip(s: Snack): THREE.Group {
  const S = SNACK_SIZE.pouch;
  const cx = -S.w / 2;
  const cy = S.h * 0.42;
  const o = g(kindOf(s, "cover"));
  const bag = mat(s.accent, { rough: 0.32, metal: 0.15 });
  put(o, G.rbox(S.w, S.strip, S.d * 0.6, 0.004), bag, [cx, S.h - S.strip / 2 - cy, 0]);
  for (let i = 0; i < 3; i++) put(o, G.box(S.w - 0.004, 0.0015, S.d * 0.62), food(darker(s.accent, 0.2), 0.5), [cx, S.h - 0.005 - i * 0.004 - cy, 0]);
  return o;
}

function tray(s: Snack): THREE.Group {
  const S = SNACK_SIZE.box;
  const cx = -S.w / 2;
  const cy = 0.006;
  const o = g(kindOf(s), { grip: [0, 0, 0], open: [cx, S.h - cy, 0], span: S.w });
  const shell = mat(s.accent, { rough: 0.45 });
  put(o, G.rbox(S.w, 0.006, S.d, 0.002), shell, [cx, 0.003 - cy, 0]);
  for (const sz of [-1, 1]) put(o, G.box(S.w, S.h, 0.004), shell, [cx, S.h / 2 - cy, sz * (S.d / 2 - 0.002)]);
  for (const sx of [-1, 1]) put(o, G.box(0.004, S.h, S.d), shell, [cx + sx * (S.w / 2 - 0.002), S.h / 2 - cy, 0]);
  put(o, G.box(S.w - 0.01, 0.003, S.d - 0.01), food(SNACK_TONES.paper, 0.8), [cx, S.h * 0.45 - cy, 0]);
  const spots: V3[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) spots.push([cx + (i - 1) * 0.036, S.h * 0.45 + 0.012 - cy, (j - 0.5) * 0.036]);
  minis(o, s, spots, 1);
  return o;
}

function trayLid(s: Snack): THREE.Group {
  const S = SNACK_SIZE.box;
  const cx = -S.w / 2;
  const cy = 0.006;
  const o = g(kindOf(s, "cover"));
  put(o, G.rbox(S.w + 0.004, S.lid, S.d + 0.004, 0.004), mat(s.accent, { rough: 0.4 }), [cx, S.h + S.lid / 2 - 0.004 - cy, 0]);
  put(o, G.box(S.w * 0.6, 0.002, S.d * 0.5), food(lighter(s.colour, 0.2), 0.5), [cx, S.h + S.lid - 0.003 - cy, 0]);
  put(o, G.box(S.w + 0.0045, 0.002, 0.004), mat(SNACK_TONES.gold, { rough: 0.3, metal: 0.7 }), [cx, S.h + 0.002 - cy, S.d / 2 + 0.001]);
  return o;
}

function bowlShape(r: number, h: number): [number, number][] {
  return [
    [0, 0],
    [r * 0.55, 0],
    [r * 0.88, h * 0.4],
    [r, h],
    [r * 0.94, h],
    [r * 0.82, h * 0.42],
    [r * 0.5, h * 0.12],
    [0, h * 0.12],
  ];
}

function dish(s: Snack): THREE.Group {
  const S = SNACK_SIZE.bowl;
  const cx = -S.r;
  const cy = 0.012;
  const o = g(kindOf(s), { grip: [0, 0, 0], open: [cx, S.h - cy, 0], span: S.r * 2 });
  put(o, G.lathe("snack.bowl", bowlShape(S.r, S.h), 26), mat(SNACK_TONES.ceramic, { rough: 0.25 }), [cx, -cy, 0]);
  put(o, G.torus(S.r * 0.97, 0.0025, 30), mat(s.accent, { rough: 0.4 }), [cx, S.h - cy, 0], { rot: [Math.PI / 2, 0, 0] });
  if (s.shape === "celery") put(o, G.cyl(0.02, 0.018, 0.022, 16), food(s.accent, 0.7), [cx - 0.03, S.h * 0.5 - cy, 0.02]);
  minis(o, s, heap(S.r * 0.6, S.h * 0.55 - cy, 9, 0.014), 1);
  return o;
}

function dishLid(s: Snack): THREE.Group {
  const S = SNACK_SIZE.bowl;
  const o = g(kindOf(s, "cover"));
  put(
    o,
    G.lathe("snack.dome", [
      [0, S.lid],
      [S.r * 0.6, S.lid * 0.85],
      [S.r * 0.95, S.lid * 0.35],
      [S.r * 1.02, 0],
    ], 26),
    mat(SNACK_TONES.film, { rough: 0.05, opacity: 0.38, side: THREE.DoubleSide }),
    [-S.r, S.h - 0.012, 0],
  );
  return o;
}

function cluster(s: Snack): THREE.Group {
  const grape = s.shape === "grape";
  const cherry = s.shape === "cherry";
  if (!grape && !cherry) return punnet(s);
  const o = g(kindOf(s), { grip: [0, 0, 0], open: [-0.04, 0.05, 0], span: 0.08 });
  if (grape) {
    const rows = [4, 4, 3, 3, 2, 1];
    rows.forEach((n, row) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + row * 0.6;
        const r = 0.006 * n;
        const piece = pieceInto(o, s, "grape", { tip: false, k: i });
        piece.position.set(-0.04 + Math.cos(a) * r, 0.07 - row * 0.016, Math.sin(a) * r);
      }
    });
    put(o, G.cyl(0.0018, 0.0018, 0.03, 6), food(s.accent, 0.7), [-0.04, 0.085, 0]);
  } else {
    for (let i = 0; i < 6; i++) {
      const piece = pieceInto(o, s, "cherry", { tip: false, k: i });
      piece.position.set(-0.04 + Math.cos(i * 1.05) * 0.016, 0.02 + (i % 2) * 0.008, Math.sin(i * 1.05) * 0.016);
    }
    put(o, G.cyl(0.002, 0.002, 0.02, 6), food(s.accent, 0.7), [-0.04, 0.05, 0]);
  }
  return o;
}

function punnet(s: Snack): THREE.Group {
  const S = SNACK_SIZE.punnet;
  const cx = -S.w / 2;
  const cy = 0.008;
  const o = g(kindOf(s), { grip: [0, 0, 0], open: [cx, S.h - cy, 0], span: S.w });
  const shell = mat(s.menu === "fruit" ? SNACK_TONES.punnet : s.accent, { rough: 0.55 });
  put(o, G.box(S.w, 0.004, S.d), shell, [cx, 0.002 - cy, 0]);
  for (let i = 0; i < 4; i++) {
    const y = 0.008 + i * 0.012;
    for (const sz of [-1, 1]) put(o, G.box(S.w, 0.006, 0.003), shell, [cx, y - cy, sz * (S.d / 2)]);
    for (const sx of [-1, 1]) put(o, G.box(0.003, 0.006, S.d), shell, [cx + sx * (S.w / 2), y - cy, 0]);
  }
  if (s.shape === "lychee") minis(o, { ...s, colour: s.accent }, heap(S.w * 0.32, S.h * 0.6 - cy, 5, 0.01), 1);
  minis(o, s, heap(S.w * 0.38, S.h * 0.7 - cy, 10, 0.014), 1);
  return o;
}

function citrus(s: Snack, closed: boolean): THREE.Group {
  const r = s.shape === "mandarin" ? 0.028 : 0.034;
  const o = g(closed ? kindOf(s, "cover") : kindOf(s), { grip: [0, 0, 0], open: [-r, r * 1.7, 0], span: r * 2 });
  if (closed) {
    put(o, G.sphere(r + 0.0025, 22, 16), mat(s.colour, { rough: 0.62 }), [-r, r, 0], { scale: [1, s.shape === "mandarin" ? 0.84 : 0.96, 1] });
    put(o, G.cyl(0.004, 0.004, 0.004, 8), food(SNACK_TONES.leaf, 0.7), [-r, r * 1.95, 0]);
    return o;
  }
  put(o, G.sphere(r, 22, 16), food(s.accent, 0.42), [-r, r, 0], { scale: [1, s.shape === "mandarin" ? 0.84 : 0.96, 1] });
  for (let i = 0; i < 8; i++) put(o, G.box(0.0012, r * 1.7, r * 2.02), food(SNACK_TONES.pith, 0.8), [-r, r, 0], { rot: [0, (i * Math.PI) / 8, 0] });
  put(o, G.hemi(r * 0.6), food(SNACK_TONES.pith, 0.85), [-r, 0.002, 0], { rot: [Math.PI, 0, 0] });
  return o;
}

function cup(s: Snack): THREE.Group {
  const S = SNACK_SIZE.cup;
  const cx = -S.top;
  const cy = S.h * 0.35;
  const o = g(kindOf(s), { grip: [0, 0, 0], open: [cx, S.h - 0.008 - cy, 0], span: S.top * 2 });
  const sleeve = s.shape === "jelly" ? mat(SNACK_TONES.film, { rough: 0.08, opacity: 0.5 }) : mat(s.accent, { rough: 0.35 });
  put(o, G.cyl(S.top, S.bottom, S.h, 22), sleeve, [cx, S.h / 2 - cy, 0]);
  put(o, G.torus(S.top, 0.002, 24), mat(SNACK_TONES.ceramic, { rough: 0.3 }), [cx, S.h - cy, 0], { rot: [Math.PI / 2, 0, 0] });
  const fill = s.shape === "jelly" ? mat(s.colour, { rough: 0.12, opacity: 0.82 }) : food(s.colour, s.shape === "pudding" ? 0.3 : 0.55);
  put(o, G.cyl(S.top - 0.002, S.bottom - 0.002, S.h - 0.012, 22), fill, [cx, (S.h - 0.012) / 2 - cy, 0]);
  if (s.shape === "froyo") {
    put(o, G.cone(S.top * 0.78, 0.035, 18), food(s.colour, 0.55), [cx, S.h + 0.012 - cy, 0]);
    put(o, G.torus(S.top * 0.55, 0.008, 18), food(lighter(s.colour, 0.3), 0.55), [cx, S.h + 0.004 - cy, 0], { rot: [Math.PI / 2, 0, 0] });
  }
  if (s.shape !== "jelly") put(o, G.box(S.top * 1.2, 0.02, 0.002), food(lighter(s.accent, 0.75), 0.5), [cx, S.h * 0.5 - cy, S.top * 0.92], { rot: [-0.06, 0, 0] });
  return o;
}

function foil(s: Snack): THREE.Group {
  const S = SNACK_SIZE.cup;
  const cx = -S.top;
  const cy = S.h * 0.35;
  const o = g(kindOf(s, "cover"));
  put(o, G.cyl(S.top + 0.002, S.top + 0.002, S.foil, 22), mat(SNACK_TONES.foil, { rough: 0.25, metal: 0.65 }), [cx, S.h + S.foil / 2 - cy, 0]);
  put(o, G.cyl(S.top * 0.7, S.top * 0.7, S.foil + 0.0005, 22), food(s.accent, 0.45), [cx, S.h + S.foil / 2 - cy, 0]);
  put(o, G.box(0.014, S.foil, 0.012), mat(SNACK_TONES.foil, { rough: 0.25, metal: 0.65 }), [cx + S.top + 0.006, S.h + S.foil / 2 - cy, 0]);
  return o;
}

const HALF: Record<string, { r: number; long: number }> = {
  kiwi: { r: 0.026, long: 1.25 },
  pomegranate: { r: 0.04, long: 1 },
  papaya: { r: 0.036, long: 1.6 },
  passion: { r: 0.028, long: 1 },
  dragon: { r: 0.038, long: 1.25 },
  grapefruit: { r: 0.044, long: 1 },
};

function half(s: Snack): THREE.Group {
  const H = HALF[s.shape] ?? { r: 0.035, long: 1 };
  const r = H.r;
  const cx = -r;
  const o = g(kindOf(s), { grip: [0, 0, 0], open: [cx, r * 0.95, 0], span: r * 2 });
  const T = SNACK_TONES;
  put(o, G.hemi(r), mat(s.accent, { rough: 0.6 }), [cx, r, 0], { rot: [Math.PI, 0, 0], scale: [1, 1, H.long] });
  put(o, G.cyl(r * 0.96, r * 0.96, 0.004, 26), food(s.colour, 0.4), [cx, r - 0.001, 0], { scale: [1, 1, H.long] });
  const y = r + 0.0015;
  switch (s.shape) {
    case "kiwi":
      for (let i = 0; i < 12; i++) put(o, G.sphere(0.0013, 6, 4), food(T.seed, 0.4), [cx + Math.cos(i * 0.52) * r * 0.42, y, Math.sin(i * 0.52) * r * 0.42 * H.long]);
      put(o, G.cyl(r * 0.25, r * 0.25, 0.005, 14), food(T.kiwiCore, 0.5), [cx, r, 0]);
      break;
    case "pomegranate":
      for (let i = 0; i < 26; i++) {
        const a = i * 2.39996;
        const d = r * 0.85 * Math.sqrt((i + 0.5) / 26);
        put(o, G.sphere(0.0042, 8, 6), gloss(s.colour), [cx + Math.cos(a) * d, y, Math.sin(a) * d]);
      }
      break;
    case "papaya":
      put(o, G.sphere(r * 0.42, 14, 10), food(T.papayaCavity, 0.5), [cx, r - 0.006, 0], { scale: [1, 0.3, H.long] });
      for (let i = 0; i < 10; i++) put(o, G.sphere(0.0028, 6, 4), gloss(T.seedDark), [cx + Math.cos(i * 0.63) * r * 0.22, y, Math.sin(i * 0.63) * r * 0.22 * H.long]);
      break;
    case "passion":
      for (let i = 0; i < 16; i++) {
        const a = i * 2.39996;
        const d = r * 0.8 * Math.sqrt((i + 0.5) / 16);
        put(o, G.sphere(0.0026, 6, 4), gloss(T.seedDark), [cx + Math.cos(a) * d, y, Math.sin(a) * d]);
      }
      break;
    case "dragon":
      for (let i = 0; i < 24; i++) {
        const a = i * 2.39996;
        const d = r * 0.85 * Math.sqrt((i + 0.5) / 24);
        put(o, G.sphere(0.0011, 6, 4), food(T.seedDark, 0.4), [cx + Math.cos(a) * d, y, Math.sin(a) * d * H.long]);
      }
      for (let i = 0; i < 6; i++) put(o, G.cone(0.006, 0.014, 6), food(T.leaf, 0.6), [cx + Math.cos(i * 1.05) * r, r * 0.55, Math.sin(i * 1.05) * r * H.long], { rot: [0, 0, Math.PI / 2 + Math.cos(i * 1.05) * 0.6] });
      break;
    case "grapefruit":
      for (let i = 0; i < 10; i++) put(o, G.box(0.0012, 0.0046, r * 1.9), food(T.pith, 0.8), [cx, r, 0], { rot: [0, (i * Math.PI) / 10, 0] });
      break;
    default:
      break;
  }
  return o;
}

function spoon(s: Snack): THREE.Group {
  const S = SNACK_SIZE.spoon;
  const o = g(kindOf(s, "spoon"));
  const steel = mat(SNACK_TONES.steel, { rough: 0.22, metal: 0.85 });
  put(o, G.rbox(0.008, 0.003, S.len, 0.0012), steel, [0, 0, S.len / 2 - 0.035], { name: "prop.handle" });
  put(o, G.sphere(S.bowl, 14, 8), steel, [0, 0, -0.035 - S.bowl], { scale: [1, 0.32, 1.3], name: "prop.tip" });
  const fill = s.shape === "pomegranate" ? gloss(s.colour) : s.shape === "jelly" ? mat(s.colour, { rough: 0.12, opacity: 0.85 }) : food(s.colour, 0.45);
  put(o, G.sphere(S.bowl * 0.82, 12, 8), fill, [0, 0.003, -0.035 - S.bowl], { scale: [1, 0.42, 1.25] });
  return o;
}

function twoPart(s: Snack, tip: { geo: THREE.BufferGeometry; m: THREE.Material; at: V3; rot?: V3; scale?: V3 }, handle: { geo: THREE.BufferGeometry; m: THREE.Material; at: V3; rot?: V3; scale?: V3 }): THREE.Group {
  const o = g(kindOf(s));
  put(o, tip.geo, tip.m, tip.at, { rot: tip.rot, scale: tip.scale, name: "prop.tip" });
  put(o, handle.geo, handle.m, handle.at, { rot: handle.rot, scale: handle.scale, name: "prop.handle" });
  return o;
}

function wrapped(s: Snack, w: number, h: number, len: number, front: THREE.Material): THREE.Group {
  const sleeve = mat(s.accent, { rough: 0.3, metal: 0.2 });
  const o = twoPart(s, { geo: G.rbox(w, h, len * 0.5, 0.003), m: front, at: [0, 0, -len * 0.25] }, { geo: G.rbox(w + 0.003, h + 0.003, len * 0.5, 0.003), m: sleeve, at: [0, 0, len * 0.25] });
  put(o, G.box(w + 0.0035, h + 0.0035, 0.01), mat(lighter(s.accent, 0.3), { rough: 0.3 }), [0, 0, -0.002]);
  put(o, G.box(w * 0.7, 0.002, len * 0.28), food(lighter(s.accent, 0.75), 0.4), [0, h / 2 + 0.0017, len * 0.27]);
  return o;
}

function wrapper(s: Snack): THREE.Group {
  const T = SNACK_TONES;
  switch (s.shape) {
    case "tablet": {
      const o = wrapped(s, 0.05, 0.011, 0.11, food(s.colour, 0.35));
      for (let i = 0; i < 3; i++) put(o, G.box(0.05 - 2 * FLUSH, 0.012, 0.0015), food(darker(s.colour, 0.25), 0.4), [0, 0, -0.012 - i * 0.014]);
      put(o, G.box(0.0015, 0.012, 0.05 - 2 * FLUSH), food(darker(s.colour, 0.25), 0.4), [0, 0, -0.03]);
      return o;
    }
    case "bar":
      return wrapped(s, 0.03, 0.018, 0.11, food(s.colour, 0.45));
    case "wafer": {
      const o = wrapped(s, 0.034, 0.02, 0.1, food(s.colour, 0.75));
      for (let i = 0; i < 3; i++) put(o, G.box(0.034 + FLUSH, 0.0025, 0.05 - 2 * FLUSH), food(T.cream, 0.6), [0, -0.006 + i * 0.006, -0.025]);
      return o;
    }
    case "granola": {
      const o = wrapped(s, 0.032, 0.016, 0.1, food(s.colour, 0.85));
      for (let i = 0; i < 8; i++) put(o, G.sphere(0.0022, 6, 4), food(i % 2 ? T.oat : darker(s.colour, 0.3), 0.8), [((i % 3) - 1) * 0.009, 0.008, -0.008 - i * 0.005]);
      return o;
    }
    case "string": {
      const o = twoPart(s, { geo: G.cyl(0.0075, 0.0075, 0.05, 14), m: food(s.colour, 0.6), at: [0, 0, -0.025], rot: [Math.PI / 2, 0, 0] }, { geo: G.cyl(0.0085, 0.0085, 0.05, 14), m: mat(s.accent, { rough: 0.3, opacity: 0.85 }), at: [0, 0, 0.025], rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 3; i++) put(o, G.box(0.0006, 0.015, 0.045), food(darker(s.colour, 0.06)), [0, 0, -0.025], { rot: [0, 0, i * 1.05] });
      return o;
    }
    case "ice_pop": {
      const o = twoPart(s, { geo: G.rbox(0.034, 0.016, 0.07, 0.008), m: mat(s.colour, { rough: 0.2 }), at: [0, 0, -0.04] }, { geo: G.rbox(0.008, 0.002, 0.05, 0.001), m: M.wood(), at: [0, 0, 0.02] });
      put(o, G.rbox(0.034 + FLUSH, 0.016 + FLUSH, 0.02, 0.008), mat(lighter(s.colour, 0.4), { rough: 0.2 }), [0, 0, -0.065]);
      return o;
    }
    default:
      return wrapped(s, 0.03, 0.016, 0.1, food(s.colour));
  }
}

function wrapCover(s: Snack): THREE.Group {
  const o = g(kindOf(s, "cover"));
  if (s.shape === "ice_pop") {
    put(o, G.rbox(0.04, 0.022, 0.08, 0.008), mat(s.accent, { rough: 0.25, opacity: 0.9 }), [0, 0, -0.038]);
    return o;
  }
  const w = s.shape === "tablet" ? 0.05 : s.shape === "string" ? 0.017 : s.shape === "wafer" ? 0.034 : 0.032;
  const h = s.shape === "tablet" ? 0.011 : s.shape === "string" ? 0.017 : 0.02;
  const len = s.shape === "wafer" || s.shape === "granola" ? 0.1 : 0.11;
  put(o, G.rbox(w + 0.004, h + 0.004, len * 0.52, 0.003), mat(s.accent, { rough: 0.3, metal: 0.2 }), [0, 0, -len * 0.25]);
  put(o, G.box(w * 0.7, 0.002, len * 0.3), food(lighter(s.accent, 0.75), 0.4), [0, h / 2 + 0.0028, -len * 0.25]);
  return o;
}

function treat(s: Snack): THREE.Group {
  const T = SNACK_TONES;
  const P = s.colour;
  const A = s.accent;
  const o = g(kindOf(s));
  switch (s.shape) {
    case "cookie": {
      put(o, G.cyl(0.04, 0.04, 0.009, 22), food(P, 0.8), [0, 0.04, 0], { rot: [0, 0, Math.PI / 2], name: "prop.tip" });
      for (let i = 0; i < 9; i++) put(o, G.rbox(0.0105, 0.006, 0.006, 0.002), food(A, 0.6), [0.0045 * (i % 2 ? 1 : -1), 0.04 + Math.sin(i * 1.9) * 0.026, Math.cos(i * 1.9) * 0.026]);
      return o;
    }
    case "gingerbread": {
      put(o, G.cyl(0.026, 0.026, 0.008, 18), food(P, 0.8), [0, 0.03, 0], { rot: [0, 0, Math.PI / 2], name: "prop.tip" });
      put(o, G.cyl(0.016, 0.016, 0.008, 16), food(P, 0.8), [0, 0.068, 0], { rot: [0, 0, Math.PI / 2] });
      for (const sz of [-1, 1]) put(o, G.rbox(0.008, 0.012, 0.03, 0.004), food(P, 0.8), [0, 0.04, sz * 0.032], { rot: [sz * 0.5, 0, 0] });
      for (let i = 0; i < 3; i++) put(o, G.sphere(0.0028, 6, 4), food(A, 0.5), [0.0045, 0.022 + i * 0.012, 0]);
      for (const sz of [-1, 1]) put(o, G.sphere(0.002, 6, 4), food(T.ink, 0.5), [0.0045, 0.072, sz * 0.006]);
      return o;
    }
    case "rice_cake":
      put(o, G.cyl(0.042, 0.042, 0.015, 22), food(P, 0.95), [0, 0.042, 0], { rot: [0, 0, Math.PI / 2], name: "prop.tip" });
      for (let i = 0; i < 10; i++) put(o, G.sphere(0.004, 6, 4), food(A, 0.9), [0.0075, 0.042 + Math.sin(i * 2.4) * 0.03, Math.cos(i * 2.4) * 0.03]);
      return o;
    case "egg":
      put(o, G.sphere(0.022, 18, 14), food(P, 0.35), [0, 0.03, 0], { scale: [1, 1.3, 1], name: "prop.tip" });
      return o;
    case "muffin":
      put(o, G.cyl(0.03, 0.023, 0.034, 18), food(A, 0.85), [0, 0.017, 0]);
      for (let i = 0; i < 12; i++) put(o, G.box(0.002, 0.034 - FLUSH, 0.003), food(darker(A, 0.1), 0.85), [Math.cos(i * 0.52) * 0.027, (0.034 - FLUSH) / 2, Math.sin(i * 0.52) * 0.027], { rot: [0, -i * 0.52, 0] });
      put(o, G.sphere(0.036, 18, 12), food(P, 0.85), [0, 0.04, 0], { scale: [1, 0.62, 1], name: "prop.tip" });
      for (let i = 0; i < 6; i++) put(o, G.sphere(0.0035, 6, 4), food(darker(P, 0.45), 0.6), [Math.cos(i * 1.05) * 0.018, 0.058, Math.sin(i * 1.05) * 0.018]);
      return o;
    case "cupcake":
      put(o, G.cyl(0.027, 0.021, 0.032, 18), food(A, 0.8), [0, 0.016, 0]);
      put(o, G.sphere(0.03, 18, 12), food(P, 0.55), [0, 0.04, 0], { scale: [1, 0.5, 1], name: "prop.tip" });
      put(o, G.torus(0.018, 0.009, 16), food(P, 0.55), [0, 0.054, 0], { rot: [Math.PI / 2, 0, 0] });
      put(o, G.cone(0.012, 0.02, 14), food(P, 0.55), [0, 0.068, 0]);
      put(o, G.sphere(0.006, 10, 8), gloss(T.cherry), [0, 0.081, 0]);
      return o;
    case "churro": {
      const m = food(P, 0.75);
      put(o, G.cyl(0.009, 0.009, 0.06, 6), m, [0, 0, -0.03], { rot: [Math.PI / 2, 0, 0], name: "prop.tip" });
      put(o, G.cyl(0.009, 0.009, 0.06, 6), m, [0, 0, 0.03], { rot: [Math.PI / 2, 0, 0], name: "prop.handle" });
      for (let i = 0; i < 10; i++) put(o, G.box(0.002, 0.002, 0.002), food(A, 0.9), [Math.cos(i) * 0.009, Math.sin(i) * 0.009, -0.055 + i * 0.011]);
      put(o, G.rbox(0.03, 0.012, 0.04, 0.002), food(T.paper, 0.8), [0, 0, 0.045]);
      return o;
    }
    case "mochi":
      put(o, G.sphere(0.026, 18, 14), mat(P, { rough: 0.75 }), [0, 0.022, 0], { scale: [1, 0.78, 1], name: "prop.tip" });
      put(o, G.sphere(0.027, 18, 14), mat(A, { rough: 1, opacity: 0.35 }), [0, 0.022, 0], { scale: [1, 0.79, 1] });
      return o;
    case "lollipop": {
      put(o, G.cyl(0.026, 0.026, 0.01, 24), gloss(P), [0, 0, -0.105], { rot: [0, 0, Math.PI / 2], name: "prop.tip" });
      for (let i = 0; i < 3; i++) put(o, G.torus(0.007 + i * 0.006, 0.0018, 22), gloss(A), [0.0052, 0, -0.105], { rot: [0, Math.PI / 2, 0] });
      put(o, G.cyl(0.0025, 0.0025, 0.08, 8), food(A, 0.7), [0, 0, -0.04], { rot: [Math.PI / 2, 0, 0], name: "prop.handle" });
      return o;
    }
    case "cotton": {
      put(o, G.ico(0.032, 2), mat(P, { rough: 1 }), [0, 0, -0.1], { name: "prop.tip" });
      for (let i = 0; i < 5; i++) put(o, G.ico(0.02, 1), mat(lighter(P, 0.25), { rough: 1 }), [Math.cos(i * 1.26) * 0.022, Math.sin(i * 1.26) * 0.022, -0.092], { rot: [0.3 + i * 0.7, i * 1.1, 0.2] });
      put(o, G.cyl(0.003, 0.003, 0.09, 8), food(A, 0.7), [0, 0, -0.035], { rot: [Math.PI / 2, 0, 0], name: "prop.handle" });
      return o;
    }
    default:
      put(o, G.sphere(0.025, 14, 10), food(P), [0, 0.025, 0], { name: "prop.tip" });
      return o;
  }
}

function whole(s: Snack): THREE.Group {
  const T = SNACK_TONES;
  const P = s.colour;
  const A = s.accent;
  const o = g(kindOf(s));
  const stem = (y: number) => put(o, G.cyl(0.0022, 0.0018, 0.018, 6), food(T.stem, 0.8), [0.002, y, 0], { rot: [0, 0, -0.25] });
  switch (s.shape) {
    case "apple":
      put(o, G.sphere(0.038, 22, 16), mat(P, { rough: 0.32 }), [0, 0.036, 0], { scale: [1, 0.92, 1], name: "prop.tip" });
      put(o, G.sphere(0.03, 16, 12), mat(lighter(P, 0.3), { rough: 0.32 }), [0.012, 0.042, 0.012], { scale: [0.6, 0.6, 0.6] });
      stem(0.075);
      put(o, G.sphere(0.01, 10, 6), food(A, 0.6), [0.01, 0.077, 0], { scale: [1.6, 0.35, 0.8] });
      return o;
    case "pear":
      put(o, G.sphere(0.034, 20, 14), food(P, 0.5), [0, 0.034, 0], { name: "prop.tip" });
      put(o, G.sphere(0.022, 18, 12), food(P, 0.5), [0, 0.07, 0], { scale: [1, 1.2, 1] });
      put(o, G.sphere(0.012, 10, 8), food(A, 0.6), [0.02, 0.04, 0.018], { scale: [0.6, 0.6, 0.6] });
      stem(0.1);
      return o;
    case "peach":
    case "apricot":
    case "plum": {
      const r = s.shape === "peach" ? 0.036 : s.shape === "plum" ? 0.029 : 0.026;
      put(o, G.sphere(r, 20, 14), mat(P, { rough: s.shape === "plum" ? 0.3 : 0.75 }), [0, r, 0], { name: "prop.tip" });
      put(o, G.box(0.0016, r * 1.6, r * 0.2), food(darker(P, 0.18)), [r * 0.98, r, 0]);
      put(o, G.sphere(r * 0.7, 14, 10), mat(A, { rough: 0.75, opacity: 0.55 }), [r * 0.32, r * 1.15, r * 0.32]);
      stem(r * 2);
      return o;
    }
    case "fig":
      put(o, G.sphere(0.025, 18, 14), food(P, 0.55), [0, 0.025, 0], { name: "prop.tip" });
      put(o, G.cone(0.016, 0.03, 14), food(P, 0.55), [0, 0.055, 0]);
      stem(0.072);
      return o;
    case "banana": {
      const flesh = food(A, 0.55);
      put(o, G.capsule(0.012, 0.05), flesh, [0, 0, -0.06], { rot: [Math.PI / 2, 0, 0], name: "prop.tip" });
      put(o, G.capsule(0.0135, 0.05), food(P, 0.5), [0, 0, 0.005], { rot: [Math.PI / 2 - 0.15, 0, 0], name: "prop.handle" });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        put(o, G.rbox(0.012, 0.003, 0.06, 0.0012), food(P, 0.5), [Math.cos(a) * 0.016, Math.sin(a) * 0.016, -0.01], { rot: [0.5 * Math.sin(a), 0, 0.5 * Math.cos(a)] });
      }
      put(o, G.cyl(0.004, 0.005, 0.012, 6), food(T.stem, 0.7), [0, -0.004, 0.04], { rot: [Math.PI / 2, 0, 0] });
      return o;
    }
    default:
      put(o, G.sphere(0.03, 18, 14), food(P), [0, 0.03, 0], { name: "prop.tip" });
      return o;
  }
}

function bananaSkin(s: Snack): THREE.Group {
  const o = g(kindOf(s, "cover"));
  put(o, G.capsule(0.0142, 0.05), food(s.colour, 0.5), [0, 0, -0.06], { rot: [Math.PI / 2, 0, 0] });
  put(o, G.cone(0.006, 0.012, 8), food(SNACK_TONES.stem, 0.7), [0, 0, -0.098], { rot: [-Math.PI / 2, 0, 0] });
  return o;
}

const SLICE: Record<string, { len: number; w: number; t: number; rind: number }> = {
  watermelon: { len: 0.1, w: 0.075, t: 0.022, rind: 0.014 },
  melon: { len: 0.1, w: 0.06, t: 0.022, rind: 0.008 },
  pineapple: { len: 0.085, w: 0.05, t: 0.02, rind: 0.01 },
  mango: { len: 0.08, w: 0.05, t: 0.02, rind: 0.005 },
  coconut: { len: 0.07, w: 0.05, t: 0.016, rind: 0.006 },
};

function trapezoid(y0: number, y1: number, w0: number, w1: number, bulge: number): THREE.Shape {
  const sh = new THREE.Shape();
  sh.moveTo(-w0, y0);
  sh.lineTo(-w1, y1);
  if (bulge > 0) {
    sh.lineTo(-w1 / 2, y1 + bulge / 2);
    sh.lineTo(w1 / 2, y1 + bulge / 2);
  }
  sh.lineTo(w1, y1);
  sh.lineTo(w0, y0);
  sh.lineTo(-w0, y0);
  return sh;
}

function slice(s: Snack): THREE.Group {
  const S = SLICE[s.shape] ?? SLICE.melon;
  const T = SNACK_TONES;
  const o = g(kindOf(s));
  const flesh = food(s.colour, s.shape === "coconut" ? 0.7 : 0.4);
  const split = -S.len * 0.45;
  const mid = (S.w / 2) * 0.55;
  const lift = S.t / 2;
  const tip = put(o, G.extrude(`snack.wedge.${s.shape}`, () => trapezoid(-S.len, split, 0.004, mid, 0), S.t), flesh, [0, lift, 0], { name: "prop.tip" });
  tip.rotation.set(Math.PI / 2, 0, 0);
  const back = put(o, G.extrude(`snack.wedgeback.${s.shape}`, () => trapezoid(split, 0, mid, S.w / 2, S.len * 0.06), S.t), flesh, [0, lift, 0], { name: "prop.handle" });
  back.rotation.set(Math.PI / 2, 0, 0);
  put(o, G.rbox(S.w * 1.02, S.t + 0.002, S.rind, 0.003), food(s.accent, 0.55), [0, 0, S.rind / 2 + S.len * 0.03]);
  if (s.shape === "watermelon") {
    put(o, G.box(S.w * 0.96, S.t + 0.001, 0.006), food(T.melonRind, 0.6), [0, 0, S.len * 0.02]);
    for (let i = 0; i < 6; i++) put(o, G.sphere(0.0025, 6, 4), gloss(T.seedDark), [((i % 3) - 1) * 0.012, lift, -0.03 + Math.floor(i / 3) * 0.022], { scale: [0.7, 0.5, 1.2] });
  }
  if (s.shape === "pineapple") for (let i = 0; i < 4; i++) put(o, G.box(S.w * 0.4, S.t + 0.001, 0.0015), food(T.pith, 0.6), [0, 0, -0.012 - i * 0.012]);
  if (s.shape === "mango") for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) put(o, G.rbox(0.012, 0.01, 0.012, 0.003), flesh, [(j - 0.5) * 0.014, lift + 0.004, -0.012 - i * 0.014]);
  if (s.shape === "coconut") put(o, G.box(S.w * 0.98, S.t * 0.35, S.len * 0.5), food(darker(s.accent, 0.1), 0.9), [0, -lift - S.t * 0.1, -S.len * 0.22]);
  return o;
}

function mainOf(s: Snack): THREE.Group {
  switch (s.pack) {
    case "pouch":
      return pouch(s);
    case "box":
      return tray(s);
    case "bowl":
      return dish(s);
    case "bunch":
      return cluster(s);
    case "peel":
      return s.eat === "pick" ? citrus(s, false) : whole(s);
    case "cup":
      return cup(s);
    case "half":
      return half(s);
    case "wrapper":
      return wrapper(s);
    case "whole":
      return whole(s);
    case "slice":
      return slice(s);
    default:
      return treat(s);
  }
}

function coverFor(s: Snack): THREE.Group | null {
  switch (coverOf(s)) {
    case "strip":
      return pouchStrip(s);
    case "lid":
      return s.pack === "cup" ? foil(s) : s.pack === "bowl" ? dishLid(s) : trayLid(s);
    case "wrap":
      return wrapCover(s);
    case "peel":
      return s.eat === "pick" ? citrus(s, true) : bananaSkin(s);
    default:
      return null;
  }
}

function pieceProp(s: Snack): THREE.Group {
  const o = g(kindOf(s, "piece"));
  pieceInto(o, s, s.shape === "mixed" ? "almond" : s.shape, { tip: true, k: 0 });
  return o;
}

function inHand(o: THREE.Group): THREE.Group {
  const k = SNACK_SIZE.held;
  const inner = new THREE.Group();
  inner.scale.setScalar(k);
  inner.add(...o.children);
  o.add(inner);
  const d = snackProp(o);
  const by = (v: V3): V3 => [v[0] * k, v[1] * k, v[2] * k];
  o.userData.snack = { grip: by(d.grip), open: by(d.open), span: d.span * k };
  return o;
}

export const PROPS: Record<string, PropBuild> = Object.fromEntries(
  SNACKS.flatMap((s) => {
    const out: [string, PropBuild][] = [[kindOf(s), () => inHand(mainOf(s))]];
    if (s.eat === "pick") out.push([kindOf(s, "piece"), () => inHand(pieceProp(s))]);
    if (s.eat === "spoon") out.push([kindOf(s, "spoon"), () => inHand(spoon(s))]);
    if (coverOf(s)) out.push([kindOf(s, "cover"), () => inHand(coverFor(s)!)]);
    return out;
  }),
);

export function snackProp(o: THREE.Object3D): SnackProp {
  return (o.userData.snack as SnackProp | undefined) ?? { grip: [0, 0, 0], open: [0, 0, 0], span: 0 };
}

addProps(PROPS);
