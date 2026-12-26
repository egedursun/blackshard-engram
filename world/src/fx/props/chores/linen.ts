import * as THREE from "three";
import { BOARD, SCRUB, brushModel, ironModel, sprayModel } from "../../../items/chores";
import { FLUSH, G, block, mat, put } from "../../../items/kit";
import { TONES } from "../../../scene/theme";
import type { PropBuild } from "../core";

const T = TONES.chores;

export const LINEN = {
  bundle: { r: 0.09, lumps: [[0, 0, 0, 1], [0.07, 0.02, 0.03, 0.8], [-0.07, 0.015, -0.02, 0.85], [0.02, 0.06, -0.04, 0.7], [-0.03, 0.05, 0.05, 0.65]] as [number, number, number, number][] },
  shirt: { w: 0.42, h: 0.5, t: 0.012, sleeve: 0.16, collar: 0.1 },
  folded: { w: 0.15, d: 0.16, h: 0.03 },
  mist: { len: 0.32, r: 0.09 },
  crumpled: { r: 0.08 },
  iron: { grip: [0.02, BOARD.iron.h * 0.85 + 0.0125, 0] as [number, number, number] },
  spray: { grip: [0, 0.11, 0] as [number, number, number], nozzle: [0, 0.165, 0.045] as [number, number, number] },
  brush: { grip: [0, SCRUB.bristle + SCRUB.h + 0.02, 0] as [number, number, number] },
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

const cloth = (k: number) => mat(T.laundry[k % T.laundry.length], { rough: 0.95 });

export const LINEN_PROPS: Record<string, PropBuild> = {
  laundry_bundle: () => {
    const o = g("laundry_bundle");
    LINEN.bundle.lumps.forEach(([x, y, z, s], k) => put(o, G.bev(LINEN.bundle.r * s * 2.3, LINEN.bundle.r * s * 1.4, LINEN.bundle.r * s * 2), cloth(k), [x, y, z], { rot: [0, k * 0.7, 0], name: "prop.bundle" }));
    put(o, G.box(0.05, 0.12, 0.02), cloth(3), [0.09, -0.06, 0.04], { rot: [0.2, 0, 0.3], name: "prop.bundle.sleeve" });
    return o;
  },
  shirt_hang: () => {
    const o = g("shirt_hang");
    const S = LINEN.shirt;
    const m = cloth(0);
    block(o, S.w, S.h, S.t, m, [0, -S.h, 0], { name: "prop.shirt.body", sharp: true });
    for (const sx of [-1, 1]) put(o, G.box(S.sleeve * 0.6, S.sleeve, S.t), m, [sx * (S.w / 2 + S.sleeve * 0.22), -S.sleeve * 0.55, 0], { rot: [0, 0, sx * 0.55], name: "prop.shirt.sleeve" });
    block(o, S.collar, 0.03, S.t + 0.004, cloth(2), [0, -0.03 + FLUSH, 0], { name: "prop.shirt.collar", sharp: true });
    return o;
  },
  shirt_crumpled: () => {
    const o = g("shirt_crumpled");
    const R = LINEN.crumpled.r;
    put(o, G.bev(R * 2.6, R * 1.1, R * 2), cloth(0), [0, 0, 0], { rot: [0, 0.3, 0], name: "prop.crumpled" });
    put(o, G.bev(R * 1.44, R * 0.72, R * 1.2), cloth(0), [R * 0.7, 0.01, R * 0.3], { rot: [0, -0.5, 0], name: "prop.crumpled" });
    return o;
  },
  shirt_folded: () => {
    const o = g("shirt_folded");
    const F = LINEN.folded;
    block(o, F.w, F.h, F.d, cloth(0), [0, 0, 0], { name: "prop.folded", r: 0.008 });
    block(o, F.w * 0.4, 0.006, 0.03, cloth(2), [0, F.h, -F.d / 2 + 0.03], { name: "prop.folded.collar", sharp: true });
    return o;
  },
  iron: () => {
    const o = g("iron");
    ironModel(o);
    return o;
  },
  spray_bottle: () => {
    const o = g("spray_bottle");
    sprayModel(o, [0, 0, 0], "prop.spray");
    return o;
  },
  spray_mist: () => {
    const o = g("spray_mist");
    const M = LINEN.mist;
    put(o, G.facet(0, M.r, M.len), mat(T.mist, { rough: 0.2, opacity: 0.35, depthWrite: false }), [0, 0, M.len / 2], { rot: [-Math.PI / 2, 0, 0], name: "prop.mist" });
    return o;
  },
  scrub_brush: () => {
    const o = g("scrub_brush");
    brushModel(o, [0, 0, 0], "prop.brush");
    return o;
  },
};
