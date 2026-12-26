import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { FLOWERS, GH_PROPS, PRODUCE } from "../../../fx/props/greenhouse";
import { toWorld, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, num } from "../kit";
import type { Ctx, FxState, Info, MoveDef, Phase } from "../types";
import { GH_MOVE, arc3, gripAlpha, carryOf, enterFrame, exitFrame, hold, leanBody, leanFor, lerp3, posed, propOf, setHand, soilAt, stationOf, type Grab, type Hand, type Station } from "./common";

export const PLANT_WORK: Record<string, { mid: number; pick: number; spread: number; front: number }> = {
  domates: { mid: 0.45, pick: 0.45, spread: 0.42, front: 0.3 },
  cilek: { mid: 0.12, pick: 0.07, spread: 0.45, front: 0.36 },
  biber: { mid: 0.3, pick: 0.3, spread: 0.42, front: 0.3 },
  marul: { mid: 0.12, pick: 0.12, spread: 0.45, front: 0.36 },
  nane: { mid: 0.22, pick: 0.26, spread: 0.42, front: 0.3 },
  feslegen: { mid: 0.24, pick: 0.28, spread: 0.42, front: 0.3 },
  lale: { mid: 0.25, pick: 0.42, spread: 0.45, front: 0.3 },
  aycicegi: { mid: 0.55, pick: 1.08, spread: 0.45, front: 0.2 },
  limon: { mid: 0.85, pick: 0.8, spread: 0.24, front: 0.18 },
  gul: { mid: 0.38, pick: 0.6, spread: 0.1, front: 0.1 },
  orkide: { mid: 0.2, pick: 0.36, spread: 0.08, front: 0.1 },
  kaktus: { mid: 0.16, pick: 0.26, spread: 0.08, front: 0.14 },
};

export const GH_LOOPS = {
  water: { loop: 9.0, raise: [0, 1.2] as [number, number], pour: [1.2, 6.8] as [number, number], tilt: 0.85, tiltIn: 0.6, bias: 0.2, swing: 0.65, lower: [7.6, 9.0] as [number, number], above: 0.3, sweeps: 1 },
  prune: { loop: 10.2, seg: 3.4, move: 0.9, snips: [1.0, 1.4, 1.8, 2.2] as number[], snip: 0.16, cutBelow: 0.07, gap: 0.12, low: 0.22 },
  sow: { loop: 10.2, seg: 3.4, dig: [0.5, 1.4] as [number, number], seed: [1.5, 2.4] as [number, number], pat: [2.4, 2.9] as [number, number], depth: 0.018 },
  repot: { loop: 10.2, scoops: 3, scoop: 2.6, pat: [7.8, 9.4] as [number, number], potAbove: 0.16, potOut: 0.1 },
  harvest: { loop: 9.0, seg: 3.0, reach: [0.2, 1.1] as [number, number], take: 1.2, drop: [1.3, 2.4] as [number, number] },
  flowers: { loop: 10.5, seg: 3.0, reach: [0.2, 1.0] as [number, number], snip: 1.15, back: [1.35, 2.4] as [number, number], admire: [9.0, 10.5] as [number, number], bunch: [0.06, 0.92, 0.3] as Vec3, high: 1.2, below: 0.2, cut: 0.05 },
};

const W = GH_LOOPS;

export const FALLBACK_WORK = { harvest: { pick: 0.4 }, pick_flowers: { pick: 0.48 } };

function workOf(st: Station, kind?: "harvest" | "pick_flowers") {
  const w = PLANT_WORK[st.plant.id] ?? PLANT_WORK.domates;
  if (kind === "harvest" && !PRODUCE.includes(st.plant.id)) return { ...w, ...FALLBACK_WORK.harvest };
  if (kind === "pick_flowers" && !FLOWERS.includes(st.plant.id)) return { ...w, ...FALLBACK_WORK.pick_flowers };
  return w;
}

function frontAt(st: Station, x: number, h: number, dz = 0): Vec3 {
  const w = workOf(st);
  const g = st.geo.soil;
  return soilAt(st, x * Math.min(w.spread, g.rx), h, Math.min(w.front, g.rz) + dz);
}

function soilSpot(st: Station, x: number, dz: number): Vec3 {
  if (st.plant.station !== "pot") return frontAt(st, x, 0, dz);
  return soilAt(st, x * st.geo.soil.rx * POT_DIG.spread, 0, st.geo.soil.rz * POT_DIG.front);
}

export const POT_DIG = { spread: 0.35, front: 0.25 };

function rested(f: Frame, side: Hand, lean: number): Vec3 {
  return toWorld(f, [side === "L" ? 0.2 : -0.2, 0.92 - 0.04 * lean, 0.14 + 0.06 * lean]);
}

function leaned(st: Station, t: number, targets: { side: Hand; p: Vec3; w: number }[]): { f: Frame; lean: number } {
  const base = posed(st.work, t);
  const lean = leanFor(base, targets);
  return { f: leanBody(base, lean), lean };
}

function canHand(spout: Vec3, heading: number, tilt: number): Vec3 {
  const local = new THREE.Vector3(...GH_PROPS.can.spout).applyEuler(new THREE.Euler(tilt, heading, 0, "YXZ"));
  return [spout[0] - local.x, spout[1] - local.y, spout[2] - local.z];
}

export function waterTilt(t: number): number {
  const L = W.water;
  if (t < L.pour[0] || t > L.lower[0]) return 0;
  if (t < L.pour[0] + L.tiltIn) return L.tilt * smooth((t - L.pour[0]) / L.tiltIn);
  if (t > L.pour[1]) return L.tilt * (1 - smooth((t - L.pour[1]) / (L.lower[0] - L.pour[1])));
  return L.tilt;
}

function waterLoop(st: Station, t: number): Frame {
  const L = W.water;
  const sweep = L.bias + Math.sin(clamp01((t - L.pour[0]) / (L.pour[1] - L.pour[0])) * Math.PI * 2 * L.sweeps) * L.swing;
  const spout = frontAt(st, sweep, L.above);
  const tilt = waterTilt(t);
  const ready = num(t, [[0, 0], [L.raise[1], 1], [L.lower[0], 1], [L.lower[1], 0]]);
  const heading = st.work.heading;
  const pourHand = canHand(spout, heading, tilt);
  const probe = posed(st.work, t);
  const carry = carryOf(probe, "can");
  const target = lerp3(carry, pourHand, ready);
  const { f, lean } = leaned(st, t, [{ side: "R", p: target, w: 1 }]);
  const hand = target;
  setHand(f, "R", hand, 1, { wrist: [0, 0, -0.2 * tilt] });
  setHand(f, "L", rested(f, "L", lean));
  f.held = [hold("gh_can", "R", hand, [tilt, 0, 0])];
  f.look = { p: soilAt(st, sweep * 0.3, 0.1, 0.1), w: 0.8 * ready };
  return f;
}

function cycleAt(t: number, seg: number, n: number): { i: number; u: number } {
  const i = Math.min(n - 1, Math.floor(t / seg));
  return { i, u: t - i * seg };
}

const SPOTS = [-0.3, 0.15, 0.55];

function pruneLoop(st: Station, t: number): Frame {
  const L = W.prune;
  const { i, u } = cycleAt(t, L.seg, 3);
  const w = workOf(st);
  const from = SPOTS[(i + 2) % 3];
  const to = SPOTS[i];
  const k = smooth(clamp01(u / L.move));
  const x = from + (to - from) * k;
  const lift = Math.sin(Math.PI * clamp01(u / L.move)) * 0.05;
  const stem = frontAt(st, x, Math.max(w.mid, L.low) + lift);
  const snip = L.snips.reduce((a, s) => a + Math.max(0, Math.sin(clamp01((u - s) / L.snip) * Math.PI)), 0);
  const cut: Vec3 = [stem[0], stem[1] - L.cutBelow, stem[2]];
  const back = new THREE.Vector3(Math.sin(st.work.heading), 0, Math.cos(st.work.heading)).multiplyScalar(-L.gap);
  const right = new THREE.Vector3(-Math.cos(st.work.heading), 0, Math.sin(st.work.heading)).multiplyScalar(0.04);
  const shears: Vec3 = [cut[0] + back.x + right.x, cut[1] + 0.02, cut[2] + back.z + right.z];
  const leftHand: Vec3 = [stem[0] - right.x * 1.5, stem[1] + 0.05, stem[2] - right.z * 1.5];
  const { f } = leaned(st, t, [{ side: "R", p: shears, w: 1 }, { side: "L", p: leftHand, w: 1 }]);
  const jab = 0.012 * snip;
  const fwd: Vec3 = [-back.x / L.gap * jab, 0, -back.z / L.gap * jab];
  const sh: Vec3 = [shears[0] + fwd[0], shears[1], shears[2] + fwd[2]];
  setHand(f, "R", sh, 1, { wrist: [0, 0, -0.25 * snip] });
  setHand(f, "L", leftHand, 1, { wrist: [0.3, 0, 0.2] });
  f.held = [hold("gh_shears", "R", sh, [0.35, 0, 0.15 * snip])];
  f.look = { p: cut, w: 0.85 };
  return f;
}

export function pruneSnips(t: number): number[] {
  const L = W.prune;
  const { i, u } = cycleAt(t, L.seg, 3);
  return L.snips.filter((s) => u >= s + L.snip * 0.5).map((s) => i * L.seg + s + L.snip * 0.5);
}

function trowelHand(tip: Vec3, heading: number, pitch: number): Vec3 {
  const local = new THREE.Vector3(...GH_PROPS.trowel.tip).applyEuler(new THREE.Euler(pitch, heading, 0, "YXZ"));
  return [tip[0] - local.x, tip[1] - local.y, tip[2] - local.z];
}

function sowLoop(st: Station, t: number): Frame {
  const L = W.sow;
  const { i, u } = cycleAt(t, L.seg, 3);
  const prev = SPOTS[(i + 2) % 3] * 0.8;
  const here = SPOTS[i] * 0.8;
  const travel = smooth(clamp01(u / L.dig[0]));
  const x = prev + (here - prev) * travel;
  const hole = soilSpot(st, x, -0.02);
  const dig = Math.sin(clamp01((u - L.dig[0]) / (L.dig[1] - L.dig[0])) * Math.PI);
  const pat = Math.max(0, Math.sin(clamp01((u - L.pat[0]) / (L.pat[1] - L.pat[0])) * Math.PI * 2));
  const pitch = 0.9 + 0.5 * dig + 0.15 * pat;
  const tip: Vec3 = [hole[0], hole[1] + 0.06 - (0.06 + L.depth) * dig - 0.03 * pat + 0.06 * (1 - travel) * Math.sin(Math.PI * travel), hole[2]];
  const r = trowelHand(tip, st.work.heading, pitch);
  const seeding = Math.sin(clamp01((u - L.seed[0]) / (L.seed[1] - L.seed[0])) * Math.PI);
  const side = new THREE.Vector3(Math.cos(st.work.heading), 0, -Math.sin(st.work.heading)).multiplyScalar(0.1);
  const seedAt: Vec3 = [hole[0] + side.x, hole[1] + 0.22 + 0.01 * Math.sin(u * 30) * seeding, hole[2] + side.z];
  const probe = posed(st.work, t);
  const lRest = carryOf(probe, "seeds");
  const lp = lerp3(lRest, seedAt, seeding);
  const { f } = leaned(st, t, [{ side: "R", p: r, w: 1 }, { side: "L", p: lp, w: 1 }]);
  const lHand = lp;
  setHand(f, "R", r);
  setHand(f, "L", lHand, 1, { wrist: [0, 0, 0.9 * seeding] });
  f.held = [hold("gh_trowel", "R", r, [pitch, 0, 0]), hold("gh_seeds", "L", lHand, [0, 0, 0.9 * seeding])];
  f.look = { p: hole, w: 0.85 };
  return f;
}

export function sowSeeding(t: number): number {
  const L = W.sow;
  const u = t % L.seg;
  return u > L.seed[0] + 0.2 && u < L.seed[1] - 0.2 ? 1 : 0;
}

function repotLoop(st: Station, t: number): Frame {
  const L = W.repot;
  const scooping = t < L.scoops * L.scoop;
  const u = t % L.scoop;
  const n = Math.floor(t / L.scoop);
  const dx = SPOTS[n % 3] * 0.6;
  const dig = soilSpot(st, dx, -0.03);
  const side = new THREE.Vector3(Math.cos(st.work.heading), 0, -Math.sin(st.work.heading));
  const fwd = new THREE.Vector3(Math.sin(st.work.heading), 0, Math.cos(st.work.heading));
  const base = posed(st.work, t);
  const potAt: Vec3 = toWorld(base, [0.16, 0, 0.36]);
  potAt[1] = st.geo.soil.y + L.potAbove + 0.12;
  void fwd;
  void side;
  const rim: Vec3 = [potAt[0], potAt[1] + 0.02, potAt[2]];
  let tip: Vec3;
  let pitch: number;
  if (scooping) {
    const a = smooth(clamp01(u / 0.8));
    const b = smooth(clamp01((u - 1.0) / 0.9));
    const c = smooth(clamp01((u - 2.0) / 0.6));
    const above: Vec3 = [dig[0], dig[1] + 0.12, dig[2]];
    const down: Vec3 = [dig[0], dig[1] - 0.02, dig[2]];
    tip = u < 1.0 ? arc3(rim, down, a, 0.1) : u < 2.0 ? arc3(down, above, smooth(clamp01((u - 1.0) / 0.4)) * 0.4 + b * 0.6, 0.0) : arc3(above, rim, c, 0.06);
    if (u >= 1.9) tip = arc3(above, rim, c, 0.06);
    pitch = u < 1.0 ? 0.6 + 0.6 * a : u < 2.0 ? 1.2 - 0.9 * b : 0.3 + 0.9 * Math.sin(Math.PI * c);
  } else {
    const p = Math.max(0, Math.sin(clamp01((t - L.pat[0]) / (L.pat[1] - L.pat[0])) * Math.PI * 3));
    const bring = smooth(clamp01((t - L.scoops * L.scoop) / 0.5)) * (1 - smooth(clamp01((t - L.pat[1]) / (L.loop - L.pat[1]))));
    tip = [rim[0], rim[1] + 0.04 - 0.03 * p * bring + 0.0 * bring, rim[2]];
    pitch = 0.3 + 0.2 * p;
  }
  const r = trowelHand(tip, st.work.heading, pitch);
  const potHand: Vec3 = [potAt[0], potAt[1] + 0.0, potAt[2] - 0.0];
  const { f } = leaned(st, t, [{ side: "R", p: r, w: 1 }, { side: "L", p: potHand, w: 1 }]);
  setHand(f, "R", r);
  setHand(f, "L", potHand, 1, { wrist: [0, 0, 0.2] });
  f.held = [hold("gh_trowel", "R", r, [pitch, 0, 0]), hold("gh_pot", "L", potHand, [0, -0.5, 0])];
  f.look = { p: scooping && u < 2.0 ? dig : rim, w: 0.85 };
  return f;
}

export function repotScoop(t: number): number {
  const L = W.repot;
  if (t >= L.scoops * L.scoop) return 0;
  const u = t % L.scoop;
  return u > 2.3 && u < 2.55 ? 1 : 0;
}

function produceOf(st: Station): string {
  return PRODUCE.includes(st.plant.id) ? st.plant.id : "domates";
}

function flowerOf(st: Station): string {
  return FLOWERS.includes(st.plant.id) ? st.plant.id : "gul";
}

const PICKS: [number, number][] = [[0.05, 0.0], [0.5, 0.12], [0.28, -0.06]];

export function filled(t: number, cycle: number, seg: number, drop: number): number {
  if (cycle > 0) return 3;
  if (t < 0) return 0;
  return Math.min(3, Math.floor(t / seg) + (t % seg >= drop ? 1 : 0));
}

function harvestLoop(st: Station, t: number, cycle: number): Frame {
  const L = W.harvest;
  const { i, u } = cycleAt(t, L.seg, 3);
  const w = workOf(st, "harvest");
  const [px, py] = PICKS[i];
  const fruit = frontAt(st, px, w.pick + py * (w.pick > 0.3 ? 1 : 0.3), 0.02);
  const base = posed(st.work, t);
  const trugAt: Vec3 = toWorld(base, [0.24, 0.95, 0.3]);
  const into: Vec3 = [trugAt[0], trugAt[1] - GH_PROPS.trug.hang + 0.06, trugAt[2]];
  const restR = toWorld(base, [-0.2, 0.86, 0.12]);
  const reach = smooth(clamp01((u - L.reach[0]) / (L.reach[1] - L.reach[0])));
  const drop = smooth(clamp01((u - L.drop[0]) / (L.drop[1] - L.drop[0])));
  const rp = u < L.take ? arc3(restR, fruit, reach, 0.04) : u < L.drop[1] ? arc3(fruit, into, drop, 0.1) : arc3(into, restR, smooth(clamp01((u - L.drop[1]) / (L.seg - L.drop[1]))), 0.02);
  const { f } = leaned(st, t, [{ side: "R", p: rp, w: 1 }, { side: "L", p: trugAt, w: 1 }]);
  setHand(f, "R", rp, 1, { wrist: [0.4, 0, -0.2] });
  setHand(f, "L", trugAt, 1, { wrist: [0, 0, 0.1] });
  const at = L.drop[1] - GH_MOVE.fade;
  const id = produceOf(st);
  const trug = (k: number) => (k ? `gh_trug.${id}.${k}` : "gh_trug");
  const now = filled(t, cycle, L.seg, at);
  const before = filled(t - GH_MOVE.fade, cycle, L.seg, at);
  const mix = clamp01((u - at) / GH_MOVE.fade);
  f.held = now !== before ? [hold(trug(before), "L", trugAt, [0, Math.PI / 2, 0], 1 - mix), hold(trug(now), "L", trugAt, [0, Math.PI / 2, 0], mix)] : [hold(trug(now), "L", trugAt, [0, Math.PI / 2, 0])];
  const inHand = Math.min(clamp01((u - L.take) / GH_MOVE.fade), clamp01((L.drop[1] - u) / GH_MOVE.fade));
  if (inHand > 0) f.held.push(hold(`gh_produce.${id}`, "R", rp, [0, 0, 0], inHand));
  f.look = { p: u < L.drop[0] ? fruit : into, w: 0.8 };
  return f;
}

const FLOWER_SPOTS: [number, number][] = [[-0.4, 0.0], [-0.05, 0.06], [0.25, -0.04]];

function flowersLoop(st: Station, t: number, cycle: number): Frame {
  const L = W.flowers;
  const base = posed(st.work, t);
  const w = workOf(st, "pick_flowers");
  const bunch = toWorld(base, L.bunch);
  const restR = toWorld(base, [-0.18, 0.92, 0.22]);
  const id = flowerOf(st);
  const stem = GH_PROPS.bouquet;
  void stem;
  let lp = bunch;
  let rp = restR;
  let n = cycle > 0 ? 3 : 0;
  let mixIn = 0;
  let look = bunch;
  if (t < 3 * L.seg) {
    const { i, u } = cycleAt(t, L.seg, 3);
    if (cycle === 0) {
      n = i;
      mixIn = clamp01((u - L.snip) / GH_MOVE.fade);
    }
    const [fx, fy] = FLOWER_SPOTS[i];
    const head = frontAt(st, fx, w.pick + fy, 0.01);
    const grip: Vec3 = [head[0], head[1] - L.below, head[2]];
    const cut: Vec3 = [grip[0], grip[1] - L.cut, grip[2]];
    const reach = smooth(clamp01((u - L.reach[0]) / (L.reach[1] - L.reach[0])));
    const back = smooth(clamp01((u - L.back[0]) / (L.back[1] - L.back[0])));
    lp = u < L.back[0] ? arc3(bunch, grip, reach, 0.05) : arc3(grip, bunch, back, 0.05);
    const shears: Vec3 = toWorld({ x: cut[0], y: cut[2], heading: st.work.heading }, [-0.04, cut[1], cut[1] > L.high ? -0.06 : -0.12]);
    const cutK = Math.sin(clamp01((u - (L.snip - 0.35)) / 0.7) * Math.PI);
    rp = lerp3(restR, shears, cutK);
    look = u < L.back[0] ? head : bunch;
  } else {
    n = 3;
    const a = Math.sin(clamp01((t - L.admire[0]) / (L.admire[1] - L.admire[0])) * Math.PI);
    lp = [bunch[0], bunch[1] + 0.06 * a, bunch[2]];
    look = [bunch[0], bunch[1] + 0.25, bunch[2]];
  }
  const { f } = leaned(st, t, [{ side: "L", p: lp, w: 1 }, { side: "R", p: rp, w: 1 }]);
  setHand(f, "L", lp, 1, { wrist: [0, 0, 0.1] });
  setHand(f, "R", rp, 1, { wrist: [0, 0, -0.1] });
  f.held = [hold("gh_shears", "R", rp, [0.3, 0, 0])];
  if (n > 0) f.held.push(hold(`gh_bouquet.${id}.${Math.min(3, n)}`, "L", lp, [0, 0, 0], n >= 3 ? 1 : 1 - mixIn));
  if (mixIn > 0 && n < 3) f.held.push(hold(`gh_bouquet.${id}.${n + 1}`, "L", lp, [0, 0, 0], mixIn));
  f.look = { p: look, w: 0.8 };
  return f;
}

export const GARDEN_GRABS: Record<string, Grab[]> = {
  water_plants: [{ tool: "can", hand: "R" }],
  prune: [{ tool: "shears", hand: "R" }],
  sow: [
    { tool: "trowel", hand: "R" },
    { tool: "seeds", hand: "L" },
  ],
  repot: [
    { tool: "trowel", hand: "R" },
    { tool: "pot", hand: "L" },
  ],
  harvest: [{ tool: "trug", hand: "L" }],
  pick_flowers: [{ tool: "shears", hand: "R" }],
};

const LOOPS: Record<string, { loop: number; frame: (st: Station, t: number, cycle: number) => Frame }> = {
  water_plants: { loop: W.water.loop, frame: (st, t) => waterLoop(st, t) },
  prune: { loop: W.prune.loop, frame: (st, t) => pruneLoop(st, t) },
  sow: { loop: W.sow.loop, frame: (st, t) => sowLoop(st, t) },
  repot: { loop: W.repot.loop, frame: (st, t) => repotLoop(st, t) },
  harvest: { loop: W.harvest.loop, frame: harvestLoop },
  pick_flowers: { loop: W.flowers.loop, frame: flowersLoop },
};

export const LET_GO = 0.4;

function exitStart(id: string, st: Station, from: Frame | null, t: number): Frame {
  const f = from ?? LOOPS[id].frame(st, 0, 0);
  const keep = GARDEN_GRABS[id].map((g) => propOf(g.tool));
  const k = smooth(clamp01(t / LET_GO));
  const held = f.held.filter((h) => keep.includes(h.kind));
  const extra = f.held.filter((h) => !keep.includes(h.kind)).map((h) => ({ ...h, opacity: h.opacity * (1 - k) }));
  const trug = id === "harvest" && !held.some((h) => h.kind === "gh_trug") ? f.held.filter((h) => h.kind.startsWith("gh_trug.")).slice(0, 1).map((h) => ({ ...h, kind: "gh_trug", opacity: k })) : [];
  return { ...f, held: [...held, ...trug, ...extra].filter((h) => h.opacity > 0.001) };
}

function gardenFrame(id: string) {
  const grabs = GARDEN_GRABS[id];
  const L = LOOPS[id];
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const st = stationOf(ctx.spot!);
    if (phase === "loop") return L.frame(st, t, info.cycle);
    if (phase === "enter") return enterFrame(st, t, grabs, (u) => L.frame(st, u, 0));
    if (info.cut) {
      const from = info.from ?? L.frame(st, 0, 0);
      const f = exitFrame(st, t, grabs, from, true);
      for (const h of f.held) if (h.hand && f.hands[h.hand]) h.at = f.hands[h.hand]!.p;
      return f;
    }
    return exitFrame(st, t, grabs, exitStart(id, st, info.from, t), false);
  };
}

export function gardenMove(id: string): MoveDef {
  return {
    id,
    group: "idle_time",
    item: "plant_bed",
    held: propOf(GARDEN_GRABS[id][0].tool),
    enter: GH_MOVE.enter,
    loop: LOOPS[id].loop,
    exit: GH_MOVE.exit,
    exitBlend: GH_MOVE.exitBlend,
    facing: "free",
    allow: [
      { body: /^(hand|forearm)\.[LR]$/, part: /^gh_tool\./ },
      { body: /^hand\.[LR]$/, part: /^gh_(rack\.(shelf|crock)|bed\.rim)$/ },
      { body: /^(hand|forearm)\.[LR]$/, part: /^gh_(soil|bed\.(mulch|label)|pot\.body)$/ },
    ],
    frame: gardenFrame(id),
  };
}

export const GARDEN_MOVES = ["water_plants", "prune", "sow", "repot", "harvest", "pick_flowers"].map(gardenMove);

export function toolsOut(st: FxState): Map<string, number> {
  const out = new Map<string, number>();
  const id = st.move;
  if (!id || st.phase === "idle" || !GARDEN_GRABS[id]) return out;
  const T = GH_MOVE.take;
  const walk = GH_MOVE.exit - T.out;
  let gone = 0;
  if (st.phase === "enter") gone = gripAlpha(st.t);
  else if (st.phase === "loop") gone = 1;
  else if (st.cut) {
    const was = st.stopped ? (st.stopped.phase === "enter" ? gripAlpha(st.stopped.t) : 1) : 1;
    gone = was * (1 - smooth(clamp01(st.t / GH_MOVE.exit)));
  } else gone = st.t < walk ? 1 : gripAlpha(T.out - (st.t - walk));
  for (const g of GARDEN_GRABS[id]) out.set(g.tool, gone);
  return out;
}
