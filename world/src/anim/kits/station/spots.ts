import type { Vec3 } from "../../../character/pose";
import { cloneMaterials, fade } from "../../../fx/glow";
import { forwardOf } from "../../../layout";
import { GALERI, KAMP } from "../../../station/rules";
import type { Frame } from "../../frame";
import { hunch, nudge } from "../../stance";
import { body, bump, CAMERA_HEADING, held, lerp3, num, spotOf } from "../kit";
import { exitSeconds } from "../../play";
import { ahead, carryHands, origin, plantStep, posed, reachTo, stand } from "../corridor/common";
import { goHome } from "../corridor/standing";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";
import { viewOf } from "./view";

export const STAND_VIEW = {
  sculpture: { enter: 0.8, loop: 10.0, exit: 1.0, read: 0.3, step: 0.16, tilt: 0.18, glance: [7.0, 9.4] },
  fishing: {
    enter: 2.4,
    loop: 12.0,
    exit: 2.4,
    glance: [7.4, 11.0],
    grab: 1.0,
    step: 0.28,
    side: 0.3,
    back: 0.72,
    settle: 0.3,
    dip: 0.4,
    hold: 0.09,
    fade: 0.6,
    grip: -0.04,
    high: 1.08,
    cast: [0.2, 1.6] as [number, number],
    wait: [1.8, 6.4] as [number, number],
    bob: 0.012,
  },
  turn: (45 * Math.PI) / 180,
  base: (35 * Math.PI) / 180,
  limit: (95 * Math.PI) / 180,
  ramp: 0.6,
  aside: 3.0,
  eye: 1.3,
};

const SCULPTURE_ALLOW = [{ body: /^(hand|forearm)\.R$/, part: /^lectern\.(top|plaque)$/ }];
const FISH_ALLOW = [{ body: /^(hand|forearm)\.R$/, part: /^fish\.(rod|holder|line)$/ }];

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function spotGlance(span: number[], t: number): number {
  return bump(t, span[0], span[1] + STAND_VIEW.ramp, span[1] - span[0]);
}

function awaySign(s: Spot): number {
  const g = wrap(s.look - CAMERA_HEADING);
  return Math.abs(g) <= STAND_VIEW.limit ? 0 : -Math.sign(g);
}

function rest(s: Spot): Origin {
  const h = stand(s);
  return origin(h.x, h.y, h.heading + awaySign(s) * STAND_VIEW.base);
}

function standing(s: Spot, t: number, k: number): Frame {
  const h = rest(s);
  if (k <= 0) return posed(h, t);
  return plantStep(posed(h, t), posed(origin(h.x, h.y, h.heading + awaySign(s) * STAND_VIEW.turn), t), k);
}

function lookRound(s: Spot, f: Frame, k: number): Frame {
  if (k <= 0) return f;
  const c = forwardOf(CAMERA_HEADING);
  const p: Vec3 = [s.stand.x + c.x * STAND_VIEW.aside, STAND_VIEW.eye, s.stand.y + c.y * STAND_VIEW.aside];
  const cur = f.look?.p ?? p;
  f.look = { p: lerp3(cur, p, k), w: 0.9 };
  f.face = 2 * k;
  f.open = k;
  return f;
}

function behindBack(f: Frame, w: number): Frame {
  if (w <= 0) return f;
  for (const [side, x] of [
    ["L", 0.06],
    ["R", -0.06],
  ] as const)
    reachTo(f, side, body(f, [x, 0.98 + f.body.hips[1], -0.17]), w, { elbow: [x > 0 ? 1 : -1, -0.5, -0.9], wrist: [0.3, 0, x > 0 ? -0.4 : 0.4] });
  return f;
}

function sculptureLoop(s: Spot, t: number): Frame {
  const S = STAND_VIEW.sculpture;
  const g = spotGlance(S.glance, t);
  const near = bump(t, 0.3, 3.7, 2.4);
  const step = ahead(stand(s), S.step);
  const f = near > 0 ? plantStep(posed(rest(s), t), posed(origin(step.x, step.y, rest(s).heading), t), near) : standing(s, t, g);
  const read = bump(t, 0.4, 3.6, 2.0);
  f.body = hunch(f.body, S.read * read);
  const top = GALERI.lectern.h + 0.08;
  const plaque = s.model(0, top, 0.02);
  const touch = bump(t, 0.9, 3.1, 1.2);
  reachTo(f, "R", s.model(0.08, top + 0.02, 0.2), touch, { elbow: [-0.7, -1, -0.2], wrist: [0.6, 0, 0.2] });
  const v = viewOf(s);
  const view = bump(t, 3.4, 7.2, 2.8);
  behindBack(f, view);
  const tilt = num(t, [
    [0, 0],
    [4.0, 0],
    [4.8, S.tilt],
    [5.6, S.tilt],
    [6.4, -S.tilt * 0.6],
    [7.0, 0],
    [S.loop, 0],
  ]);
  nudge(f.body, "head", 0, 0, tilt);
  const lookAt = read > view ? plaque : v;
  f.look = { p: lookAt, w: 0.85 * Math.max(read, view) };
  return lookRound(s, f, g);
}

function rodDir(heading: number, pitch: number): Vec3 {
  const fw = forwardOf(heading);
  return [fw.x * Math.cos(pitch), Math.sin(pitch), fw.y * Math.cos(pitch)];
}

type Rod = { pitch: number; out: number };

function rodAt(t: number): Rod {
  const F = STAND_VIEW.fishing;
  return {
    pitch: num(t, [
      [0, 0.9],
      [F.cast[0], 0.9],
      [0.8, 1.55],
      [1.15, 0.36],
      [F.cast[1], 0.42],
      [F.wait[0], 0.42],
      [4.2, 0.46],
      [4.4, 0.4],
      [F.wait[1], 0.42],
      [6.9, 0.9],
      [F.loop, 0.9],
    ]),
    out: num(t, [
      [0, 0.24],
      [0.8, 0.18],
      [1.15, 0.28],
      [F.wait[1], 0.26],
      [6.9, 0.24],
      [F.loop, 0.24],
    ]),
  };
}

function holdRod(f: Frame, rod: Rod, opacity: number, reel: number, aim: number): Frame {
  const F = STAND_VIEW.fishing;
  const y = F.high + f.body.hips[1];
  const r = body(f, [F.grip, y, rod.out]);
  const d = rodDir(aim, rod.pitch);
  const l: Vec3 = [r[0] + d[0] * F.hold, r[1] + d[1] * F.hold - 0.03, r[2] + d[2] * F.hold];
  const crank = reel > 0 ? [Math.cos(reel * 12) * 0.03, Math.sin(reel * 12) * 0.03] : [0, 0];
  f.hands.R = { p: r, w: 1, elbow: [-0.8, -1, -0.2], wrist: [-0.2, 0, 0.3] };
  f.hands.L = { p: [l[0] + crank[0], l[1] + crank[1], l[2]], w: 1, elbow: [0.8, -1, -0.3], wrist: [-0.3, 0, -0.3] };
  f.held = [held("fishing_rod", "R", opacity, { rot: [-rod.pitch, aim - f.heading, 0] })];
  return f;
}

function tipOf(f: Frame, rod: Rod, aim: number): Vec3 {
  const r = f.hands.R!.p;
  const d = rodDir(aim, rod.pitch);
  const len = KAMP.rod.len - KAMP.rod.butt;
  return [r[0] + d[0] * len, r[1] + d[1] * len, r[2] + d[2] * len];
}

function fishLoop(s: Spot, t: number): Frame {
  const F = STAND_VIEW.fishing;
  const g = spotGlance(F.glance, t);
  const f = standing(s, t, g);
  const rod = rodAt(t);
  const reel = bump(t, 6.2, 7.0, 0.4);
  holdRod(f, rod, 1, reel > 0 ? t : 0, s.look);
  const line = bump(t, F.cast[1], F.wait[1], F.wait[1] - F.cast[1] - 0.4);
  if (line > 0.001) {
    const tip = tipOf(f, rod, s.look);
    const bob = Math.sin(t * 3.1) * F.bob;
    f.held.push(held("fishing_line", null, line, { at: [tip[0], tip[1] + bob, tip[2]], scale: Math.max(0.05, tip[1] - KAMP.lake.level) }));
    f.look = { p: [tip[0], KAMP.lake.level, tip[2]], w: 0.8 };
  } else f.look = { p: tipOf(f, rod, s.look), w: 0.6 };
  return lookRound(s, f, g);
}

function fishTake(s: Spot, t: number, k: number): Frame {
  const F = STAND_VIEW.fishing;
  const home = stand(s);
  const grab = F.grab / F.enter;
  const near = ahead(home, F.step, F.side);
  const f = k < F.back ? plantStep(posed(home, t), posed(near, t), Math.min(1, k / 0.3)) : plantStep(posed(near, t), posed(rest(s), t), (k - F.back) / (1 - F.back));
  const reach = bump(k, 0.28, F.back, 0.2);
  f.body = hunch(f.body, 0.6 * reach);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - F.dip * reach, f.body.hips[2] - 0.06 * reach];
  const holder = s.model(0.25, 0.86, 0.04);
  const rod = rodAt(0);
  const hold = holdRod({ ...f, hands: { ...f.hands }, held: [] }, rod, 1, 0, s.look);
  const lift = Math.min(1, Math.max(0, (k - grab) / (F.back - grab)));
  if (k < grab) reachTo(f, "R", holder, Math.min(1, k / grab), { elbow: [-0.8, -1, -0.2], wrist: [0, 0, 0.2] });
  else f.hands.R = { ...hold.hands.R!, p: lerp3(holder, hold.hands.R!.p, lift) };
  if (lift > 0) reachTo(f, "L", hold.hands.L!.p, lift, { elbow: hold.hands.L!.elbow, wrist: hold.hands.L!.wrist });
  const shown = k < grab ? 0 : Math.min(1, (k - grab) / 0.12);
  const pitch = 0.9 + (1 - lift) * 0.4;
  f.held = shown > 0 ? [held("fishing_rod", "R", shown, { rot: [-pitch, s.look - f.heading, 0] })] : [];
  const tip = tipOf(hold, rod, s.look);
  f.look = k < grab ? { p: holder, w: 0.7 * Math.min(1, k / grab) } : { p: lerp3(holder, tip, lift), w: 0.7 - 0.1 * lift };
  return f;
}

function fishFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const F = STAND_VIEW.fishing;
  const s = spotOf(ctx);
  if (phase === "loop") return fishLoop(s, t);
  if (phase === "enter") return fishTake(s, t, t / F.enter);
  const k = t / F.exit;
  const from = info.from ?? fishTake(s, 0, 1);
  if (info.stopped?.phase === "enter" && info.stopped.t < F.grab) {
    const f = goHome(stand(s), from, k, t, exitSeconds(F, info.cut));
    f.held = [];
    return f;
  }
  const was = from.held.find((h) => h.kind === "fishing_rod");
  const line = from.held.find((h) => h.kind === "fishing_line");
  if (info.cut) {
    const f = goHome(stand(s), from, k, t, exitSeconds(F, info.cut));
    const o = 1 - Math.min(1, k / F.fade);
    f.held = [];
    if (was && o > 0) f.held.push(held("fishing_rod", "R", was.opacity * o, { rot: was.rot }));
    if (line && o > 0) f.held.push({ ...line, opacity: line.opacity * o });
    return f;
  }
  const settle = F.settle;
  if (k >= settle) return fishTake(s, t, 1 - (k - settle) / (1 - settle));
  const e = k / settle;
  const p0 = was?.rot ? -was.rot[0] : 0.9;
  const f = goHome(rest(s), from, e, t, exitSeconds(F, info.cut) * settle);
  holdRod(f, { pitch: p0 + (0.9 - p0) * e, out: rodAt(0).out }, was?.opacity ?? 1, 0, s.look);
  carryHands(f, from, e);
  for (const side of ["L", "R"] as const) {
    const a = from.hands[side];
    const b = f.hands[side];
    if (!b || (a && a.w >= 0.999)) continue;
    f.hands[side] = { ...b, p: a ? lerp3(a.p, b.p, e) : b.p, w: (a?.w ?? 0) + (1 - (a?.w ?? 0)) * e };
  }
  if (line) f.held.push({ ...line, opacity: line.opacity * (1 - e) });
  return f;
}

export function rodShown(st: Pick<FxState, "move" | "phase" | "t" | "stopped" | "cut">): number {
  const F = STAND_VIEW.fishing;
  if (st.move !== "fishing") return 1;
  if (st.phase === "loop") return 0;
  if (st.phase === "enter") return st.t < F.grab ? 1 : 0;
  if (st.phase === "exit") {
    if (st.stopped?.phase === "enter" && st.stopped.t < F.grab) return 1;
    if (st.cut) return Math.min(1, st.t / F.exit / F.fade);
    return st.t > F.exit * F.settle + (F.exit - F.exit * F.settle) * (1 - F.grab / F.enter) ? 1 : 0;
  }
  return 1;
}

export function fishFx(live: Live) {
  const parts = [live.part("fish.rod"), live.part("fish.line")].filter((p): p is NonNullable<typeof p> => !!p);
  for (const p of parts) cloneMaterials(p);
  return (st: FxState) => {
    const o = rodShown(st);
    for (const p of parts) fade(p, o);
  };
}

function framed(ctx: Ctx, phase: Phase, t: number, spans: { enter: number; exit: number }, loop: (s: Spot, t: number) => Frame, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return loop(s, t);
  const work = loop(s, 0);
  if (phase === "enter") return plantStep(posed(stand(s), t), work, spans.enter > 0 ? t / spans.enter : 1);
  return goHome(stand(s), info.from ?? work, spans.exit > 0 ? t / spans.exit : 1, t, exitSeconds(spans, info.cut));
}

export const sculptureView: MoveDef = {
  id: "sculpture_view",
  group: "idle_time",
  item: "sergi noktasi",
  held: null,
  enter: STAND_VIEW.sculpture.enter,
  loop: STAND_VIEW.sculpture.loop,
  exit: STAND_VIEW.sculpture.exit,
  facing: "item",
  allow: SCULPTURE_ALLOW,
  frame: (ctx, phase, t, info) => framed(ctx, phase, t, STAND_VIEW.sculpture, sculptureLoop, info),
};

export const fishing: MoveDef = {
  id: "fishing",
  group: "idle_time",
  item: "balik tutma yeri",
  held: "fishing_rod",
  enter: STAND_VIEW.fishing.enter,
  loop: STAND_VIEW.fishing.loop,
  exit: STAND_VIEW.fishing.exit,
  facing: "item",
  allow: FISH_ALLOW,
  frame: fishFrame,
};
