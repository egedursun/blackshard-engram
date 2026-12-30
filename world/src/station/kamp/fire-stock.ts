import * as THREE from "three";
import { G, mat as kitMat, put } from "../../items/kit";
import { KAMP_TONES as T } from "./theme";

// The fire pastimes' and the coffee's stock (stock.ts's rule: built once, used as the piece in place and as the prop
// in the hand, so a hand-over is a crossfade between two identical copies): the matchbox and the matches, the
// kindling bundle, the telescopic toasting fork, the marshmallows and their bag, and the camp cezve. Boxes and
// chamfered blocks only. Every piece stands on its own base at y 0 (the fork and the match lie along +y from their
// butt), centred, front to +z.

function mat(color: string, o: { glow?: boolean; metal?: boolean } = {}) {
  return o.glow ? kitMat(color, { rough: 0.4, glow: 1.0 }) : o.metal ? kitMat(color, { rough: 0.3, metal: 0.55 }) : kitMat(color, { rough: 0.6 });
}

export const FIRE_STOCK = {
  matchbox: { w: 0.1, h: 0.032, d: 0.065, strike: 0.012 },
  match: { len: 0.05, w: 0.0035, head: 0.007, flame: 0.024 },
  kindling: { len: 0.28, sticks: 7, w: 0.022, tie: 0.05 },
  // The toasting fork: a wooden grip, a steel rod that telescopes out of it, two prongs at its tip.
  fork: { grip: 0.18, gripW: 0.026, rod: 0.007, short: 0.16, long: 1.05, prongs: 0.07, gap: 0.018 },
  marsh: { s: 0.036 },
  bag: { w: 0.16, h: 0.11, d: 0.1 },
  // The camp cezve: a squared copper pot, a long handle along its -z (the holder's side), the brew inside.
  cezve: { w: 0.075, h: 0.085, wall: 0.005, floor: 0.006, handle: 0.16, top: 0.068, fill: 0.62 },
  spoon: { len: 0.13, bowl: 0.022 },
};

// The matchbox, closed, its striking strip along both long sides.
export function matchbox(): THREE.Group {
  const g = new THREE.Group();
  const M = FIRE_STOCK.matchbox;
  put(g, G.bev(M.w, M.h, M.d, 0.003), mat(T.matchbox), [0, M.h / 2, 0], { name: "kamp.matchbox.body" });
  put(g, G.box(M.w * 0.7, 0.002, M.d * 0.7), mat(T.paper), [0, M.h + 0.0005, 0], { name: "kamp.matchbox.label" });
  for (const z of [-1, 1]) put(g, G.box(M.w * 0.9, M.h * 0.6, 0.002), mat(T.char), [0, M.h / 2, z * (M.d / 2 + 0.0005)], { name: "kamp.matchbox.strike" });
  return g;
}

// A match along +y from its butt: plain, lit (the head burning in a small layered flame) or spent (a black head).
export function match(state: "plain" | "lit" | "spent"): THREE.Group {
  const g = new THREE.Group();
  const M = FIRE_STOCK.match;
  put(g, G.box(M.w, M.len, M.w), mat(T.woodPale), [0, M.len / 2, 0], { name: "kamp.match.stick" });
  put(g, G.box(M.head, M.head * 1.4, M.head), mat(state === "spent" ? T.char : T.matchbox), [0, M.len + M.head * 0.5, 0], { name: "kamp.match.head" });
  if (state === "lit") {
    put(g, G.box(M.flame * 0.55, M.flame, M.flame * 0.55), mat(T.flame, { glow: true }), [0, M.len + M.head + M.flame / 2, 0], { name: "glow.kamp.match.flame" });
    put(g, G.box(M.flame * 0.3, M.flame * 0.6, M.flame * 0.3), mat(T.flameCore, { glow: true }), [0, M.len + M.head + M.flame * 0.35, 0], { name: "glow.kamp.match.core" });
  }
  return g;
}

// The kindling bundle: split sticks tied with twine; `burning` adds the small flames of a bundle that has caught.
export function kindling(burning = 0): THREE.Group {
  const g = new THREE.Group();
  const K = FIRE_STOCK.kindling;
  // Each stick a touch apart from the next (height and spread), so no two share a face.
  for (let i = 0; i < K.sticks; i++) put(g, G.box(K.len - i * 0.006, K.w, K.w), mat(i % 2 ? T.woodPale : T.wood), [0, K.w / 2 + (i % 3) * K.w * 0.95 + i * 0.0011, -0.036 + (i % 4) * 0.0235], { name: "kamp.kindling.stick", rot: [0, (i - 3) * 0.04, 0] });
  put(g, G.box(K.tie, K.w * 3.3, 0.1), mat(T.rope), [0, K.w * 1.6, 0.005], { name: "kamp.kindling.tie" });
  if (burning > 0) {
    const tones = [T.ember, T.flame, T.flameMid, T.flameCore];
    for (let i = 0; i < 5; i++) {
      const h = (0.08 + 0.05 * ((i * 7) % 3)) * burning;
      put(g, G.box(0.03, h, 0.03), mat(tones[i % tones.length], { glow: true }), [-0.09 + i * 0.045, K.w * 3 + h / 2, -0.01 + (i % 2) * 0.02], { name: "glow.kamp.kindling.flame", rot: [0, i * 0.7, 0] });
    }
  }
  return g;
}

// The toasting fork's parts, each along +y from its own origin: the grip (fixed), the rod (one metre, stretched to its
// length by Held.stretch) and the prongs (at the rod's tip).
export function forkGrip(): THREE.Group {
  const g = new THREE.Group();
  const F = FIRE_STOCK.fork;
  put(g, G.bev(F.gripW, F.grip, F.gripW, 0.004), mat(T.wood), [0, F.grip / 2, 0], { name: "kamp.fork.grip" });
  put(g, G.box(F.gripW + 0.004, 0.012, F.gripW + 0.004), mat(T.steel, { metal: true }), [0, F.grip - 0.005, 0], { name: "kamp.fork.ferrule" });
  return g;
}

export function forkRod(): THREE.Group {
  const g = new THREE.Group();
  const F = FIRE_STOCK.fork;
  put(g, G.box(F.rod, 1, F.rod), mat(T.steel, { metal: true }), [0, 0.5, 0], { name: "kamp.fork.rod" });
  return g;
}

export function forkTip(): THREE.Group {
  const g = new THREE.Group();
  const F = FIRE_STOCK.fork;
  put(g, G.box(F.gap * 2 + F.rod, F.rod, F.rod), mat(T.steel, { metal: true }), [0, F.rod / 2, 0], { name: "kamp.fork.yoke" });
  for (const x of [-1, 1]) put(g, G.box(F.rod * 0.8, F.prongs, F.rod * 0.8), mat(T.steel, { metal: true }), [x * F.gap, F.prongs / 2, 0], { name: "kamp.fork.prong" });
  return g;
}

// The whole fork as it lies in the chest: grip, the rod pushed in, the prongs.
export function fork(): THREE.Group {
  const g = new THREE.Group();
  const F = FIRE_STOCK.fork;
  g.add(forkGrip());
  const rod = forkRod();
  rod.position.y = F.grip - 0.004;
  rod.scale.y = F.short;
  g.add(rod);
  const tip = forkTip();
  tip.position.y = F.grip - 0.004 + F.short;
  g.add(tip);
  return g;
}

// A marshmallow, `toast` 0 white .. 1 brown in steps of a quarter (the hand crossfades between steps).
export function marshmallow(toast: number): THREE.Group {
  const g = new THREE.Group();
  const s = FIRE_STOCK.marsh.s;
  const k = Math.round(Math.max(0, Math.min(1, toast)) * 4) / 4;
  const tone = k <= 0 ? T.marsh : new THREE.Color(T.marsh).lerp(new THREE.Color(k < 0.75 ? T.marshToast[0] : T.marshToast[1]), k < 0.75 ? k / 0.75 : 1).getStyle();
  put(g, G.bev(s, s, s, 0.006), mat(tone), [0, s / 2, 0], { name: "kamp.marsh" });
  if (k >= 0.5) put(g, G.box(s * 0.7, 0.003, s * 0.7), mat(T.marshToast[1]), [0, s + 0.001, 0], { name: "kamp.marsh.crust" });
  return g;
}

// The bag of marshmallows: a paper bag, open at the top, a few marshmallows showing.
export function bag(): THREE.Group {
  const g = new THREE.Group();
  const B = FIRE_STOCK.bag;
  const s = FIRE_STOCK.marsh.s;
  put(g, G.bev(B.w, B.h, B.d, 0.008), mat(T.bagPaper), [0, B.h / 2, 0], { name: "kamp.bag.paper" });
  put(g, G.box(B.w - 0.02, 0.004, B.d - 0.02), mat(T.paper), [0, B.h + 0.001, 0], { name: "kamp.bag.inside" });
  for (let i = 0; i < 3; i++) put(g, G.bev(s, s, s, 0.006), mat(T.marsh), [-0.045 + i * 0.045, B.h - s * 0.35, (i % 2) * 0.02 - 0.01], { name: "kamp.bag.marsh" });
  return g;
}

// The camp cezve, empty: a squared copper pot with a rolled rim and a long flat handle out of its -z side.
export function cezve(): THREE.Group {
  const g = new THREE.Group();
  const C = FIRE_STOCK.cezve;
  const copper = mat(T.copper, { metal: true });
  put(g, G.box(C.w, C.floor, C.w), copper, [0, C.floor / 2, 0], { name: "prop.body" });
  for (const z of [-1, 1]) put(g, G.box(C.w, C.h - C.floor, C.wall), copper, [0, C.floor + (C.h - C.floor) / 2, z * (C.w / 2 - C.wall / 2)], { name: "prop.body" });
  for (const x of [-1, 1]) put(g, G.box(C.wall, C.h - C.floor, C.w - C.wall * 2), copper, [x * (C.w / 2 - C.wall / 2), C.floor + (C.h - C.floor) / 2, 0], { name: "prop.body" });
  put(g, G.box(C.w + 0.004, 0.006, C.w + 0.004), copper, [0, C.h - 0.003, 0], { name: "kamp.cezve.rim" });
  put(g, G.box(0.014, 0.006, C.handle), mat(T.woodDeep), [0, C.h * 0.8, -(C.w / 2 + C.handle / 2 - 0.002)], { name: "kamp.cezve.handle", rot: [0.22, 0, 0] });
  return g;
}

// The cezve's inside, one metre tall (Held.stretch sets the brew's depth), tinted by Held.tint.
export function brewInside(): number {
  const C = FIRE_STOCK.cezve;
  return C.w - C.wall * 2 - 0.002;
}

// The coffee spoon, along +y from its tip end... the handle end at y 0, the bowl at the top.
export function spoon(): THREE.Group {
  const g = new THREE.Group();
  const S = FIRE_STOCK.spoon;
  put(g, G.box(0.008, S.len, 0.003), mat(T.steel, { metal: true }), [0, S.len / 2, 0], { name: "kamp.spoon.stem" });
  put(g, G.bev(S.bowl, S.bowl * 1.3, 0.008, 0.002), mat(T.steel, { metal: true }), [0, S.len + S.bowl * 0.5, 0.002], { name: "kamp.spoon.bowl" });
  return g;
}
