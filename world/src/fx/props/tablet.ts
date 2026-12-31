// The tablet the engram uses its tools on outside the house (TABLET.md): the slab, its screens and the screen's light
// on the face at night. Every screen is representational: a tool group's look (a browser's layout, a canvas, notes
// and a waveform, terminal lines, a turning DNA helix, a memory orb...), never what the tool reads or writes.
//
// The tablet's own frame (+x the screen's right, +y out of the screen, +z towards its bottom edge, the holder's side)
// is the one the tablet kit (anim/kits/tablet/hold.ts) holds it in.
import * as THREE from "three";
import { C, G, mat, put } from "../../items/kit";
import { BRAND } from "../../scene/theme";
import { poolTexture } from "../../scene/pools";
import type { PropBuild } from "./core";
import { addProps } from "./index";

export const TABLET_SIZE = { w: 0.245, d: 0.176, h: 0.009, bezel: 0.011, r: 0.012 };

/** The night wash of the screen's light over the face and hands: its colour, strength and width in metres. */
export const GLOW = { color: "#a8d2ff", opacity: 0.75, size: 0.5 };

const turned = { at: new THREE.Vector3(), q: new THREE.Quaternion(), one: new THREE.Vector3(1, 1, 1) };

/** Turns a mesh to face the camera where it stands this frame (its world matrix, just before it is drawn). */
export function facing(mesh: THREE.Object3D, camera: THREE.Camera): void {
  turned.at.setFromMatrixPosition(mesh.matrixWorld);
  camera.getWorldQuaternion(turned.q);
  mesh.matrixWorld.compose(turned.at, turned.q, turned.one);
}
const SW = TABLET_SIZE.w - 2 * TABLET_SIZE.bezel;
const SD = TABLET_SIZE.d - 2 * TABLET_SIZE.bezel;
const TOP = TABLET_SIZE.h / 2 + 0.0008;
const LIFT = 0.0006;

export const TABLET_COLORS = {
  shell: "#2a2f3a",
  back: "#3a4150",
  glass: "#0c1220",
  paper: "#eef2f7",
  ink: "#556074",
  soft: "#93a3bb",
  accent: BRAND.cyan,
  violet: BRAND.violet,
  lavender: BRAND.lavender,
  green: BRAND.success,
  amber: BRAND.warning,
  red: "#f87171",
  term: "#0b1410",
};

// One screen per tool group (presence/phrases.ts TOOL_GROUPS), plus the tablet's home, typing, the two waits and the
// board of a game: each with its frames, which the kit steps through as the screen moves.
export const SCREENS = {
  home: 1,
  web: 2,
  write: 2,
  documents: 1,
  read: 2,
  memory: 4,
  remember: 2,
  people: 1,
  photos: 1,
  self: 1,
  draw: 3,
  song: 4,
  listen: 4,
  files: 2,
  computer: 4,
  robots: 2,
  plans: 1,
  reach: 2,
  ask: 2,
  quiet: 1,
  history: 1,
  world: 1,
  engrams: 2,
  service: 4,
  dna: 6,
  typing: 4,
  approval: 2,
  answer: 2,
  game: 1,
} as const;

export type ScreenKind = keyof typeof SCREENS;

/// The state index of a screen's frame: the screens and their frames in order.
export function screenState(kind: ScreenKind, frame: number): number {
  let n = 0;
  for (const [k, count] of Object.entries(SCREENS) as [ScreenKind, number][]) {
    if (k === kind) return n + (((frame % count) + count) % count);
    n += count;
  }
  return 0;
}

type Draw = THREE.Group;

function g(name: string): THREE.Group {
  const out = new THREE.Group();
  out.name = `prop.${name}`;
  return out;
}

const glow = (color: string, strength = 1.1) => mat(color, { rough: 0.35, glow: strength });

// A flat block on the screen, at (x, z) in the screen's frame (x right, z down), `layer` lifting it over the ones under.
function bar(o: Draw, x: number, z: number, w: number, d: number, color: string, strength = 1.0, layer = 1): void {
  put(o, G.box(w, 0.0006, d), glow(color, strength), [x, TOP + LIFT * layer, z], { name: "glow.bit" });
}

function dot(o: Draw, x: number, z: number, r: number, color: string, strength = 1.2, layer = 2): void {
  put(o, G.cyl(r, r, 0.0006, 16), glow(color, strength), [x, TOP + LIFT * layer, z], { name: "glow.bit" });
}

function ring(o: Draw, x: number, z: number, r: number, color: string, strength = 1.4, layer = 2): void {
  put(o, G.ring(r * 0.78, r, 32), glow(color, strength), [x, TOP + LIFT * layer, z], { rot: [-Math.PI / 2, 0, 0], name: "glow.bit" });
}

function backdrop(o: Draw, color: string, strength = 0.55): void {
  bar(o, 0, 0, SW, SD, color, strength, 0);
}

function lines(o: Draw, x0: number, z0: number, w: number, n: number, gap: number, color: string, seed = 0): void {
  for (let i = 0; i < n; i++) {
    // A steady pseudo-random length per line, from 55 % to 100 % of the width (never past it).
    const r = (((Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1) + 1) % 1;
    const k = 0.55 + 0.45 * r;
    bar(o, x0 + (w * k) / 2 - w / 2, z0 + i * gap, w * k, 0.0045, color, 0.9);
  }
}

function header(o: Draw, color: string): void {
  bar(o, 0, -SD / 2 + 0.012, SW - 0.01, 0.014, color, 1.1);
}

const L = -SW / 2;
const T = -SD / 2;

type Painter = (o: Draw, f: number) => void;

const PAINT: Record<ScreenKind, Painter> = {
  home: (o) => {
    backdrop(o, "#1d2a44", 0.7);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) bar(o, L + 0.03 + c * 0.05, T + 0.045 + r * 0.055, 0.032, 0.032, [TABLET_COLORS.accent, TABLET_COLORS.violet, TABLET_COLORS.green, TABLET_COLORS.amber][(r * 4 + c) % 4], 1.0);
  },
  web: (o, f) => {
    backdrop(o, TABLET_COLORS.paper, 0.6);
    bar(o, 0, T + 0.012, SW - 0.012, 0.012, TABLET_COLORS.soft, 0.8);
    bar(o, L + 0.03, T + 0.012, 0.03, 0.006, TABLET_COLORS.accent, 1.2, 2);
    bar(o, L + 0.055, T + 0.06 + f * 0.008, 0.08, 0.05, "#a8c7fa", 0.9);
    lines(o, 0.04, T + 0.04 + f * 0.008, 0.11, 7, 0.0115, TABLET_COLORS.ink, f);
  },
  write: (o, f) => {
    backdrop(o, TABLET_COLORS.paper, 0.6);
    lines(o, 0, T + 0.02, SW - 0.04, 9, 0.0125, TABLET_COLORS.ink, 3);
    if (f === 0) bar(o, 0.05, T + 0.02 + 9 * 0.0125, 0.002, 0.009, TABLET_COLORS.accent, 1.6, 2);
  },
  documents: (o) => {
    backdrop(o, "#dbe2ec", 0.6);
    for (let i = 0; i < 3; i++) {
      bar(o, L + 0.045 + i * 0.065, 0, 0.05, 0.07, TABLET_COLORS.paper, 0.8);
      lines(o, L + 0.045 + i * 0.065, -0.025, 0.036, 5, 0.01, TABLET_COLORS.soft, i);
    }
  },
  read: (o, f) => {
    backdrop(o, "#f4efe3", 0.6);
    lines(o, -0.05, T + 0.02 - f * 0.006, 0.09, 10, 0.012, TABLET_COLORS.ink, 5);
    lines(o, 0.055, T + 0.02 - f * 0.006, 0.09, 10, 0.012, TABLET_COLORS.ink, 6);
  },
  memory: (o, f) => {
    backdrop(o, "#120f2a", 0.8);
    dot(o, 0, 0, 0.03, TABLET_COLORS.lavender, 1.6);
    for (let i = 0; i < 3; i++) {
      const a = (f / 4) * Math.PI * 2 + (i * Math.PI * 2) / 3;
      dot(o, Math.cos(a) * 0.05, Math.sin(a) * 0.035, 0.006, TABLET_COLORS.accent, 1.8, 3);
    }
    ring(o, 0, 0, 0.045, TABLET_COLORS.violet, 1.2);
  },
  remember: (o, f) => {
    backdrop(o, "#120f2a", 0.8);
    dot(o, 0, -0.01, 0.026 + f * 0.004, TABLET_COLORS.lavender, 1.6);
    bar(o, 0, 0.045, 0.12, 0.012, TABLET_COLORS.violet, 1.1);
  },
  people: (o) => {
    backdrop(o, "#16233a", 0.7);
    for (let i = 0; i < 4; i++) {
      dot(o, L + 0.03, T + 0.03 + i * 0.033, 0.011, [TABLET_COLORS.accent, TABLET_COLORS.lavender, TABLET_COLORS.green, TABLET_COLORS.amber][i], 1.3);
      bar(o, 0.02, T + 0.03 + i * 0.033, 0.13, 0.006, TABLET_COLORS.soft, 0.9);
    }
  },
  photos: (o) => {
    backdrop(o, "#0f1522", 0.6);
    const tones = ["#f59e8b", "#7dd3fc", "#a7f3d0", "#fcd34d", "#c4b5fd", "#fda4af", "#93c5fd", "#86efac", "#fdba74"];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) bar(o, L + 0.03 + c * 0.052, T + 0.028 + r * 0.05, 0.046, 0.044, tones[(r * 4 + c) % tones.length], 0.9);
  },
  self: (o) => {
    backdrop(o, "#1a2236", 0.7);
    dot(o, 0, -0.03, 0.017, TABLET_COLORS.soft, 1.1);
    bar(o, 0, 0.02, 0.05, 0.05, TABLET_COLORS.soft, 1.0);
    ring(o, 0, -0.005, 0.07, TABLET_COLORS.accent, 1.0);
  },
  draw: (o, f) => {
    backdrop(o, "#fbfaf7", 0.65);
    const strokes = [
      [-0.06, -0.02, 0.07, 0.006, "#ef4444"],
      [0.0, 0.01, 0.09, 0.006, "#3b82f6"],
      [0.04, -0.035, 0.05, 0.006, "#22c55e"],
    ] as const;
    strokes.slice(0, f + 1).forEach(([x, z, w, d, c]) => bar(o, x, z, w, d, c, 1.0));
    dot(o, 0.07, 0.05, 0.008, "#f59e0b", 1.1);
    bar(o, 0, T + 0.008, SW - 0.01, 0.01, TABLET_COLORS.soft, 0.8);
  },
  song: (o, f) => {
    backdrop(o, "#18142c", 0.8);
    for (let i = 0; i < 5; i++) bar(o, 0, T + 0.02 + i * 0.008, SW - 0.03, 0.0012, TABLET_COLORS.soft, 0.9);
    for (let i = 0; i < 6; i++) dot(o, L + 0.03 + i * 0.03, T + 0.02 + ((i * 3 + f) % 5) * 0.008, 0.0035, TABLET_COLORS.lavender, 1.5);
    for (let i = 0; i < 18; i++) {
      const h = 0.006 + 0.022 * Math.abs(Math.sin(i * 0.9 + f * 0.8));
      bar(o, L + 0.02 + i * 0.011, 0.045, 0.006, h, TABLET_COLORS.accent, 1.2);
    }
  },
  listen: (o, f) => {
    backdrop(o, "#0e1726", 0.8);
    for (let i = 0; i < 20; i++) {
      const h = 0.006 + 0.05 * Math.abs(Math.sin(i * 0.7 + f * 0.9) * Math.cos(i * 0.31));
      bar(o, L + 0.015 + i * 0.0105, 0, 0.006, h, TABLET_COLORS.green, 1.2);
    }
    bar(o, 0, 0.065, SW - 0.04, 0.003, TABLET_COLORS.soft, 0.9);
    dot(o, L + 0.03 + f * 0.03, 0.065, 0.004, TABLET_COLORS.accent, 1.6, 3);
  },
  files: (o, f) => {
    backdrop(o, "#eaeef4", 0.6);
    for (let i = 0; i < 6; i++) {
      bar(o, L + 0.022, T + 0.02 + i * 0.022, 0.014, 0.011, i % 2 ? TABLET_COLORS.amber : "#7dd3fc", 1.0);
      bar(o, 0.01, T + 0.02 + i * 0.022, 0.15, 0.005, TABLET_COLORS.ink, 0.8);
    }
    bar(o, 0, T + 0.02 + (f + 1) * 0.022, SW - 0.012, 0.018, "#bfdbfe", 0.6, 1);
  },
  computer: (o, f) => {
    backdrop(o, TABLET_COLORS.term, 0.8);
    for (let i = 0; i < 9; i++) {
      const w = 0.04 + 0.12 * (((i + f) * 0.618) % 1);
      bar(o, L + 0.015 + w / 2, T + 0.014 + i * 0.0145, w, 0.0045, i === 8 ? TABLET_COLORS.accent : TABLET_COLORS.green, 1.2);
    }
    if (f % 2 === 0) bar(o, L + 0.02, T + 0.014 + 9 * 0.0145, 0.006, 0.008, TABLET_COLORS.green, 1.8, 2);
  },
  robots: (o, f) => {
    backdrop(o, "#101826", 0.75);
    header(o, "#24344f");
    for (let i = 0; i < 4; i++) {
      dot(o, L + 0.025, T + 0.045 + i * 0.03, 0.007, i < 2 ? TABLET_COLORS.green : i === 2 && f === 1 ? TABLET_COLORS.accent : "#334155", 1.6);
      bar(o, 0.02, T + 0.045 + i * 0.03, 0.12, 0.006, TABLET_COLORS.soft, 0.9);
      bar(o, 0.02 - 0.06 + 0.06 * (0.3 + 0.2 * i), T + 0.056 + i * 0.03, 0.12 * (0.3 + 0.2 * i), 0.003, TABLET_COLORS.accent, 1.1);
    }
  },
  plans: (o) => {
    backdrop(o, "#e7ecf3", 0.6);
    for (let c = 0; c < 3; c++) {
      bar(o, L + 0.04 + c * 0.075, 0, 0.065, SD - 0.02, "#d3dae5", 0.6);
      for (let i = 0; i < 3 - c; i++) bar(o, L + 0.04 + c * 0.075, T + 0.025 + i * 0.03, 0.055, 0.022, [TABLET_COLORS.paper, "#bae6fd", "#bbf7d0"][c], 0.8, 2);
    }
  },
  reach: (o, f) => {
    backdrop(o, "#0f1a2c", 0.75);
    bar(o, -0.04, T + 0.035, 0.1, 0.018, TABLET_COLORS.soft, 0.9);
    bar(o, 0.04, T + 0.07, 0.09, 0.018, TABLET_COLORS.accent, 1.1);
    if (f === 1) bar(o, -0.03, T + 0.105, 0.08, 0.018, TABLET_COLORS.soft, 0.9);
  },
  ask: (o, f) => {
    backdrop(o, "#0f1a2c", 0.75);
    bar(o, 0.03, -0.02, 0.11, 0.03, TABLET_COLORS.accent, 1.1);
    dot(o, -0.06, 0.035, 0.014 + f * 0.002, TABLET_COLORS.amber, 1.6);
  },
  quiet: (o) => {
    backdrop(o, "#0a0d18", 0.6);
    dot(o, 0, 0, 0.022, TABLET_COLORS.lavender, 0.9);
    dot(o, 0.008, -0.006, 0.019, "#0a0d18", 0.6, 3);
  },
  history: (o) => {
    backdrop(o, "#0f1a2c", 0.75);
    for (let i = 0; i < 5; i++) bar(o, i % 2 ? 0.035 : -0.035, T + 0.025 + i * 0.026, 0.1, 0.014, i % 2 ? TABLET_COLORS.accent : TABLET_COLORS.soft, 0.8);
  },
  world: (o) => {
    backdrop(o, "#111827", 0.7);
    ring(o, 0, 0, 0.05, TABLET_COLORS.green, 1.2);
    dot(o, 0, 0, 0.012, TABLET_COLORS.green, 1.4);
  },
  engrams: (o, f) => {
    backdrop(o, "#140f24", 0.8);
    const pts: [number, number][] = [
      [-0.06, -0.03],
      [0.0, 0.03],
      [0.06, -0.02],
      [-0.02, -0.055],
    ];
    pts.forEach(([x, z], i) => dot(o, x, z, i === f % 4 ? 0.012 : 0.009, i === 1 ? TABLET_COLORS.lavender : TABLET_COLORS.violet, 1.6));
    bar(o, -0.03, 0.0, 0.07, 0.002, TABLET_COLORS.lavender, 1.0, 1);
    bar(o, 0.03, 0.005, 0.07, 0.002, TABLET_COLORS.lavender, 1.0, 1);
  },
  service: (o, f) => {
    backdrop(o, "#170b26", 0.8);
    dot(o, 0, 0, 0.028, TABLET_COLORS.violet, 1.5 + 0.3 * Math.sin(f));
    ring(o, 0, 0, 0.04 + f * 0.006, TABLET_COLORS.lavender, 1.2);
  },
  dna: (o, f) => {
    backdrop(o, "#081421", 0.8);
    for (let i = 0; i < 12; i++) {
      const a = i * 0.6 + (f / 6) * Math.PI * 2;
      const z = T + 0.016 + i * 0.011;
      const x = Math.sin(a) * 0.04;
      dot(o, x, z, 0.004, TABLET_COLORS.accent, 1.6, 3);
      dot(o, -x, z, 0.004, TABLET_COLORS.lavender, 1.6, 3);
      bar(o, 0, z, Math.abs(2 * x), 0.0016, TABLET_COLORS.soft, 0.9, 2);
    }
  },
  typing: (o, f) => {
    backdrop(o, "#0f1a2c", 0.75);
    bar(o, -0.035, T + 0.025, 0.1, 0.016, TABLET_COLORS.soft, 0.9);
    bar(o, 0.03, T + 0.05, 0.09 * (0.4 + 0.15 * f), 0.016, TABLET_COLORS.accent, 1.1);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) bar(o, L + 0.02 + c * 0.0225, 0.035 + r * 0.014, 0.018, 0.011, (r * 9 + c) % 9 === (f * 4 + r * 2) % 9 ? TABLET_COLORS.accent : "#2b3a55", 1.0);
  },
  approval: (o, f) => {
    backdrop(o, "#1b1405", 0.75);
    ring(o, 0, -0.01, 0.034, TABLET_COLORS.amber, 1.3 + 0.4 * f);
    bar(o, 0, -0.01, 0.012, 0.024, TABLET_COLORS.amber, 1.6, 3);
    bar(o, -0.03, 0.05, 0.05, 0.014, TABLET_COLORS.green, 1.1);
    bar(o, 0.03, 0.05, 0.05, 0.014, TABLET_COLORS.red, 1.0);
  },
  answer: (o, f) => {
    backdrop(o, "#0f1a2c", 0.75);
    bar(o, 0.02, -0.02, 0.12, 0.03, TABLET_COLORS.accent, 1.1);
    for (let i = 0; i < 3; i++) dot(o, -0.03 + i * 0.012, 0.04, 0.0035, i === f + 1 ? TABLET_COLORS.paper : TABLET_COLORS.soft, 1.4);
  },
  game: (o) => {
    backdrop(o, "#1a1f2e", 0.7);
  },
};

function screens(): THREE.Group {
  const o = g("tablet_screen");
  o.userData.states = true;
  for (const [kind, count] of Object.entries(SCREENS) as [ScreenKind, number][]) {
    for (let f = 0; f < count; f++) {
      const s = new THREE.Group();
      s.name = `state.${kind}.${f}`;
      s.visible = o.children.length === 0;
      PAINT[kind](s, f);
      o.add(s);
    }
  }
  return o;
}

let faceLight: THREE.Texture | null = null;

// The board games' pieces on the screen: discs drawn by the kit at each cell, the tablet's frame and scale.
const PIECES: Record<string, string> = {
  tablet_piece_light: "#f1f5f9",
  tablet_piece_dark: "#1f2937",
  tablet_cell_dark: "#3f5a7a",
  tablet_cell_light: "#c9d6e6",
};

export const PROPS: Record<string, PropBuild> = {
  tablet: () => {
    const o = g("tablet");
    const S = TABLET_SIZE;
    put(o, G.rbox(S.w, S.h, S.d, S.r), mat(TABLET_COLORS.shell, { rough: 0.35, metal: 0.25 }), [0, 0, 0]);
    put(o, G.plane(SW, SD), mat(TABLET_COLORS.glass, { rough: 0.15, glow: 0.25, emissive: "#1c2a44" }), [0, S.h / 2 + 0.0004, 0], { rot: [-Math.PI / 2, 0, 0], name: "glow.screen" });
    put(o, G.plane(S.w - 0.02, S.d - 0.02), mat(TABLET_COLORS.back, { rough: 0.5 }), [0, -S.h / 2 - 0.0004, 0], { rot: [Math.PI / 2, 0, 0] });
    put(o, G.cyl(0.006, 0.006, 0.0015, 16), mat(C.dark, { rough: 0.3 }), [S.w / 2 - 0.03, -S.h / 2 - 0.0012, -S.d / 2 + 0.03]);
    return o;
  },
  tablet_screen: screens,
  // The screen's light on the face and hands at night, with no real light: a soft cool additive wash the kit places
  // between the face and the screen. It always turns to the camera (a billboard), so it reads from any view, and the
  // head in front of it hides it when the face is turned away. Its strength follows the night (fx/night.ts), so in
  // daylight it is gone.
  tablet_glow: () => {
    const o = g("tablet_glow");
    o.userData.night = true;
    faceLight ??= poolTexture(64, 1.6);
    const m = new THREE.MeshBasicMaterial({ color: GLOW.color, map: faceLight, transparent: true, opacity: GLOW.opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    m.name = "glow.tablet_face";
    const wash = put(o, G.plane(GLOW.size, GLOW.size), m, [0, 0, 0], { name: "glow.face", shadow: false });
    wash.onBeforeRender = (_r, _s, camera) => facing(wash, camera);
    return o;
  },
  ...Object.fromEntries(
    Object.entries(PIECES).map(([kind, color]) => [
      kind,
      () => {
        const o = g(kind);
        const cell = kind.startsWith("tablet_cell");
        put(o, cell ? G.box(1, 0.0006, 1) : G.cyl(0.5, 0.5, 0.0012, 16), mat(color, { rough: 0.4, glow: cell ? 0.7 : 0.9 }), [0, 0, 0], { name: "glow.bit" });
        return o;
      },
    ]),
  ),
};

addProps(PROPS);
