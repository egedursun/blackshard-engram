import * as THREE from "three";
import { C, G, mat, put } from "../../items/kit";
import { PARK_DIMS } from "../../station/park/dims";
import { CUT } from "../../character/wear-rules";
import { EAR } from "../../character/rig";
import { PROPORTIONS } from "../../character/outfit";
import type { PropBuild } from "./core";
import { addProps } from "./index";

// The calm park's things in hand: the book exchange's sketchbook and pencil, and the mat rack's yoga mat, rolled
// and spread. Sizes are the park's (PARK_DIMS), so the stock layer's copies on the shelf and rack and the held copies
// are the same objects. The book itself is the house's (fx/props/books.ts) and the headphones the wardrobe's
// (wear_headphones in fx/props/private.ts).

const SB = PARK_DIMS.bookShelf.sketchbook;
const MAT = PARK_DIMS.mat;

export const SKETCH_PROPS = {
  cover: "#3f5d6e",
  page: C.paper,
  ink: "#3b3b44",
  spiral: { n: 9, w: 0.012, gap: 0.004 },
  // Lines are drawn this far over the page so they never share its plane.
  lift: 0.0006,
  line: 0.0022,
  pencil: { len: 0.17, w: 0.008, tip: 0.018, wood: "#e2b04a", lead: "#2d2d33", end: "#d06a6a" },
  // The drawing grows stroke by stroke: STROKES.length states, each one stroke more than the last.
  strokes: 10,
};

function group(name: string): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.${name}`;
  return o;
}

// The pad lying flat, its spiral along the far (-z) edge; centred on the origin, page up (+y). State 0 shows the
// cover, state 1 the cover folded back under it and a blank page on top.
export function sketchbook(): THREE.Group {
  const o = group("sketchbook");
  o.userData.states = true;
  const S = SKETCH_PROPS;
  const cover = mat(S.cover, { rough: 0.85 });
  const paper = mat(S.page, { rough: 0.9 });
  const wire = mat("#9aa0a8", { rough: 0.4, metal: 0.6 });
  for (const open of [false, true]) {
    const st = new THREE.Group();
    st.name = open ? "prop.sketchbook.open" : "prop.sketchbook.shut";
    const t = SB.t;
    put(st, G.box(SB.w - 0.004, t - 0.003, SB.d - 0.006), paper, [0, 0, 0.002], { name: "prop.pages" });
    put(st, G.box(SB.w, 0.0015, SB.d), cover, [0, -t / 2 + 0.00075, 0], { name: "prop.board" });
    if (!open) put(st, G.box(SB.w, 0.0015, SB.d), cover, [0, t / 2 - 0.00075, 0], { name: "prop.board" });
    else put(st, G.box(SB.w - 0.004, 0.0008, SB.d - 0.008), paper, [0, t / 2 - 0.0016 + 0.0016, 0.003], { name: "prop.page" });
    const sp = S.spiral;
    for (let i = 0; i < sp.n; i++) {
      const x = -SB.w / 2 + 0.03 + (i * (SB.w - 0.06)) / (sp.n - 1);
      put(st, G.box(0.004, t + 0.004, sp.w), wire, [x, 0, -SB.d / 2 + sp.w / 2 - 0.002], { name: "prop.spiral" });
    }
    o.add(st);
  }
  return o;
}

// The view as the engram draws it, a stroke at a time, in page coordinates (u across, v away from the spiral,
// both -0.5..0.5): the horizon, the far hedge, a tree, the pond, the jetty, a bench, the reeds and the sky's line.
export const STROKES: [number, number, number, number][] = [
  [-0.42, 0.05, 0.42, 0.05],
  [-0.42, -0.08, -0.05, -0.08],
  [0.22, -0.32, 0.22, 0.02],
  [0.1, -0.32, 0.34, -0.32],
  [-0.3, 0.18, 0.18, 0.18],
  [-0.3, 0.32, 0.18, 0.32],
  [-0.05, 0.18, -0.05, 0.36],
  [0.26, 0.12, 0.4, 0.12],
  [-0.4, 0.22, -0.34, 0.4],
  [-0.42, -0.2, 0.0, -0.24],
];

export function sketchLines(): THREE.Group {
  const o = group("sketch_lines");
  o.userData.states = true;
  const S = SKETCH_PROPS;
  const ink = mat(S.ink, { rough: 0.9 });
  const w = SB.w - 0.03;
  const d = SB.d - 0.03;
  for (let n = 0; n <= S.strokes; n++) {
    const st = new THREE.Group();
    st.name = `prop.sketch_lines.${n}`;
    for (const [u0, v0, u1, v1] of STROKES.slice(0, n)) {
      const x0 = u0 * w;
      const z0 = v0 * d;
      const x1 = u1 * w;
      const z1 = v1 * d;
      const len = Math.hypot(x1 - x0, z1 - z0);
      put(st, G.box(len, 0.0004, S.line), ink, [(x0 + x1) / 2, S.lift, (z0 + z1) / 2], { rot: [0, -Math.atan2(z1 - z0, x1 - x0), 0], name: "prop.line" });
    }
    o.add(st);
  }
  return o;
}

// A pencil along +z, its point at +z: a square wood body, a sharpened tip and an eraser end.
export function sketchPencil(): THREE.Group {
  const o = group("sketch_pencil");
  const P = SKETCH_PROPS.pencil;
  // The body starts inside the eraser's ferrule, which stands a millimetre proud of it all round, so no faces meet.
  put(o, G.box(P.w, P.w, P.len - P.tip - 0.006), mat(P.wood, { rough: 0.6 }), [0, 0, -P.tip / 2 + 0.003], { name: "prop.handle" });
  put(o, G.box(P.w * 0.55, P.w * 0.55, P.tip), mat("#e9d2a6", { rough: 0.7 }), [0, 0, P.len / 2 - P.tip / 2], { name: "prop.wood" });
  put(o, G.box(P.w * 0.3, P.w * 0.3, 0.006), mat(P.lead, { rough: 0.5 }), [0, 0, P.len / 2 + 0.002], { name: "prop.tip" });
  put(o, G.box(P.w + 0.002, P.w + 0.002, 0.014), mat(P.end, { rough: 0.7 }), [0, 0, -P.len / 2 + 0.007], { name: "prop.end" });
  return o;
}

export const MAT_PROPS = { colour: "#5e8f7c", inner: "#4c7867", band: "#2f3a40" };

// The rolled mat: a square-sectioned roll along y, centred on the origin, a strap round its middle, the spiral of the
// rolled layers on its ends. Along y so a held copy can shrink its section (scale) while keeping its width (stretch)
// as it unrolls.
export function matRoll(): THREE.Group {
  const o = group("mat_roll");
  const r = MAT.roll;
  put(o, G.box(r, MAT.w, r), mat(MAT_PROPS.colour, { rough: 0.85 }), [0, 0, 0], { name: "prop.roll" });
  for (const sy of [-1, 1]) {
    put(o, G.box(r * 0.6, 0.002, r * 0.6), mat(MAT_PROPS.inner, { rough: 0.85 }), [0, sy * (MAT.w / 2 + 0.001), 0], { name: "prop.roll.end" });
    put(o, G.box(r * 0.25, 0.0025, r * 0.25), mat(MAT_PROPS.colour, { rough: 0.85 }), [0, sy * (MAT.w / 2 + 0.0022), 0], { name: "prop.roll.end" });
  }
  put(o, G.box(r + 0.004, 0.03, r + 0.004), mat(MAT_PROPS.band, { rough: 0.7 }), [0, 0, 0], { name: "prop.strap" });
  return o;
}

// The spread mat: MAT.w across (x), one metre long along +y from the origin (the held copy stretches it to its
// length as it unrolls), MAT.thick deep along -z under its top face at z = 0.
export function matFlat(): THREE.Group {
  const o = group("mat_flat");
  put(o, G.box(MAT.w, 1, MAT.thick), mat(MAT_PROPS.colour, { rough: 0.9 }), [0, 0.5, -MAT.thick / 2], { name: "prop.mat" });
  return o;
}

// The pad's front cover on its own, hinged on the spiral: its origin on the hinge line (the spiral's edge at the
// pad's top), the board running away from it along +z. Opening the pad turns it over the spiral and under the pad.
export function sketchCover(): THREE.Group {
  const o = group("sketch_cover");
  put(o, G.box(SB.w, 0.0015, SB.d), mat(SKETCH_PROPS.cover, { rough: 0.85 }), [0, -0.00075, SB.d / 2], { name: "prop.board" });
  return o;
}

// A drawn page on its own, hinged like the cover: the sheet and the whole drawing, turned over when it is done.
export function sketchSheet(): THREE.Group {
  const o = group("sketch_sheet");
  const S = SKETCH_PROPS;
  put(o, G.box(SB.w - 0.004, 0.0008, SB.d - 0.008), mat(S.page, { rough: 0.9 }), [0, -0.0004, SB.d / 2 + 0.003], { name: "prop.page" });
  const lines = sketchLines();
  const last = lines.children[lines.children.length - 1];
  last.position.set(0, -0.0004 + 0.0004, SB.d / 2);
  o.add(last);
  return o;
}

// The wardrobe's headphones (its cut, CUT.headphones, and colours) sized to wear on the house heads: the cups over the
// ears (EAR) with the cut's gap, the band up over the crown with room for hair. Origin at the ears' midpoint, +y up,
// the head's frame; the pads (prop.pad) face the ears.
export const EAR_X = 0.1485;

export const PHONES = (() => {
  // One pair for every head: its pads close on the outer face of the ears of the built rigs, whose ear centres sit
  // EAR_X out from the head's middle (between the two bodies'; tests/park/calm.test.ts holds the rigs to it).
  const H = PROPORTIONS.male.head;
  const K = CUT.headphones;
  const ear = EAR_X + EAR.w / 2;
  const cup = ear + K.cup.gap + K.pad + K.cup.w / 2;
  const crown = H.y + H.h / 2 - (H.y + EAR.y) + 0.035;
  return { cup, crown, pad: ear + K.cup.gap + K.pad / 2 };
})();

// How far the band's pieces stand off the cup and off each other (above the coplanar gate's 0.3 mm).
const LAP = 0.001;

export function parkHeadphones(): THREE.Group {
  const o = group("park_headphones");
  const K = CUT.headphones;
  const P = PHONES;
  const shell = mat("#3b404b", { rough: K.rough });
  const dark = mat("#2b2f36", { rough: 0.6 });
  for (const sx of [-1, 1]) {
    put(o, G.box(K.cup.w, K.cup.h, K.cup.d), shell, [sx * P.cup, 0, 0], { name: "prop.cup" });
    put(o, G.box(K.pad, K.cup.h - 0.016, K.cup.d - 0.016), dark, [sx * P.pad, 0, 0], { name: "prop.pad" });
    // Each side of the band runs up the cup's outer face a millimetre proud of it, so the two never share a face.
    put(o, G.box(K.band.h, P.crown - K.cup.h / 2 + K.band.h, K.band.w), dark, [sx * (P.cup + K.cup.w / 2 + LAP + K.band.h / 2), (K.cup.h / 2 + P.crown) / 2, 0], { name: "prop.band" });
  }
  // The crown piece ends a millimetre inside each side and is a millimetre thinner front to back, so where it meets
  // the sides every face lies inside the other piece or clear of it.
  put(o, G.box(2 * (P.cup + K.cup.w / 2 + K.band.h), K.band.h, K.band.w - 2 * LAP), dark, [0, P.crown + K.band.h / 2, 0], { name: "prop.band" });
  return o;
}

export const PROPS: Record<string, PropBuild> = {
  park_headphones: parkHeadphones,
  sketchbook,
  sketch_cover: sketchCover,
  sketch_sheet: sketchSheet,
  sketch_lines: sketchLines,
  sketch_pencil: sketchPencil,
  mat_roll: matRoll,
  mat_flat: matFlat,
};

addProps(PROPS);
