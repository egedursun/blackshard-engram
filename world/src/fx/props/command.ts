import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

export const NOTE_COLORS = ["#ffe58a", "#ffb9cc", "#a8d4ff", "#bdeeb2"];

export const PROPS: Record<string, PropBuild> = {
  file_sheet: () => {
    const o = g("file_sheet");
    put(o, G.box(0.13, 0.004, 0.17), mat(C.paper, { rough: 0.8 }), [0, 0.002, 0]);
    for (let i = 0; i < 5; i++) put(o, G.box(0.08 - (i % 2) * 0.02, 0.001, 0.006), mat("#3b4a63", { rough: 0.6 }), [-0.015, 0.0045, -0.05 + i * 0.022]);
    return o;
  },
  paper_ball: () => {
    const o = g("paper_ball");
    put(o, G.ico(0.035, 1), mat(C.paper, { rough: 0.85 }), [0, 0.035, 0]);
    put(o, G.ico(0.022, 0), mat("#e9ecef", { rough: 0.9 }), [0.015, 0.05, 0.01]);
    return o;
  },
  vr_goggles: () => {
    const o = g("vr_goggles");
    put(o, G.rbox(0.24, 0.085, 0.09, 0.025), M.dark(), [0, 0, 0.045]);
    put(o, G.box(0.2, 0.016, 0.004), mat(C.glow, { rough: 0.4, glow: 1.8 }), [0, 0.006, 0.092], { name: "glow.vr" });
    for (const sx of [-1, 1]) put(o, G.box(0.014, 0.032, 0.3), M.ink(), [sx * 0.156, 0, -0.14]);
    put(o, G.box(0.326, 0.032, 0.014), M.ink(), [0, 0, -0.29]);
    return o;
  },
  note_pad: () => {
    const o = g("note_pad");
    put(o, G.box(0.11, 0.025, 0.11), mat(NOTE_COLORS[0], { rough: 0.7 }), [0, 0.0125, 0]);
    put(o, G.box(0.112, 0.004, 0.112), mat("#f5d66a", { rough: 0.7 }), [0, 0.027, 0]);
    return o;
  },
  sticky_note: () => {
    const o = g("sticky_note");
    put(o, G.box(0.11, 0.004, 0.11), mat(NOTE_COLORS[0], { rough: 0.7 }), [0, 0.002, 0]);
    put(o, G.box(0.07, 0.001, 0.006), M.ink(), [0, 0.0045, -0.02]);
    put(o, G.box(0.05, 0.001, 0.006), M.ink(), [-0.01, 0.0045, 0.0]);
    return o;
  },
  switch_module: () => {
    const o = g("switch_module");
    put(o, G.rbox(0.15, 0.2, 0.03, 0.02), M.dark(), [0, 0.1, 0]);
    put(o, G.rbox(0.03, 0.09, 0.03, 0.012), M.chrome(), [0, 0.135, 0.03]);
    put(o, G.sphere(0.016, 12, 8), mat(C.green, { rough: 0.4, glow: 1.4 }), [-0.045, 0.035, 0.02], { name: "glow.lamp" });
    return o;
  },
};
