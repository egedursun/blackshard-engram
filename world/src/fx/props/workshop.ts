import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";

export const SHEET = { w: 0.205, h: 0.27, card: [0.12, 0.08] as [number, number], photo: [0.09, 0.11] as [number, number] };

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function lines(o: THREE.Object3D, w: number, h: number, n: number, color: string, z: number): void {
  for (let i = 0; i < n; i++) {
    const len = w * (0.55 + 0.35 * Math.abs(Math.sin(i * 2.3)));
    put(o, G.box(len, 0.006, 0.0008), mat(color, { rough: 0.8 }), [-w / 2 + 0.02 + len / 2, h - 0.03 - i * (h - 0.05) / n, z]);
  }
}

export const PROPS: Record<string, PropBuild> = {
  page: () => {
    const o = g("page");
    const paper = mat(C.paper, { rough: 0.85, side: THREE.DoubleSide });
    put(o, G.box(SHEET.w, SHEET.h, 0.0015), paper, [0, SHEET.h / 2 - 0.03, 0]);
    lines(o, SHEET.w - 0.04, SHEET.h - 0.03, 9, "#3a3f4a", 0.0012);
    return o;
  },
  card: () => {
    const o = g("card");
    const [w, h] = SHEET.card;
    put(o, G.box(w, h, 0.002), mat("#ffe07a", { rough: 0.8 }), [0, h / 2 - 0.02, 0]);
    lines(o, w - 0.02, h - 0.01, 3, "#3b6fd8", 0.0014);
    return o;
  },
  photo: () => {
    const o = g("photo");
    const [w, h] = SHEET.photo;
    put(o, G.box(w, h, 0.002), M.white(), [0, h / 2 - 0.02, 0]);
    put(o, G.box(w - 0.014, w - 0.014, 0.0005), mat("#8fb7e8", { rough: 0.6 }), [0, h / 2 - 0.02 + 0.012, 0.0012]);
    return o;
  },
  camera: () => {
    const o = g("camera");
    put(o, G.rbox(0.13, 0.085, 0.07, 0.015), mat("#f2f4f7", { rough: 0.4 }), [0, 0.0425, 0]);
    put(o, G.cyl(0.026, 0.028, 0.025, 20), M.dark(), [0, 0.045, 0.045], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.circle(0.018, 20), mat("#7fb8ff", { rough: 0.2, glow: 0.4 }), [0, 0.045, 0.058]);
    put(o, G.box(0.03, 0.014, 0.004), mat("#fff3c4", { rough: 0.3, glow: 0.3 }), [0.04, 0.072, 0.036], { name: "glow.flash" });
    return o;
  },
  disk: () => {
    const o = g("disk");
    put(o, G.rbox(0.09, 0.004, 0.09, 0.006), mat("#3b4250", { rough: 0.5 }), [0, 0.002, 0]);
    put(o, G.box(0.05, 0.0008, 0.03), M.chrome(), [0, 0.0045, -0.028]);
    put(o, G.box(0.06, 0.0008, 0.035), mat(C.paper, { rough: 0.8 }), [0, 0.0045, 0.02]);
    return o;
  },
  pencil: () => {
    const o = g("pencil");
    put(o, G.cyl(0.0045, 0.0045, 0.15, 8), mat(C.amber, { rough: 0.6 }), [0, 0.075, 0]);
    put(o, G.cone(0.0045, 0.018, 8), mat(C.wood, { rough: 0.7 }), [0, -0.009, 0], { rot: [Math.PI, 0, 0] });
    return o;
  },
  drawing: () => {
    const o = g("drawing");
    put(o, G.box(0.3, 0.0015, 0.22), mat("#f4efe2", { rough: 0.9 }), [0, 0, 0]);
    put(o, G.box(0.18, 0.0008, 0.004), mat("#3a4256", { rough: 0.6 }), [0, 0.0012, -0.03]);
    put(o, G.box(0.004, 0.0008, 0.12), mat("#3a4256", { rough: 0.6 }), [-0.05, 0.0012, 0.01]);
    return o;
  },
  headphones: () => {
    const o = g("headphones");
    put(o, G.torus(0.09, 0.008, 24, Math.PI), M.dark(), [0, 0, 0]);
    for (const sx of [-1, 1]) put(o, G.cyl(0.035, 0.035, 0.03, 18), mat(C.coral, { rough: 0.5 }), [sx * 0.09, -0.01, 0], { rot: [0, 0, Math.PI / 2] });
    return o;
  },
};
