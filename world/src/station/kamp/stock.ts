import * as THREE from "three";
import { G, mat as kitMat, put } from "../../items/kit";
import { KAMP_TONES as T } from "./theme";

// The camp's stock: everything the engram takes into its hand at the camp (the cooler's drinks, the camp cups, the
// tin plates, the raw food, the marshmallow sticks), built once here and used twice: as a part of the piece it rests
// in (the cooler, the hooks, the grill shelf, the chest; drawn with the house's batches) and as the prop in the hand
// (fx/props/kamp.ts). The two are the same geometry in the same surfaces, so the hand-over at the take and the put is
// a crossfade between two identical copies: nothing changes look, nothing appears from nowhere. Boxes and chamfered
// blocks only; the drinks are the camp's own plain containers, the drink is seen in the cup.
// Every piece stands on its own base at y 0, centred on x and z, its front to +z.

function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, { rough: 0.4, glow: 1.0 }) : o.metal ? kitMat(color, { rough: 0.3, metal: 0.55 }) : kitMat(color, { rough: 0.6 });
}

export type Container = "bottle" | "can" | "carton" | "jug" | "sport" | "coconut";

export const STOCK = {
  bottle: { w: 0.06, h: 0.2, neck: 0.025, neckH: 0.05, cap: 0.018, grip: 0.08 },
  can: { w: 0.062, h: 0.12, grip: 0.06 },
  carton: { w: 0.07, d: 0.07, h: 0.19, cap: 0.02, grip: 0.1 },
  jug: { w: 0.1, d: 0.09, h: 0.18, grip: 0.1, spout: 0.03 },
  sport: { w: 0.066, h: 0.2, cap: 0.03, grip: 0.08 },
  coconut: { w: 0.11, h: 0.11, straw: 0.15, grip: 0.055 },
  // The camp cup: a square enamel mug with a dark rim band and a square handle on its -x side.
  cup: { w: 0.08, h: 0.088, wall: 0.006, floor: 0.008, handle: 0.035, fill: 0.82, grip: 0.044 },
};

// Where a container's mouth is, from its base centre (the pour leaves it there).
export function mouthOf(c: Container): [number, number, number] {
  const S = STOCK;
  if (c === "bottle") return [0, S.bottle.h + S.bottle.neckH, 0];
  if (c === "carton") return [-S.carton.w * 0.25, S.carton.h, 0];
  if (c === "jug") return [-(S.jug.w / 2 + S.jug.spout * 0.6), S.jug.h, 0];
  if (c === "can") return [S.can.w * 0.25, S.can.h, 0];
  if (c === "sport") return [0, S.sport.h + S.sport.cap, 0];
  return [0.01, S.coconut.h + S.coconut.straw, 0];
}

export function topOf(c: Container): number {
  return mouthOf(c)[1];
}

// A drink container. `cap`: the bottle's or carton's cap on it (off while the engram pours); `open`: a can's tab
// pulled.
export function container(c: Container, o: { cap?: boolean; open?: boolean } = {}): THREE.Group {
  const g = new THREE.Group();
  const S = STOCK;
  if (c === "bottle") {
    const B = S.bottle;
    put(g, G.bev(B.w, B.h, B.w, 0.01), mat(T.bottleGlass), [0, B.h / 2, 0], { name: "prop.body" });
    put(g, G.box(B.w + 0.002, B.h * 0.36, B.w * 0.6), mat(T.paper), [0, B.h * 0.48, 0.0015], { name: "kamp.label" });
    put(g, G.bev(B.neck, B.neckH + 0.004, B.neck, 0.004), mat(T.bottleGlass), [0, B.h + B.neckH / 2 - 0.002, 0], { name: "prop.body" });
    if (o.cap !== false) put(g, G.box(B.neck + 0.006, B.cap, B.neck + 0.006), mat(T.capTin, { metal: true }), [0, B.h + B.neckH - 0.002 + B.cap / 2, 0], { name: "kamp.cap" });
  } else if (c === "can") {
    const K = S.can;
    put(g, G.bev(K.w, K.h, K.w, 0.008), mat(T.tin, { metal: true }), [0, K.h / 2, 0], { name: "prop.body" });
    put(g, G.box(K.w + 0.002, K.h * 0.5, K.w + 0.002), mat(T.canBand), [0, K.h * 0.5, 0], { name: "kamp.label" });
    put(g, G.box(0.018, 0.003, 0.012), mat(T.steel, { metal: true }), [K.w * 0.12, K.h + 0.001, 0], { name: "kamp.tab", rot: [0, 0, o.open ? 0.9 : 0] });
    if (o.open) put(g, G.box(0.014, 0.002, 0.01), mat(T.char), [K.w * 0.25, K.h + 0.0005, 0], { name: "kamp.mouth" });
  } else if (c === "carton") {
    const K = S.carton;
    put(g, G.bev(K.w, K.h, K.d, 0.004), mat(T.paper), [0, K.h / 2, 0], { name: "prop.body" });
    put(g, G.box(K.w + 0.002, K.h * 0.3, K.d + 0.002), mat(T.cartonBand), [0, K.h * 0.4, 0], { name: "kamp.label" });
    if (o.cap !== false) put(g, G.box(K.cap, 0.014, K.cap), mat(T.capTin), [-K.w * 0.25, K.h + 0.006, 0], { name: "kamp.cap" });
  } else if (c === "jug") {
    const K = S.jug;
    put(g, G.bev(K.w, K.h, K.d, 0.008), mat(T.enamel), [0, K.h / 2, 0], { name: "prop.body" });
    put(g, G.box(K.w + 0.002, 0.012, K.d + 0.002), mat(T.enamelRim), [0, K.h - 0.01, 0], { name: "kamp.rim" });
    put(g, G.bev(K.spout, 0.03, 0.04, 0.004), mat(T.enamel), [-(K.w / 2 + K.spout / 2 - 0.004), K.h - 0.015, 0], { name: "prop.body" });
    put(g, G.box(0.02, K.h * 0.6, 0.02), mat(T.enamelRim), [K.w / 2 + 0.012, K.h * 0.55, 0], { name: "kamp.handle" });
  } else if (c === "sport") {
    const K = S.sport;
    put(g, G.bev(K.w, K.h, K.w, 0.012), mat(T.sportBottle), [0, K.h / 2, 0], { name: "prop.body" });
    put(g, G.bev(K.w * 0.7, K.cap, K.w * 0.7, 0.006), mat(T.frame), [0, K.h + K.cap / 2 - 0.002, 0], { name: "kamp.cap" });
  } else {
    const K = S.coconut;
    put(g, G.bev(K.w, K.h, K.w, 0.025), mat(T.husk), [0, K.h / 2, 0], { name: "prop.body" });
    put(g, G.box(0.04, 0.01, 0.04), mat(T.pith), [0, K.h + 0.002, 0], { name: "kamp.pith" });
    put(g, G.box(0.008, K.straw, 0.008), mat(T.straw), [0.01, K.h + K.straw / 2 - 0.01, 0], { name: "prop.straw", rot: [0, 0, -0.12] });
  }
  return g;
}

// The camp cup, empty or with a drink in it to `level` (0..1 of its fill line) in the drink's colour.
export function cup(colour: string | null, level: number): THREE.Group {
  const g = new THREE.Group();
  const C = STOCK.cup;
  const shell = mat(T.enamel);
  put(g, G.box(C.w, C.floor, C.w), shell, [0, C.floor / 2, 0], { name: "prop.body" });
  for (const z of [-1, 1]) put(g, G.box(C.w, C.h - C.floor, C.wall), shell, [0, C.floor + (C.h - C.floor) / 2, z * (C.w / 2 - C.wall / 2)], { name: "prop.body" });
  for (const x of [-1, 1]) put(g, G.box(C.wall, C.h - C.floor, C.w - C.wall * 2), shell, [x * (C.w / 2 - C.wall / 2), C.floor + (C.h - C.floor) / 2, 0], { name: "prop.body" });
  // The rim band stops a millimetre under the walls' top, so the two never share a face.
  put(g, G.box(C.w + 0.003, 0.008, C.w + 0.003), mat(T.enamelRim), [0, C.h - 0.005, 0], { name: "kamp.rim" });
  // The handle: a square loop of three bars on its -x side (the holder's right, as the house cups carry theirs).
  const hx = -(C.w / 2 + C.handle / 2);
  put(g, G.box(C.handle, 0.008, 0.012), mat(T.enamelRim), [hx + 0.003, C.h * 0.78, 0], { name: "kamp.handle" });
  put(g, G.box(C.handle, 0.008, 0.012), mat(T.enamelRim), [hx + 0.003, C.h * 0.28, 0], { name: "kamp.handle" });
  put(g, G.box(0.008, C.h * 0.5 + 0.008, 0.012), mat(T.enamelRim), [-(C.w / 2 + C.handle - 0.004), C.h * 0.53, 0], { name: "kamp.handle" });
  if (colour && level > 0.01) {
    const top = C.floor + (C.h * C.fill - C.floor) * Math.min(1, level);
    const inner = C.w - C.wall * 2 - 0.002;
    put(g, G.box(inner, top - C.floor - 0.001, inner), mat(colour), [0, C.floor + 0.0005 + (top - C.floor - 0.001) / 2, 0], { name: "prop.fill" });
  }
  return g;
}

// Where the hand closes on a held piece, from its base centre (+z its front, toward the holder's palm side).
export function gripOf(c: Container | "cup"): [number, number, number] {
  const S = STOCK;
  if (c === "cup") return [-(S.cup.w / 2 + S.cup.handle * 0.7), S.cup.h * 0.53, 0];
  const w = c === "carton" ? S.carton.w : c === "jug" ? S.jug.w : c === "coconut" ? S.coconut.w : c === "can" ? S.can.w : c === "sport" ? S.sport.w : S.bottle.w;
  const y = c === "jug" ? S.jug.grip : c === "carton" ? S.carton.grip : c === "coconut" ? S.coconut.grip : c === "can" ? S.can.grip : c === "sport" ? S.sport.grip : S.bottle.grip;
  return [0, y, -(w / 2 + 0.012)];
}

// ---- the grill's food ------------------------------------------------------------------------------------------

export type GrillMeal = "kofte" | "kebab" | "grilled_chicken" | "grilled_salmon" | "grilled_vegetables";

export const PLATE = { w: 0.24, h: 0.012, rim: 0.016 };

// A tin camp plate: a square shallow tray with a rolled rim.
export function plate(): THREE.Group {
  const g = new THREE.Group();
  const P = PLATE;
  const tin = mat(T.tin, { metal: true });
  put(g, G.box(P.w - 0.02, 0.004, P.w - 0.02), tin, [0, 0.002, 0], { name: "prop.meal.plate" });
  for (const z of [-1, 1]) put(g, G.box(P.w, P.h, P.rim * 0.5), tin, [0, P.h / 2, z * (P.w / 2 - P.rim * 0.25)], { name: "prop.meal.plate" });
  for (const x of [-1, 1]) put(g, G.box(P.rim * 0.5, P.h - 0.002, P.w - P.rim), tin, [x * (P.w / 2 - P.rim * 0.25), (P.h - 0.002) / 2, 0], { name: "prop.meal.plate" });
  return g;
}

// The pieces of a grill meal, `cooked` 0 raw .. 1 done (browned, grill-marked), laid on a surface at y 0: each piece
// is [x, z, w, h, d, yaw]. The same pieces lie on the plate in the cooler, on the grate and on the plate eaten from.
export function pieces(meal: GrillMeal): [number, number, number, number, number, number][] {
  if (meal === "kofte")
    return [
      [-0.06, -0.05, 0.08, 0.022, 0.035, 0.1],
      [0.05, -0.05, 0.08, 0.022, 0.035, -0.1],
      [-0.05, 0.04, 0.08, 0.022, 0.035, -0.05],
      [0.06, 0.04, 0.08, 0.022, 0.035, 0.12],
    ];
  if (meal === "kebab")
    return [
      [0, -0.04, 0.2, 0.03, 0.03, 0],
      [0, 0.04, 0.2, 0.03, 0.03, 0],
    ];
  if (meal === "grilled_chicken")
    return [
      [-0.045, 0, 0.08, 0.025, 0.15, 0.15],
      [0.05, 0.005, 0.08, 0.025, 0.14, -0.12],
    ];
  if (meal === "grilled_salmon") return [[0, 0, 0.17, 0.03, 0.09, 0.05]];
  return [
    [-0.06, -0.05, 0.09, 0.012, 0.04, 0.2],
    [0.05, -0.05, 0.09, 0.012, 0.04, -0.2],
    [-0.05, 0.04, 0.06, 0.016, 0.06, 0],
    [0.06, 0.05, 0.07, 0.012, 0.05, 0.4],
  ];
}

const COOKED: Record<GrillMeal, string> = { kofte: "#6e3a22", kebab: "#7a3f24", grilled_chicken: "#c98a4e", grilled_salmon: "#d9895a", grilled_vegetables: "#6f8a3a" };

function mixTone(a: string, b: string, k: number): string {
  return new THREE.Color(a).lerp(new THREE.Color(b), Math.max(0, Math.min(1, k))).getStyle();
}

// The food itself, `cooked` 0..1; steps of a quarter so a cooking food reads as a few distinct shades.
export function food(meal: GrillMeal, cooked: number): THREE.Group {
  const g = new THREE.Group();
  const step = Math.round(Math.max(0, Math.min(1, cooked)) * 4) / 4;
  const tone = mixTone(T.raw[meal], COOKED[meal], step);
  const list = pieces(meal);
  list.forEach(([x, z, w, h, d, yaw], k) => {
    const piece = put(g, G.bev(w, h, d, Math.min(0.006, h * 0.3)), mat(meal === "grilled_vegetables" ? mixTone(["#d9462e", "#8fae4a", "#e8c84a", "#f0e6d0"][k % 4], COOKED[meal], step * 0.6) : tone), [x, h / 2, z], { name: "kamp.food", rot: [0, yaw, 0] });
    if (meal === "kebab") {
      put(g, G.box(w + 0.08, 0.005, 0.005), mat(T.steel, { metal: true }), [x, h / 2, z], { name: "kamp.skewer", rot: [0, yaw, 0] });
      for (let c = 0; c < 4; c++) put(g, G.box(0.006, h * 0.7, d + 0.002), mat(mixTone("#d9462e", "#6f8a3a", c / 3)), [x - w / 2 + 0.03 + c * 0.047, h / 2, z], { name: "kamp.food.veg" });
    }
    if (step >= 0.5) for (let m = 0; m < 3; m++) put(piece, G.box(0.006, 0.002, d * 0.8), mat(T.char), [-w / 3 + m * (w / 3), h / 2 + 0.0005, 0], { name: "kamp.food.mark", rot: [0, 0.5, 0] });
  });
  return g;
}

// A plate with a meal on it.
export function rawPlate(meal: GrillMeal, cooked = 0): THREE.Group {
  const g = plate();
  const f = food(meal, cooked);
  f.position.y = 0.004 - 0.001;
  g.add(f);
  return g;
}
