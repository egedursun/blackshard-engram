import * as THREE from "three";
import { FLUSH, G, group, put, type V3 } from "../kit";
import type { Size } from "../spec";
import { HOBBY_DIMS as D } from "./rules";
import { H } from "./parts";
import { HOBBY_THEME as HT } from "../../scene/theme-hobby";

function yogaMat(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "yoga_mat";
  const t = D.yoga.mat;
  put(g, G.bev(s.w, t, s.d - 0.1), H.sage(), [0, t / 2, -0.05], { name: "mat.top" });
  for (let k = 0; k < 6; k++) put(g, G.bev(s.w - 0.06, 2 * FLUSH, 0.012), H.tone(HT.detail.matLine, 0.95), [0, t + FLUSH, -s.d / 2 + 0.2 + k * 0.28], { name: "mat.line" });
  put(g, G.bev(0.22, 0.1, 0.14, 0.012), H.cork(), [-s.w / 2 + 0.11, 0.05, s.d / 2 - 0.05], { name: "mat.block" });
  put(g, G.facet(0.04, 0.04, s.w * 0.7, 8), H.tone(HT.detail.strap, 0.9), [0.08, 0.04, s.d / 2 - 0.05], { name: "mat.strap", rot: [0, 0, Math.PI / 2] });
  return g;
}

function meditationCushion(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "meditation_cushion";
  const C2 = D.cushion;
  put(g, G.bev(s.w, C2.base, s.d, 0.015), H.indigo(), [0, C2.base / 2, 0], { name: "cushion.mat" });
  put(g, G.facet(C2.r * 0.92, C2.r, C2.h, 8), H.tone(HT.detail.cushion, 0.9), [0, C2.base + C2.h / 2, 0], { name: "cushion.seat" });
  put(g, G.facet(C2.r * 0.6, C2.r * 0.92, 0.012, 8), H.tone(HT.detail.cushionTop, 0.9), [0, C2.base + C2.h + 0.006, 0], { name: "cushion.top" });
  return g;
}

export const PEDESTAL = { bowl: [0, D.pedestal.h + 0.04, 0] as V3, balls: [[-0.045, 0.035, 0], [0.045, 0.035, 0], [0, 0.07, 0.02]] as V3[] };

function jugglingSpot(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "juggling_spot";
  const P = D.pedestal;
  put(g, G.bev(s.w, 0.04, s.d, 0.008), H.walnut(), [0, 0.02, 0], { name: "pedestal.foot" });
  put(g, G.bev(0.12, P.h - 0.07, 0.12, 0.01), H.walnut(), [0, 0.04 + (P.h - 0.07) / 2, 0], { name: "pedestal.column" });
  put(g, G.bev(0.24, 0.03, 0.24, 0.006), H.oakDeep(), [0, P.h - 0.015, 0], { name: "pedestal.top" });
  put(g, G.facet(P.bowl, P.bowl * 0.7, 0.05, 8, true), H.tone(HT.detail.brushPot, 0.5), [0, P.h + 0.025, 0], { name: "pedestal.bowl" });
  const balls = group(g, PEDESTAL.bowl, 0, "juggling.balls");
  [HT.paint.red, HT.paint.yellow, HT.paint.blue].forEach((c, k) => put(balls, G.sphere(0.04), H.tone(c, 0.5), PEDESTAL.balls[k], { name: `juggling.ball.${k}` }));
  return g;
}

export const FLOOR_STATIONS = {
  yoga_mat: { build: yogaMat },
  meditation_cushion: { build: meditationCushion },
  juggling_spot: { build: jugglingSpot },
};
