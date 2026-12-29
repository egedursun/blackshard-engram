import * as THREE from "three";
import { BEVEL, FLUSH, G, M, block, brandMark, mat, put } from "./kit";
import type { ModelSpec, Size } from "./spec";
import { BRAND, TONES } from "../scene/theme";

const T = TONES.robots;

export const MOP_DOCK = {
  plate: 0.018,
  tower: { h: 0.34, d: 0.05 },
  cheek: { t: 0.03, h: 0.12, d: 0.3 },
  lip: 0.035,
  contact: { w: 0.16, h: 0.02, y: 0.05 },
  led: { w: 0.05, h: 0.012, y: 0.3 },
  strip: 0.008,
};

function dock(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "mop_dock";
  const D = MOP_DOCK;
  const w = s.w - 0.004;
  const d = s.d - 0.004;
  const back = -d / 2;
  block(g, w, D.plate, d, mat(T.seam, { rough: 0.6 }), [0, 0, 0], { name: "mopdock.plate" });
  block(g, w - 2 * D.cheek.t - 0.02, 0.004, d - D.tower.d - D.lip - 0.02, mat(T.pad, { rough: 0.7 }), [0, D.plate, back + D.tower.d + (d - D.tower.d - D.lip) / 2], { name: "mopdock.pad", sharp: true });
  block(g, w, D.tower.h, D.tower.d, M.shell(), [0, D.plate, back + D.tower.d / 2], { name: "mopdock.tower" });
  block(g, w - 0.08, D.tower.h * 0.55, 0.006, mat(T.deck, { rough: 0.35 }), [0, D.plate + D.tower.h * 0.3, back + D.tower.d + 0.003], { name: "mopdock.face", r: BEVEL.min });
  block(g, D.contact.w, D.contact.h, 0.012, M.steel(), [0, D.plate + D.contact.y, back + D.tower.d + 0.006], { name: "mopdock.contact", r: BEVEL.min });
  put(g, G.box(D.led.w, D.led.h, 0.004), M.glow(T.charge, 1.1), [0, D.plate + D.led.y, back + D.tower.d + 0.002 + FLUSH], { name: "glow.mopdock.led" });
  for (const sx of [-1, 1]) block(g, D.cheek.t, D.cheek.h, D.cheek.d, M.shell(), [sx * (w / 2 - D.cheek.t / 2), D.plate, back + D.tower.d + D.cheek.d / 2], { name: "mopdock.cheek" });
  block(g, w - 0.004, 0.006, D.lip, M.dark(), [0, D.plate + FLUSH, d / 2 - D.lip / 2 - 0.002], { name: "mopdock.lip", r: BEVEL.min });
  put(g, G.box(w - 0.08, 0.002, D.strip), M.glow(BRAND.cyan, 0.9), [0, D.plate + FLUSH + 0.006 + FLUSH + 0.001, d / 2 - D.lip / 2 - 0.002], { name: "glow.mopdock.strip", shadow: false });
  brandMark(g, 0.05, [0, D.plate + D.tower.h * 0.82, back + D.tower.d + 0.004], { name: "mopdock.brand", glow: 0.6 });
  return g;
}

export const ITEMS: Record<string, ModelSpec> = {
  mop_dock: { build: dock },
};

export const DECOR: Record<string, ModelSpec> = {};
