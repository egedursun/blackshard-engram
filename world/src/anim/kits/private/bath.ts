import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { COUNTER_T, CUP, SHOWER_H, SHOWER_TRAY, SHOWER_WALL, VANITY_TOP, WC } from "../../../items/private/bath";
import { fxMat, haloMaterial } from "../../../fx/glow";
import { BRAND, TONES } from "../../../scene/theme";
import { ISO } from "../../../scene/camera";
import { text } from "../../../fx/glyph";
import { blend, restHands, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace, type Aim, type Grip, type Hold, type Lean } from "../../face";
import { TOOTHBRUSH } from "../../../fx/props/private";
import { ANKLE } from "../../ik";
import { headingOf } from "../../path";
import { crouchBody, nudge } from "../../stance";
import { CAMERA_HEADING, SIT, easedWalk, pathOf, seated, sitPhase, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Stopped } from "../types";
import { BASIN_MOVES, basinFx } from "../care/basin";
import { fadeHeld, clamp01, even, lookTo, near, partsNamed, pt, reachTo, seg, smooth, stand, step, through, toCam, cruise } from "./util";
import * as Facet from "../../../items/facet";

export const LAUNDRY = { enter: 1.4, loop: 3.0, exit: 1.2, depth: 1.0, turns: 2, roll: 0.16, nod: 0.12, drum: 0.38, stage: 1.25, side: -0.14, back: -0.14 };

function laundryWork(ctx: Ctx, t: number): Frame {
  const s = spotOf(ctx);
  const at = s.front(LAUNDRY.side, 0, LAUNDRY.back);
  const f = stand(pt(at[0], at[2]), toCam(s.poseLook, LAUNDRY.stage), t, 0, crouchBody(LAUNDRY.depth, 0.5));
  f.feet = { L: { p: [0.15, ANKLE, 0.0], knee: [0.35, 0.3, 1] }, R: { p: [-0.15, ANKLE, 0.0], knee: [-0.35, 0.3, 1] } };
  const a = (t / LAUNDRY.loop) * LAUNDRY.turns * Math.PI * 2;
  nudge(f.body, "head", LAUNDRY.nod * Math.cos(a), 0, LAUNDRY.roll * Math.sin(a));
  nudge(f.body, "neck", 0, 0.06 * Math.sin(a), 0.05 * Math.sin(a));
  reachTo(f, "L", near(f, -0.15, 0.32, 0.56), 1, { elbow: [1, -0.6, -0.2], wrist: [0.8, 0, 0] });
  reachTo(f, "R", near(f, 0.15, 0.32, 0.56), 1, { elbow: [-1, -0.6, -0.2], wrist: [0.8, 0, 0] });
  return f;
}

function laundryFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return laundryWork(ctx, t);
  const up = stand(s.stand, s.look, t);
  if (phase === "enter") return blend(up, laundryWork(ctx, 0), smooth(t / LAUNDRY.enter));
  return blend(laundryWork(ctx, 0), up, smooth(t / LAUNDRY.exit));
}

function laundryFx(live: Live) {
  const clothes = partsNamed(live, "washer.laundry");
  const fz = live.place.d / 2;
  const pivot = new THREE.Group();
  pivot.name = "washer.spin";
  pivot.position.set(0, LAUNDRY.drum, fz - 0.026);
  live.overlay.add(pivot);
  for (const c of clothes) {
    c.position.sub(pivot.position);
    pivot.add(c);
  }
  return (st: FxState) => {
    const on = st.move === "laundry" && st.phase !== "idle";
    pivot.rotation.z = on ? -((st.phase === "loop" ? st.t / LAUNDRY.loop : 0) * LAUNDRY.turns * Math.PI * 2) - st.time * 0.3 : 0;
  };
}

export const BRUSH = {
  enter: 3.4,
  loop: 4.4,
  exit: 2.0,
  close: 0.18,
  lean: 0.32,
  rinse: 1.1,
  face: 1,
  enterMarks: [0, 0.14, 0.32, 0.46, 0.62, 0.74, 1],
  loopMarks: [0, 2.3, 2.8, 3.4, 3.9, 4.4],
  exitMarks: [0, 0.3, 0.5, 1],
  rest: { side: 0.21, ahead: 0.1, up: 0.9 },
  ready: { side: 0.05, ahead: 0.34, up: 1.1 },
  basin: { side: 0.2, ahead: 0.28, up: 1.02 },
  mirror: { ahead: 1.0, up: 1.65, w: 0.6 },
  lift: 0.18,
  hold: { tip: [0, TOOTHBRUSH.head.y, TOOTHBRUSH.head.z + TOOTHBRUSH.head.d / 2], axis: [0, 0, 1], up: [0, 1, 0], grip: [0, 0, 0] } as Grip,
  aim: { point: "mouth", axis: [0.3, 0.12, -1], up: [0, 1, 0] } as Aim,
  inset: 0.006,
  carry: [0.4, 0, 0] as Vec3,
  scrub: { side: 0.015, up: 0.004, rate: 34, ramp: 0.3 },
};

function brushGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const top = VANITY_TOP + COUNTER_T;
  const cup = s.model(CUP.x, top + 0.13, CUP.z);
  const paste = s.model(CUP.paste, top + 0.03, CUP.pasteZ);
  const basin = s.model(0, top + 0.1, 0.04);
  const work = { x: s.pose.x + Math.sin(s.poseLook) * BRUSH.close, y: s.pose.y + Math.cos(s.poseLook) * BRUSH.close };
  return { s, cup, paste, basin, work, top };
}

function atBasin(g: ReturnType<typeof brushGeo>, t: number, lean = 0): Frame {
  const f = stand(g.work, g.s.poseLook, t);
  if (lean) {
    nudge(f.body, "hips", 0.12 * lean);
    nudge(f.body, "spine", 0.22 * lean);
    nudge(f.body, "chest", 0.14 * lean);
    f.body.hips = [0, -0.02 * lean, -0.06 * lean];
  }
  return f;
}

function mix3(a: Vec3, b: Vec3, k: number, lift = BRUSH.lift): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

function brushHold(f: Frame, hand: Vec3, k: number, lean: Lean, scrub: Vec3 = [0, 0, -BRUSH.inset]): Hold {
  const rest = inHand(BRUSH.hold, hand, f.heading, BRUSH.carry);
  if (k <= 0) return rest;
  const mouth = toFace(f, BRUSH.hold, { ...BRUSH.aim, shift: scrub }, lean);
  return k >= 1 ? mouth : mixHold(rest, mouth, smooth(k), mix3(hand, mouth.grip, k));
}

function brushHeld(f: Frame, h: Hold, opacity = 1): Held {
  return { kind: "toothbrush", hand: "R", at: h.at, rot: bodyRot(h, f.heading), opacity };
}

function carried(f: Frame, hand: Vec3, opacity = 1): Held {
  return brushHeld(f, inHand(BRUSH.hold, hand, f.heading, BRUSH.carry), opacity);
}

function leftRest(f: Frame, _g: ReturnType<typeof brushGeo>): Vec3 {
  return near(f, -BRUSH.rest.side, BRUSH.rest.ahead, BRUSH.rest.up);
}

function rightReady(f: Frame): Vec3 {
  return near(f, BRUSH.ready.side, BRUSH.ready.ahead, BRUSH.ready.up);
}

function mirror(f: Frame): Vec3 {
  return near(f, 0, BRUSH.mirror.ahead, BRUSH.mirror.up);
}

function leanOf(t: number): number {
  const q = seg(t, BRUSH.loopMarks);
  return q.i === 1 ? smooth(q.k) : q.i === 2 || q.i === 3 ? 1 : q.i === 4 ? 1 - smooth(q.k) : 0;
}

function scrubOf(t: number): Vec3 {
  const S = BRUSH.scrub;
  const q = seg(t, BRUSH.loopMarks);
  const on = q.i === 0 ? smooth(t / S.ramp) * (1 - smooth((t - (BRUSH.loopMarks[1] - S.ramp)) / S.ramp)) : 0;
  return [Math.sin(t * S.rate) * S.side * on, Math.cos(t * S.rate * 2) * S.up * on, -BRUSH.inset];
}

function brushing(g: ReturnType<typeof brushGeo>, t: number): Frame {
  const q = seg(t, BRUSH.loopMarks);
  const lean = leanOf(t);
  const f = atBasin(g, t, lean * BRUSH.lean * BRUSH.rinse);
  lookTo(f, lean < 0.5 ? mirror(f) : [g.basin[0], g.basin[1], g.basin[2]], BRUSH.mirror.w);
  const side = near(f, BRUSH.basin.side, BRUSH.basin.ahead, BRUSH.basin.up);
  const k = q.i === 0 ? 1 : q.i === 1 ? 1 - q.k : q.i === 2 || q.i === 3 ? 0 : q.k;
  const h = brushHold(f, side, k, { face: BRUSH.face }, scrubOf(t));
  reachTo(f, "R", h.grip, 1, { elbow: [-1, -0.7, -0.3], wrist: [0.2, 0, 0.6] });
  reachTo(f, "L", leftRest(f, g), 1, { elbow: [1, -0.8, -0.2] });
  f.held = [brushHeld(f, h)];
  return f;
}

function brushFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = brushGeo(ctx);
  if (phase === "loop") return brushing(g, t);
  const rest = stand(g.s.stand, g.s.look, t);
  const el = (side: "L" | "R"): Vec3 => (side === "L" ? [1, -0.8, -0.2] : [-1, -0.8, -0.2]);
  const both = (f: Frame, r: Vec3, l: Vec3, wr = 1, wl = 1) => {
    reachTo(f, "R", r, wr, { elbow: el("R") });
    reachTo(f, "L", l, wl, { elbow: el("L") });
    return f;
  };
  if (phase === "enter") {
    const q = seg(t / BRUSH.enter, BRUSH.enterMarks);
    const lean = q.i === 1 || q.i === 3 ? Math.sin(Math.PI * q.k) : 0;
    const f = atBasin(g, t, lean * BRUSH.lean * 1.9);
    if (q.i === 0) return step(rest, atBasin(g, t), q.k);
    if (q.i === 1) {
      const r = q.k < 0.5 ? g.cup : mix3(g.cup, rightReady(f), (q.k - 0.5) / 0.5);
      both(f, r, leftRest(f, g), q.k < 0.5 ? smooth(q.k * 2) : 1, 0);
      if (q.k > 0.5) f.held = [carried(f, r)];
      return f;
    }
    if (q.i === 2) {
      both(f, rightReady(f), leftRest(f, g), 1, 0);
      f.held = [carried(f, rightReady(f))];
      return f;
    }
    if (q.i === 3) {
      const l = q.k < 0.5 ? g.paste : mix3(g.paste, near(f, -0.02, 0.36, 1.18), (q.k - 0.5) / 0.5);
      both(f, rightReady(f), l, 1, q.k < 0.5 ? smooth(q.k * 2) : 1);
      f.held = q.k > 0.5 ? [carried(f, rightReady(f)), { kind: "toothpaste", hand: "L", opacity: 1 }] : [carried(f, rightReady(f))];
      return f;
    }
    if (q.i === 4) {
      const squeeze = Math.sin(q.k * Math.PI * 3) * 0.01;
      both(f, rightReady(f), near(f, -0.02, 0.36, 1.18 + squeeze), 1, 1);
      f.held = [carried(f, rightReady(f)), { kind: "toothpaste", hand: "L", opacity: 1 }];
      return f;
    }
    const back = atBasin(g, t, Math.sin(Math.PI * Math.min(1, q.k / 0.85)) * BRUSH.lean * 1.9);
    lookTo(back, mirror(back), BRUSH.mirror.w * smooth(q.k));
    const l = q.k < 0.6 ? mix3(near(back, -0.02, 0.36, 1.18), g.paste, q.k / 0.6) : mix3(g.paste, leftRest(back, g), (q.k - 0.6) / 0.4);
    const h = brushHold(back, rightReady(back), q.k, { face: BRUSH.face * smooth(t / BRUSH.enter) });
    both(back, h.grip, l, 1, 1);
    back.held = q.k < 0.6 ? [brushHeld(back, h), { kind: "toothpaste", hand: "L", opacity: 1 }] : [brushHeld(back, h)];
    return back;
  }
  const q = seg(t / BRUSH.exit, BRUSH.exitMarks);
  if (q.i === 0) {
    const f = atBasin(g, t, Math.sin(Math.PI * q.k * 0.5) * BRUSH.lean * 1.6);
    const h = brushHold(f, g.cup, 1 - q.k, {});
    both(f, h.grip, leftRest(f, g), 1, 1 - smooth(q.k));
    if (!info.cut) f.held = [brushHeld(f, h)];
    return f;
  }
  if (q.i === 1) {
    const f = atBasin(g, t, Math.cos(Math.PI * q.k * 0.5) * BRUSH.lean * 1.6);
    both(f, g.cup, leftRest(f, g), 1 - smooth(q.k), 0);
    return f;
  }
  return step(atBasin(g, t), rest, q.k);
}

function brushFx(live: Live) {
  const mine = partsNamed(live, "vanity.brush.mine");
  const paste = partsNamed(live, "vanity.paste");
  const water = new THREE.Mesh(Facet.cylinder(0.006, 0.01, 0.2, 10), fxMat("#8fd0ea", 0.6, 0.55));
  water.name = "fx.water";
  const top = VANITY_TOP + COUNTER_T;
  water.position.set(0, top + 0.15, -0.09);
  live.overlay.add(water);
  return (st: FxState) => {
    const on = st.move === "brush" && st.phase !== "idle";
    const enterK = st.phase === "enter" ? st.t / BRUSH.enter : 1;
    const exitK = st.phase === "exit" ? st.t / BRUSH.exit : 0;
    const brushOut = on && ((st.phase === "enter" && enterK > BRUSH.enterMarks[1] + 0.5 * (BRUSH.enterMarks[2] - BRUSH.enterMarks[1])) || st.phase === "loop" || (st.phase === "exit" && exitK < BRUSH.exitMarks[1] && !st.cut));
    for (const b of mine) b.visible = !brushOut;
    const m = BRUSH.enterMarks;
    const pasteOut = on && st.phase === "enter" && enterK > m[3] + 0.5 * (m[4] - m[3]) && enterK < m[5] + 0.6 * (m[6] - m[5]);
    for (const p of paste) p.visible = !pasteOut;
    const rinse = on && st.phase === "loop" && st.t > BRUSH.loopMarks[2] && st.t < BRUSH.loopMarks[3];
    water.visible = !!rinse;
  };
}

export const SHOWER = {
  enter: 3.8,
  loop: 4.0,
  exit: 3.0,
  doorFrom: 0.05,
  doorLap: 0.025,
  approach: 0.27,
  inside: 0.34,
  enterMarks: [0, 0.2, 0.38, 0.6, 1],
  exitMarks: [0, 0.2, 0.5, 0.7, 1],
  cutMarks: [0, 0.52, 0.76, 1],
  cutArms: 0.3,
  release: 0.3,
  frost: { enter: [0.62, 0.8] as [number, number], exit: [0.56, 0.74] as [number, number], cut: [0.42, 0.62] as [number, number] },
  forward: 0,
  tuck: 0.12,
  loopMarks: [0, 1.1, 2.2, 3.0, 4.0],
};

function showerGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const hd = s.place.d / 2;
  const doorMid = (SHOWER.doorFrom + s.place.w / 2 - SHOWER_WALL.post) / 2;
  const front = s.model(doorMid, 0, hd + SHOWER.approach);
  const inside = s.model(doorMid, 0, hd - SHOWER.inside);
  const handle = s.model(SHOWER.doorFrom + 0.07, 1.1, hd);
  const facing = headingOf(s.pose.x - front[0], s.pose.y - front[2]);
  const at = pt(s.pose.x + Math.sin(CAMERA_HEADING) * SHOWER.forward, s.pose.y + Math.cos(CAMERA_HEADING) * SHOWER.forward);
  return { s, front: pt(front[0], front[2]), inside: pt(inside[0], inside[2]), handle, inward: facing, at, face: CAMERA_HEADING };
}

function showering(g: ReturnType<typeof showerGeo>, t: number): Frame {
  const f = stand(g.at, g.face, t, SHOWER_TRAY);
  const k = (t / SHOWER.loop) * Math.PI * 2;
  const rub = Math.sin(k * 3) * 0.035;
  const q = seg(t, SHOWER.loopMarks);
  const hair = q.i === 0 ? 1 : q.i === 1 ? 1 - smooth(q.k) : q.i === 2 ? 0 : smooth(q.k);
  const out = near(f, 0, 0.12 * Math.sin(Math.PI * hair), 0);
  const mixP = (a: [number, number, number], b: [number, number, number]): [number, number, number] => [b[0] + (a[0] - b[0]) * hair + out[0] - f.x, b[1] + (a[1] - b[1]) * hair, b[2] + (a[2] - b[2]) * hair + out[2] - f.y];
  const lh = near(f, -0.1 + rub, 0.05, 1.86);
  const rh = near(f, 0.1 - rub, 0.05, 1.84);
  const lb = near(f, -0.13, 0.17, 1.3 - rub * 2);
  const rb = near(f, 0.13, 0.17, 1.22 + rub * 2);
  const pole = (side: number): [number, number, number] => [side, -0.6, -0.2];
  reachTo(f, "L", mixP(lh, lb), 1, { elbow: pole(1), wrist: [0.5 * hair, 0, 0] });
  reachTo(f, "R", mixP(rh, rb), 1, { elbow: pole(-1), wrist: [0.5 * hair, 0, 0] });
  nudge(f.body, "head", -0.1, 0.1 * Math.sin(k), 0);
  return f;
}

function tucked(f: Frame): Frame {
  nudge(f.body, "upperArm.L", 0, 0, -SHOWER.tuck);
  nudge(f.body, "upperArm.R", 0, 0, SHOWER.tuck);
  return f;
}

function cabinDoor(g: ReturnType<typeof showerGeo>, t: number, k: number): Frame {
  const f = stand(g.front, g.inward, t);
  reachTo(f, "L", g.handle, Math.sin(Math.PI * clamp01(k)), { elbow: [1, -1, -0.3] });
  return f;
}

function showerFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = showerGeo(ctx);
  if (phase === "loop") return showering(g, t);
  const rest = stand(g.s.stand, g.s.look, t);
  const front = stand(g.front, g.inward, t);
  const inside = tucked(stand(g.inside, g.inward, t, SHOWER_TRAY));
  const center = stand(g.at, g.face, t, SHOWER_TRAY);
  if (phase === "enter") {
    const q = seg(t / SHOWER.enter, SHOWER.enterMarks);
    if (q.i === 0) return step(rest, front, q.k);
    if (q.i === 1) return cabinDoor(g, t, q.k);
    if (q.i === 2) return step(front, inside, q.k);
    return blend(step(inside, center, q.k), showering(g, 0), smooth((q.k - 0.6) / 0.4));
  }
  const out = tucked(stand(g.inside, g.inward + Math.PI, t, SHOWER_TRAY));
  const outFront = stand(g.front, g.inward + Math.PI, t);
  if (info.cut) {
    const st = info.stopped;
    const outside = st && st.phase === "enter" && st.t / SHOWER.enter < SHOWER.enterMarks[3];
    if (outside) {
      const k = t / SHOWER.exit;
      const path = through([info.from ?? front, front, rest], k);
      return info.from && k < SHOWER.release ? blend(info.from, path, smooth(k / SHOWER.release)) : path;
    }
    const k = t / SHOWER.exit;
    const m = SHOWER.cutMarks;
    const walk = k < m[2] ? through([center, out, outFront], even(k / m[2])) : step(outFront, rest, (k - m[2]) / (1 - m[2]));
    if (k >= m[1]) return walk;
    const from = info.from ?? center;
    const r = restHands(center);
    const low: Frame = { ...from, hands: { L: { ...r.L, w: 1 }, R: { ...r.R, w: 1 } } };
    return blend(blend(from, low, smooth(k / SHOWER.cutArms)), walk, smooth(k / m[1]));
  }
  const q = seg(t / SHOWER.exit, SHOWER.exitMarks);
  if (q.i === 0) return blend(info.from ?? showering(g, 0), center, smooth(q.k));
  if (q.i === 1) return step(center, out, q.k);
  if (q.i === 2) return step(out, outFront, q.k);
  return step(outFront, rest, q.k);
}

export function showerDoor(st: FxState): number {
  if (st.move !== "shower" || st.phase === "idle") return 0;
  if (st.phase === "loop") return 0;
  if (st.phase === "enter") {
    const k = st.t / SHOWER.enter;
    const m = SHOWER.enterMarks;
    return smooth((k - m[1]) / (m[2] - m[1])) * (1 - smooth((k - (m[3] + 0.04)) / 0.12));
  }
  const k = st.t / SHOWER.exit;
  if (st.cut) {
    const outside = st.stopped && st.stopped.phase === "enter" && st.stopped.t / SHOWER.enter < SHOWER.enterMarks[3];
    if (outside) {
      const at = showerDoor({ ...st, phase: "enter", t: st.stopped!.t, cut: false });
      return at * (1 - smooth((k - 0.7) / 0.3));
    }
    const before = st.stopped && st.stopped.phase === "enter" ? showerDoor({ ...st, phase: "enter", t: st.stopped.t, cut: false }) : 0;
    return Math.max(before, smooth(k / 0.25)) * (1 - smooth((k - 0.9) / 0.1));
  }
  const m = SHOWER.exitMarks;
  return smooth((k - (m[1] - 0.12)) / 0.12) * (1 - smooth((k - (m[3] + 0.02)) / 0.12));
}

export const GLASS = {
  clear: 0.3,
  frosted: 0.86,
  occupied: 0.9,
  tint: "#a9d8f2",
  frost: "#eef4f8",
  band: BRAND.cyan,
  sweep: 1.5,
  sweepEvery: 2.0,
  bandH: 0.05,
  glowH: 0.3,
  top: 1.95,
  toe: 0.12,
  steam: 14,
  steamColor: "#ffffff",
  steamEdge: "#c9d9e8",
  steamFrom: 2.15,
  steamTop: 3.2,
};

function outsideAtStop(st: FxState): boolean {
  return !!st.stopped && st.stopped.phase === "enter" && st.stopped.t / SHOWER.enter < SHOWER.enterMarks[3];
}

export function showerFrost(st: FxState): number {
  if (st.move !== "shower" || st.phase === "idle") return 0;
  if (st.phase === "loop") return 1;
  const F = SHOWER.frost;
  if (st.phase === "enter") return smooth((st.t / SHOWER.enter - F.enter[0]) / (F.enter[1] - F.enter[0]));
  if (st.cut && outsideAtStop(st)) return 0;
  const was = st.stopped && st.stopped.phase === "enter" ? showerFrost({ ...st, phase: "enter", t: st.stopped.t, cut: false }) : 1;
  const w = st.cut ? F.cut : F.exit;
  return was * (1 - smooth((st.t / SHOWER.exit - w[0]) / (w[1] - w[0])));
}

export function bandAt(t: number): { y: number; k: number } {
  const u = (((t % GLASS.sweepEvery) + GLASS.sweepEvery) % GLASS.sweepEvery) / GLASS.sweep;
  const k = u <= 1 ? Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.5 : 0;
  return { y: GLASS.top - smooth(Math.min(1, u)) * (GLASS.top - GLASS.toe), k };
}

function frostPane(color: string, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0, transparent: true, opacity, depthWrite: false });
}

function showerFx(live: Live) {
  const hw = live.place.w / 2;
  const hd = live.place.d / 2;
  const front = live.parts("shower.").filter((o) => (o.name === "shower.glass" || o.name === "shower.frost" || o.name === "shower.handle" || o.name === "shower.doorframe") && o.position.z > hd - 0.1);
  for (const o of front) o.visible = false;
  const p = 0.045;
  const glass = frostPane(GLASS.tint, GLASS.clear);
  const band = live.parts("shower.frost").filter((o) => o.position.z <= hd - 0.1);
  const panes = live.parts("shower.glass").filter((o) => o.position.z <= hd - 0.1) as THREE.Mesh[];
  for (const m of panes) m.material = glass;
  const frost = frostPane(TONES.bath.frost, 0.55);
  const gy = SHOWER_TRAY + 0.01;
  const gh = SHOWER_H - 0.07 - gy;
  const z = hd - p / 2;
  const fixedW = SHOWER.doorFrom + hw - p;
  const fixed = new THREE.Group();
  fixed.name = "shower.fixed";
  const panel = (g: THREE.Group, w: number, at: number, depth: number) => {
    const a = new THREE.Mesh(new THREE.BoxGeometry(w, gh, 0.012), glass);
    a.position.set(at, gy + gh / 2, depth);
    a.name = "shower.glass";
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, 0.008), frost);
    b.position.set(at, 0.85 + 0.45, depth - 0.012);
    b.name = "shower.frost";
    band.push(b);
    g.add(a, b);
  };
  panel(fixed, fixedW, -hw + p + fixedW / 2, z);
  live.model.add(fixed);
  const doorW = hw - p - SHOWER.doorFrom;
  const door = new THREE.Group();
  door.name = "shower.door";
  panel(door, doorW, 0, 0);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.5, 0.022), new THREE.MeshStandardMaterial({ color: "#d6dce4", metalness: 0.85, roughness: 0.22 }));
  handle.position.set(-doorW / 2 + 0.07, 1.1, 0.02);
  handle.name = "shower.handle";
  door.add(handle);
  live.model.add(door);
  const closedX = SHOWER.doorFrom + doorW / 2;
  const ring = new THREE.Group();
  ring.name = "fx.shower.band";
  const bandMat = new THREE.MeshBasicMaterial({ color: GLASS.band, transparent: true, depthWrite: false, toneMapped: false });
  const glowMat = haloStrip(GLASS.band);
  const out = 0.014;
  const sides: [number, number, number, number][] = [
    [0, hd + out, hw * 2 + out * 2, 0],
    [0, -hd - out, hw * 2 + out * 2, 0],
    [hw + out, 0, hd * 2 + out * 2, Math.PI / 2],
    [-hw - out, 0, hd * 2 + out * 2, Math.PI / 2],
  ];
  const yaw = live.place.yaw;
  const facing = (x: number, zz: number) => {
    const nx = Math.sign(x);
    const nz = Math.sign(zz);
    return (nx * Math.cos(yaw) + nz * Math.sin(yaw)) * ISO.x + (-nx * Math.sin(yaw) + nz * Math.cos(yaw)) * ISO.z > 0;
  };
  for (const [x, zz, w, r] of sides) {
    if (!facing(x, zz)) continue;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(w, GLASS.bandH), bandMat);
    line.position.set(x, 0, zz);
    line.rotation.y = r;
    line.name = "fx.shower.band";
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(w, GLASS.glowH), glowMat);
    glow.position.set(x, 0, zz + (r ? 0 : Math.sign(zz) * 0.002));
    if (r) glow.position.x += Math.sign(x) * 0.002;
    glow.rotation.y = r;
    glow.name = "fx.shower.glow";
    for (const o of [line, glow]) {
      o.renderOrder = 6;
      ring.add(o);
    }
  }
  live.overlay.add(ring);
  const rain = live.part("glow.shower.rain") as THREE.Mesh | null;
  const roofMat = frostPane(GLASS.frost, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 - 2 * p, 0.012, hd * 2 - 2 * p), roofMat);
  roof.position.set(0, SHOWER_H - 0.075, 0);
  roof.name = "shower.roof";
  live.model.add(roof);
  const steam: THREE.Mesh[] = [];
  const puff = new THREE.PlaneGeometry(0.46, 0.46);
  const face = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw).multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(ISO, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))));
  for (let i = 0; i < GLASS.steam; i++) {
    const m = new THREE.Mesh(puff, steamMaterial());
    m.name = "fx.shower.steam";
    m.renderOrder = 7;
    m.quaternion.copy(face);
    live.overlay.add(m);
    steam.push(m);
  }
  const frosted = new THREE.Color(GLASS.frost);
  const tint = new THREE.Color(GLASS.tint);
  return (st: FxState) => {
    const open = showerDoor(st);
    door.position.set(closedX - (doorW - SHOWER.doorLap) * open, 0, z - 0.03 * open);
    const f = showerFrost(st);
    live.veil = f;
    glass.opacity = GLASS.clear + (GLASS.frosted - GLASS.clear) * f;
    glass.color.copy(tint).lerp(frosted, f);
    glass.roughness = 0.06 + 0.5 * f;
    for (const b of band) b.visible = f < 0.5;
    roof.visible = f > 0.01;
    roofMat.opacity = GLASS.frosted * f;
    const on = st.move === "shower" && st.phase === "loop";
    const s = bandAt(on ? st.t : 0);
    ring.visible = on && s.k > 0.01;
    ring.position.y = s.y;
    bandMat.opacity = s.k;
    glowMat.uniforms.uStrength.value = 0.9 * s.k;
    if (rain) (rain.material as THREE.MeshStandardMaterial).emissiveIntensity = on ? 2.2 : 1.3;
    const vapour = st.move === "shower" ? Math.max(on ? 1 : 0, f * 0.6) : 0;
    steam.forEach((m, i) => {
      const u = (((st.time * 0.22 + i / steam.length) % 1) + 1) % 1;
      const a = i * 2.39;
      const r = 0.12 + 0.22 * ((i * 0.37) % 1);
      m.position.set(Math.cos(a) * r + 0.1 * u, GLASS.steamFrom + u * (GLASS.steamTop - GLASS.steamFrom), Math.sin(a) * r - 0.06 * u);
      m.scale.setScalar(0.6 + u * 1.4);
      m.visible = vapour > 0.01;
      (m.material as THREE.ShaderMaterial).uniforms.uStrength.value = vapour * 0.85 * Math.sin(Math.PI * u) ** 1.1;
    });
  };
}

function steamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(GLASS.steamColor) }, uEdge: { value: new THREE.Color(GLASS.steamEdge) }, uStrength: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 uColor; uniform vec3 uEdge; uniform float uStrength; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.35, d); gl_FragColor = vec4(mix(uEdge, uColor, smoothstep(1.0, 0.05, d)), a * uStrength); }",
  });
}

function haloStrip(color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 uColor; uniform float uStrength; varying vec2 vUv; void main(){ float d = abs(vUv.y - 0.5) * 2.0; float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.0); gl_FragColor = vec4(uColor * a * uStrength, 1.0); }",
  });
}

export const TOILET = {
  enter: 3.8,
  loop: 3.0,
  exit: 3.4,
  floor: 0.04,
  seat: 0.43,
  back: 0.045,
  front: 0.42,
  inside: 0.32,
  slide: 0.78,
  enterMarks: [0, 0.14, 0.32, 0.55, 1],
  exitMarks: [0, 0.3, 0.42, 0.72, 1],
  cutMarks: [0, 0.3, 0.31, 0.95, 1],
  shut: [0.6, 0.95] as [number, number],
};

function toiletGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const hd = s.place.d / 2;
  const seatP = s.model(0, 0, -hd + WC.post + WC.bowlBack + WC.bowlD / 2 + TOILET.back);
  const front = s.model(0, 0, hd + TOILET.front);
  const inside = s.model(0, 0, hd - TOILET.inside);
  const handle = s.model(0.29, 1.05, hd + 0.02);
  const outward = headingOf(front[0] - s.place.x, front[2] - s.place.z);
  return { s, seat: { x: seatP[0], y: seatP[2], heading: outward, height: TOILET.seat - TOILET.floor }, front: pt(front[0], front[2]), inside: pt(inside[0], inside[2]), handle, outward, inward: outward + Math.PI };
}

function onToilet(g: ReturnType<typeof toiletGeo>, t: number): Frame {
  const f = seated(g.seat, t);
  f.rootY = TOILET.floor;
  const sway = Math.sin((t / TOILET.loop) * Math.PI * 2);
  nudge(f.body, "head", 0.06, 0.12 * sway, 0);
  nudge(f.body, "spine", 0.08);
  return f;
}

function toiletFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = toiletGeo(ctx);
  if (phase === "loop") return onToilet(g, t);
  const rest = stand(g.s.stand, g.s.look, t);
  const front = stand(g.front, g.inward, t);
  const inside = stand(g.inside, g.inward, t, TOILET.floor);
  if (phase === "enter") {
    const q = seg(t / TOILET.enter, TOILET.enterMarks);
    if (q.i === 0) return step(rest, front, q.k);
    if (q.i === 1) {
      const f = stand(g.front, g.inward, t);
      reachTo(f, "R", g.handle, Math.sin(Math.PI * q.k), { elbow: [-1, -1, -0.3] });
      return f;
    }
    if (q.i === 2) return step(front, inside, q.k);
    const sit = sitPhase(inside, g.seat, q.k, t);
    sit.rootY = TOILET.floor;
    return sit;
  }
  const from = info.from;
  if (from && early(info.stopped)) return step(stand(pt(from.x, from.y), from.heading, t, from.rootY), rest, t / TOILET.exit);
  const outIn = stand(g.inside, g.outward, t, TOILET.floor);
  const outFront = stand(g.front, g.outward, t);
  const marks = info.cut ? TOILET.cutMarks : TOILET.exitMarks;
  const q = seg(t / TOILET.exit, marks);
  if (q.i <= 1) {
    const f = sitPhase(outIn, g.seat, 1 - (1 - SIT.turnEnd) * clamp01(t / TOILET.exit / marks[2]), t);
    f.rootY = TOILET.floor;
    return f;
  }
  if (q.i === 2) {
    const pre = sitPhase(outIn, g.seat, SIT.turnEnd, t);
    pre.rootY = TOILET.floor;
    if (!info.cut) return step(pre, outFront, q.k);
    const f = easedWalk(pathOf([pt(pre.x, pre.y), g.front]), cruise(q.k), TOILET.exit * (marks[3] - marks[2]), t, g.outward);
    f.rootY = TOILET.floor * (1 - smooth(q.k / 0.7));
    return f;
  }
  return step(outFront, rest, q.k);
}

function early(st: Stopped | null): boolean {
  return !!st && st.phase === "enter" && st.t / TOILET.enter < TOILET.enterMarks[3];
}

export function toiletDoor(st: FxState): number {
  if (st.move !== "toilet" || st.phase === "idle" || st.phase === "loop") return 0;
  if (st.phase === "enter") {
    const k = st.t / TOILET.enter;
    const m = TOILET.enterMarks;
    return smooth((k - m[1]) / (m[2] - m[1])) * (1 - smooth((k - (m[3] + 0.02)) / 0.1));
  }
  const k = st.t / TOILET.exit;
  if (early(st.stopped)) return toiletDoor({ ...st, phase: "enter", t: st.stopped!.t }) * (1 - smooth((k - TOILET.shut[0]) / (TOILET.shut[1] - TOILET.shut[0])));
  const m = st.cut ? TOILET.cutMarks : TOILET.exitMarks;
  return smooth((k - (m[1] - 0.12)) / 0.12) * (1 - smooth((k - (m[3] + 0.02)) / 0.1));
}

function insideToilet(st: FxState): number {
  if (st.move !== "toilet" || st.phase === "idle") return 0;
  if (st.phase === "loop") return 1;
  if (st.phase === "enter") return st.t / TOILET.enter >= TOILET.enterMarks[3] ? 1 : 0;
  if (early(st.stopped)) return 0;
  return st.t / TOILET.exit < (st.cut ? TOILET.cutMarks : TOILET.exitMarks)[2] ? 1 : 0;
}

export function toiletFrost(st: FxState): number {
  return clamp01(insideToilet(st) * (1 - toiletDoor(st)));
}

export function toiletBusy(st: FxState): number {
  return insideToilet(st);
}

function toiletFx(live: Live) {
  const hd = live.place.d / 2;
  const door = live.parts("wc.").filter((o) => o.name === "wc.door" || o.name === "wc.handle");
  const slide = new THREE.Group();
  slide.name = "wc.slide";
  live.model.add(slide);
  for (const d of door) slide.add(d);
  const walls = [...partsNamed(live, "wc.wall"), ...partsNamed(live, "wc.door")] as THREE.Mesh[];
  const wallMats = [...new Set(walls.map((w) => w.material as THREE.MeshStandardMaterial))].map((m) => ({ m, base: m.opacity }));
  const lights = partsNamed(live, "wc.occupied");
  const lit = lights.map((l) => l.material as THREE.MeshStandardMaterial);
  const lampMat = new THREE.MeshBasicMaterial({ color: BRAND.destructive, toneMapped: false });
  const inkMat = new THREE.MeshBasicMaterial({ color: BRAND.background, toneMapped: false });
  const glowMat = haloMaterial(BRAND.destructive);
  glowMat.side = THREE.DoubleSide;
  const lamps = lights.map((l) => {
    if (!l.geometry.boundingBox) l.geometry.computeBoundingBox();
    const size = l.geometry.boundingBox!.getSize(new THREE.Vector3());
    const side = size.x < size.z;
    const g = new THREE.Group();
    g.name = "fx.wc.lamp";
    g.position.copy(l.position);
    g.rotation.y = side ? Math.PI / 2 : 0;
    const w = side ? size.z : size.x;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, size.y), lampMat);
    face.position.z = (side ? size.x : size.z) / 2 + 0.001;
    const word = text("DOLU", size.y * 0.62, inkMat, 0.2);
    word.position.z = face.position.z + 0.002;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.6, size.y * 5), glowMat);
    glow.position.z = face.position.z + 0.004;
    glow.renderOrder = 6;
    g.add(face, word, glow);
    l.parent!.add(g);
    return g;
  });
  const swirl = new THREE.Mesh(Facet.band(0.11, 0.012, 24), fxMat("#8fd0ea", 1.2, 0.8));
  swirl.rotation.x = Math.PI / 2;
  swirl.name = "fx.wc.flush";
  swirl.position.set(0, 0.36, -hd + 0.05 + 0.17 + 0.28);
  live.overlay.add(swirl);
  return (st: FxState) => {
    const open = toiletDoor(st);
    slide.position.set(TOILET.slide * open, 0, 0.035 * Math.min(1, open * 4));
    const busy = st.move === "toilet" && st.phase !== "idle";
    const inside = toiletBusy(st);
    const f = toiletFrost(st);
    live.veil = f;
    for (const { m, base } of wallMats) m.opacity = base + (Math.max(base, GLASS.occupied) - base) * f;
    for (const m of lit) m.emissiveIntensity = inside ? 0.6 : 0.12;
    for (const l of lamps) l.visible = inside > 0;
    glowMat.uniforms.uStrength.value = inside ? 0.9 : 0;
    const flushK = st.phase === "exit" && !st.cut ? st.t / TOILET.exit : -1;
    const flushing = busy && flushK > 0.15 && flushK < 0.75;
    swirl.visible = !!flushing;
    swirl.rotation.z = st.time * 9;
    swirl.scale.setScalar(flushing ? 0.5 + 0.5 * Math.sin(Math.PI * ((flushK - 0.15) / 0.6)) : 1);
  };
}

const standOn = (part: RegExp) => ({ body: /^foot\./, part });

export const BATH_KITS: Kit[] = [
  { kind: "washing_machine", moves: [{ id: "laundry", group: "idle_time", item: "washing_machine", held: null, enter: LAUNDRY.enter, loop: LAUNDRY.loop, exit: LAUNDRY.exit, facing: "item", face: 1, frame: laundryFrame }], fx: laundryFx },
  {
    kind: "washbasin",
    moves: [{ id: "brush", group: "activity", item: "washbasin", held: "toothbrush", enter: BRUSH.enter, loop: BRUSH.loop, exit: BRUSH.exit, facing: "pose", face: BRUSH.face, allow: [{ body: /^hand\./, part: /^vanity\.(cup|brush|paste|counter)/ }], frame: fadeHeld(brushFrame) }, ...BASIN_MOVES],
    fx: (live) => {
      const brush = brushFx(live);
      const care = basinFx(live);
      return (st) => {
        brush(st);
        care(st);
      };
    },
  },
  {
    kind: "shower",
    moves: [{ id: "shower", group: "activity", item: "shower", held: null, enter: SHOWER.enter, loop: SHOWER.loop, exit: SHOWER.exit, facing: "camera", exitBlend: 0.05, allow: [standOn(/^shower\.tray$/), { body: /^hand\./, part: /^shower\.(glass|handle)$/ }], frame: showerFrame }],
    fx: showerFx,
  },
  {
    kind: "toilet",
    moves: [
      {
        id: "toilet",
        group: "activity",
        item: "toilet",
        held: null,
        enter: TOILET.enter,
        loop: TOILET.loop,
        exit: TOILET.exit,
        facing: "pose",
        exitBlend: 0.3,
        allow: [standOn(/^wc\.floor$/), { body: /^(hips|thigh\.[LR])$/, part: /^wc\.(seat|bowl)$/ }, { body: /^hand\./, part: /^wc\.(door|handle)$/ }],
        frame: toiletFrame,
      },
    ],
    fx: toiletFx,
  },
];

