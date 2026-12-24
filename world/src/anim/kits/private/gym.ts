import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { BAR_HEIGHT, BAR_Z, BENCH_PAD_Y, BAG_LENGTH, BAG_R, BAG_TOP, BAG_Z, TREAD_DECK } from "../../../items/private/gym";
import { blend, frame, type Frame, type Held } from "../../frame";
import { ANKLE } from "../../ik";
import { calmBody, nudge, walkBody } from "../../stance";
import { seated, sitPhase, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Stopped } from "../types";
import { clamp01, glide, lookTo, lying, near, pt, reachTo, runBody, seg, smooth, stand, step } from "./util";

export const PULL = {
  enter: 1.6,
  loop: 4.75,
  exit: 2.2,
  back: 0.22,
  grip: 0.3,
  palm: 0.015,
  hang: 0.29,
  top: 0.55,
  marks: [0, 0.6, 1.2, 1.8, 2.4, 2.8, 3.3, 3.9, 4.4, 4.75],
  enterMarks: [0, 0.35, 0.72, 1],
  exitMarks: [0, 0.22, 0.45, 0.72, 1],
  reachUp: 0.45,
  cutMarks: [0, 0.2, 0.42, 1, 1.01],
};

function pullGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const bar = s.model(0, BAR_HEIGHT, BAR_Z);
  const heading = s.poseLook;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const root = pt(bar[0] - fx * PULL.back, bar[2] - fz * PULL.back);
  return { s, bar, root, heading };
}

function hangBody(t: number, swing: number): Frame["body"] {
  const p = calmBody(t);
  nudge(p, "thigh.L", -0.22 + 0.05 * swing);
  nudge(p, "thigh.R", -0.12 - 0.05 * swing);
  nudge(p, "shin.L", 0.75);
  nudge(p, "shin.R", 0.6);
  nudge(p, "foot.L", -0.35);
  nudge(p, "foot.R", -0.35);
  return p;
}

function onBar(g: ReturnType<typeof pullGeo>, f: Frame): Frame {
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? -1 : 1;
    const w = near({ x: g.bar[0], y: g.bar[2], heading: g.heading }, sx * PULL.grip, 0, BAR_HEIGHT + PULL.palm);
    reachTo(f, side, w, 1, { elbow: [side === "L" ? 1 : -1, -0.2, -0.4], wrist: [0.25, 0, 0] });
  }
  return f;
}

function hanging(g: ReturnType<typeof pullGeo>, h: number, t: number): Frame {
  const f = stand(g.root, g.heading, t, h, hangBody(t, Math.sin(t * 2.4)));
  f.feet = {};
  const up = clamp01((h - PULL.hang) / (PULL.top - PULL.hang));
  nudge(f.body, "head", -0.14 * up);
  nudge(f.body, "spine", -0.06 * up);
  onBar(g, f);
  lookTo(f, [g.bar[0], BAR_HEIGHT + 0.1, g.bar[2]], 0.5 * up);
  return f;
}

function armsUp(g: ReturnType<typeof pullGeo>, t: number, crouch = 0): Frame {
  const f = stand(g.root, g.heading, t, 0);
  f.body.hips = [0, -0.08 * crouch, 0];
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? -1 : 1;
    const w = near(f, sx * PULL.grip * 0.95, PULL.back * 0.9, 1.43 + PULL.reachUp);
    reachTo(f, side, w, 1, { elbow: [side === "L" ? 1 : -1, -0.2, -0.4] });
  }
  return f;
}

function shaking(g: ReturnType<typeof pullGeo>, t: number, k: number): Frame {
  const f = stand(g.root, g.heading, t, 0);
  const shake = Math.sin(t * 26) * Math.sin(Math.PI * k);
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? -1 : 1;
    const w = near(f, sx * (0.3 + 0.03 * shake), 0.12, 0.92 + 0.04 * shake);
    reachTo(f, side, w, 1, { elbow: [-sx, -1, -0.3], wrist: [0.6 * shake, 0, 0] });
  }
  return f;
}

function hangHeight(t: number): number {
  const q = seg(t, PULL.marks);
  if (q.i > 3) return PULL.hang;
  const up = q.i % 2 === 0;
  return up ? PULL.hang + (PULL.top - PULL.hang) * smooth(q.k) : PULL.top - (PULL.top - PULL.hang) * smooth(q.k);
}

function pullLoop(g: ReturnType<typeof pullGeo>, t: number): Frame {
  const q = seg(t, PULL.marks);
  if (q.i <= 3) return hanging(g, hangHeight(t), t);
  if (q.i === 4) return blend(hanging(g, PULL.hang, t), armsUp(g, t, 0.4), smooth(q.k));
  if (q.i === 5) return blend(armsUp(g, t, 0.4), shaking(g, t, 0), smooth(q.k));
  if (q.i === 6) return shaking(g, t, q.k);
  if (q.i === 7) return blend(shaking(g, t, 1), armsUp(g, t, 0.6), smooth(q.k));
  return blend(armsUp(g, t, 0.6), hanging(g, PULL.hang, t), smooth(q.k));
}

function hangingAt(st: Stopped | null): boolean {
  if (!st) return true;
  if (st.phase === "enter") return st.t / PULL.enter > PULL.enterMarks[2];
  if (st.phase === "loop") return st.t < PULL.marks[5] || st.t > PULL.marks[8];
  return false;
}

function pullFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = pullGeo(ctx);
  if (phase === "loop") return pullLoop(g, t);
  const st = stand(g.s.stand, g.s.look, t);
  if (phase === "enter") {
    const q = seg(t / PULL.enter, PULL.enterMarks);
    if (q.i === 0) return step(st, stand(g.root, g.heading, t), q.k);
    if (q.i === 1) return blend(stand(g.root, g.heading, t), armsUp(g, t, 0.5), smooth(q.k));
    return blend(armsUp(g, t, 0.5), hanging(g, PULL.hang, t), smooth(q.k));
  }
  const q = seg(t / PULL.exit, info.cut ? PULL.cutMarks : PULL.exitMarks);
  const hung = hangingAt(info.stopped);
  const h0 = info.stopped && info.stopped.phase === "loop" ? hangHeight(info.stopped.t) : PULL.hang;
  const ground = info.from ? stand(pt(info.from.x, info.from.y), info.from.heading, t) : stand(g.root, g.heading, t);
  if (!hung) {
    const k = t / PULL.exit;
    const settle = blend(info.from ?? ground, ground, smooth(info.cut ? k : Math.min(1, k / 0.6)));
    return info.cut || k < 0.6 ? settle : step(ground, st, (k - 0.6) / 0.4);
  }
  if (q.i === 0) return hung ? hanging(g, h0 + (PULL.hang - h0) * smooth(q.k), t) : ground;
  if (q.i === 1) return hung ? blend(hanging(g, PULL.hang, t), armsUp(g, t, 0.5), smooth(q.k)) : ground;
  if (q.i === 2) return blend(hung ? armsUp(g, t, 0.5) : ground, stand(g.root, g.heading, t), smooth(q.k));
  return step(stand(g.root, g.heading, t), st, q.k);
}

export const WEIGHTS = {
  enter: 7.4,
  loop: 3.2,
  exit: 7.4,
  pad: BENCH_PAD_Y + 0.08,
  slide: 0.3,
  incline: 0.13,
  grip: 0.38,
  lockUp: 0.5,
  chestUp: 0.21,
  side: 0.44,
  footSide: 0.3,
  footAhead: 0.42,
  enterMarks: [0, 0.36, 0.53, 0.68, 0.84, 1],
  exitMarks: [0, 0.1, 0.22, 0.34, 0.5, 0.64, 1],
  cutMarks: [0, 0.68, 1],
  around: 0.38,
};

function benchGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const heading = s.poseLook;
  const head = s.model(0, 0, -0.69);
  const hips = { x: head[0], y: head[2] + 0.72 };
  const rack = s.model(0, 1.12, -0.525);
  const east = { x: hips.x + WEIGHTS.side, y: hips.y };
  const sit = { x: hips.x, y: hips.y + WEIGHTS.slide };
  const seat = { x: sit.x + 0.03, y: sit.y, heading: Math.PI / 2, height: WEIGHTS.pad };
  const front = { x: seat.x + 0.41, y: seat.y };
  const box = s.box;
  const way = [s.stand, pt(box[2] + WEIGHTS.around, s.stand.y + 0.18), pt(box[2] + WEIGHTS.around, front.y), front];
  return { s, heading, hips, sit, rack, east, seat, front, way };
}

function benchFeet(f: Frame): Frame {
  f.feet = {
    L: { p: [WEIGHTS.footSide, ANKLE, WEIGHTS.footAhead], knee: [0.3, 1, 0.4] },
    R: { p: [-WEIGHTS.footSide, ANKLE, WEIGHTS.footAhead], knee: [-0.3, 1, 0.4] },
  };
  return f;
}

function straddle(g: ReturnType<typeof benchGeo>, t: number): Frame {
  const f = seated({ x: g.sit.x, y: g.sit.y, heading: g.heading, height: WEIGHTS.pad }, t);
  benchFeet(f);
  return f;
}

function barAt(g: ReturnType<typeof benchGeo>, k: number, racked: number): Vec3 {
  const chest = { x: g.hips.x, y: g.hips.y - 0.42 };
  const y = WEIGHTS.pad + WEIGHTS.chestUp + WEIGHTS.lockUp * k;
  const free: Vec3 = [chest.x, y, chest.y];
  return [free[0] + (g.rack[0] - free[0]) * racked, free[1] + (g.rack[1] - free[1]) * racked, free[2] + (g.rack[2] - free[2]) * racked];
}

function pressing(g: ReturnType<typeof benchGeo>, bar: Vec3, t: number, hold: boolean): Frame {
  const f = lying(g.hips.x, g.hips.y, g.heading, WEIGHTS.pad, t);
  nudge(f.body, "hips", WEIGHTS.incline);
  benchFeet(f);
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? 1 : -1;
    reachTo(f, side, [bar[0] + sx * WEIGHTS.grip, bar[1] + 0.02, bar[2]], 1, { elbow: [sx, -0.3, 0.6], wrist: [0, 0, 0] });
  }
  if (hold) f.held = [barbell(bar)];
  lookTo(f, [bar[0], bar[1] + 0.3, bar[2]], 0.4);
  return f;
}

function barbell(bar: Vec3, opacity = 1): Held {
  return { kind: "barbell", hand: null, at: [bar[0], bar[1], bar[2]], opacity };
}

function restLie(g: ReturnType<typeof benchGeo>, t: number, slid = 1): Frame {
  const f = lying(g.hips.x, g.hips.y + WEIGHTS.slide * (1 - slid), g.heading, WEIGHTS.pad, t);
  nudge(f.body, "hips", WEIGHTS.incline);
  benchFeet(f);
  reachTo(f, "L", near(f, -0.12, -0.25, WEIGHTS.pad + 0.27), 1, { elbow: [1, 0.3, 0] });
  reachTo(f, "R", near(f, 0.12, -0.25, WEIGHTS.pad + 0.27), 1, { elbow: [-1, 0.3, 0] });
  return f;
}

function sideSit(g: ReturnType<typeof benchGeo>, t: number): Frame {
  return seated(g.seat, t);
}

function swingOver(g: ReturnType<typeof benchGeo>, t: number, k: number): Frame {
  const f = blend(sideSit(g, t), straddle(g, t), smooth(k));
  const lift = smooth(k / 0.22) * (1 - smooth((k - 0.82) / 0.18));
  const r = f.feet.R;
  if (r) f.feet.R = { ...r, p: [r.p[0], r.p[1] + 0.6 * lift, r.p[2] + 0.14 * lift], knee: [-0.3, 1, 0.6] };
  return f;
}

function walkWay(g: ReturnType<typeof benchGeo>, k: number, t: number, back: boolean): Frame {
  const pts = back ? [...g.way].reverse() : g.way;
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    lens.push(d);
    total += d;
  }
  const d = smooth(clamp01(k)) * total;
  let acc = 0;
  for (let i = 0; i < lens.length; i++) {
    if (d <= acc + lens[i] || i === lens.length - 1) {
      const u = lens[i] > 0 ? (d - acc) / lens[i] : 1;
      const a = pts[i];
      const b = pts[i + 1];
      const x = a.x + (b.x - a.x) * u;
      const y = a.y + (b.y - a.y) * u;
      const heading = Math.atan2(b.x - a.x, b.y - a.y);
      const stride = Math.max(0, Math.min(1, d / 0.35, (total - d) / 0.35 + 0.1));
      return frame(x, y, heading, walkBody(d, stride, t));
    }
    acc += lens[i];
  }
  return stand(pts[pts.length - 1], 0, t);
}

function benchFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = benchGeo(ctx);
  const W = WEIGHTS;
  if (phase === "loop") {
    const k = t / W.loop;
    const rep = (k * 2) % 1;
    const up = 0.5 + 0.5 * Math.cos(rep * Math.PI * 2);
    return pressing(g, barAt(g, up, 0), t, true);
  }
  const atFront = stand(g.front, -Math.PI / 2, t);
  if (phase === "enter") {
    const q = seg(t / W.enter, W.enterMarks);
    if (q.i === 0) {
      const f = walkWay(g, q.k, t, false);
      if (q.k > 0.85) return blend(f, atFront, smooth((q.k - 0.85) / 0.15));
      return f;
    }
    if (q.i === 1) return sitPhase(atFront, g.seat, q.k, t);
    if (q.i === 2) return swingOver(g, t, q.k);
    if (q.i === 3) return q.k < 0.65 ? blend(straddle(g, t), restLie(g, t, 0), smooth(q.k / 0.65)) : restLie(g, t, smooth((q.k - 0.65) / 0.35));
    const take = pressing(g, barAt(g, 1, 1), t, false);
    const f = blend(restLie(g, t), take, smooth(Math.min(1, q.k * 2)));
    if (q.k > 0.5) return pressing(g, barAt(g, 1, 1 - smooth((q.k - 0.5) / 0.5)), t, true);
    return f;
  }
  if (info.cut) {
    const k = t / W.exit;
    const st = info.stopped;
    const e = st && st.phase === "enter" ? seg(st.t / W.enter, W.enterMarks) : null;
    if (e && e.i === 0) return blend(info.from ?? atFront, stand(pt(info.from?.x ?? g.front.x, info.from?.y ?? g.front.y), info.from?.heading ?? 0, t), smooth(k));
    if (e && e.i === 1) return sitPhase(atFront, g.seat, e.k * (1 - k), t);
    if (e && e.i === 2) {
      const q = seg(k, [0, 0.5, 1]);
      return q.i === 0 ? swingOver(g, t, e.k * (1 - q.k)) : sitPhase(atFront, g.seat, 1 - q.k * 0.65, t);
    }
    const q = seg(k, W.cutMarks);
    const from = info.from ?? restLie(g, 0);
    const lie = restLie(g, t, 0);
    let f: Frame;
    if (q.i === 0) {
      f = q.k < 0.36 ? blend(info.from ?? lie, lie, smooth(q.k / 0.36)) : blend(lie, sideSit(g, t), smooth((q.k - 0.36) / 0.64));
      const lift = smooth((q.k - 0.1) / 0.36) * (1 - smooth((q.k - 0.74) / 0.26));
      const r = f.feet.R;
      if (r) f.feet.R = { ...r, p: [r.p[0], r.p[1] + 0.6 * lift, r.p[2] + 0.14 * lift], knee: [-0.3, 1, 0.6] };
    } else f = sitPhase(atFront, g.seat, 1 - q.k * 0.65, t);
    f.held = [];
    return glide(f, from, sitPhase(atFront, g.seat, 0.35, t), k, false);
  }
  const q = seg(t / W.exit, W.exitMarks);
  if (q.i === 0) return pressing(g, barAt(g, 1, smooth(q.k)), t, true);
  if (q.i === 1) return blend(pressing(g, barAt(g, 1, 1), t, false), restLie(g, t), smooth(q.k));
  if (q.i === 2) return q.k < 0.35 ? restLie(g, t, 1 - smooth(q.k / 0.35)) : blend(restLie(g, t, 0), straddle(g, t), smooth((q.k - 0.35) / 0.65));
  if (q.i === 3) return swingOver(g, t, 1 - q.k);
  if (q.i === 4) return sitPhase(atFront, g.seat, 1 - q.k, t);
  const f = walkWay(g, q.k, t, true);
  if (q.k < 0.15) return blend(atFront, f, smooth(q.k / 0.15));
  return f;
}

function benchFx(live: Live) {
  const parts: THREE.Object3D[] = [];
  live.root.traverse((o) => {
    if (o.name.startsWith("barbell.")) parts.push(o);
  });
  return (st: FxState) => {
    const busy = st.move === "exercise.weights" && st.phase !== "idle";
    const enterK = st.phase === "enter" ? st.t / WEIGHTS.enter : 0;
    const exitK = st.phase === "exit" ? st.t / WEIGHTS.exit : 1;
    const out = busy && ((st.phase === "enter" && enterK > 0.91) || st.phase === "loop" || (st.phase === "exit" && !st.cut && exitK < WEIGHTS.exitMarks[1]) || (st.phase === "exit" && st.cut && st.k < 0.5));
    for (const p of parts) p.visible = !out;
  };
}

export const ROPE = {
  enter: 1.6,
  loop: 2.0,
  exit: 1.4,
  jumps: 4,
  hop: 0.09,
  handOut: 0.3,
  handY: 0.95,
  handAhead: 0.1,
  circle: 0.18,
  crouch: 0.5,
  enterMarks: [0, 0.45, 1],
  exitMarks: [0, 0.55, 1],
};

function ropeHands(f: Frame, angle: number): Frame {
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? -1 : 1;
    const c = Math.cos(angle) * 0.035;
    const s = Math.sin(angle) * 0.035;
    const w = near(f, sx * ROPE.handOut, ROPE.handAhead + c, ROPE.handY + s + (f.rootY ?? 0));
    reachTo(f, side, w, 1, { elbow: [-sx, -1, -0.5], wrist: [0, 0, 0] });
  }
  return f;
}

function ropeHeld(): Held[] {
  return [
    { kind: "rope_handle", hand: "L", opacity: 1 },
    { kind: "rope_handle", hand: "R", opacity: 1 },
  ];
}

function jumping(ctx: Ctx, t: number): Frame {
  const s = spotOf(ctx);
  const ph = (t / ROPE.loop) * ROPE.jumps;
  const air = Math.max(0, Math.sin(ph * Math.PI * 2 - Math.PI / 2) * 0.5 + 0.5);
  const h = ROPE.hop * Math.pow(air, 1.3);
  const f = stand(s.pose, s.poseLook, t, h);
  const land = 1 - air;
  f.body.hips = [0, -0.045 * land, 0];
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (ft) f.feet[side] = { ...ft, p: [ft.p[0] * 0.8, ft.p[1], ft.p[2]], toe: 0.35 * air };
  }
  ropeHands(f, ph * Math.PI * 2);
  f.held = ropeHeld();
  return f;
}

function ropeCrouch(ctx: Ctx, t: number, hold: boolean): Frame {
  const s = spotOf(ctx);
  const f = stand(s.pose, s.poseLook, t, 0);
  f.body.hips = [0, -ROPE.crouch, -0.12];
  nudge(f.body, "spine", 0.45);
  nudge(f.body, "chest", 0.15);
  nudge(f.body, "head", -0.3);
  f.feet = { L: { p: [0.14, ANKLE, 0.02], knee: [0.3, 0.2, 1] }, R: { p: [-0.14, ANKLE, 0.02], knee: [-0.3, 0.2, 1] } };
  const [a, b] = ropeRest(ctx);
  reachTo(f, "L", a, 1, { elbow: [1, 0.2, -0.4] });
  reachTo(f, "R", b, 1, { elbow: [-1, 0.2, -0.4] });
  if (hold) f.held = ropeHeld();
  return f;
}

function ropeRest(ctx: Ctx): [Vec3, Vec3] {
  const s = spotOf(ctx);
  const f = { x: s.pose.x, y: s.pose.y, heading: s.poseLook };
  return [near(f, -0.18, 0.34, 0.08), near(f, 0.18, 0.34, 0.08)];
}

function ropeFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return jumping(ctx, t);
  if (phase === "enter") {
    const q = seg(t / ROPE.enter, ROPE.enterMarks);
    if (q.i === 0) return blend(stand(s.pose, s.poseLook, t), ropeCrouch(ctx, t, false), smooth(q.k));
    return blend(ropeCrouch(ctx, t, true), jumping(ctx, 0), smooth(q.k));
  }
  const q = seg(t / ROPE.exit, ROPE.exitMarks);
  if (q.i === 0) return blend(jumping(ctx, 0), ropeCrouch(ctx, t, true), smooth(q.k));
  return blend(ropeCrouch(ctx, t, false), stand(s.pose, s.poseLook, t), smooth(q.k));
}

function ropeFx(live: Live) {
  const hide = ["rug.jump.rope", "rug.jump.handle"].flatMap((n) => {
    const out: THREE.Object3D[] = [];
    live.root.traverse((o) => {
      if (o.name === n) out.push(o);
    });
    return out;
  });
  const mat = new THREE.MeshStandardMaterial({ color: "#7fb8ff", roughness: 0.6 });
  const rope = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  rope.name = "fx.rope";
  rope.castShadow = true;
  live.root.add(rope);
  const pts = Array.from({ length: 9 }, () => new THREE.Vector3());
  return (st: FxState) => {
    const busy = st.move === "exercise.jump_rope" && st.phase !== "idle" && st.actor;
    const holding = busy && (st.phase === "loop" || (st.phase === "enter" && st.t / ROPE.enter > ROPE.enterMarks[1]) || (st.phase === "exit" && st.t / ROPE.exit < ROPE.exitMarks[1]));
    for (const h of hide) h.visible = !holding;
    rope.visible = !!holding;
    if (!holding || !st.actor) return;
    const a = st.actor;
    const right = new THREE.Vector3(-Math.cos(a.heading), 0, Math.sin(a.heading));
    const fwd = new THREE.Vector3(Math.sin(a.heading), 0, Math.cos(a.heading));
    const hl = palm(a, "L");
    const hr = palm(a, "R");
    const mid = hl.clone().add(hr).multiplyScalar(0.5);
    const spin = st.phase === "loop" ? (st.t / ROPE.loop) * ROPE.jumps * Math.PI * 2 + Math.PI : Math.PI;
    const radius = Math.max(0.2, mid.y - 0.03 - (a.rootY ?? 0) * 0);
    const loopR = Math.min(radius, mid.y + 0.95);
    pts.forEach((p, i) => {
      const u = i / (pts.length - 1);
      const across = hl.clone().lerp(hr, u);
      const bulge = Math.sin(Math.PI * u);
      const off = fwd.clone().multiplyScalar(Math.sin(spin) * loopR * bulge).add(new THREE.Vector3(0, -Math.cos(spin) * loopR * bulge * 1.0, 0));
      if (Math.cos(spin) > 0 && st.phase === "loop") off.y = Math.max(off.y, -mid.y + 0.012);
      p.copy(across).add(off);
      if (p.y < 0.012) p.y = 0.012;
    });
    void right;
    rope.geometry.dispose();
    rope.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.007, 6, false);
  };
}

function palm(a: NonNullable<FxState["actor"]>, side: "L" | "R"): THREE.Vector3 {
  const p = new THREE.Vector3(0, -0.075, 0.0).applyMatrix4(a.skeleton[`hand.${side}`]);
  const m = new THREE.Matrix4().compose(new THREE.Vector3(a.x, a.rootY, a.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.heading), new THREE.Vector3(1, 1, 1));
  return p.applyMatrix4(m);
}

export const BAG = {
  enter: 1.0,
  loop: 3.4,
  exit: 1.0,
  center: BAG_TOP - BAG_LENGTH / 2 - BAG_R,
  hitY: 1.38,
  guard: { side: 0.12, up: 1.45, ahead: 0.24 },
  punches: [
    [0.35, 0.7, "L"],
    [0.75, 1.1, "R"],
    [1.15, 1.5, "L"],
    [1.55, 1.95, "R"],
  ] as [number, number, "L" | "R"][],
  steady: [2.3, 3.1],
  swing: 0.11,
  swingRate: 5.2,
  damp: 1.6,
  pivot: 2.1,
};

export function bagSwing(t: number): number {
  let a = 0;
  for (const [, end, side] of BAG.punches) {
    if (t < end - 0.12) continue;
    const dt = t - (end - 0.12);
    const decay = t > BAG.steady[0] ? Math.max(0, 1 - (t - BAG.steady[0]) / 0.5) : 1;
    a += (side === "L" ? 1 : 0.85) * BAG.swing * Math.sin(dt * BAG.swingRate) * Math.exp(-dt * BAG.damp) * decay;
  }
  return a;
}

function bagGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const c = s.model(0, BAG.center, BAG_Z);
  return { s, c };
}

function bagSurface(g: ReturnType<typeof bagGeo>, t: number, y: number, lateral: number): Vec3 {
  const a = bagSwing(t);
  const drop = BAG.pivot - y;
  const heading = g.s.poseLook;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const shift = Math.sin(a) * drop;
  const rx = -Math.cos(heading);
  const rz = Math.sin(heading);
  return [g.c[0] + fx * (shift - BAG_R - 0.035) + rx * lateral, y, g.c[2] + fz * (shift - BAG_R - 0.035) + rz * lateral];
}

function boxing(ctx: Ctx, t: number): Frame {
  const g = bagGeo(ctx);
  const s = g.s;
  const bounce = Math.sin(t * 7.5) * 0.012;
  const f = stand(s.pose, s.poseLook, t);
  f.body.hips = [0, -0.04 + bounce, -0.02];
  nudge(f.body, "spine", 0.08);
  nudge(f.body, "chest", 0.06);
  nudge(f.body, "head", -0.08);
  f.feet = { L: { p: [0.13, ANKLE, 0.16], knee: [0.2, 0, 1] }, R: { p: [-0.13, ANKLE, -0.14], knee: [-0.2, 0, 1], yaw: -0.35 } };
  const G = BAG.guard;
  for (const side of ["L", "R"] as const) {
    const sx = side === "L" ? -1 : 1;
    const guard = near(f, sx * G.side, G.ahead + (side === "L" ? 0.05 : 0), G.up);
    let p = guard;
    for (const [a, b, who] of BAG.punches) {
      if (who !== side || t < a || t > b) continue;
      const k = (t - a) / (b - a);
      const hit = bagSurface(g, a + (b - a) * 0.5, BAG.hitY, sx * 0.05);
      const reach = Math.sin(Math.PI * k);
      p = [guard[0] + (hit[0] - guard[0]) * reach, guard[1] + (hit[1] - guard[1]) * reach, guard[2] + (hit[2] - guard[2]) * reach];
      nudge(f.body, "chest", 0, -0.28 * sx * reach);
      nudge(f.body, "spine", 0, -0.12 * sx * reach);
    }
    const st = clamp01(Math.min((t - BAG.steady[0]) / 0.3, (BAG.steady[1] - t) / 0.3));
    if (st > 0) {
      const hold = bagSurface(g, t, BAG.hitY - 0.05, sx * 0.17);
      p = [p[0] + (hold[0] - p[0]) * smooth(st), p[1] + (hold[1] - p[1]) * smooth(st), p[2] + (hold[2] - p[2]) * smooth(st)];
    }
    reachTo(f, side, p, 1, { elbow: [-sx, -1, -0.3], wrist: [0, 0, 0] });
  }
  lookTo(f, [g.c[0], 1.45, g.c[2]], 0.6);
  return f;
}

function bagFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return boxing(ctx, t);
  const rest = stand(s.stand, s.look, t);
  if (phase === "enter") return step(rest, boxing(ctx, 0), t / BAG.enter);
  return step(boxing(ctx, 0), rest, t / BAG.exit);
}

function bagFx(live: Live) {
  const body = live.parts("bag.");
  const swing = body.filter((o) => /^bag\.(body|band|cap|chain)$/.test(o.name));
  const pivot = new THREE.Group();
  pivot.position.set(0, BAG.pivot, BAG_Z);
  live.model.add(pivot);
  for (const o of swing) {
    o.position.sub(pivot.position);
    pivot.add(o);
  }
  return (st: FxState) => {
    pivot.rotation.x = st.move === "exercise.punch_bag" && st.phase === "loop" ? bagSwing(st.t) : 0;
  };
}

export const TREAD = {
  enter: 2.8,
  loop: 2.21,
  exit: 2.8,
  deck: TREAD_DECK + 0.012,
  speed: 1.9,
  enterMarks: [0, 0.28, 0.56, 0.78, 1],
  exitMarks: [0, 0.25, 0.45, 0.8, 1],
  ramp: [0.28, 0.05] as [number, number],
  backOff: 0.3,
  button: { x: -0.24, y: 1.2, z: 0.47 },
  onDeck: 0.12,
};

function treadGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const edge = s.model(0, 0, -s.place.d / 2);
  const back = s.model(0, 0, -s.place.d / 2 - TREAD.backOff);
  return { s, edge: pt(edge[0], edge[2]), back: pt(back[0], back[2]) };
}

function running(ctx: Ctx, t: number, amount: number): Frame {
  const g = treadGeo(ctx);
  const d = t * TREAD.speed;
  const f = stand(g.s.pose, g.s.poseLook, t, TREAD.deck, runBody(d, amount));
  f.feet = {};
  lookTo(f, [g.s.pose.x, 1.55, g.s.pose.y + 3], 0.5);
  return f;
}

function pressButton(ctx: Ctx, t: number, k: number): Frame {
  const g = treadGeo(ctx);
  const f = stand(g.s.pose, g.s.poseLook, t, TREAD.deck);
  const b = g.s.model(TREAD.button.x, TREAD.button.y, TREAD.button.z);
  reachTo(f, "R", [b[0], b[1] + 0.03, b[2] - 0.03], Math.sin(Math.PI * clamp01(k)), { elbow: [-1, -0.8, -0.2] });
  return f;
}

function climb(a: Frame, b: Frame, k: number, from: number, to: number, span: [number, number]): Frame {
  const f = step(a, b, k);
  f.rootY = from + (to - from) * smooth((k - span[0]) / (span[1] - span[0]));
  return f;
}

function treadFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = treadGeo(ctx);
  const s = g.s;
  const heading = s.poseLook;
  if (phase === "loop") return running(ctx, t, 1);
  const floor = stand(s.stand, s.look, t);
  const onDeck = stand(s.pose, heading, t, TREAD.deck);
  const edgeIn = Math.hypot(g.edge.x - s.stand.x, g.edge.y - s.stand.y) / Math.hypot(s.pose.x - s.stand.x, s.pose.y - s.stand.y);
  if (phase === "enter") {
    const q = seg(t / TREAD.enter, TREAD.enterMarks);
    if (q.i <= 1) return climb(floor, onDeck, (q.i + q.k) / 2, 0, TREAD.deck, [edgeIn - TREAD.ramp[0], edgeIn - TREAD.ramp[1]]);
    if (q.i === 2) return pressButton(ctx, t, q.k);
    return blend(onDeck, running(ctx, 0, 1), smooth(q.k));
  }
  const backFloor = stand(g.back, heading, t);
  const backIn = Math.hypot(g.edge.x - s.pose.x, g.edge.y - s.pose.y) / Math.hypot(g.back.x - s.pose.x, g.back.y - s.pose.y);
  if (info.cut) {
    const q = seg(t / TREAD.exit, [0, 0.3, 1]);
    if (q.i === 0) return blend(info.from ?? running(ctx, 0, 1), onDeck, smooth(q.k));
    return climb(onDeck, backFloor, q.k, TREAD.deck, 0, [backIn + TREAD.ramp[1], backIn + TREAD.ramp[0]]);
  }
  const q = seg(t / TREAD.exit, TREAD.exitMarks);
  if (q.i === 0) return blend(running(ctx, 0, 1), onDeck, smooth(q.k));
  if (q.i === 1) return pressButton(ctx, t, q.k);
  if (q.i === 2) return climb(onDeck, backFloor, q.k, TREAD.deck, 0, [backIn + TREAD.ramp[1], backIn + TREAD.ramp[0]]);
  return step(backFloor, floor, q.k);
}

function treadFx(live: Live) {
  const belt = live.part("tread.belt");
  const stripes: THREE.Mesh[] = [];
  const mat = new THREE.MeshStandardMaterial({ color: "#59d6e8", emissive: new THREE.Color("#59d6e8"), emissiveIntensity: 0.8 });
  const deckD = live.place.d - 0.22;
  const z0 = -live.place.d / 2 + 0.04;
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(live.place.w - 0.3, 0.003, 0.02), mat);
    m.name = "fx.tread.stripe";
    live.overlay.add(m);
    stripes.push(m);
  }
  void belt;
  return (st: FxState) => {
    const on = st.move === "exercise.treadmill" && (st.phase === "loop" || (st.phase === "enter" && st.t / TREAD.enter > TREAD.enterMarks[3]) || (st.phase === "exit" && st.t / TREAD.exit < TREAD.exitMarks[1]));
    const speed = st.phase === "exit" ? TREAD.speed * (1 - st.t / (TREAD.exit * TREAD.exitMarks[1])) : TREAD.speed;
    const travel = on ? (st.time * speed) % (deckD / stripes.length) : 0;
    stripes.forEach((m, i) => {
      m.visible = !!on;
      const z = z0 + ((i * (deckD - 0.08)) / stripes.length + travel) % (deckD - 0.08);
      m.position.set(0, TREAD_DECK + 0.014, z);
    });
  };
}

const allowBar = { body: /^hand\./, part: /^pullup\.(bar|grip)$/ };

export const GYM_KITS: Kit[] = [
  {
    kind: "pull_up_bar",
    moves: [{ id: "exercise.pull_up", group: "activity", item: "pull_up_bar", held: null, enter: PULL.enter, loop: PULL.loop, exit: PULL.exit, facing: "pose", exitBlend: 0.02, allow: [allowBar], frame: pullFrame }],
  },
  {
    kind: "weight_bench",
    moves: [
      {
        id: "exercise.weights",
        group: "activity",
        item: "weight_bench",
        held: "barbell",
        enter: WEIGHTS.enter,
        loop: WEIGHTS.loop,
        exit: WEIGHTS.exit,
        facing: "pose",
        exitBlend: 0.35,
        allow: [
          { body: /^(hips|spine|chest|thigh\.[LR]|neck|head|upperArm\.[LR])$/, part: /^bench\.pad$/ },
          { body: /^hand\./, part: /^barbell\.bar$/ },
        ],
        frame: benchFrame,
      },
    ],
    fx: benchFx,
  },
  {
    kind: "jump_rope",
    moves: [{ id: "exercise.jump_rope", group: "activity", item: "jump_rope", held: "rope_handle", enter: ROPE.enter, loop: ROPE.loop, exit: ROPE.exit, facing: "pose", allow: [{ body: /^foot\./, part: /^jump\.marker$/ }], frame: ropeFrame }],
    fx: ropeFx,
  },
  {
    kind: "punch_bag",
    moves: [{ id: "exercise.punch_bag", group: "activity", item: "punch_bag", held: null, enter: BAG.enter, loop: BAG.loop, exit: BAG.exit, facing: "pose", allow: [{ body: /^hand\./, part: /^bag\.(body|band)$/ }], frame: bagFrame }],
    fx: bagFx,
  },
  {
    kind: "treadmill",
    moves: [{ id: "exercise.treadmill", group: "activity", item: "treadmill", held: null, enter: TREAD.enter, loop: TREAD.loop, exit: TREAD.exit, facing: "pose", exitBlend: 0.3, allow: [{ body: /^(foot|shin)\./, part: /^tread\.belt$/ }], frame: treadFrame }],
    fx: treadFx,
  },
];

