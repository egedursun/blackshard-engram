import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";

export const REVIEW_PROPS = {
  capsuleR: 0.048,
  capsuleLen: 0.12,
  lidOpen: 1.9,
  cardW: 0.07,
  cardH: 0.05,
  bandR: 0.18,
  cupR: 0.056,
  cupX: 0.182,
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function capsule(open: boolean): THREE.Group {
  const P = REVIEW_PROPS;
  const o = g(open ? "mail_capsule_open" : "mail_capsule");
  const body = mat(C.lime, { rough: 0.3, glow: 1.0 });
  const half = P.capsuleLen / 2;
  put(o, G.cyl(P.capsuleR, P.capsuleR, P.capsuleLen, 24), body, [0, 0, 0], { rot: [0, 0, Math.PI / 2] });
  put(o, G.hemi(P.capsuleR), body, [-half, 0, 0], { rot: [0, 0, Math.PI / 2] });
  put(o, G.torus(P.capsuleR + 0.002, 0.006, 24), M.steel(), [0, 0, 0], { rot: [0, Math.PI / 2, 0] });
  const lid = new THREE.Group();
  lid.position.set(half, P.capsuleR, 0);
  lid.rotation.z = open ? P.lidOpen : 0;
  put(lid, G.hemi(P.capsuleR), body, [0, -P.capsuleR, 0], { rot: [0, 0, -Math.PI / 2] });
  put(lid, G.torus(P.capsuleR + 0.002, 0.006, 24), M.chrome(), [0, -P.capsuleR, 0], { rot: [0, Math.PI / 2, 0] });
  o.add(lid);
  if (open) put(o, G.circle(P.capsuleR - 0.006, 20), mat(C.white, { rough: 0.4, glow: 0.8 }), [half + 0.001, 0, 0], { rot: [0, Math.PI / 2, 0] });
  return o;
}

export const PROPS: Record<string, PropBuild> = {
  mail_capsule: () => capsule(false),
  mail_capsule_open: () => capsule(true),
  mail_card: () => {
    const P = REVIEW_PROPS;
    const o = g("mail_card");
    put(o, G.rbox(P.cardW, 0.004, P.cardH, 0.006), mat(C.paper, { rough: 0.6 }), [0, 0, 0]);
    put(o, G.box(P.cardW * 0.7, 0.001, 0.006), mat(C.glow, { glow: 1.2 }), [0, 0.0025, -0.012]);
    put(o, G.box(P.cardW * 0.55, 0.001, 0.005), M.ink(), [-0.004, 0.0025, 0.004]);
    put(o, G.box(P.cardW * 0.6, 0.001, 0.005), M.ink(), [-0.002, 0.0025, 0.015]);
    return o;
  },
  headphones: () => {
    const P = REVIEW_PROPS;
    const o = g("headphones");
    put(o, G.torus(P.bandR, 0.012, 28, Math.PI), M.ink(), [0, 0, 0]);
    for (const sx of [-1, 1]) {
      put(o, G.cyl(P.cupR, P.cupR, 0.035, 20), M.cushion(), [sx * P.cupX, 0, 0], { rot: [0, 0, Math.PI / 2] });
      put(o, G.cyl(P.cupR * 0.55, P.cupR * 0.55, 0.004, 16), mat(C.glow, { glow: 1.0 }), [sx * (P.cupX + 0.019), 0, 0], { rot: [0, 0, Math.PI / 2] });
    }
    return o;
  },
};
