import * as THREE from "three";
import { G, group, mat, put, type V3 } from "../kit";
import type { Size } from "../spec";
import { BARRE, BENCH, MIRROR, SOUND, STUDIO_TONES as T } from "./dims";

export const P = {
  maple: () => mat(T.maple, { rough: 0.55 }),
  mapleDeep: () => mat(T.mapleDeep, { rough: 0.6 }),
  oak: () => mat(T.oak, { rough: 0.55 }),
  oakDeep: () => mat(T.oakDeep, { rough: 0.6 }),
  steel: () => mat(T.steel, { rough: 0.3, metal: 0.55 }),
  steelDeep: () => mat(T.steelDeep, { rough: 0.4, metal: 0.35 }),
  black: () => mat(T.black, { rough: 0.55 }),
  graphite: () => mat(T.graphite, { rough: 0.5 }),
  frame: () => mat(T.frame, { rough: 0.25, metal: 0.6 }),
  glass: () => mat(T.glass, { rough: 0.08, metal: 0.4 }),
  neon: (k = 1.6) => mat(T.neon, { rough: 0.4, glow: k }),
  cyan: (k = 1.4) => mat(T.cyan, { rough: 0.4, glow: k }),
  violet: (k = 1.2) => mat(T.violet, { rough: 0.4, glow: k }),
  amber: (k = 1.2) => mat(T.amber, { rough: 0.4, glow: k }),
  led: (k = 1.5) => mat(T.led, { rough: 0.4, glow: k }),
  screen: () => mat(T.screen, { rough: 0.3 }),
  screenGlow: () => mat(T.screenGlow, { rough: 0.4, glow: 1.2 }),
  tape: (c: string) => mat(c, { rough: 0.7 }),
  cushion: () => mat(T.cushion, { rough: 0.85 }),
  cushionDeep: () => mat(T.cushionDeep, { rough: 0.85 }),
  cloth: (c: string) => mat(c, { rough: 0.9 }),
  water: () => mat(T.water, { rough: 0.1, opacity: 0.7 }),
  waterDeep: () => mat(T.waterDeep, { rough: 0.2 }),
  satin: () => mat(T.satin, { rough: 0.5 }),
  gold: () => mat(T.gold, { rough: 0.3, metal: 0.7 }),
};

export function squareCone(parent: THREE.Object3D, at: V3, size: number, name: string): void {
  put(parent, G.bev(size, size, 0.012, 0.004), P.graphite(), at, { name: `${name}.surround` });
  put(parent, G.bev(size * 0.7, size * 0.7, 0.012, 0.003), P.black(), [at[0], at[1], at[2] + 0.006], { name: `${name}.cone` });
  put(parent, G.bev(size * 0.26, size * 0.26, 0.012, 0.002), P.steelDeep(), [at[0], at[1], at[2] + 0.012], { name: `${name}.cap` });
}

export function markModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "dance_mark";
  const w = Math.min(s.w, s.d);
  const t = 0.004;
  const tape = 0.045;
  const puck = { s: 0.05, h: 0.016 };
  const pink = P.tape(T.tapePink);
  const cyan = P.tape(T.tapeCyan);
  const inner = w - 2 * puck.s;
  for (const z of [-1, 1]) put(g, G.box(inner, t, tape), pink, [0, t / 2, (z * (w - tape)) / 2], { name: "mark.tape", shadow: false });
  for (const x of [-1, 1]) put(g, G.box(tape, t, inner), pink, [(x * (w - tape)) / 2, t / 2, 0], { name: "mark.tape", shadow: false });
  for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, G.bev(puck.s, puck.h, puck.s, 0.004), mat(T.cushionDeep, { rough: 0.8 }), [(x * (w - puck.s)) / 2, puck.h / 2, (z * (w - puck.s)) / 2], { name: "mark.corner" });
  put(g, G.box(w * 0.36, t * 1.2, tape * 0.8), cyan, [0, (t * 1.2) / 2, 0], { name: "mark.cross", shadow: false });
  put(g, G.box(tape * 0.8, t * 1.3, w * 0.36), cyan, [0, (t * 1.3) / 2, 0], { name: "mark.cross", shadow: false });
  for (const [x, z] of [
    [-0.08, 0.18],
    [0.08, 0.18],
  ] as [number, number][])
    put(g, G.box(0.07, t * 1.1, 0.11), cyan, [x, (t * 1.1) / 2, z], { name: "mark.foot", shadow: false });
  return g;
}

function rails(g: THREE.Group, len: number, z: number): void {
  for (const y of BARRE.rails) put(g, G.bev(len, BARRE.rail, BARRE.rail, 0.008), P.oak(), [0, y, z], { name: "barre.rail" });
  for (const x of [-len / 2, len / 2]) for (const y of BARRE.rails) put(g, G.bev(0.012, BARRE.rail + 0.004, BARRE.rail + 0.004, 0.003), P.oakDeep(), [x, y, z], { name: "barre.cap" });
}

export function barreModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "ballet_barre";
  const len = s.w - 0.08;
  const z = s.d / 2 - BARRE.inset;
  if (s.variant === 0) {
    const n = Math.max(2, Math.round(len / BARRE.every) + 1);
    for (let k = 0; k < n; k++) {
      const x = -len / 2 + 0.12 + (k * (len - 0.24)) / (n - 1);
      put(g, G.bev(0.1, 0.32, 0.02), P.steelDeep(), [x, 0.92, -s.d / 2 + 0.01], { name: "barre.plate" });
      for (const y of BARRE.rails) put(g, G.bev(BARRE.bracket, BARRE.bracket, s.d - 0.03), P.steel(), [x, y - 0.035, -s.d / 2 + (s.d - 0.03) / 2 + 0.02], { name: "barre.bracket" });
      for (const y of BARRE.rails) put(g, G.bev(BARRE.bracket, 0.06, BARRE.bracket), P.steel(), [x, y - 0.012, z], { name: "barre.bracket" });
    }
  } else {
    for (const x of [-len / 2 + 0.08, len / 2 - 0.08]) {
      put(g, G.bev(BARRE.post, BARRE.rails[1] + 0.02, BARRE.post, 0.008), P.steel(), [x, (BARRE.rails[1] + 0.02) / 2, z], { name: "barre.post" });
      put(g, G.bev(BARRE.foot, 0.04, s.d - 0.02, 0.008), P.steelDeep(), [x, 0.02, 0], { name: "barre.foot" });
      for (const zz of [-s.d / 2 + 0.05, s.d / 2 - 0.05]) put(g, G.bev(BARRE.foot + 0.02, 0.012, 0.05, 0.004), P.black(), [x, 0.006, zz], { name: "barre.pad" });
      for (const y of BARRE.rails) put(g, G.bev(BARRE.post + 0.02, 0.05, BARRE.post + 0.02, 0.006), P.steelDeep(), [x, y - 0.03, z], { name: "barre.bracket" });
    }
  }
  rails(g, len, z);
  return g;
}

export function soundModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "studio_sound";
  const S = SOUND;
  const w = s.w - 0.04;
  const d = s.d - 0.04;
  put(g, G.bev(w - 0.06, S.plinth, d - 0.06), P.black(), [0, S.plinth / 2, 0], { name: "sound.plinth" });
  put(g, G.bev(w, S.h - S.plinth, d, 0.012), P.graphite(), [0, S.plinth + (S.h - S.plinth) / 2, 0], { name: "sound.cabinet" });
  const front = d / 2 + 0.004;
  const cell = w / 3;
  for (let k = 0; k < 3; k++) {
    const x = -w / 2 + cell * (k + 0.5);
    put(g, G.bev(cell - 0.04, S.h - S.plinth - 0.1, 0.008), k === 1 ? P.black() : P.oakDeep(), [x, S.plinth + (S.h - S.plinth) / 2, front], { name: "sound.door" });
    if (k !== 1) for (let r = 0; r < 6; r++) put(g, G.box(cell - 0.12, 0.012, 0.006), P.oak(), [x, S.plinth + 0.12 + r * 0.09, front + 0.006], { name: "sound.slat", shadow: false });
  }
  const amp = group(g, [0, S.plinth + 0.42, front + 0.006], 0, "sound.amp");
  put(amp, G.bev(cell - 0.1, 0.16, 0.012, 0.004), P.steelDeep(), [0, 0, 0], { name: "sound.amp.face" });
  put(amp, G.bev(cell * 0.5, 0.05, 0.006), P.screen(), [0, 0.03, 0.008], { name: "sound.amp.screen" });
  for (let k = 0; k < S.vu; k++) put(amp, G.box(0.012, 0.018 + 0.002 * (k % 5), 0.004), k > S.vu - 3 ? P.neon(1.3) : P.cyan(1.2), [-cell * 0.22 + k * 0.022, 0.03, 0.013], { name: "sound.amp.vu", shadow: false });
  for (const x of [-cell * 0.32, cell * 0.32]) put(amp, G.bev(0.04, 0.04, 0.02, 0.006), P.frame(), [x, -0.04, 0.01], { name: "sound.amp.knob" });
  put(amp, G.bev(0.05, 0.012, 0.006), P.neon(1.6), [0, -0.05, 0.01], { name: "sound.amp.power", shadow: false });
  const top = S.h;
  const deck = group(g, [0, top, 0.02], 0, "sound.deck");
  deck.rotation.x = S.deck.tilt;
  put(deck, G.bev(cell * 1.3, S.deck.h, d * 0.62, 0.01), P.black(), [0, S.deck.h / 2, 0], { name: "sound.mixer" });
  for (let k = 0; k < S.faders; k++) {
    const x = -cell * 0.55 + (k * cell * 1.1) / (S.faders - 1);
    put(deck, G.box(0.008, 0.004, d * 0.36), P.graphite(), [x, S.deck.h + 0.002, 0.02], { name: "sound.track", shadow: false });
    put(deck, G.bev(0.024, 0.014, 0.03, 0.004), k % 3 === 0 ? P.neon(1.0) : P.frame(), [x, S.deck.h + 0.008, 0.02 + ((k * 37) % 7) * 0.012 - 0.04], { name: "sound.fader" });
  }
  put(deck, G.bev(cell * 0.5, 0.004, 0.06), P.screenGlow(), [0, S.deck.h + 0.003, -d * 0.22], { name: "sound.mixer.screen", shadow: false });
  put(deck, G.bev(0.07, 0.016, 0.07, 0.006), P.neon(1.4), [cell * 0.5, S.deck.h + 0.009, d * 0.2], { name: "sound.play" });
  const M = S.monitor;
  for (const x of [-w / 2 + M.w / 2 + 0.04, w / 2 - M.w / 2 - 0.04]) {
    const mon = group(g, [x, top, -0.02], x < 0 ? 0.18 : -0.18, "sound.monitor");
    put(mon, G.bev(M.w, M.h, M.d, 0.014), P.black(), [0, M.h / 2, 0], { name: "sound.monitor.box" });
    squareCone(mon, [0, M.h * 0.36, M.d / 2 + 0.006], M.w * 0.7, "sound.monitor.woofer");
    squareCone(mon, [0, M.h * 0.78, M.d / 2 + 0.006], M.w * 0.32, "sound.monitor.tweeter");
    put(mon, G.box(0.02, 0.008, 0.004), P.cyan(1.4), [M.w / 2 - 0.03, M.h - 0.03, M.d / 2 + 0.004], { name: "sound.monitor.led", shadow: false });
  }
  return g;
}

export function benchModel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "studio_bench";
  const B = BENCH;
  const w = s.w - 0.04;
  const d = s.d - 0.06;
  const base = B.seat - B.cushion;
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-d / 2 + 0.06, d / 2 - 0.06]) put(g, G.bev(B.leg, base - 0.02, B.leg, 0.008), P.oakDeep(), [x, (base - 0.02) / 2, z], { name: "bench.leg" });
  put(g, G.bev(w, 0.05, d, 0.012), P.oak(), [0, base - 0.025, 0], { name: "bench.frame" });
  put(g, G.bev(w - 0.24, 0.03, d - 0.12, 0.006), P.oakDeep(), [0, 0.12, 0], { name: "bench.shelf" });
  put(g, G.bev(w - 0.02, B.cushion, d - 0.02, 0.02), P.cushion(), [0, base + B.cushion / 2, 0], { name: "bench.cushion" });
  for (let k = 1; k < 4; k++) put(g, G.box(0.008, 0.004, d - 0.06), P.cushionDeep(), [-w / 2 + (k * w) / 4, B.seat + 0.001, 0], { name: "bench.seam", shadow: false });
  put(g, G.bev(0.32, 0.06, 0.22, 0.01), P.cloth(T.towelPink), [w / 2 - 0.24, B.seat + 0.03, -0.02], { name: "bench.towel" });
  put(g, G.bev(0.3, 0.025, 0.2, 0.008), P.cloth(T.towelWhite), [w / 2 - 0.24, B.seat + 0.072, -0.02], { name: "bench.towel" });
  const bottle = group(g, [w / 2 - 0.5, B.seat, 0.1], 0, "bench.bottle");
  put(bottle, G.bev(0.07, 0.2, 0.07, 0.012), P.water(), [0, 0.1, 0], { name: "bench.bottle.body" });
  put(bottle, G.bev(0.04, 0.04, 0.04, 0.006), P.neon(0.6), [0, 0.22, 0], { name: "bench.bottle.cap" });
  for (const x of [-0.05, 0.05]) {
    const shoe = group(g, [-w / 2 + 0.3 + x, B.seat, 0.08], 0.2, "bench.shoe");
    put(shoe, G.bev(0.07, 0.05, 0.2, 0.012), P.satin(), [0, 0.025, 0], { name: "bench.shoe.body" });
    put(shoe, G.box(0.006, 0.004, 0.18), P.satin(), [0.03, 0.05, 0], { name: "bench.shoe.ribbon", shadow: false });
  }
  put(g, G.bev(0.34, 0.12, 0.26, 0.012), P.cloth(T.matTeal), [0, 0.2, 0], { name: "bench.bag" });
  put(g, G.bev(0.28, 0.02, 0.04, 0.004), P.graphite(), [0, 0.27, 0], { name: "bench.bag.strap" });
  return g;
}

export const MIRROR_GLASS = "mirror.glass";

export function mirrorWall(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "studio_mirror";
  const M = MIRROR;
  const w = s.w;
  // The mirror hangs 3 mm proud of the wall's own panels and skirting, and its glass and slats stop short of the
  // panels' joints, so no face of it lies on a face of the wall.
  const back = -s.d / 2 + 0.003;
  const gw = w - 2 * M.edge - 0.004;
  const gh = M.top - M.bottom;
  put(g, G.bev(gw + 0.06, gh + 0.06, M.back), P.graphite(), [0, M.bottom + gh / 2, back + M.back / 2], { name: "mirror.backer" });
  const glass = put(g, G.box(gw, gh, M.glass), P.glass(), [0, M.bottom + gh / 2, back + M.back + M.glass / 2], { name: MIRROR_GLASS, shadow: false });
  glass.receiveShadow = false;
  const fz = back + M.back + M.glass + 0.004;
  for (const y of [M.bottom - 0.005, M.top + 0.005]) put(g, G.bev(gw + 0.06, M.frame, 0.016, 0.004), P.frame(), [0, y, fz], { name: "mirror.frame" });
  for (let k = 0; k <= M.panes; k++) put(g, G.bev(M.frame, gh + 0.04, 0.016, 0.004), P.frame(), [-gw / 2 + (k * gw) / M.panes, M.bottom + gh / 2, fz], { name: "mirror.frame" });
  for (const x of [-w / 2 + M.edge / 2, w / 2 - M.edge / 2]) {
    put(g, G.bev(M.edge - 0.02, M.column.h, 0.03, 0.006), P.graphite(), [x, M.column.h / 2, back + 0.015], { name: "mirror.column" });
    for (let k = 0; k < 6; k++) put(g, G.box(M.edge - 0.124, 0.012, 0.006), P.steelDeep(), [x, 0.4 + k * 0.28, back + 0.033], { name: "mirror.column.slat", shadow: false });
  }
  put(g, G.bev(w - 0.04, 0.025, 0.03, 0.006), P.neon(1.4), [0, M.led, back + 0.03], { name: "mirror.led", shadow: false });
  const S = M.speaker;
  for (const x of [-w / 2 + S.inset, w / 2 - S.inset]) {
    const sp = group(g, [x, S.y, back + 0.005], 0, "mirror.speaker");
    put(sp, G.bev(S.w, S.h, S.d, 0.01), P.black(), [0, S.h / 2, S.d / 2], { name: "mirror.speaker.box" });
    for (const [y, sz] of [
      [S.h * 0.36, S.w * 0.66],
      [S.h * 0.8, S.w * 0.28],
    ] as [number, number][])
      put(sp, G.box(sz, sz, 0.004), P.graphite(), [0, y, S.d + 0.002], { name: "mirror.speaker.grille", shadow: false });
  }
  return g;
}
