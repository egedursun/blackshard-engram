import * as THREE from "three";
import { G, mat, put } from "../../../items/kit";
import { HOBBY_TONES as T } from "../../../items/hobby/rules";
import { HELD_CLOTH } from "../../held";
import type { PropBuild } from "../core";

export const CRAFT_PROP = {
  needle: { len: 0.3, r: 0.0045, grip: 0.05 },
  row: [0.12, 0.016, 0.01] as [number, number, number],
  brush: { len: 0.19, tip: 0.035, below: 0.085 },
  sheet: 0.15,
};

function g(name: string): THREE.Group {
  const o = new THREE.Group();
  o.name = `prop.${name}`;
  return o;
}

const cloth = () => mat("#d8d6d1", { rough: 0.85 });
const steel = () => mat(T.steel, { rough: 0.28, metal: 0.75 });
const wood = () => mat(T.oak, { rough: 0.55 });
const ink = () => mat(T.ink, { rough: 0.4 });

function needle(): THREE.Group {
  const o = g("knit_needle");
  const N = CRAFT_PROP.needle;
  put(o, G.facet(N.r, N.r, N.len, 6), wood(), [N.len / 2 - N.grip, 0, 0], { rot: [0, 0, Math.PI / 2], name: "needle.rod" });
  put(o, G.facet(0.0, N.r, 0.03, 6), wood(), [N.len - N.grip + 0.015, 0, 0], { rot: [0, 0, -Math.PI / 2], name: "needle.tip" });
  put(o, G.bev(0.016, 0.016, 0.016, 0.003), mat(T.walnut, { rough: 0.5 }), [-N.grip - 0.008, 0, 0], { name: "needle.knob" });
  return o;
}

function row(): THREE.Group {
  const o = g("knit_row");
  const [w, h, d] = CRAFT_PROP.row;
  put(o, G.bev(w, h, d, 0.003), cloth(), [0, 0, 0], { name: HELD_CLOTH });
  return o;
}

function sewNeedle(): THREE.Group {
  const o = g("sew_needle");
  put(o, G.box(0.0025, 0.0025, 0.05), steel(), [0, 0, 0.02], { name: "sew.needle" });
  put(o, G.box(0.0018, 0.0018, 0.06), cloth(), [0.002, 0, -0.03], { name: HELD_CLOTH });
  return o;
}

function brush(): THREE.Group {
  const o = g("calli_brush");
  const B = CRAFT_PROP.brush;
  put(o, G.facet(0.006, 0.006, B.len, 6), mat(T.walnut, { rough: 0.45 }), [0, B.len / 2 - B.below + B.tip, 0], { name: "brush.handle" });
  put(o, G.facet(0.0075, 0.0075, 0.018, 6), steel(), [0, -B.below + B.tip + 0.009, 0], { name: "brush.ferrule" });
  put(o, G.facet(0.0065, 0.0, B.tip, 6), ink(), [0, -B.below + B.tip / 2, 0], { name: "brush.tip", rot: [Math.PI, 0, 0] });
  return o;
}

function bead(): THREE.Group {
  const o = g("bead");
  put(o, G.sphere(0.009), cloth(), [0, 0, 0], { name: HELD_CLOTH });
  return o;
}

function pliers(): THREE.Group {
  const o = g("jewel_pliers");
  for (const sx of [-1, 1]) {
    put(o, G.box(0.008, 0.008, 0.08), mat("#c8453c", { rough: 0.5 }), [sx * 0.012, 0, -0.03], { name: "pliers.grip", rot: [0, sx * 0.12, 0] });
    put(o, G.box(0.004, 0.004, 0.05), steel(), [sx * 0.003, 0, 0.035], { name: "pliers.nose" });
  }
  return o;
}

function sheet(name: string, pts: [number, number][]): PropBuild {
  return () => {
    const o = g(name);
    const m = put(o, G.facetPrism(`origami-held-${name}`, pts, 0.003), cloth(), [0, 0, 0], { name: HELD_CLOTH, rot: [-Math.PI / 2, 0, 0] });
    m.castShadow = true;
    return o;
  };
}

const S = CRAFT_PROP.sheet / 2;

export const CRAFT_PROPS: Record<string, PropBuild> = {
  knit_needle: needle,
  knit_row: row,
  sew_needle: sewNeedle,
  calli_brush: brush,
  bead,
  jewel_pliers: pliers,
  fold_square: sheet("fold_square", [[-S, -S], [S, -S], [S, S], [-S, S]]),
  fold_tri: sheet("fold_tri", [[-S, -S], [S, -S], [-S, S]]),
  fold_kite: sheet("fold_kite", [[0, -S], [S * 0.5, 0], [0, S], [-S * 0.5, 0]]),
  fold_bird: sheet("fold_bird", [[-S, 0], [-S * 0.2, -S * 0.2], [0, -S * 0.7], [S * 0.2, -S * 0.2], [S, 0.0], [S * 0.2, S * 0.15], [0, S * 0.5], [-S * 0.2, S * 0.15]]),
};
