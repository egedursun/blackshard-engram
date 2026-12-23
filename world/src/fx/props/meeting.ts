import * as THREE from "three";
import { C, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";
import { BRAND } from "../../scene/theme";

export const MEETING_PROPS = {
  green: BRAND.success,
  blue: BRAND.cyan,
  holo: "#59d6e8",
  violet: "#8b6cff",
  balloon: { w: 0.11, h: 0.05 },
  clock: 0.1,
  panel: { w: 0.36, h: 0.24 },
};

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

function balloon(fill: string, line: string): PropBuild {
  return () => {
    const o = g("msg_balloon");
    const B = MEETING_PROPS.balloon;
    put(o, G.rbox(B.w, B.h, 0.008, 0.02), mat(fill, { rough: 0.4, glow: 0.35 }), [0, 0, 0]);
    for (const sz of [-1, 1]) for (let i = 0; i < 2; i++) put(o, G.box(B.w * (0.7 - i * 0.25), 0.007, 0.003), mat(line, { rough: 0.5 }), [-0.005, 0.008 - i * 0.016, sz * 0.006]);
    return o;
  };
}

function panel(name: string, w: number, h: number, opacity: number): PropBuild {
  return () => {
    const o = g(name);
    put(o, G.box(w, h, 0.004), mat(MEETING_PROPS.holo, { rough: 0.3, glow: 1.1, opacity }), [0, 0, 0]);
    const edge = mat(MEETING_PROPS.holo, { rough: 0.3, glow: 2.0 });
    for (const sy of [-1, 1]) put(o, G.box(w, 0.005, 0.005), edge, [0, (sy * h) / 2, 0]);
    for (const sx of [-1, 1]) put(o, G.box(0.005, h, 0.005), edge, [(sx * w) / 2, 0, 0]);
    return o;
  };
}

export const PROPS: Record<string, PropBuild> = {
  phone_case: () => {
    const o = g("phone_case");
    put(o, G.rbox(0.072, 0.01, 0.145, 0.012), mat("#eef2f7", { rough: 0.35 }), [0, 0.005, 0]);
    put(o, G.plane(0.062, 0.128), mat("#7fd3ff", { rough: 0.3, glow: 1.2 }), [0, 0.0105, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.screen" });
    put(o, G.plane(0.062, 0.128), mat("#59d6e8", { rough: 0.3, glow: 0.6 }), [0, -0.0005, 0], { rot: [Math.PI / 2, 0, 0], name: "glow.back" });
    for (let i = 0; i < 3; i++) put(o, G.box(0.04 - i * 0.008, 0.002, 0.008), M.white(), [-0.006, 0.0112, -0.035 + i * 0.022]);
    return o;
  },
  obsidian_stone: () => {
    const o = g("obsidian_stone");
    put(o, G.sphere(0.045, 16, 10), mat(C.obsidian, { rough: 0.6, metal: 0, glow: 0.3, emissive: C.violet }), [0, 0.02, 0], { scale: [1.15, 0.5, 0.9] });
    return o;
  },
  msg_balloon: balloon("#ffffff", C.ink),
  msg_balloon_mine: balloon("#7fd3ff", "#1d3550"),
  phone_clock: () => {
    const o = g("phone_clock");
    put(o, G.cyl(MEETING_PROPS.clock, MEETING_PROPS.clock, 0.004, 40), mat("#13202f", { rough: 0.3, glow: 0.4, emissive: "#1b3350" }), [0, 0, 0]);
    put(o, G.torus(MEETING_PROPS.clock, 0.004, 40), mat(MEETING_PROPS.holo, { rough: 0.3, glow: 1.8 }), [0, 0.003, 0], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.sphere(0.006, 10, 8), M.white(), [0, 0.004, 0]);
    return o;
  },
  clock_tick: () => {
    const o = g("clock_tick");
    put(o, G.sphere(0.014, 10, 8), mat(C.amber, { rough: 0.3, glow: 2.2 }), [0, 0, 0]);
    return o;
  },
  capsule_cap_green: () => {
    const o = g("capsule_cap_green");
    put(o, G.hemi(0.035), mat(MEETING_PROPS.green, { rough: 0.3, glow: 1.4 }), [0, 0, 0], { rot: [0, 0, -Math.PI / 2] });
    put(o, G.torus(0.036, 0.005, 20), M.chrome(), [0, 0, 0], { rot: [0, Math.PI / 2, 0] });
    return o;
  },
  flash_green: () => {
    const o = g("flash_green");
    put(o, G.sphere(0.1, 18, 12), mat(MEETING_PROPS.green, { rough: 0.3, glow: 2.4, opacity: 0.55 }), [0, 0, 0]);
    return o;
  },
  report_card: () => {
    const o = g("report_card");
    put(o, G.box(0.09, 0.004, 0.12), mat(MEETING_PROPS.green, { rough: 0.3, glow: 1.4, opacity: 0.85 }), [0, 0, 0]);
    for (let i = 0; i < 3; i++) put(o, G.box(0.06 - i * 0.012, 0.002, 0.008), M.white(), [-0.005, 0.003, -0.03 + i * 0.025]);
    return o;
  },
  holo_panel: panel("holo_panel", MEETING_PROPS.panel.w, MEETING_PROPS.panel.h, 0.22),
  holo_tile: panel("holo_tile", 0.095, 0.065, 0.3),
  holo_row: () => {
    const o = g("holo_row");
    put(o, G.sphere(0.012, 12, 8), mat("#f2f5f9", { rough: 0.3, glow: 0.8 }), [-0.13, 0, 0]);
    put(o, G.box(0.006, 0.006, 0.004), mat(MEETING_PROPS.holo, { rough: 0.3, glow: 2.2 }), [-0.13, 0.002, -0.012]);
    put(o, G.box(0.2, 0.012, 0.003), mat("#ffffff", { rough: 0.3, glow: 1.2, opacity: 0.85 }), [0.0, 0, 0]);
    put(o, G.box(0.05, 0.012, 0.003), mat(C.green, { rough: 0.3, glow: 1.6 }), [0.135, 0, 0]);
    return o;
  },
  holo_dot: () => {
    const o = g("holo_dot");
    put(o, G.sphere(0.012, 12, 8), mat("#f2f5f9", { rough: 0.3, glow: 1.4 }), [0, 0, 0]);
    put(o, G.box(0.03, 0.004, 0.003), mat(MEETING_PROPS.violet, { rough: 0.3, glow: 1.6 }), [0, -0.016, 0]);
    return o;
  },
};
