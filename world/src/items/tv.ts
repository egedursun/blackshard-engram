import * as THREE from "three";
import { mixHex } from "../scene/theme";
import { C, M, block, mat, put, G, type V3 } from "./kit";
import { house } from "../house";
import { LOUNGE_TABLE_H } from "./salon";
import type { Extra, ModelSpec, Placement } from "./spec";

export const TV_KIND = "tv";

export const TV_DEMO = "belgesel";

export const TV_TIMES = { enter: 6.4, loop: 6.0, exit: 3.6, on: 4.45, zap: 5.6, off: 0.35 };

export const TV = {
  inch: 85,
  active: { w: 1.882, h: 1.059 },
  bezel: 0.006,
  chin: 0.016,
  panel: { t: 0.024, z: -0.03 },
  rim: 0.003,
  back: { w: 1.18, h: 0.6, t: 0.034, lift: 0.18 },
  stand: { w: 0.5, d: 0.25, t: 0.012, neck: 0.12, rise: 0.07 },
  console: { h: 0.4, plinth: 0.07, inset: 0.06, top: 0.024, seam: 0.008, doors: 3 },
  box: { w: 0.24, h: 0.05, d: 0.17 },
  bar: { w: 1.12, h: 0.064, d: 0.095, cap: 0.03, front: 0.035 },
  glass: 0.0015,
  led: { w: 0.014, h: 0.003 },
  glow: { strip: 0.7 },
  remote: { w: 0.044, h: 0.016, l: 0.17, key: 0.008, lift: 0.001, turn: Math.PI / 2 },
};

export function panelSize(): { w: number; h: number } {
  return { w: TV.active.w + 2 * TV.bezel, h: TV.active.h + TV.bezel + TV.chin };
}

export function panelBottom(): number {
  return TV.console.h + TV.stand.t + TV.stand.rise;
}

export function screenLocal(): V3 {
  return [0, panelBottom() + TV.chin + TV.active.h / 2, TV.panel.z + TV.panel.t / 2 + TV.glass];
}

const P = {
  frame: () => mat(C.obsidian, { rough: 0.32 }),
  rim: () => mat(C.steel, { rough: 0.26, metal: 0.75 }),
  glass: () => mat(mixHex(C.obsidian, C.ink, 0.45), { rough: 0.12 }),
  back: () => mat(mixHex(C.obsidian, C.dark, 0.4), { rough: 0.45 }),
  fabric: () => mat(mixHex(C.dark, C.ink, 0.5), { rough: 0.9 }),
  seam: () => mat(C.ink, { rough: 0.6 }),
};

function tvConsole(g: THREE.Object3D, w: number, d: number): void {
  const K = TV.console;
  const wood = M.wood();
  const body = K.h - K.plinth - K.top;
  block(g, w - 2 * K.inset, K.plinth, d - 2 * K.inset, M.dark(), [0, 0, 0], { name: "tvconsole.plinth" });
  block(g, w - 0.01, body, d - 0.01, M.shell(), [0, K.plinth, 0], { name: "tvconsole.body" });
  block(g, w, K.top, d, wood, [0, K.h - K.top, 0], { name: "tvconsole.top" });
  const face = d / 2 - 0.004;
  const fw = (w - 0.01) / K.doors;
  for (let k = 0; k < K.doors; k++) {
    const x = -w / 2 + 0.005 + fw * (k + 0.5);
    const mid = k === (K.doors - 1) / 2;
    block(g, fw - K.seam, body - K.seam * 2, 0.01, mid ? P.seam() : wood, [x, K.plinth + K.seam, face], { name: mid ? "tvconsole.slot" : "tvconsole.door", sharp: true });
  }
  const B = TV.box;
  block(g, B.w, B.h, B.d, M.ink(), [0, K.plinth + K.seam + 0.03, face - B.d / 2 - 0.01], { name: "tvconsole.player" });
  block(g, TV.led.w, TV.led.h, 0.002, M.glow(), [B.w / 2 - 0.03, K.plinth + K.seam + 0.03 + B.h / 2, face - 0.009], { name: "glow.tvplayer", sharp: true });
  block(g, w - 2 * K.inset - 0.04, 0.006, 0.004, M.glow(C.glowSoft, TV.glow.strip), [0, K.plinth - 0.012, d / 2 - K.inset + 0.002], { name: "glow.tvconsole", sharp: true });
}

function soundbar(g: THREE.Object3D, top: number, d: number): void {
  const B = TV.bar;
  const z = d / 2 - B.d / 2 - B.front;
  block(g, B.w - 2 * B.cap, B.h, B.d, P.fabric(), [0, top, z], { name: "tv.soundbar", r: 0.012 });
  for (const s of [-1, 1]) block(g, B.cap, B.h, B.d, P.rim(), [s * (B.w / 2 - B.cap / 2), top, z], { name: "tv.soundbar.cap", r: 0.01 });
}

function tvModel(s: { w: number; d: number }): THREE.Group {
  const g = new THREE.Group();
  tvConsole(g, s.w, s.d);
  const top = TV.console.h;
  soundbar(g, top, s.d);
  const S = TV.stand;
  const z = TV.panel.z;
  block(g, S.w, S.t, S.d, P.rim(), [0, top, z - 0.02], { name: "tv.stand", r: 0.004 });
  const y0 = panelBottom();
  const B = TV.back;
  block(g, S.neck, S.rise + B.lift, 0.03, P.rim(), [0, top + S.t, z - TV.panel.t / 2 - B.t / 2], { name: "tv.neck", sharp: true });
  const { w: pw, h: ph } = panelSize();
  block(g, pw, ph, TV.panel.t, P.frame(), [0, y0, z], { name: "tv.panel", r: 0.003 });
  block(g, pw + 2 * TV.rim, ph + 2 * TV.rim, TV.panel.t * 0.55, P.rim(), [0, y0 - TV.rim, z - TV.panel.t * 0.15], { name: "tv.rim", sharp: true });
  block(g, B.w, B.h, B.t, P.back(), [0, y0 + B.lift, z - TV.panel.t / 2 - B.t / 2], { name: "tv.back", r: 0.012 });
  put(g, G.plane(TV.active.w, TV.active.h), P.glass(), screenLocal(), { name: "screen.tv", shadow: false });
  block(g, TV.led.w, TV.led.h, 0.002, M.glow(), [0, y0 + TV.chin / 2 - TV.led.h / 2, z + TV.panel.t / 2 + 0.001], { name: "glow.tv", sharp: true });
  return g;
}

export function remoteModel(): THREE.Group {
  const g = new THREE.Group();
  g.name = "tv.remote";
  const R = TV.remote;
  block(g, R.w, R.h, R.l, P.frame(), [0, 0, 0], { name: "tv.remote.body", r: 0.006 });
  block(g, R.w - 0.012, 0.002, R.l * 0.55, P.back(), [0, R.h, -R.l * 0.08], { name: "tv.remote.pad", sharp: true });
  block(g, R.key, 0.003, R.key, M.glow(C.red, 0.9), [0, R.h, R.l / 2 - 0.022], { name: "glow.tv.remote", sharp: true });
  for (let k = 0; k < 3; k++) block(g, R.key, 0.003, R.key, M.steel(), [0, R.h, R.l / 2 - 0.05 - k * 0.018], { name: "tv.remote.key", sharp: true });
  return g;
}

export function remoteSpot(): { x: number; z: number; y: number; yaw: number } {
  const t = house.items.find((i) => i.item === TV_KIND)!;
  return { x: t.look[0], z: t.look[1], y: LOUNGE_TABLE_H + TV.remote.lift, yaw: Math.atan2(t.stand[0] - t.look[0], t.stand[1] - t.look[1]) + TV.remote.turn };
}

function remoteExtra(p: Placement): Extra[] {
  if (p.kind !== TV_KIND) return [];
  const r = remoteSpot();
  return [
    {
      key: "tv.remote",
      x: r.x,
      z: r.z,
      yaw: r.yaw,
      build: () => {
        const g = remoteModel();
        g.position.y = r.y;
        const holder = new THREE.Group();
        holder.add(g);
        return holder;
      },
    },
  ];
}

export const ITEMS: Record<string, ModelSpec> = {
  [TV_KIND]: { build: (s) => tvModel(s), extras: remoteExtra },
};

export const DECOR: Record<string, ModelSpec> = {};
