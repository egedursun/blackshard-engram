import * as THREE from "three";
import { G, mat, put } from "../../items/kit";
import { PLAJ_CONTACT as C } from "../../station/plaj/contact";
import type { PropBuild } from "./core";
import { addProps } from "./index";

// The beach's things in hand, at PLAJ_CONTACT's sizes, so the stock layer's copies on the shelf, the rack and in the
// basket and the held copies are the same objects: a quarter panel of the striped towel, the square sand pail (empty
// and full) and its spade, and a flat stone. All blocky: boxes and chamfered blocks, nothing round.

export const PLAJ_PROP_TONES = {
  towel: "#f3ead8",
  stripe: "#2f8f9d",
  pail: "#e8644a",
  pailRim: "#c94e37",
  handle: "#e8e2d4",
  spade: "#f2b33d",
  shaft: "#e8e2d4",
  sand: "#e6cf9e",
  sandWet: "#cdb27c",
  stone: "#8d8a83",
  stoneLight: "#a6a29a",
};

const T = PLAJ_PROP_TONES;

function group(name: string): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.${name}`;
  return o;
}

// A quarter of the towel, 0.85 across × 0.45 along, one layer: three bands along its length (cream, sea, cream) as
// three blocks side by side, so no colour lies on another's face.
export function towelPanel(): THREE.Group {
  const o = group("plaj.towel.panel");
  const w = C.towel.w;
  const d = C.towel.len / 4;
  const t = C.towel.t;
  const bands = [d * 0.35, d * 0.3, d * 0.35];
  let z = -d / 2;
  bands.forEach((b, i) => {
    put(o, G.box(w, t, b), mat(i === 1 ? T.stripe : T.towel, { rough: 0.95 }), [0, 0, z + b / 2], { name: "prop.towel" });
    z += b;
  });
  return o;
}

// The towel's head panel rolled up from its outer end (the -z end) into a pillow, one state per step of the roll:
// the panel's flat rest (its bands cut where the roll has taken them) and the square roll lying on the sand at the
// rest's outer edge. State 0 is the flat panel itself, so the swap from the panel prop never shows.
export function towelRoll(): THREE.Group {
  const o = group("plaj.towel.roll");
  o.userData.states = true;
  const w = C.towel.w;
  const d = C.towel.len / 4;
  const t = C.towel.t;
  const R = C.towel.roll;
  const bands = [d * 0.35, d * 0.3, d * 0.35];
  for (let n = 0; n <= R.states; n++) {
    const st = new THREE.Group();
    st.name = `prop.towel.roll.${n}`;
    const r = n / R.states;
    const cut = -d / 2 + R.len * r;
    let z = -d / 2;
    bands.forEach((b, i) => {
      const z0 = Math.max(z, cut);
      const z1 = z + b;
      if (z1 - z0 > 1e-4) put(st, G.box(w, t, z1 - z0), mat(i === 1 ? T.stripe : T.towel, { rough: 0.95 }), [0, 0, (z0 + z1) / 2], { name: "prop.towel" });
      z += b;
    });
    const side = R.side * Math.sqrt(r);
    // The roll sits on the sand at the rest's edge (its bottom at the panel's underside), chamfered, cream with the
    // sea stripe showing on its ends.
    if (side > t) put(st, G.bev(w, side, side, Math.min(0.012, side / 4)), mat(T.towel, { rough: 0.95 }), [0, -t / 2 + side / 2, cut - side / 2], { name: "prop.towel" });
    o.add(st);
  }
  return o;
}

const P = C.pail;

// The square pail standing on its base (origin at the base's middle): four walls, a floor, a rim band and the
// handle's two lugs and bar. State 0 empty, state 1 full of damp sand to just under the rim.
export function pail(): THREE.Group {
  const o = group("plaj.pail");
  o.userData.states = true;
  for (const full of [false, true]) {
    const st = new THREE.Group();
    st.name = full ? "prop.pail.full" : "prop.pail.empty";
    const body = mat(T.pail, { rough: 0.55 });
    const rim = mat(T.pailRim, { rough: 0.55 });
    const s = P.top;
    const w = P.wall;
    // The walls stop inside the rim; the rim is a square ring round their top, a lip proud of them inside and out,
    // so no rim face lies on a wall face.
    const wallTop = P.h - 0.02;
    put(st, G.box(s, w, s), body, [0, w / 2, 0], { name: "prop.pail.floor" });
    for (const sx of [-1, 1]) put(st, G.box(w, wallTop - w, s), body, [sx * (s / 2 - w / 2), w + (wallTop - w) / 2, 0], { name: "prop.pail.wall" });
    for (const sz of [-1, 1]) put(st, G.box(s - 2 * w, wallTop - w, w), body, [0, w + (wallTop - w) / 2, sz * (s / 2 - w / 2)], { name: "prop.pail.wall" });
    const R = { out: s / 2 + 0.006, in: s / 2 - w - 0.003, y0: P.h - 0.03 };
    const band = R.out - R.in;
    for (const sz of [-1, 1]) put(st, G.box(2 * R.out, P.h - R.y0, band), rim, [0, (P.h + R.y0) / 2, sz * (R.in + band / 2)], { name: "prop.pail.rim" });
    for (const sx of [-1, 1]) put(st, G.box(band, P.h - R.y0, 2 * R.in), rim, [sx * (R.in + band / 2), (P.h + R.y0) / 2, 0], { name: "prop.pail.rim" });
    const hw = P.handle.t;
    const handle = mat(T.handle, { rough: 0.4 });
    for (const sx of [-1, 1]) put(st, G.box(hw, P.handle.h, hw), handle, [sx * (s / 2 + 0.006 + hw / 2), P.h + P.handle.h / 2 - 0.03, 0], { name: "prop.pail.handle" });
    put(st, G.box(s + 0.012 + 2 * hw, hw, hw), handle, [0, P.h + P.handle.h - 0.03 + hw / 2, 0], { name: "prop.pail.handle" });
    if (full) put(st, G.box(2 * R.in - 0.004, P.h - w - 0.035, 2 * R.in - 0.004), mat(T.sandWet, { rough: 1 }), [0, w + (P.h - w - 0.035) / 2, 0], { name: "prop.pail.sand" });
    o.add(st);
  }
  return o;
}

const S = C.spade;

// The spade, its blade at the origin's -z end and the grip at +z, lying along z (a hand holds it at the grip).
// State 1 carries a scoop of damp sand on the blade.
export function spade(): THREE.Group {
  const o = group("plaj.spade");
  o.userData.states = true;
  for (const loaded of [false, true]) {
    const st = new THREE.Group();
    st.name = loaded ? "prop.spade.loaded" : "prop.spade.empty";
    const blade = mat(T.spade, { rough: 0.5 });
    const shaft = mat(T.shaft, { rough: 0.45 });
    const L = S.shaft.len;
    put(st, G.box(S.blade.w, S.blade.t, S.blade.len), blade, [0, 0, -L / 2 - S.blade.len / 2], { name: "prop.spade.blade" });
    put(st, G.box(S.shaft.t, S.shaft.t, L), shaft, [0, 0, 0], { name: "prop.spade.shaft" });
    put(st, G.box(S.grip.w, S.grip.t, S.grip.t), shaft, [0, 0, L / 2 + S.grip.t / 2], { name: "prop.spade.grip" });
    if (loaded) put(st, G.bev(S.blade.w * 0.8, 0.03, S.blade.len * 0.75, 0.008), mat(T.sandWet, { rough: 1 }), [0, S.blade.t / 2 + 0.015, -L / 2 - S.blade.len / 2], { name: "prop.spade.sand" });
    o.add(st);
  }
  return o;
}

// A flat skipping stone: a chamfered slab, lying flat.
export function stone(): THREE.Group {
  const o = group("plaj.stone");
  const s = C.stones.stone;
  put(o, G.bev(s.w, s.t, s.d, 0.004), mat(T.stone, { rough: 0.7 }), [0, 0, 0], { name: "prop.stone" });
  return o;
}

export const PLAJ_PROPS: Record<string, PropBuild> = {
  "plaj.towel.panel": towelPanel,
  "plaj.towel.roll": towelRoll,
  "plaj.pail": pail,
  "plaj.spade": spade,
  "plaj.stone": stone,
};

addProps(PLAJ_PROPS);
