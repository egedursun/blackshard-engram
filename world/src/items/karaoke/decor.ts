import * as THREE from "three";
import { G, group, put } from "../kit";
import type { Size } from "../spec";
import { P } from "./models";

export const NEON = { h: 0.34, stroke: 0.028, gap: 0.08, y: 1.95, word: "KARAOKE" };

const STROKES: Record<string, [number, number, number, number][]> = {
  K: [
    [0, 0, 0, 4],
    [0, 2, 2, 4],
    [0, 2, 2, 0],
  ],
  A: [
    [0, 0, 0, 3],
    [2, 0, 2, 3],
    [0, 3, 1, 4],
    [1, 4, 2, 3],
    [0, 2, 2, 2],
  ],
  R: [
    [0, 0, 0, 4],
    [0, 4, 2, 4],
    [2, 4, 2, 2],
    [2, 2, 0, 2],
    [0, 2, 2, 0],
  ],
  O: [
    [0, 0, 0, 4],
    [2, 0, 2, 4],
    [0, 4, 2, 4],
    [0, 0, 2, 0],
  ],
  E: [
    [0, 0, 0, 4],
    [0, 4, 2, 4],
    [0, 2, 1.5, 2],
    [0, 0, 2, 0],
  ],
};

function stroke(g: THREE.Object3D, a: [number, number], b: [number, number], unit: number, z: number, material: THREE.Material): void {
  const [x0, y0] = [a[0] * unit, a[1] * unit];
  const [x1, y1] = [b[0] * unit, b[1] * unit];
  const len = Math.hypot(x1 - x0, y1 - y0) + NEON.stroke;
  const m = put(g, G.bev(len, NEON.stroke, NEON.stroke, 0.006), material, [(x0 + x1) / 2, (y0 + y1) / 2, z], { name: "glow.karaoke.neon.stroke", shadow: false });
  m.rotation.z = Math.atan2(y1 - y0, x1 - x0);
}

export function neonSign(s: Size): THREE.Group {
  const g = new THREE.Group();
  const unit = NEON.h / 4;
  const letterW = unit * 2;
  const total = NEON.word.length * letterW + (NEON.word.length - 1) * NEON.gap;
  const back = -s.d / 2;
  put(g, G.bev(s.w, NEON.h + 0.22, 0.02, 0.006), P.neonBack(), [0, NEON.y, back + 0.01], { name: "karaoke.neon.back" });
  for (const y of [NEON.y - NEON.h / 2 - 0.15, NEON.y + NEON.h / 2 + 0.15]) put(g, G.bev(s.w - 0.02, 0.02, s.d - 0.004, 0.004), P.brass(), [0, y, 0.002], { name: "karaoke.neon.rail" });
  const shift = -0.16;
  const word = group(g, [shift - total / 2, NEON.y - NEON.h / 2, 0], 0, "karaoke.neon.word");
  [...NEON.word].forEach((ch, k) => {
    const letter = group(word, [k * (letterW + NEON.gap), 0, 0], 0, "karaoke.neon.letter");
    for (const [x0, y0, x1, y1] of STROKES[ch] ?? []) stroke(letter, [x0, y0], [x1, y1], unit, back + 0.06, k % 2 ? P.neonCyan() : P.neon());
  });
  const note = group(g, [shift + total / 2 + 0.2, NEON.y - 0.12, back + 0.06], 0, "karaoke.neon.note");
  put(note, G.bev(0.1, 0.07, 0.03, 0.01), P.neonCyan(), [0, 0, 0], { name: "glow.karaoke.neon.note", shadow: false });
  put(note, G.bev(0.025, 0.3, 0.025), P.neonCyan(), [0.04, 0.15, 0], { name: "glow.karaoke.neon.note", shadow: false });
  put(note, G.bev(0.12, 0.025, 0.025), P.neonCyan(), [0.09, 0.29, 0], { name: "glow.karaoke.neon.note", shadow: false });
  return g;
}

export function acousticPanel(s: Size): THREE.Group {
  const g = new THREE.Group();
  const len = s.w;
  const tile = 0.5;
  const n = Math.max(1, Math.floor(len / tile));
  const pitch = len / n;
  const back = -s.d / 2;
  for (let k = 0; k < n; k++)
    for (let r = 0; r < 4; r++) {
      const deep = (k + r) % 2 === 0;
      put(g, G.bev(pitch - 0.03, tile - 0.03, deep ? 0.05 : 0.035, 0.01), deep ? P.panelA() : P.panelB(), [-len / 2 + (k + 0.5) * pitch, 0.55 + r * tile + tile / 2, back + (deep ? 0.025 : 0.018)], { name: "karaoke.panel" });
    }
  put(g, G.bev(len, 0.03, 0.02), P.brass(), [0, 0.55 + 4 * tile + 0.03, back + 0.01], { name: "karaoke.panel.trim" });
  return g;
}

export function songPoster(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = Math.min(0.78, s.w - 0.08);
  const h = 1.08;
  const y = 1.55;
  const back = -s.d / 2;
  put(g, G.bev(w + 0.06, h + 0.06, 0.03, 0.006), P.brass(), [0, y, back + 0.015], { name: "karaoke.poster.frame" });
  put(g, G.bev(w, h, 0.012), P.poster(), [0, y, back + 0.032], { name: "karaoke.poster.paper" });
  const bars = [0.3, 0.55, 0.8, 0.45, 0.95, 0.6, 0.35, 0.7, 0.5];
  bars.forEach((v, k) => put(g, G.bev(w / 14, h * 0.42 * v, 0.006), k % 3 === 1 ? P.posterAccent() : P.posterInk(), [-w * 0.38 + k * (w * 0.095), y - h * 0.18 + (h * 0.42 * v) / 2, back + 0.042], { name: "karaoke.poster.bar", shadow: false }));
  put(g, G.bev(w * 0.72, 0.05, 0.006), P.posterInk(), [0, y + h * 0.36, back + 0.042], { name: "karaoke.poster.title", shadow: false });
  put(g, G.bev(w * 0.46, 0.025, 0.006), P.posterAccent(), [0, y + h * 0.27, back + 0.042], { name: "karaoke.poster.line", shadow: false });
  return g;
}

export function paSpeaker(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  const h = 1.42;
  put(g, G.bev(w, 0.05, d, 0.01), P.console(), [0, 0.025, 0], { name: "karaoke.pa.foot" });
  put(g, G.bev(w, h, d, 0.02), P.speaker(), [0, 0.05 + h / 2, 0], { name: "karaoke.pa.body" });
  const face = d / 2 + 0.002;
  put(g, G.bev(w - 0.06, h - 0.08, 0.01), P.grilleCloth(), [0, 0.05 + h / 2, face], { name: "karaoke.pa.grille" });
  for (const [y, r] of [
    [0.4, 0.17],
    [0.82, 0.17],
    [1.24, 0.07],
  ] as [number, number][]) {
    put(g, G.facet(r, r, 0.02, 8), P.cone(), [0, y, face + 0.012], { name: "karaoke.pa.cone", rot: [Math.PI / 2, 0, 0] });
    put(g, G.facet(r * 0.3, r * 0.3, 0.025, 8), P.chrome(), [0, y, face + 0.02], { name: "karaoke.pa.cap", rot: [Math.PI / 2, 0, 0] });
  }
  put(g, G.bev(0.05, 0.015, 0.004), P.ledGreen(), [w / 2 - 0.08, 1.4, face + 0.008], { name: "glow.karaoke.pa.led", shadow: false });
  return g;
}

export function consoleRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.06;
  const d = s.d - 0.06;
  const h = 0.86;
  put(g, G.bev(w, h, d, 0.02), P.console(), [0, h / 2, 0], { name: "karaoke.console.rack" });
  const face = d / 2 + 0.002;
  for (let r = 0; r < 3; r++) {
    put(g, G.bev(w - 0.06, 0.16, 0.01), P.speaker(), [0, 0.16 + r * 0.22, face], { name: "karaoke.console.unit" });
    for (let k = 0; k < 6; k++) put(g, G.bev(0.03, 0.012, 0.004), [P.ledGreen(), P.ledCyan(), P.ledPink()][(k + r) % 3], [-w / 2 + 0.1 + k * 0.08, 0.2 + r * 0.22, face + 0.007], { name: "glow.karaoke.console.led", shadow: false });
  }
  const deck = group(g, [0, h + 0.03, 0], 0, "karaoke.console.deck");
  deck.rotation.x = 0.18;
  put(deck, G.bev(w - 0.02, 0.04, d - 0.04, 0.01), P.speaker(), [0, 0, 0], { name: "karaoke.console.mixer" });
  for (let k = 0; k < 8; k++) {
    put(deck, G.bev(0.012, 0.004, d * 0.5), P.console(), [-w / 2 + 0.08 + k * (w - 0.16) / 7, 0.022, 0.02], { name: "karaoke.console.slot", shadow: false });
    put(deck, G.bev(0.03, 0.02, 0.02), P.fader(), [-w / 2 + 0.08 + k * (w - 0.16) / 7, 0.032, 0.02 + ((k * 37) % 9) * 0.012 - 0.05], { name: "karaoke.console.fader" });
  }
  const dock = group(g, [w * 0.2, h + 0.12, -d * 0.2], 0, "karaoke.console.dock");
  dock.rotation.x = -0.5;
  put(dock, G.bev(0.26, 0.012, 0.18, 0.004), P.tablet(), [0, 0, 0], { name: "karaoke.console.tablet" });
  put(dock, G.bev(0.23, 0.003, 0.15), P.tabletGlow(), [0, 0.008, 0], { name: "glow.karaoke.console.tablet", shadow: false });
  return g;
}

export function drinksTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  const h = 0.72;
  put(g, G.bev(w, 0.04, d, 0.01), P.tableTop(), [0, h - 0.02, 0], { name: "karaoke.drinks.top" });
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as [number, number][])
    put(g, G.bev(0.03, h - 0.04, 0.03), P.brass(), [x * (w / 2 - 0.04), (h - 0.04) / 2, z * (d / 2 - 0.04)], { name: "karaoke.drinks.leg" });
  put(g, G.bev(w - 0.06, 0.02, d - 0.06), P.table(), [0, 0.2, 0], { name: "karaoke.drinks.shelf" });
  const top = h + 0.001;
  put(g, G.facet(0.07, 0.06, 0.2, 8), P.glass(), [-0.12, top + 0.1, -0.08], { name: "karaoke.drinks.pitcher" });
  put(g, G.facet(0.064, 0.055, 0.13, 8), P.drink(), [-0.12, top + 0.075, -0.08], { name: "karaoke.drinks.juice", shadow: false });
  put(g, G.bev(0.16, 0.13, 0.16, 0.02), P.chrome(), [0.12, top + 0.065, 0.06], { name: "karaoke.drinks.bucket" });
  for (let k = 0; k < 3; k++) put(g, G.bev(0.04, 0.03, 0.04, 0.006), P.ice(), [0.09 + k * 0.03, top + 0.13 + (k % 2) * 0.01, 0.05 + (k % 2) * 0.03], { name: "karaoke.drinks.ice", shadow: false });
  for (let k = 0; k < 3; k++) put(g, G.facet(0.03, 0.026, 0.1, 8), P.glass(), [-0.16 + k * 0.08, top + 0.05, 0.14], { name: "karaoke.drinks.glass" });
  for (let k = 0; k < 2; k++) put(g, G.facet(0.035, 0.03, 0.1, 8), P.glass(), [-0.1 + k * 0.1, 0.27, 0], { name: "karaoke.drinks.spare" });
  return g;
}

export function highTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.02;
  const d = s.d - 0.02;
  const h = 1.06;
  put(g, G.bev(0.4, 0.03, 0.4, 0.01), P.table(), [0, 0.015, 0], { name: "karaoke.high.foot" });
  put(g, G.bev(0.07, h - 0.05, 0.07), P.brass(), [0, (h - 0.05) / 2, 0], { name: "karaoke.high.stem" });
  put(g, G.bev(w, 0.04, d, 0.01), P.tableTop(), [0, h - 0.02, 0], { name: "karaoke.high.top" });
  put(g, G.facet(0.035, 0.03, 0.12, 8), P.glass(), [0.08, h + 0.06, -0.06], { name: "karaoke.high.glass" });
  put(g, G.facet(0.026, 0.022, 0.07, 8), P.drinkAmber(), [0.08, h + 0.045, -0.06], { name: "karaoke.high.drink", shadow: false });
  put(g, G.bev(0.12, 0.012, 0.16, 0.003), P.tablet(), [-0.08, h + 0.006, 0.06], { name: "karaoke.high.tablet" });
  put(g, G.bev(0.1, 0.002, 0.14), P.tabletGlow(), [-0.08, h + 0.013, 0.06], { name: "glow.karaoke.high.tablet", shadow: false });
  return g;
}

export function lobbySettee(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const d = s.d - 0.02;
  put(g, G.bev(w, 0.2, d, 0.02), P.setteeDeep(), [0, 0.1, 0], { name: "karaoke.settee.base" });
  put(g, G.bev(w - 0.04, 0.22, d - 0.12, 0.04), P.settee(), [0, 0.31, 0.04], { name: "karaoke.settee.seat" });
  const back = -d / 2 + 0.07;
  for (let k = 0; k < 3; k++) put(g, G.bev((w - 0.06) / 3 - 0.02, 0.44, 0.14, 0.04), P.settee(), [-w / 2 + 0.03 + ((w - 0.06) / 3) * (k + 0.5), 0.62, back], { name: "karaoke.settee.back" });
  for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) put(g, G.bev(0.12, 0.3, d - 0.02, 0.03), P.setteeDeep(), [x, 0.35, 0.01], { name: "karaoke.settee.arm" });
  put(g, G.bev(w, 0.015, 0.015), P.brass(), [0, 0.845, back], { name: "karaoke.settee.piping" });
  return g;
}

export function songTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  const h = 0.42;
  put(g, G.bev(w, 0.05, d, 0.01), P.tableTop(), [0, h - 0.025, 0], { name: "karaoke.songtable.top" });
  put(g, G.bev(w - 0.1, h - 0.05, d - 0.1, 0.02), P.table(), [0, (h - 0.05) / 2, 0], { name: "karaoke.songtable.base" });
  for (let k = 0; k < 3; k++) {
    const b = put(g, G.bev(0.22, 0.04, 0.3, 0.004), k === 1 ? P.bookDeep() : P.book(), [-0.05 + (k % 2) * 0.08, h + 0.02 + k * 0.04, -0.1 + k * 0.05], { name: "karaoke.songbook" });
    b.rotation.y = (k - 1) * 0.25;
  }
  put(g, G.bev(0.17, 0.01, 0.24, 0.003), P.tablet(), [0.12, h + 0.005, 0.24], { name: "karaoke.songtable.tablet" });
  put(g, G.bev(0.15, 0.002, 0.21), P.tabletGlow(), [0.12, h + 0.011, 0.24], { name: "glow.karaoke.songtable.tablet", shadow: false });
  return g;
}

export function songStand(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.06;
  put(g, G.bev(0.32, 0.03, 0.32, 0.01), P.table(), [0, 0.015, 0], { name: "karaoke.stand.foot" });
  put(g, G.bev(0.06, 1.0, 0.06), P.brass(), [0, 0.5, 0], { name: "karaoke.stand.post" });
  const top = group(g, [0, 1.02, 0], 0, "karaoke.stand.desk");
  top.rotation.x = 0.5;
  put(top, G.bev(w, 0.03, 0.36, 0.006), P.table(), [0, 0, 0], { name: "karaoke.stand.board" });
  put(top, G.bev(w - 0.06, 0.04, 0.3, 0.004), P.book(), [0, 0.035, 0], { name: "karaoke.stand.book" });
  put(top, G.bev(w - 0.1, 0.004, 0.26), P.page(), [0, 0.058, 0], { name: "karaoke.stand.page", shadow: false });
  return g;
}

export function songBoard(s: Size): THREE.Group {
  const g = new THREE.Group();
  const w = s.w - 0.04;
  const h = 0.86;
  const y = 1.6;
  const back = -s.d / 2;
  put(g, G.bev(w, h, 0.05, 0.01), P.board(), [0, y, back + 0.025], { name: "karaoke.board.body" });
  const n = Math.floor(w / 0.12);
  for (let k = 0; k < n; k++)
    for (const yy of [y + h / 2 - 0.05, y - h / 2 + 0.05]) put(g, G.bev(0.035, 0.035, 0.02, 0.006), P.boardGlow(), [-w / 2 + 0.08 + k * ((w - 0.16) / (n - 1)), yy, back + 0.055], { name: "glow.karaoke.board.bulb", shadow: false });
  put(g, G.bev(w * 0.5, 0.07, 0.008), P.neon(), [0, y + 0.23, back + 0.055], { name: "glow.karaoke.board.head", shadow: false });
  for (let r = 0; r < 4; r++) put(g, G.bev(w * (0.72 - (r % 2) * 0.14), 0.03, 0.006), P.posterInk(), [0, y + 0.08 - r * 0.1, back + 0.055], { name: "karaoke.board.line", shadow: false });
  return g;
}
