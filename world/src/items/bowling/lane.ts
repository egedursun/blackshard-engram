import * as THREE from "three";
import { BOWL_TONES, BRAND } from "../../scene/theme";
import { LANE } from "../../panel/games/bowling/rules";
import { FLUSH, G, M, brandMark, mat, put, type V3 } from "../kit";
import type { Size } from "../spec";
import { ALLEY, ALLEY_TONES, boardX, laneZ, pinSpot } from "./dims";

const A = ALLEY;
const T = ALLEY_TONES;

export const P = {
  maple: () => mat(BOWL_TONES.lane, { rough: 0.42 }),
  deck: () => mat(BOWL_TONES.deck, { rough: 0.3 }),
  approach: () => mat(BOWL_TONES.approach, { rough: 0.34 }),
  ink: () => mat(BOWL_TONES.ink, { rough: 0.5 }),
  gutter: () => mat(BOWL_TONES.gutter, { rough: 0.35, metal: 0.35 }),
  cap: () => mat(BOWL_TONES.cap, { rough: 0.45 }),
  kick: () => mat(BOWL_TONES.kickback, { rough: 0.5 }),
  pit: () => mat(BOWL_TONES.pit, { rough: 0.9 }),
  curtain: () => mat(BOWL_TONES.curtain, { rough: 0.95 }),
  masking: () => mat(BOWL_TONES.masking, { rough: 0.55 }),
  face: () => mat(BOWL_TONES.face, { rough: 0.5 }),
  machine: () => mat(T.machine, { rough: 0.55 }),
  frame: () => mat(T.frame, { rough: 0.4, metal: 0.3 }),
  frameLight: () => mat(T.frameLight, { rough: 0.4, metal: 0.3 }),
  shell: () => mat(T.shell, { rough: 0.35 }),
  chrome: () => mat(BOWL_TONES.strip, { rough: 0.2, metal: 0.85 }),
  pin: () => mat(BOWL_TONES.pin, { rough: 0.25 }),
  stripe: () => mat(BOWL_TONES.pinStripe, { rough: 0.3 }),
  screen: () => mat(T.screen, { rough: 0.2 }),
  idle: () => mat(T.screenIdle, { rough: 0.25 }),
  sweep: () => mat(BOWL_TONES.sweep, { rough: 0.4, metal: 0.4 }),
  ball: (c: string) => mat(c, { rough: 0.14, metal: 0.1 }),
  glow: (c: string, k = 1.3) => mat(c, { rough: 0.4, glow: k }),
};

export function pinGeometry(): THREE.BufferGeometry {
  return G.lathe("bowl.pin", A.pin.profile.map(([r, y]) => [r, y] as [number, number]), 8);
}

function radiusAt(y: number): number {
  const pr = A.pin.profile;
  for (let i = 1; i < pr.length; i++) {
    const [r0, y0] = pr[i - 1];
    const [r1, y1] = pr[i];
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-9, y1 - y0);
  }
  return 0;
}

export function stripeGeometry(k: number): THREE.BufferGeometry {
  const [y0, y1] = A.pin.stripes[k];
  const r = Math.max(radiusAt(y0), radiusAt(y1), radiusAt((y0 + y1) / 2)) + A.pin.band;
  return G.lathe(`bowl.stripe.${k}`, [[0, y0], [r, y0], [r, y1], [0, y1]], 8);
}

export function buildPin(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  put(g, pinGeometry(), P.pin(), [0, 0, 0], { name: "bowling.pin.body" });
  for (let k = 0; k < A.pin.stripes.length; k++) put(g, stripeGeometry(k), P.stripe(), [0, 0, 0], { name: "bowling.pin.stripe" });
  return g;
}

export function pinHome(k: number): V3 {
  const [x, y] = pinSpot(k);
  return [x, A.lane.bedH, laneZ(y)];
}

export function restY(): number {
  return A.ret.rail + Math.sqrt(A.ball.r ** 2 - (A.ret.gauge - A.ret.railW / 2) ** 2) + A.ball.gap;
}

export const BALL_HOME: V3 = [0.841, restY(), 5.365];

function arrow(g: THREE.Group, x: number, z: number, m: THREE.Material): void {
  const R = A.lane.arrow;
  const geo = G.facetPrism("bowl.arrow", [[0, R.long / 2], [-R.wide / 2, -R.long / 2], [R.wide / 2, -R.long / 2]], A.lane.arrowY);
  put(g, geo, m, [x, A.lane.bedH + FLUSH + A.lane.arrowY / 2, z], { name: "rug.lane.arrow", rot: [-Math.PI / 2, 0, 0] });
}

function dot(g: THREE.Group, x: number, y: number, z: number, m: THREE.Material, name: string): void {
  put(g, G.bev(A.lane.dot, A.lane.arrowY, A.lane.dot), m, [x, y + FLUSH + A.lane.arrowY / 2, z], { name, rot: [0, Math.PI / 4, 0] });
}

export function lane(s: Size, live: boolean): THREE.Group {
  const g = new THREE.Group();
  const L = A.lane;
  const north = -s.d / 2;
  const foul = L.foul;
  const pitTo = north + L.pit;
  const bedTo = foul - L.foulW;
  const ink = P.ink();
  put(g, G.bev(2 * (L.bed + L.gutter), 0.004, L.pit), P.pit(), [0, 0.002, north + L.pit / 2], { name: "rug.lane.pit" });
  put(g, G.bev(2 * L.bed, L.bedH, L.deckFrom - pitTo), P.deck(), [0, L.bedH / 2, (pitTo + L.deckFrom) / 2], { name: "rug.lane.deck" });
  put(g, G.bev(2 * L.bed, L.bedH, bedTo - L.deckFrom), P.maple(), [0, L.bedH / 2, (L.deckFrom + bedTo) / 2], { name: "rug.lane.bed" });
  put(g, G.bev(2 * (L.bed + L.gutter), L.bedH + 0.002, L.foulW), ink, [0, (L.bedH + 0.002) / 2, foul - L.foulW / 2], { name: "rug.lane.foul" });
  for (const sx of [-1, 1]) {
    put(g, G.bev(L.gutter, L.gutterH, bedTo - pitTo), P.gutter(), [sx * (L.bed + L.gutter / 2), L.gutterH / 2, (pitTo + bedTo) / 2], { name: "rug.lane.gutter" });
    put(g, G.bev(L.cap, L.capH, s.d), P.cap(), [sx * (s.w / 2 - L.cap / 2), L.capH / 2, 0], { name: "lane.cap" });
    put(g, G.bev(0.012, 0.004, s.d - 0.4), P.glow(BOWL_TONES.laneGlow, 0.9), [sx * (s.w / 2 - L.cap / 2), L.capH + 0.002, 0], { name: "glow.lane.cap" });
  }
  for (const [board, y] of LANE.arrows) arrow(g, boardX(board), laneZ(y), ink);
  for (const board of LANE.guideDots.boards) dot(g, boardX(board), L.bedH, laneZ(LANE.guideDots.at), ink, "rug.lane.dot");
  const appTo = foul + L.approach;
  put(g, G.bev(2 * (s.w / 2), L.bedH, L.approach), P.approach(), [0, L.bedH / 2, (foul + appTo) / 2], { name: "rug.approach" });
  for (const at of L.approachDots) for (const board of LANE.approachDots.boards) dot(g, boardX(board), L.bedH, foul + at, ink, "rug.approach.dot");
  for (let k = 0; k < 10; k++) {
    const pin = buildPin(`bowling.pin.${k}`);
    pin.position.set(...pinHome(k));
    g.add(pin);
  }
  const S = A.sweep;
  const bar = new THREE.Group();
  bar.name = "bowling.sweep";
  bar.position.set(0, S.rest[0], S.rest[1]);
  put(bar, G.bev(S.w, S.h, S.d), P.sweep(), [0, S.h / 2, 0], { name: "lane.sweep" });
  put(bar, G.bev(S.w - 0.06, 0.012, 0.004), P.glow(BOWL_TONES.sweepGlow, 1.1), [0, S.h / 2, S.d / 2 + 0.002 + FLUSH], { name: "glow.sweep" });
  g.add(bar);
  if (live) put(g, G.sphere(A.ball.r), P.ball(T.engram), BALL_HOME, { name: "fx.ball" });
  return g;
}

export function laneItem(s: Size): THREE.Group {
  return lane(s, true);
}

export function laneDecor(s: Size): THREE.Group {
  return lane(s, false);
}

function idleFace(g: THREE.Group, x: number, y: number, z: number): void {
  const S = A.screen;
  brandMark(g, S.h * 0.32, [x - S.w * 0.22, y + S.h * 0.05, z + FLUSH * 2], { glow: 0.5, name: "glow.screen.mark" });
  const tri = P.glow(BOWL_TONES.empty, 0.35);
  const step = 0.05;
  for (let k = 0; k < 10; k++) {
    const [px, py] = pinSpot(k);
    const row = Math.round((py - LANE.head) / (A.pin.spacing * Math.sin(Math.PI / 3)));
    put(g, G.bev(0.026, 0.026, 0.004), tri, [x + S.w * 0.22 + (px / A.pin.spacing) * step * 2, y - S.h * 0.12 + row * step, z + FLUSH * 2], { name: "glow.screen.pin" });
  }
}

export function screenCentre(): V3 {
  const S = A.screen;
  return [0, S.bottom + S.h / 2, S.depth / 2 + S.glass];
}

export function gantry(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Q = A.gantry;
  const S = A.screen;
  const frame = P.frame();
  for (const sx of [-1, 1]) put(g, G.bev(Q.post, Q.top, Q.post), frame, [sx * (s.w / 2 - Q.post / 2), Q.top / 2, 0], { name: "gantry.post" });
  put(g, G.bev(s.w - 2 * Q.post - 2 * FLUSH, Q.beamH, Q.beamD), frame, [0, Q.top - Q.beamH / 2, 0], { name: "gantry.beam" });
  put(g, G.bev(s.w - 2 * Q.post - 0.1, 0.014, 0.006), P.glow(BRAND.pink, 1.2), [0, Q.top - Q.beamH + 0.02, Q.beamD / 2 + 0.003 + FLUSH], { name: "glow.gantry" });
  for (const x of [-A.lane.half, A.lane.half]) {
    const cy = S.bottom + S.h / 2;
    for (const sx of [-1, 1]) put(g, G.bev(Q.hanger, Q.top - Q.beamH - (S.bottom + S.h + S.bezel), Q.hanger), frame, [x + sx * S.w * 0.36, (S.bottom + S.h + S.bezel + Q.top - Q.beamH) / 2, 0], { name: "gantry.hanger" });
    put(g, G.bev(S.w + 2 * S.bezel, S.h + 2 * S.bezel, S.depth), frame, [x, cy, 0], { name: "screen.bezel" });
    put(g, G.bev(S.w, S.h, S.glass), P.idle(), [x, cy, S.depth / 2 + S.glass / 2], { name: "screen.glass" });
    idleFace(g, x, cy, S.depth / 2 + S.glass);
  }
  return g;
}

export function hood(s: Size): THREE.Group {
  const g = new THREE.Group();
  const H = A.hood;
  const back = -s.d / 2;
  put(g, G.bev(s.w, H.h, H.body), P.machine(), [0, H.h / 2, back + H.body / 2], { name: "hood.machine" });
  put(g, G.bev(s.w - 2 * H.post, H.maskFrom - 0.02, H.curtain), P.curtain(), [0, (H.maskFrom - 0.02) / 2, back + H.body + H.curtain / 2 + 3 * FLUSH], { name: "hood.curtain" });
  const front = s.d / 2;
  const maskH = H.h - H.maskFrom;
  put(g, G.bev(s.w, maskH, H.masking), P.masking(), [0, H.maskFrom + maskH / 2, front - H.masking / 2], { name: "hood.masking" });
  for (const sx of [-1, 0, 1]) {
    const x = sx * (s.w / 2 - H.post / 2);
    const w = sx === 0 ? H.post * 1.2 : H.post;
    put(g, G.bev(w, H.maskFrom, s.d - H.body - H.masking - 2 * FLUSH), P.frame(), [sx === 0 ? 0 : x, H.maskFrom / 2, back + H.body + (s.d - H.body - H.masking) / 2], { name: "hood.post" });
  }
  put(g, G.bev(s.w + 0.02, 0.05, s.d + 0.02), P.frameLight(), [0, H.h + 0.025, 0], { name: "hood.cap" });
  const z = front + FLUSH;
  for (const sx of [-1, 1]) {
    const x = sx * A.lane.half;
    put(g, G.bev(H.panel, maskH - 0.16, 0.006), P.face(), [x, H.maskFrom + maskH / 2, z + 0.003], { name: "hood.face" });
    const pink = P.glow(BRAND.pink, 1.4);
    const cyan = P.glow(BRAND.cyan, 1.2);
    const fz = z + 0.006 + FLUSH;
    for (const sy of [-1, 1]) put(g, G.bev(H.panel - 0.04, 0.018, 0.006), sx < 0 ? cyan : pink, [x, H.maskFrom + maskH / 2 + sy * (maskH / 2 - 0.12), fz + 0.003], { name: "glow.hood.bar" });
    const iconH = maskH - 0.42;
    const stack = [0.36, 0.5, 0.44, 0.3, 0.2, 0.18, 0.24, 0.27, 0.22, 0.12];
    const step = iconH / stack.length;
    stack.forEach((w, i) => put(g, G.bev(w * iconH * 0.5, step - 0.006, 0.006), P.glow(BOWL_TONES.pin, 0.8), [x - H.panel * 0.26, H.maskFrom + 0.21 + step * (i + 0.5), fz + 0.003], { name: "glow.hood.pin" }));
    brandMark(g, iconH * 0.62, [x + H.panel * 0.18, H.maskFrom + maskH / 2, fz + 0.006], { glow: 0.6, name: "glow.hood.mark" });
  }
  put(g, G.bev(s.w - 2 * H.post - 0.1, 0.016, 0.01), P.glow(BOWL_TONES.deckLight, 1.4), [0, H.maskFrom - 0.012, front - H.masking + 0.02], { name: "glow.hood.deck" });
  return g;
}

export function kickback(s: Size): THREE.Group {
  const g = new THREE.Group();
  const K = A.kick;
  put(g, G.bev(s.w, K.h, s.d), P.kick(), [0, K.h / 2, 0], { name: "kick.panel" });
  put(g, G.bev(K.strip, 0.012, s.d - 0.1), P.glow(BRAND.violet, 1.2), [0, K.h + 0.006, 0], { name: "glow.kick" });
  return g;
}

export function ballReturn(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = A.ret;
  const north = -s.d / 2;
  const hoodZ = R.hoodFrom;
  const hoodD = s.d / 2 - hoodZ;
  put(g, G.bev(s.w, R.hood, hoodD), M.shell(), [0, R.hood / 2, hoodZ + hoodD / 2], { name: "ret.hood" });
  put(g, G.bev(s.w + 0.02, 0.04, hoodD + 0.02), P.frameLight(), [0, R.hood + 0.02, hoodZ + hoodD / 2], { name: "ret.cap" });
  const [mw, mh] = R.mouth;
  put(g, G.bev(mw, mh, 0.006), P.pit(), [0, R.rail + mh / 2 + 0.01, hoodZ - 0.003 - FLUSH], { name: "ret.mouth" });
  put(g, G.bev(mw + 0.04, 0.016, 0.008), P.glow(BRAND.pink, 1.3), [0, R.rail + mh + 0.03, hoodZ - 0.004 - FLUSH], { name: "glow.ret" });
  const railD = hoodZ - north;
  const baseH = R.rail - R.railW;
  put(g, G.bev(2 * R.gauge + 0.12, baseH, railD - 0.02), P.frame(), [0, baseH / 2, north + railD / 2 - 0.01 + FLUSH], { name: "ret.base" });
  for (const sx of [-1, 1]) put(g, G.bev(R.railW, R.railW, railD - 0.02), P.chrome(), [sx * R.gauge, R.rail - R.railW / 2, north + railD / 2 - 0.01 + FLUSH], { name: "ret.rail" });
  put(g, G.sphere(A.ball.r), P.ball(BRAND.violet), [0, restY(), R.balls[1]], { name: "ret.ball" });
  return g;
}
