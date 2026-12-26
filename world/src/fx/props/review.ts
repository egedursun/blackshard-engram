import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import { BRAND } from "../../scene/theme";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const REVIEW_PROPS = {
  capsuleR: 0.048,
  capsuleLen: 0.12,
  lidOpen: 1.9,
  cardW: 0.07,
  cardH: 0.05,
  cupX: 0.202,
  cupY: 0.125,
  cupW: 0.04,
  cupH: 0.11,
  cupD: 0.1,
  pad: { w: 0.55, shift: 0.2 },
  bandTop: 0.322,
  bandW: 0.02,
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function capsule(open: boolean, name = open ? "mail_capsule_open" : "mail_capsule", color: string = C.lime): THREE.Group {
  const P = REVIEW_PROPS;
  const o = g(name);
  const body = mat(color, { rough: 0.3, glow: 1.0 });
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
  mail_capsule_new: () => capsule(false, "mail_capsule_new", BRAND.pink),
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
    const shell = mat(C.ink, { rough: 0.35 });
    const pad = mat(C.dark, { rough: 0.85 });
    const top = P.bandTop;
    const low = P.cupY + P.cupH / 2 - 0.01;
    put(o, G.rbox(P.cupX * 2 + P.bandW, P.bandW, 0.036, 0.008), shell, [0, top, 0]);
    put(o, G.rbox(P.cupX * 1.2, 0.012, 0.03, 0.005), mat(C.violet, { rough: 0.4, glow: 0.6 }), [0, top - P.bandW / 2 - 0.004, 0]);
    for (const sx of [-1, 1]) {
      put(o, G.rbox(P.bandW, top - low, 0.03, 0.006), shell, [sx * P.cupX, (top + low) / 2, 0]);
      put(o, G.rbox(P.cupW * P.pad.w, P.cupH, P.cupD, 0.012), pad, [sx * (P.cupX - P.cupW * P.pad.shift), P.cupY, 0], { name: "prop.pad" });
      put(o, G.rbox(P.cupW * 0.6, P.cupH * 0.96, P.cupD * 0.96, 0.014), shell, [sx * (P.cupX + P.cupW * 0.2), P.cupY, 0]);
      put(o, G.box(0.004, P.cupH * 0.5, P.cupD * 0.5), mat(C.violet, { rough: 0.4, glow: 1.4 }), [sx * (P.cupX + P.cupW * 0.5 + 0.002), P.cupY, 0]);
    }
    return o;
  },
};

addProps(PROPS);
