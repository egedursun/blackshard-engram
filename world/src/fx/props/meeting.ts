import * as THREE from "three";
import { C, FLUSH, G, M, mat, put } from "../../items/kit";
import type { PropBuild } from "./core";
import { BRAND } from "../../scene/theme";
import { addProps } from "./index";

export const MEETING_PROPS = {
  green: BRAND.success,
  blue: BRAND.cyan,
  holo: BRAND.cyan,
  violet: BRAND.violet,
  balloon: { w: 0.11, h: 0.05 },
  clock: 0.13,
  panel: { w: 0.5, h: 0.32 },
  tile: { w: 0.15, h: 0.134 },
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
    for (const sy of [-1, 1]) put(o, G.box(w - 2 * FLUSH, 0.005, 0.005), edge, [0, (sy * h) / 2, 0]);
    for (const sx of [-1, 1]) put(o, G.box(0.005, h + 2 * FLUSH, 0.005), edge, [(sx * w) / 2, 0, 0]);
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
    put(o, G.sphere(0.045, 16, 10), mat(C.obsidian, { rough: 0.6, metal: 0, glow: 0.85, emissive: BRAND.violet }), [0, 0.02, 0], { scale: [1.15, 0.5, 0.9] });
    put(o, G.torus(0.05, 0.011, 32), mat(BRAND.lavender, { rough: 0.3, glow: 2.6 }), [0, 0.02, 0], { rot: [Math.PI / 2, 0, 0], scale: [1.04, 0.82, 1], name: "glow.rim" });
    put(o, G.bev(0.03, 0.004, 0.012, 0.0015), mat(BRAND.lavender, { rough: 0.3, glow: 2.0 }), [-0.008, 0.043, -0.006], { rot: [0, 0.5, 0], name: "glow.facet" });
    return o;
  },
  msg_balloon: balloon("#ffffff", C.ink),
  msg_balloon_mine: balloon(BRAND.cyan, BRAND.background),
  phone_clock: () => {
    const o = g("phone_clock");
    const R = MEETING_PROPS.clock;
    put(o, G.cyl(R, R, 0.004, 40), mat(BRAND.background, { rough: 0.3, glow: 0.5, emissive: BRAND.violet, opacity: 0.8 }), [0, 0, 0], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.torus(R, 0.006, 48), mat(MEETING_PROPS.holo, { rough: 0.3, glow: 2.2 }), [0, 0, 0]);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const long = i % 3 === 0;
      put(o, G.box(0.006, long ? 0.022 : 0.012, 0.004), mat(BRAND.lavender, { rough: 0.3, glow: long ? 1.8 : 1.1 }), [Math.sin(a) * R * 0.86, Math.cos(a) * R * 0.86, 0.0035], { rot: [0, 0, -a] });
    }
    put(o, G.cyl(0.009, 0.009, 0.006, 16), M.white(), [0, 0, 0.004], { rot: [Math.PI / 2, 0, 0] });
    return o;
  },
  clock_tick: () => {
    const o = g("clock_tick");
    put(o, G.sphere(0.013, 10, 8), mat(BRAND.warning, { rough: 0.3, glow: 2.4 }), [0, 0, 0]);
    return o;
  },
  clock_hand: () => {
    const o = g("clock_hand");
    put(o, G.box(0.007, MEETING_PROPS.clock * 0.78, 0.004), mat(BRAND.warning, { rough: 0.3, glow: 2.0 }), [0, MEETING_PROPS.clock * 0.39, 0]);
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
  holo_panel: panel("holo_panel", MEETING_PROPS.panel.w, MEETING_PROPS.panel.h, 0.4),
  holo_tile: panel("holo_tile", MEETING_PROPS.tile.w, MEETING_PROPS.tile.h, 0.45),
  holo_row: () => {
    const o = g("holo_row");
    put(o, G.box(0.04, 0.034, 0.012), mat(BRAND.foreground, { rough: 0.3, glow: 0.9 }), [-0.175, 0, 0]);
    for (const sx of [-1, 1]) put(o, G.box(0.009, 0.007, 0.004), mat(MEETING_PROPS.holo, { rough: 0.3, glow: 2.6 }), [-0.175 + sx * 0.009, 0.003, 0.007]);
    put(o, G.box(0.004, 0.012, 0.004), mat(BRAND.lavender, { rough: 0.3, glow: 1.6 }), [-0.175, 0.023, 0]);
    put(o, G.box(0.2, 0.014, 0.004), mat(BRAND.foreground, { rough: 0.3, glow: 1.2, opacity: 0.9 }), [-0.02, 0.006, 0]);
    put(o, G.box(0.13, 0.008, 0.004), mat(BRAND.lavender, { rough: 0.3, glow: 1.2, opacity: 0.9 }), [-0.055, -0.01, 0]);
    put(o, G.box(0.05, 0.018, 0.004), mat(BRAND.success, { rough: 0.3, glow: 1.8 }), [0.145, 0, 0]);
    return o;
  },
  holo_view: () => {
    const o = g("holo_view");
    const T = MEETING_PROPS.tile;
    put(o, G.box(T.w, T.h, 0.003), mat(BRAND.background, { rough: 0.4, glow: 0.6, emissive: BRAND.violet, opacity: 0.85 }), [0, 0, 0]);
    put(o, G.box(T.w * 0.98, T.h * 0.42, 0.004), mat(BRAND.violet, { rough: 0.4, glow: 0.9, opacity: 0.55 }), [0, -T.h * 0.27, 0]);
    put(o, G.box(T.w * 0.98 - 2 * FLUSH, 0.005, 0.005), mat(BRAND.lavender, { rough: 0.3, glow: 1.8 }), [0, -T.h * 0.06, 0]);
    for (const sx of [-1, 1]) put(o, G.box(0.004, T.h * 0.5, 0.005), mat(BRAND.lavender, { rough: 0.3, glow: 1.2 }), [sx * T.w * 0.2, -T.h * 0.27, 0], { rot: [0, 0, sx * 0.7] });
    const edge = mat(MEETING_PROPS.holo, { rough: 0.3, glow: 2.2 });
    for (const sy of [-1, 1]) put(o, G.box(T.w - 2 * FLUSH, 0.006, 0.006), edge, [0, (sy * T.h) / 2, 0]);
    for (const sx of [-1, 1]) put(o, G.box(0.006, T.h + 2 * FLUSH, 0.006), edge, [(sx * T.w) / 2, 0, 0]);
    put(o, G.box(0.014, 0.014, 0.006), mat(BRAND.pink, { rough: 0.3, glow: 2.4 }), [-T.w / 2 + 0.016, T.h / 2 - 0.016, 0.002]);
    return o;
  },
  holo_dot: () => {
    const o = g("holo_dot");
    put(o, G.box(0.03, 0.03, 0.006), mat(BRAND.cyan, { rough: 0.3, glow: 1.6 }), [0, 0, 0]);
    put(o, G.box(0.016, 0.016, 0.008), mat(BRAND.foreground, { rough: 0.3, glow: 1.2 }), [0, 0.022, 0]);
    return o;
  },
};

addProps(PROPS);
