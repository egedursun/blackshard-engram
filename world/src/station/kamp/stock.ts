import * as THREE from "three";
import { G, mat as kitMat, put } from "../../items/kit";
import { KAMP_TONES as T } from "./theme";
import { BANDS, SQUARE, bandPieces, housePane, insideOf, lidOrder, piecesGeometry, squareFill, squareVessel } from "../../fx/props/vessels";

// The camp's stock: everything the engram takes into its hand at the camp (the cooler's drinks, the camp cups, the
// tin plates, the raw food, the marshmallow sticks), built once here and used twice: as a part of the piece it rests
// in (the cooler, the hooks, the grill shelf, the chest; drawn with the house's batches) and as the prop in the hand
// (fx/props/kamp.ts). The two are the same geometry in the same surfaces, so the hand-over at the take and the put is
// a crossfade between two identical copies: nothing changes look, nothing appears from nowhere. Boxes and chamfered
// blocks only; the drinks are the camp's own plain containers, the drink is seen in the cup. The open vessels (the
// cup, the jug, the ready-made cup) are the shared vessel library's square vessels (fx/props/vessels.ts): open at the
// mouth, the rim a band of four bars round it, never a slab across it.
// Every piece stands on its own base at y 0, centred on x and z, its front to +z.

function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, { rough: 0.4, glow: 1.0 }) : o.metal ? kitMat(color, { rough: 0.3, metal: 0.55 }) : kitMat(color, { rough: 0.6 });
}

// `lidcup`: a ready-made drink in a clear cup with a domed lid and a straw (a smoothie, a milkshake, a bubble tea).
export type Container = "bottle" | "can" | "carton" | "jug" | "sport" | "coconut" | "lidcup";

export const STOCK = {
  bottle: { w: 0.06, h: 0.2, neck: 0.025, neckH: 0.05, cap: 0.018, grip: 0.08 },
  can: { w: 0.062, h: 0.12, grip: 0.06 },
  carton: { w: 0.07, d: 0.07, h: 0.19, cap: 0.02, grip: 0.1 },
  jug: { ...SQUARE.jug, d: 0.09, grip: 0.1, spout: 0.03, fill: 0.8 },
  sport: { w: 0.066, h: 0.2, cap: 0.03, grip: 0.08 },
  coconut: { w: 0.11, h: 0.11, straw: 0.15, grip: 0.055 },
  lidcup: { ...SQUARE.lidcup, lid: 0.018, straw: 0.07, grip: 0.07, fill: 0.86 },
  // The camp cup: a square enamel mug with a dark rim band and a square handle on its -x side.
  cup: { ...SQUARE.enamelCup, handle: 0.035, fill: 0.82, grip: 0.044 },
};

// Where a container's mouth is, from its base centre (the pour leaves it there).
export function mouthOf(c: Container): [number, number, number] {
  const S = STOCK;
  if (c === "bottle") return [0, S.bottle.h + S.bottle.neckH, 0];
  if (c === "carton") return [-S.carton.w * 0.25, S.carton.h, 0];
  if (c === "jug") return [-(S.jug.w / 2 + S.jug.spout * 0.6), S.jug.h, 0];
  if (c === "can") return [S.can.w * 0.25, S.can.h, 0];
  if (c === "sport") return [0, S.sport.h + S.sport.cap, 0];
  if (c === "lidcup") return [0.008, S.lidcup.h + S.lidcup.lid + S.lidcup.straw, 0];
  return [0.01, S.coconut.h + S.coconut.straw, 0];
}

export function topOf(c: Container): number {
  return mouthOf(c)[1];
}

// A drink container. `cap`: the bottle's or carton's cap on it (off while the engram pours); `open`: a can's tab
// pulled; `drink`: the open vessels (the jug, the ready-made cup) full of their drink in this colour, as they stand
// in the cooler (in the hand the drink is its own liquid, the level falling as it is poured or drunk:
// fx/props/kamp.ts JUG_LIQUID_KIND, LIDCUP_LIQUID_KIND).
export function container(c: Container, o: { cap?: boolean; open?: boolean; drink?: string } = {}): THREE.Group {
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
    // An open enamel jug: the shell and its rim band (the band's hole the inside), the spout and the handle.
    const K = S.jug;
    squareVessel(g, K, mat(T.enamel), { name: "prop.body", band: BANDS.jug, bandMaterial: mat(T.enamelRim) });
    put(g, G.bev(K.spout, 0.03, 0.04, 0.004), mat(T.enamel), [-(K.w / 2 + K.spout / 2 - 0.004), K.h - 0.015, 0], { name: "kamp.spout" });
    put(g, G.box(0.02, K.h * 0.6, 0.02), mat(T.enamelRim), [K.w / 2 + 0.012, K.h * 0.55, 0], { name: "kamp.handle" });
    if (o.drink) squareFill(g, K, liquidDepth("jug"), mat(o.drink), { gap: LIQUID_GAP });
  } else if (c === "sport") {
    const K = S.sport;
    put(g, G.bev(K.w, K.h, K.w, 0.012), mat(T.sportBottle), [0, K.h / 2, 0], { name: "prop.body" });
    put(g, G.bev(K.w * 0.7, K.cap, K.w * 0.7, 0.006), mat(T.frame), [0, K.h + K.cap / 2 - 0.002, 0], { name: "kamp.cap" });
  } else if (c === "lidcup") {
    // A square clear cup with a printed band low on it, its drink seen through the clear walls and the clear domed
    // lid (both truly see-through, drawn after the drink, in the house's clear pane so the cooler adds no draw call),
    // and a straw standing in it through the lid.
    const K = S.lidcup;
    squareVessel(g, K, housePane(), { name: "prop.body" });
    // The printed band: a sleeve round the outside (the library's band of four bars), never a block through the drink.
    put(g, piecesGeometry(bandPieces({ ...K, h: K.h * 0.31 }, { h: K.h * 0.22, out: 0.001, drop: 0 })), mat(T.cupBand), [0, 0, 0], { name: "kamp.label" });
    // The lid's rim sits a millimetre over the cup's walls, so the two never share a face.
    lidOrder(put(g, G.box(K.w + 0.006, K.lid * 0.4, K.w + 0.006), housePane(), [0, K.h + K.lid * 0.2 + 0.001, 0], { name: "kamp.lid" }));
    lidOrder(put(g, G.box(K.w * 0.7, K.lid * 0.7, K.w * 0.7), housePane(), [0, K.h + K.lid * 0.4 + K.lid * 0.35, 0], { name: "kamp.lid" }));
    put(g, G.box(0.009, K.straw + K.h * 0.7, 0.009), mat(T.straw), [0.008, K.h * 0.3 + (K.straw + K.h * 0.7) / 2 + K.lid - 0.015, 0], { name: "prop.straw" });
    if (o.drink) squareFill(g, K, liquidDepth("lidcup"), mat(o.drink), { gap: LIQUID_GAP });
  } else {
    const K = S.coconut;
    put(g, G.bev(K.w, K.h, K.w, 0.025), mat(T.husk), [0, K.h / 2, 0], { name: "prop.body" });
    put(g, G.box(0.04, 0.01, 0.04), mat(T.pith), [0, K.h + 0.002, 0], { name: "kamp.pith" });
    put(g, G.box(0.008, K.straw, 0.008), mat(T.straw), [0.01, K.h + K.straw / 2 - 0.01, 0], { name: "prop.straw", rot: [0, 0, -0.12] });
  }
  return g;
}

// The camp cup, empty or with a drink in it to `level` (0..1 of its fill line) in the drink's colour: the library's
// enamel cup, open at the mouth with its dark rim band round it, a square handle on its -x side.
export function cup(colour: string | null, level: number): THREE.Group {
  const g = new THREE.Group();
  const C = STOCK.cup;
  squareVessel(g, C, mat(T.enamel), { name: "prop.body", band: BANDS.enamel, bandMaterial: mat(T.enamelRim) });
  // The handle: a square loop of three bars on its -x side (the holder's right, as the house cups carry theirs).
  const hx = -(C.w / 2 + C.handle / 2);
  put(g, G.box(C.handle, 0.008, 0.012), mat(T.enamelRim), [hx + 0.003, C.h * 0.78, 0], { name: "kamp.handle" });
  put(g, G.box(C.handle, 0.008, 0.012), mat(T.enamelRim), [hx + 0.003, C.h * 0.28, 0], { name: "kamp.handle" });
  put(g, G.box(0.008, C.h * 0.5 + 0.008, 0.012), mat(T.enamelRim), [-(C.w / 2 + C.handle - 0.004), C.h * 0.53, 0], { name: "kamp.handle" });
  if (colour && level > 0.01) squareFill(g, C, liquidDepth("cup") * Math.min(1, level), mat(colour), { gap: LIQUID_GAP });
  return g;
}

// The name of an open vessel's drink as it stands in the cooler (anim/kits/kamp.ts tints it and sets its depth).
export const COOLER_DRINK = "kamp_cooler.drink";

// The drink in an open camp vessel stands this far clear of its walls.
export const LIQUID_GAP = 0.001;

// A camp vessel's drink at its fill line, over its floor.
export function liquidDepth(c: "cup" | "jug" | "lidcup"): number {
  const V = STOCK[c];
  return V.h * V.fill - V.floor;
}

// The inside of a camp vessel the drink fills (its liquid prop's footprint).
export function liquidInside(c: "cup" | "jug" | "lidcup"): { w: number; d: number } {
  return insideOf(STOCK[c], LIQUID_GAP);
}

// Where the hand closes on a held piece, from its base centre (+z its front, toward the holder's palm side).
export function gripOf(c: Container | "cup"): [number, number, number] {
  const S = STOCK;
  if (c === "cup") return [-(S.cup.w / 2 + S.cup.handle * 0.7), S.cup.h * 0.53, 0];
  const w = c === "carton" ? S.carton.w : c === "jug" ? S.jug.w : c === "coconut" ? S.coconut.w : c === "can" ? S.can.w : c === "sport" ? S.sport.w : c === "lidcup" ? S.lidcup.w : S.bottle.w;
  const y = c === "jug" ? S.jug.grip : c === "carton" ? S.carton.grip : c === "coconut" ? S.coconut.grip : c === "can" ? S.can.grip : c === "sport" ? S.sport.grip : c === "lidcup" ? S.lidcup.grip : S.bottle.grip;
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

// ---- one piece at a time ----------------------------------------------------------------------------------------

// One piece of a grill meal (pieces(meal)[i]) alone, centred on its own base, unturned: `cooked` 0..1 in quarter
// steps, `bitten` 0 whole .. 2 two bites gone (a third of its length each). The meal moves lay, flip, slide and eat
// the pieces one by one, so each is its own prop.
export const BITES = 3;

// A trout is a single piece, so it is eaten in more, smaller bites (each a sixth of it).
export const TROUT_BITES = 6;

export function bitesOf(meal: GrillMeal | "trout"): number {
  return meal === "trout" ? TROUT_BITES : BITES;
}

export function piece(meal: GrillMeal, i: number, cooked: number, bitten = 0): THREE.Group {
  const g = new THREE.Group();
  const step = Math.round(Math.max(0, Math.min(1, cooked)) * 4) / 4;
  const [, , w0, h, d] = pieces(meal)[i];
  const left = 1 - Math.max(0, Math.min(BITES - 1, bitten)) / BITES;
  const w = w0 * left;
  // A bitten piece keeps its far end: it shortens from its near (+x) end.
  const cx = -(w0 - w) / 2;
  const tone = meal === "grilled_vegetables" ? mixTone(["#d9462e", "#8fae4a", "#e8c84a", "#f0e6d0"][i % 4], COOKED[meal], step * 0.6) : mixTone(T.raw[meal], COOKED[meal], step);
  const body = put(g, G.bev(w, h, d, Math.min(0.006, h * 0.3)), mat(tone), [cx, h / 2, 0], { name: "kamp.food" });
  if (meal === "kebab") {
    put(g, G.box(w0 + 0.08, 0.005, 0.005), mat(T.steel, { metal: true }), [0, h / 2, 0], { name: "kamp.skewer" });
    const cubes = Math.max(1, Math.round(4 * left));
    for (let c = 0; c < cubes; c++) put(g, G.box(0.006, h * 0.7, d + 0.002), mat(mixTone("#d9462e", "#6f8a3a", c / 3)), [-w0 / 2 + 0.03 + c * 0.047, h / 2, 0], { name: "kamp.food.veg" });
  }
  if (step >= 0.5) for (let m = 0; m < 3; m++) if (-w0 / 3 + m * (w0 / 3) < cx + w / 2 - 0.01) put(body, G.box(0.006, 0.002, d * 0.8), mat(T.char), [-w0 / 3 + m * (w0 / 3) - cx, h / 2 + 0.0005, 0], { name: "kamp.food.mark", rot: [0, 0.5, 0] });
  return g;
}

// ---- the trout ---------------------------------------------------------------------------------------------------

// A brown trout lying on its side: length along x (head to +x), its side up (y), its back to -z. Its own base at
// y 0. Raw it is olive with dark spots and a pale belly; cooked, golden brown with grill marks.
export const TROUT = { len: 0.27, thick: 0.038, deep: 0.07, mouth: [0.135, 0.019, 0] as [number, number, number] };

export function trout(cooked: number, bitten = 0): THREE.Group {
  const g = new THREE.Group();
  const step = Math.round(Math.max(0, Math.min(1, cooked)) * 4) / 4;
  const T0 = TROUT;
  const left = 1 - Math.max(0, Math.min(TROUT_BITES - 1, bitten)) / TROUT_BITES;
  const skin = mixTone(T.trout, T.troutCooked, step);
  const belly = mixTone(T.troutBelly, "#e3b980", step);
  const body = T0.len * 0.72 * left;
  const cx = -(T0.len * 0.72 - body) / 2 + 0.01;
  put(g, G.bev(body, T0.thick, T0.deep, 0.012), mat(skin), [cx, T0.thick / 2, 0], { name: "kamp.fish.body" });
  put(g, G.box(body * 0.9, T0.thick * 0.7, 0.014), mat(belly), [cx, T0.thick * 0.45, T0.deep / 2 - 0.004], { name: "kamp.fish.belly" });
  if (left > 0.99) {
    put(g, G.bev(0.05, T0.thick * 0.85, T0.deep * 0.78, 0.01), mat(skin), [T0.len / 2 - 0.035, T0.thick * 0.43, 0], { name: "kamp.fish.head" });
    // The eye just proud of the head's top, inside the body's thickness (turned over, the fish lies as flat).
    put(g, G.box(0.012, 0.006, 0.012), mat(T.char), [T0.len / 2 - 0.03, T0.thick * 0.86 - 0.002, -0.012], { name: "kamp.fish.eye" });
  }
  put(g, G.box(0.05, T0.thick * 0.3, T0.deep * 1.1), mat(skin), [-T0.len / 2 + 0.03, T0.thick * 0.5, 0], { name: "kamp.fish.tail", rot: [0, 0, 0] });
  put(g, G.box(0.06, T0.thick * 0.3, 0.02), mat(skin), [cx, T0.thick * 0.5, -T0.deep / 2 - 0.008], { name: "kamp.fish.fin" });
  for (let k = 0; k < 5; k++) {
    const x = cx - body / 2 + 0.02 + k * (body / 5);
    put(g, G.box(0.012, 0.002, 0.01), mat(step >= 0.5 ? T.char : T.troutSpot), [x, T0.thick + 0.0008, -0.012 + (k % 2) * 0.016], { name: step >= 0.5 ? "kamp.food.mark" : "kamp.fish.spot", rot: [0, 0.5, 0] });
  }
  return g;
}

// ---- tools -------------------------------------------------------------------------------------------------------

// The grill tongs lying along z, their grip end to +z (toward the one who takes them), hinge at the grip.
export const TONGS = { len: 0.3, grip: [0, 0.008, 0.12] as [number, number, number], tips: [0, 0.004, -0.14] as [number, number, number] };

export function tongs(open = 0): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(T.steel, { metal: true });
  for (const x of [-1, 1]) put(g, G.box(0.012, 0.008, TONGS.len), steel, [x * (0.012 + 0.012 * open), 0.004, 0], { name: "kamp.tongs.arm", rot: [0, -x * 0.06 * open, 0] });
  put(g, G.box(0.04, 0.016, 0.08), mat(T.woodDeep), [0, 0.008, TONGS.len / 2 - 0.044], { name: "kamp.tongs.grip" });
  return g;
}

// A camp fork: origin at the hand's grip on the handle, tines to +z, its face up; with a bite of `meal` on the tines
// (its working end, prop.tip, for the face-contact gate) or bare.
export const FORK = { tip: [0, 0.008, 0.13] as [number, number, number], len: 0.17 };

export function fork(bite: string | null): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(T.steel, { metal: true });
  put(g, G.box(0.012, 0.005, 0.12), steel, [0, 0, 0.0], { name: "prop.handle" });
  put(g, G.box(0.018, 0.004, 0.03), steel, [0, 0.002, 0.075], { name: "kamp.fork.neck" });
  for (let k = 0; k < 3; k++) put(g, G.box(0.004, 0.003, 0.04), steel, [-0.007 + k * 0.007, 0.003, 0.108], { name: "kamp.fork.tine" });
  if (bite) put(g, G.bev(0.022, 0.016, 0.022, 0.004), mat(bite), [0, 0.012, FORK.tip[2] - 0.012], { name: "prop.tip" });
  return g;
}

// The fishing rod: butt at the origin, the blank up +y to its tip, the reel on its front (+z). The hands hold it at
// GRIP.R (above the reel) and GRIP.L (the butt); the line leaves the tip.
export const ROD = { len: 2.1, tip: [0, 2.1, 0] as [number, number, number], reel: [0, 0.42, 0.035] as [number, number, number], R: [0, 0.52, 0] as [number, number, number], L: [0, 0.12, 0] as [number, number, number] };

export function rod(): THREE.Group {
  const g = new THREE.Group();
  const L = ROD.len;
  put(g, G.box(0.024, L * 0.28, 0.024), mat(T.woodDeep), [0, L * 0.14, 0], { name: "kamp.rod.butt" });
  put(g, G.box(0.012, L * 0.72 + 0.004, 0.012), mat(T.rod), [0, L * 0.28 + (L * 0.72) / 2 - 0.002, 0], { name: "kamp.rod.blank" });
  put(g, G.bev(0.05, 0.05, 0.04, 0.006), mat(T.reel, { metal: true }), [0, ROD.reel[1], ROD.reel[2]], { name: "kamp.rod.reel" });
  for (let k = 0; k < 4; k++) put(g, G.box(0.02, 0.004, 0.02), mat(T.reel, { metal: true }), [0, L * 0.4 + k * L * 0.15, 0.008], { name: "kamp.rod.ring" });
  return g;
}

// The float, red over white, its eye at the top (where the line from the rod ties on), its hook line hanging below.
// Out of the water it hangs `dangle` under the rod's tip (a rod held up brings it to the hand at chest height), the
// hook `drop` under its base.
export const FLOAT = { h: 0.07, w: 0.024, drop: 0.16, dangle: 1.25 };

export function float(): THREE.Group {
  const g = new THREE.Group();
  put(g, G.box(FLOAT.w, FLOAT.h / 2, FLOAT.w), mat(T.float), [0, -FLOAT.h / 4, 0], { name: "kamp.float.top" });
  put(g, G.box(FLOAT.w * 0.9, FLOAT.h / 2, FLOAT.w * 0.9), mat(T.pillow), [0, -FLOAT.h * 0.75, 0], { name: "kamp.float.base" });
  return g;
}

// A length of fishing line, one metre along +y from the origin (Held.stretch sets its length).
export function line(): THREE.Group {
  const g = new THREE.Group();
  put(g, G.box(0.0025, 1, 0.0025), mat(T.line), [0, 0.5, 0], { name: "kamp.line" });
  return g;
}

// The cutlery tin on the grill shelf: a square tin with camp forks standing in it, handles up.
export const TIN = { w: 0.07, h: 0.1, forks: 3 };

export function cutleryTin(): THREE.Group {
  const g = new THREE.Group();
  put(g, G.bev(TIN.w, TIN.h, TIN.w, 0.006), mat(T.tin, { metal: true }), [0, TIN.h / 2, 0], { name: "tin.body" });
  return g;
}
