import * as THREE from "three";
import { G, mat, put } from "../../../items/kit";
import { TONES } from "../../../scene/theme";
import type { PropBuild } from "../core";

const T = TONES.chores;

export const KITCHEN_PROP = {
  sponge: { w: 0.09, h: 0.035, d: 0.06, scrub: 0.008 },
  dish: { r: 0.11, h: 0.014, well: 0.07 },
  bag: { r: 0.15, h: 0.4, neck: 0.05, knot: 0.025 },
  folded: { w: 0.12, h: 0.018, d: 0.09 },
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function sponge(): THREE.Group {
  const o = g("sponge");
  const S = KITCHEN_PROP.sponge;
  put(o, G.rbox(S.w, S.h - S.scrub, S.d, 0.008), mat(T.sponge, { rough: 0.95 }), [0, S.scrub / 2, 0], { name: "prop.sponge" });
  put(o, G.rbox(S.w, S.scrub, S.d, 0.003), mat(T.scrub, { rough: 0.8 }), [0, -S.h / 2 + S.scrub / 2, 0], { name: "prop.scrub" });
  return o;
}

function dish(dirty: boolean): PropBuild {
  return () => {
    const o = g(dirty ? "dish_dirty" : "dish_clean");
    const D = KITCHEN_PROP.dish;
    put(o, G.facet(D.r, D.r * 0.82, D.h), mat(T.plate, { rough: 0.3 }), [0, 0, D.r], { name: "prop.dish" });
    put(o, G.facetRing(D.r - 0.006, 0.008, 0.008), mat(T.plateRim, { rough: 0.3 }), [0, D.h / 2, D.r], { rot: [Math.PI / 2, 0, 0], name: "prop.rim" });
    if (dirty)
      for (const [x, z, r] of [
        [0.02, D.r - 0.03, 0.028],
        [-0.035, D.r + 0.02, 0.02],
        [0.04, D.r + 0.035, 0.014],
      ] as [number, number, number][])
        put(o, G.facetDisc(r), mat(T.grime, { rough: 0.9 }), [x, D.h / 2 + 0.0015, z], { rot: [-Math.PI / 2, 0, 0], name: "prop.grime" });
    return o;
  };
}

function bag(tied: boolean): PropBuild {
  return () => {
    const o = g(tied ? "trash_bag_tied" : "trash_bag");
    const B = KITCHEN_PROP.bag;
    const skin = mat(T.bag, { rough: 0.55 });
    put(o, G.bev(B.r * 2, B.h, B.r * 1.84, B.r * 0.5), skin, [0, -B.neck - B.h / 2 + 0.02, 0], { name: "prop.bag" });
    put(o, G.facet(0.02, B.r * 0.55, B.neck + 0.02), skin, [0, -B.neck / 2 - 0.01, 0], { name: "prop.neck" });
    if (tied) {
      put(o, G.bev(B.knot * 2, B.knot * 2, B.knot * 2), skin, [0, 0.005, 0], { name: "prop.knot" });
      for (const s of [-1, 1]) put(o, G.bev(0.018, 0.058, 0.018), skin, [s * 0.025, 0.02, 0], { rot: [0, 0, s * 0.9], name: "prop.ear" });
    } else put(o, G.facetRing(0.035, 0.016, 0.016), skin, [0, 0.005, 0], { rot: [Math.PI / 2, 0, 0], name: "prop.mouth" });
    return o;
  };
}

function folded(): THREE.Group {
  const o = g("bag_folded");
  const F = KITCHEN_PROP.folded;
  put(o, G.rbox(F.w, F.h, F.d, 0.004), mat(T.bagFresh, { rough: 0.6 }), [0, 0, 0], { name: "prop.folded" });
  return o;
}

export const KITCHEN_PROPS: Record<string, PropBuild> = {
  sponge,
  dish_dirty: dish(true),
  dish_clean: dish(false),
  trash_bag: bag(false),
  trash_bag_tied: bag(true),
  bag_folded: folded,
};
