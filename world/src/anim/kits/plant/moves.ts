import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { house } from "../../../house";
import { CONSOLE, PANEL, PLANT_ROOM, RECYCLER, SCRUBBER } from "../../../items/makine/dims";
import type { Point } from "../../../layout";
import { blend, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { bump, clamp01, lerp3, pathOf, spotOf } from "../kit";
import { origin, plantStep, posed, sidestep, towards, travel } from "../corridor/common";
import { goHome } from "../corridor/standing";
import { toLocal } from "../../../items/place";
import { bow } from "../salon/common";
import { fadeHeld } from "../private/util";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";
import { GAUGES, PANEL_MOVE, SCRUB, TANK, deckPoint, ease, exitSeconds, filterGrip, filterOrigin, hold, leafHalf, leverPoint, lookAt, panelDoor, panelLeaf, panelLever, point, scrubFilter, scrubHatch, scrubLeaf, scrubOrigins, tankFront, tankValve, work, type Fx } from "./common";

function standOf(s: Spot): Origin {
  return origin(s.stand.x, s.stand.y, s.look);
}

function shuffle(a: Origin, b: Origin, k: number, t: number): Frame {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(d / 0.3));
  const q = clamp01(k) * n;
  const i = Math.min(n - 1, Math.floor(q));
  const at = (j: number) => origin(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n, a.heading);
  return plantStep(posed(at(i), t), posed(at(i + 1), t), q - i);
}

function between(f: Frame, side: "L" | "R", target: Vec3, w: number): Frame {
  return hold(f, side, target, smooth(clamp01(w)));
}

function cutStill(info: Info, home: Origin, frac: number, t: number): Frame {
  const from = info.from;
  if (!from) return posed(home, t);
  const k = smooth(clamp01(frac));
  const f = blend(from, posed(origin(from.x, from.y, from.heading), t), k);
  f.held = from.held.map((h) => ({ ...h, opacity: h.opacity * (1 - k) })).filter((h) => h.opacity > 0.001);
  return f;
}

function used(at: Vec3, rotY: number, opacity = 1): Held {
  return { kind: "filter.used", hand: null, at, rot: [0, rotY, 0], opacity };
}

function fresh(at: Vec3, rotY: number, opacity = 1): Held {
  return { kind: "filter.fresh", hand: null, at, rot: [0, rotY, 0], opacity };
}

const GAUGE_KEYS = 0.19;

const GRIP_AHEAD = 0.33;

const HOLD_NEAR = 0.1;

const SCRUB_CLEAR = 1.4;



function gaugeWork(s: Spot): Origin {
  return work(s, 0, CONSOLE.deck.front + GAUGES.at);
}

function boardPoint(s: Spot, x: number, y: number): Vec3 {
  return point(s, x, y, CONSOLE.board.z + CONSOLE.board.t / 2 + 0.04);
}

function gaugeLoop(s: Spot, t: number): Frame {
  const f = posed(gaugeWork(s), t);
  bow(f, 0.3 + 0.18 * bump(t, GAUGES.keys[0], GAUGES.keys[1], 0.8) + 0.18 * bump(t, GAUGES.knob[0], GAUGES.knob[1], 0.6));
  const keyA = deckPoint(s, CONSOLE.knob.x - 0.18, GAUGE_KEYS, 0.03);
  const keyB = deckPoint(s, CONSOLE.knob.x - 0.1, GAUGE_KEYS, 0.03);
  const press = (a: number) => 0.016 * bump(t, a, a + 0.25);
  const [k0, k1] = GAUGES.keys;
  const wk = bump(t, k0, k1, k1 - k0 - 1.0);
  const onB = ease(t, k0 + 0.8, k0 + 1.05);
  const key = lerp3(keyA, keyB, onB);
  const down = press(k0 + 0.55) + press(k0 + 1.25);
  const wp = bump(t, GAUGES.point[0], GAUGES.point[1], GAUGES.point[1] - GAUGES.point[0] - 1.0);
  const wn = bump(t, GAUGES.knob[0], GAUGES.knob[1], GAUGES.knob[1] - GAUGES.knob[0] - 1.0);
  const knob = deckPoint(s, CONSOLE.knob.x, CONSOLE.knob.z, CONSOLE.knob.h + 0.025);
  const pointAt = point(s, 0.24, 1.3, CONSOLE.deck.front - 0.18);
  const elbow: Vec3 = [-1, -0.45, 0];
  if (wk > 0) hold(f, "R", [key[0], key[1] - down, key[2]], wk, elbow);
  else if (wp > 0) hold(f, "R", pointAt, wp, elbow);
  else if (wn > 0) hold(f, "R", knob, wn, elbow);
  if (wn > 0 && f.hands.R) f.hands.R.wrist = [0, 0, 0.2 + 0.5 * wn * Math.sin(Math.PI * 2 * clamp01((t - GAUGES.knob[0] - 0.5) / 0.8))];
  const sx = -1 + 2 * ease(t, GAUGES.scan[0], GAUGES.scan[1]);
  let look = boardPoint(s, sx, CONSOLE.row);
  look = lerp3(look, keyA, bump(t, k0, k1, 1.0));
  look = lerp3(look, boardPoint(s, 0, CONSOLE.row), wp);
  look = lerp3(look, boardPoint(s, 0, CONSOLE.flow.y), wn);
  look = lerp3(look, boardPoint(s, -1, CONSOLE.row), ease(t, GAUGES.knob[1], GAUGES.loop));
  lookAt(f, look, 0.9);
  return f;
}

function gaugeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return gaugeLoop(s, t);
  const home = standOf(s);
  if (phase === "enter") return plantStep(posed(home, t), gaugeLoop(s, 0), t / GAUGES.enter);
  const sec = exitSeconds(GAUGES.exit, info);
  return goHome(home, info.from ?? gaugeLoop(s, 0), t / GAUGES.exit, t, sec);
}

export const gauges: MoveDef = {
  id: "gauges",
  group: "idle_time",
  item: "control_console",
  held: null,
  enter: GAUGES.enter,
  loop: GAUGES.loop,
  exit: GAUGES.exit,
  facing: "free",
  allow: [{ body: /^hand\.[LR]$/, part: /^console\.(deck|key|knob|screen|desk)/ }],
  frame: gaugeFrame,
};

const WALK_SPEED = 1.1;
const DWELL = 2.4;

type Leg = { kind: "dwell"; at: Origin; dur: number; look: Vec3; lean: number } | { kind: "walk"; a: Origin; b: Origin; via: Point[]; dur: number };

function roomPoint(x: number, y: number): Point {
  const r = house.rooms[PLANT_ROOM];
  return { x: r.x + x, y: r.y + y };
}

export const PLANT_WALK = {
  toBattery: [roomPoint(8.34, 5.14), roomPoint(8.59, 6.24), roomPoint(8.64, 7.79)],
  toPanel: [roomPoint(2.9, 7.95), roomPoint(3.2, 5.45), roomPoint(3.34, 3.04)],
  toTanks: [roomPoint(4.35, 2.1)],
  loop: 6.0,
  exit: 0.9,
};

let legsCache: { legs: Leg[]; total: number } | null = null;

function itemOf(kind: string) {
  const i = house.items.find((x) => x.item === kind);
  if (!i) throw new Error(`no ${kind} in the house`);
  return i;
}

function standAt(kind: string): Origin {
  const i = itemOf(kind);
  return origin(i.stand[0], i.stand[1], towards({ x: i.stand[0], y: i.stand[1] }, { x: i.look[0], y: i.look[1] }));
}

function legs(): { legs: Leg[]; total: number } {
  if (legsCache) return legsCache;
  const tank = itemOf("water_recycler");
  const scrub = itemOf("oxygen_scrubber");
  const bat = itemOf("battery_bank");
  const pan = itemOf("power_panel");
  const a = standAt("water_recycler");
  const cz = (scrub.box[1] + scrub.box[3]) / 2;
  const cx = (scrub.box[0] + scrub.box[2]) / 2;
  const b = standAt("oxygen_scrubber");
  const c = standAt("battery_bank");
  const d = standAt("power_panel");
  const mid = (box: number[]) => (box[0] + box[2]) / 2;
  const walk = (p: Origin, q: Origin, via: Point[]): Leg => ({ kind: "walk", a: p, b: q, via, dur: Math.round((pathOf([p, ...via, q]).length / WALK_SPEED + 0.9) * 10) / 10 });
  const out: Leg[] = [
    { kind: "dwell", at: a, dur: 1.2, look: [mid(tank.box) + RECYCLER.glass.x, 1.3, tank.box[3]], lean: 0 },
    walk(a, b, []),
    { kind: "dwell", at: b, dur: DWELL, look: [cx, SCRUBBER.plinth + SCRUBBER.body.h * 0.8, cz], lean: 0.1 },
    walk(b, c, PLANT_WALK.toBattery),
    { kind: "dwell", at: c, dur: DWELL, look: [mid(bat.box), 1.0, bat.box[3]], lean: 0.3 },
    walk(c, d, PLANT_WALK.toPanel),
    { kind: "dwell", at: d, dur: DWELL, look: [mid(pan.box), PANEL.header.y, pan.box[3]], lean: 0 },
    walk(d, a, PLANT_WALK.toTanks),
  ];
  legsCache = { legs: out, total: Math.round(out.reduce((x, l) => x + l.dur, 0) * 10) / 10 };
  return legsCache;
}

export function plantWalkEnter(): number {
  return legs().total;
}

function walkEnter(t: number): Frame {
  const { legs: list } = legs();
  let at = 0;
  for (const l of list) {
    if (t <= at + l.dur || l === list[list.length - 1]) {
      const u = clamp01((t - at) / l.dur);
      if (l.kind === "walk") return travel(l.a, l.b, u, t, l.via, l.dur);
      const f = posed(l.at, t);
      const w = bump(t - at, 0, l.dur, l.dur * 0.5);
      if (l.lean > 0) bow(f, l.lean * w);
      return lookAt(f, l.look, 0.85 * w);
    }
    at += l.dur;
  }
  return posed(list[0].kind === "dwell" ? list[0].at : origin(0, 0, 0), t);
}

function walkLoop(s: Spot, t: number): Frame {
  const f = posed(standOf(s), t);
  const up = 0.75 + 0.8 * (0.5 - 0.5 * Math.cos((Math.PI * 2 * t) / PLANT_WALK.loop));
  const glass = s.model(RECYCLER.glass.x, RECYCLER.skid.h + up, tankFront());
  const across = s.model(RECYCLER.tanks[2] + RECYCLER.glass.x, RECYCLER.skid.h + up, tankFront());
  lookAt(f, lerp3(glass, across, bump(t, 2.0, 4.4, 1.0)), 0.8);
  return f;
}

function walkFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return walkEnter(t);
  if (phase === "loop") return walkLoop(s, t);
  const sec = exitSeconds(PLANT_WALK.exit, info);
  if (info.cut && info.from && Math.hypot(info.from.x - s.stand.x, info.from.y - s.stand.y) > 0.5) return cutStill(info, standOf(s), t / PLANT_WALK.exit, t);
  return goHome(standOf(s), info.from ?? walkLoop(s, 0), t / PLANT_WALK.exit, t, sec);
}

export const plantWalk: MoveDef = {
  id: "plant_walk",
  group: "idle_time",
  item: "water_recycler",
  held: null,
  enter: plantWalkEnter(),
  loop: PLANT_WALK.loop,
  exit: PLANT_WALK.exit,
  facing: "free",
  stops: ["water_recycler", "oxygen_scrubber", "battery_bank", "power_panel", "water_recycler"],
  frame: walkFrame,
};

function tankWork(s: Spot): Origin {
  return work(s, 0, tankFront() + TANK.at);
}

function valveGrip(s: Spot, turn: number): Vec3 {
  const V = RECYCLER.valve;
  const r = V.bar[0] / 2 - 0.02;
  return s.model(V.x + r * Math.cos(turn), V.y + r * Math.sin(turn), tankFront() + V.stem + V.bar[2] + 0.025);
}

function tankLoop(s: Spot, t: number): Frame {
  const f = posed(tankWork(s), t);
  const [t0, t1] = TANK.trace;
  const [v0, v1] = TANK.valve;
  const [p0, p1] = TANK.tap;
  bow(f, 0.12 + 0.35 * bump(t, v0 - 0.3, v1 + 0.2, 0.9));
  const wl = bump(t, t0, t1, t1 - t0 - 1.2);
  const gy = 1.0 + 0.55 * ease(t, t0 + 0.4, t0 + 1.2) - 0.4 * ease(t, t0 + 1.3, t1 - 0.5);
  const glass = s.model(RECYCLER.glass.x, gy, tankFront() + 0.045);
  between(f, "L", glass, wl);
  const wv = bump(t, v0, v1, v1 - v0 - 1.0);
  const tap = bump(t, p0, p1, p1 - p0 - 1.0);
  const C = RECYCLER.control;
  const screen = s.model(C.x - 0.06, C.y + 0.04, tankFront() + C.d + 0.04);
  const knock = 0.02 * (bump(t, p0 + 0.4, p0 + 0.6) + bump(t, p0 + 0.8, p0 + 1.0));
  const grip = valveGrip(s, tankValve({ move: "tank_check", phase: "loop", t }));
  const tapAt = s.model(C.x - 0.06, C.y + 0.04, tankFront() + C.d + 0.04 - knock);
  if (wv > 0) hold(f, "R", grip, smooth(wv), [-1, -0.7, -0.2]);
  else if (tap > 0) hold(f, "R", tapAt, smooth(tap), [-1, -0.7, -0.2]);
  let look = s.model(RECYCLER.glass.x, gy, tankFront());
  look = lerp3(look, valveGrip(s, 0), wv);
  look = lerp3(look, screen, tap);
  lookAt(f, look, 0.9);
  return f;
}

function tankFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return tankLoop(s, t);
  const home = standOf(s);
  if (phase === "enter") return plantStep(posed(home, t), tankLoop(s, 0), t / TANK.enter);
  const sec = exitSeconds(TANK.exit, info);
  return goHome(home, info.from ?? tankLoop(s, 0), t / TANK.exit, t, sec);
}

export const tankCheck: MoveDef = {
  id: "tank_check",
  group: "chore",
  item: "water_recycler",
  held: null,
  enter: TANK.enter,
  loop: TANK.loop,
  exit: TANK.exit,
  facing: "free",
  allow: [{ body: /^hand\.[LR]$/, part: /^(tank\.(glass|control|valve)|recycler\.valve)/ }],
  frame: tankFrame,
};

const HX = SCRUBBER.hatch.x0 + SCRUBBER.hatch.w / 2;
const PORT_Y = SCRUBBER.port.y0 + 0.04 + SCRUBBER.filter.h / 2;

function lin(t: number, w: number[]): number {
  return clamp01((t - w[0]) / (w[1] - w[0]));
}

function scrubRoot(s: Spot, t: number): Frame {
  const O = scrubOrigins(s);
  const M = SCRUB.marks;
  const S = standOf(s);
  if (t < M.step[1]) return travel(S, O.q, t / M.step[1], t, [], M.step[1]);
  if (t < M.stepIn[0]) return posed(O.q, t);
  if (t < M.stepIn[1]) return shuffle(O.q, O.a, (t - M.stepIn[0]) / (M.stepIn[1] - M.stepIn[0]), t);
  if (t < M.pull[0]) return posed(O.a, t);
  if (t < M.pull[1]) return shuffle(O.a, O.b, lin(t, M.pull), t);
  if (t < M.carry[1]) return sidestep(O.b, O.c, ease(t, M.carry[0], M.carry[1]), t);
  if (t < M.push[1]) return shuffle(O.c, O.cIn, lin(t, M.push), t);
  if (t < M.out[0]) return posed(O.cIn, t);
  if (t < M.out[1]) return shuffle(O.cIn, O.c, lin(t, M.out), t);
  if (t < M.back[1]) return sidestep(O.c, O.b, ease(t, M.back[0], M.back[1]), t);
  return shuffle(O.b, O.a, lin(t, M.insert), t);
}

type Cart = { x: number; y: number; out: number; kind: "used" | "fresh"; opacity: number } | null;

function cartAt(t: number): Cart {
  const M = SCRUB.marks;
  const F = SCRUBBER.filter;
  const P = SCRUBBER.port;
  if (t < M.grip[1]) return null;
  if (t < M.pull[1]) return { x: HX, y: F.y, out: SCRUB.pull * ease(t, M.pull[0], M.pull[1]), kind: "used", opacity: 1 };
  if (t < M.carry[1]) {
    const k = ease(t, M.carry[0], M.carry[1]);
    return { x: HX + (P.x - HX) * k, y: F.y + (PORT_Y - F.y) * k, out: SCRUB.pull, kind: "used", opacity: 1 };
  }
  if (t < M.push[1]) {
    const k = ease(t, M.push[0], M.push[1]);
    return { x: P.x, y: PORT_Y, out: SCRUB.pull - SCRUB.sink * k, kind: "used", opacity: 1 - ease(t, M.fade[0], M.fade[1]) };
  }
  if (t < M.take[1]) return null;
  if (t < M.out[1]) return { x: P.x, y: PORT_Y, out: SCRUB.sink * ease(t, M.out[0], M.out[1]), kind: "fresh", opacity: 1 };
  if (t < M.back[1]) {
    const k = ease(t, M.back[0], M.back[1]);
    return { x: P.x + (HX - P.x) * k, y: PORT_Y + (F.y - PORT_Y) * k, out: SCRUB.sink + (SCRUB.pull - SCRUB.sink) * k, kind: "fresh", opacity: 1 };
  }
  if (t < M.insert[1]) return { x: HX, y: F.y, out: SCRUB.pull * (1 - ease(t, M.insert[0], M.insert[1])), kind: "fresh", opacity: 1 };
  return null;
}

function scrubEnter(s: Spot, t: number): Frame {
  const M = SCRUB.marks;
  const H = SCRUBBER.hatch;
  const F = SCRUBBER.filter;
  const P = SCRUBBER.port;
  const f = scrubRoot(s, t);
  const angle = scrubHatch({ move: "scrubber_filter", phase: "enter", t, cut: false, stopped: null, k: 0 });
  const r = leafHalf(H.w) - 0.03;
  const handOn = ease(t, M.grab[0], M.grab[1]) * (1 - ease(t, M.free[0], M.free[1]));
  if (handOn > 0.001) {
    bow(f, 0.35 * handOn);
    const hand = angle;
    between(f, "L", scrubLeaf(s, "L", hand, r, H.t + 0.03), handOn);
    between(f, "R", scrubLeaf(s, "R", hand, r, H.t + 0.03), handOn);
    lookAt(f, point(s, HX, H.y0 + H.h / 2, SCRUBBER.body.d / 2), 0.8);
    return f;
  }
  const c = cartAt(t);
  bow(f, c && t >= M.carry[0] && t < M.back[1] ? 0.32 : 0.25);
  if (c) {
    if (t >= M.pull[0]) {
      const [lx, z] = toLocal(s.place, f.x, f.y);
      const sideways = (t >= M.carry[0] && t < M.carry[1]) || (t >= M.back[0] && t < M.back[1]);
      if (sideways) c.x = lx;
      const near = HOLD_NEAR * (t < M.insert[0] ? ease(t, M.carry[0], M.carry[0] + 0.4) : 1 - ease(t, M.insert[0], M.insert[0] + 0.5));
      c.out = Math.min(SCRUB.pull, Math.max(0, z - GRIP_AHEAD + near - (SCRUBBER.body.d / 2 + 0.0065 + 0.05)));
    }
    for (const side of ["L", "R"] as const) {
      const g = filterGrip(s, c.x, c.y, c.out, side);
      const w = t < M.grip[1] ? ease(t, M.grip[0], M.grip[1]) : 1;
      between(f, side, g, w);
    }
    const at = filterOrigin(s, c.x, c.y, c.out);
    f.held = [c.kind === "used" ? used(at, Math.PI, c.opacity) : fresh(at, Math.PI, c.opacity)].filter((h) => h.opacity > 0.001);
    lookAt(f, at, 0.8);
    return f;
  }
  if (t >= M.release[0]) {
    for (const side of ["L", "R"] as const) between(f, side, filterGrip(s, HX, F.y, 0, side), 1 - ease(t, M.release[0], M.release[1]));
  } else if (t >= M.grip[0] - 0.3 && t < M.grip[1]) {
    for (const side of ["L", "R"] as const) between(f, side, filterGrip(s, HX, F.y, 0, side), ease(t, M.grip[0] - 0.3, M.grip[1]));
  } else if (t >= M.push[1] && t < M.take[1]) {
    const w = Math.max(1 - ease(t, M.push[1], M.push[1] + 0.5), ease(t, M.feed[1] - 0.3, M.take[1]));
    const z = toLocal(s.place, f.x, f.y)[1];
    for (const side of ["L", "R"] as const) between(f, side, filterGrip(s, P.x, PORT_Y, Math.max(0, z - GRIP_AHEAD + HOLD_NEAR - (SCRUBBER.body.d / 2 + 0.0065 + 0.05)), side), w);
  }
  lookAt(f, t < M.push[0] ? point(s, HX, F.y, SCRUBBER.body.d / 2) : point(s, P.x, PORT_Y, SCRUBBER.body.d / 2), 0.8);
  return f;
}

function scrubLoop(s: Spot, t: number): Frame {
  const O = scrubOrigins(s);
  const F = SCRUBBER.filter;
  const f = posed(O.a, t);
  const upper = bump(t, SCRUB.presses[0][0] - 0.3, SCRUB.presses[1][1] + 0.2, 1.4);
  const lower = bump(t, SCRUB.presses[2][0] - 0.3, SCRUB.presses[3][1] + 0.2, 1.2);
  bow(f, 0.24 + 0.06 * lower);
  const press = SCRUB.presses.reduce((a, [p, q]) => a + bump(t, p + 0.25, q - 0.25), 0);
  for (const side of ["L", "R"] as const) {
    const dx = side === "L" ? -0.27 : 0.27;
    const up = point(s, HX + dx, F.y + 0.2, SCRUBBER.body.d / 2 + 0.06 - 0.012 * press);
    const down = point(s, HX + dx * 0.85, F.y + 0.15, SCRUBBER.body.d / 2 + 0.06 - 0.01 * press);
    const w = Math.max(upper, lower);
    if (w > 1e-3) hold(f, side, lerp3(up, down, lower / Math.max(1e-6, w)), smooth(w), side === "L" ? [1, -0.4, 0] : [-1, -0.4, 0]);
  }
  lookAt(f, point(s, HX, F.y, SCRUBBER.body.d / 2), 0.8);
  return f;
}

function scrubCutHome(s: Spot, from: Frame, t: number, sec: number): Frame {
  const z = toLocal(s.place, from.x, from.y);
  const k = clamp01(t / SCRUB.exit);
  if (z[1] >= SCRUB_CLEAR) return goHome(standOf(s), from, k, t, sec);
  const at = origin(from.x, from.y, from.heading);
  const mid = work(s, z[0], SCRUB_CLEAR + 0.05, from.heading);
  const f = k < 0.5 ? shuffle(at, mid, ease(k, 0, 0.5), t) : travel(mid, standOf(s), (k - 0.5) / 0.5, t, [], sec * 0.5);
  const let_go = 1 - smooth(clamp01(k / 0.3));
  for (const side of ["L", "R"] as const) {
    const h = from.hands[side];
    if (h && let_go > 0.001) f.hands[side] = { ...h, w: h.w * let_go };
  }
  if (from.look && let_go > 0.001) f.look = { ...from.look, w: from.look.w * let_go };
  f.held = from.held.map((h) => ({ ...h, opacity: h.opacity * let_go })).filter((h) => h.opacity > 0.001);
  return f;
}

function scrubExit(s: Spot, t: number, info: Info): Frame {
  const sec = exitSeconds(SCRUB.exit, info);
  if (info.cut) return scrubCutHome(s, info.from ?? scrubLoop(s, 0), t, sec);
  const O = scrubOrigins(s);
  const C = SCRUB.close;
  const H = SCRUBBER.hatch;
  let f: Frame;
  if (t < C.back[1]) f = shuffle(O.a, O.q, ease(t, C.back[0], C.back[1]), t);
  else if (t < C.home[0]) f = posed(O.q, t);
  else f = travel(O.q, standOf(s), (t - C.home[0]) / (C.home[1] - C.home[0]), t, [], C.home[1] - C.home[0]);
  const angle = scrubHatch({ move: "scrubber_filter", phase: "exit", t, cut: false, stopped: null, k: 0 });
  const w = ease(t, C.reach[0], C.reach[1]) * (1 - ease(t, C.shut[0], C.shut[1]));
  if (w > 1e-3) {
    const hand = Math.max(angle, SCRUB.release);
    const r = leafHalf(H.w) + 0.01;
    hold(f, "L", scrubLeaf(s, "L", hand, r, H.t / 2), smooth(w), [0.3, -1, -0.2]);
    hold(f, "R", scrubLeaf(s, "R", hand, r, H.t / 2), smooth(w), [-0.3, -1, -0.2]);
    lookAt(f, point(s, HX, H.y0 + H.h / 2, SCRUBBER.body.d / 2), 0.7 * w);
  }
  return f;
}

function scrubFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return scrubEnter(s, t);
  if (phase === "loop") return scrubLoop(s, t);
  return scrubExit(s, t, info);
}

export const scrubberFilter: MoveDef = {
  id: "scrubber_filter",
  group: "chore",
  item: "oxygen_scrubber",
  held: "filter.used",
  enter: SCRUB.enter,
  loop: SCRUB.loop,
  exit: SCRUB.exit,
  facing: "free",
  allow: [
    { body: /^hand\.[LR]$/, part: /^scrubber\.(hatch|filter|port|frame|cavity)/ },
    { body: /^forearm\.[LR]$/, part: /^scrubber\.hatch\.(leaf|handle)$/ },
  ],
  frame: fadeHeld(scrubFrame),
};

function panelOrigins(s: Spot): { q: Origin; a: Origin } {
  return { q: work(s, 0, PANEL_MOVE.q), a: work(s, 0, PANEL_MOVE.a) };
}

function panelEnter(s: Spot, t: number): Frame {
  const M = PANEL_MOVE.marks;
  const D = PANEL.door;
  const O = panelOrigins(s);
  const S = standOf(s);
  let f: Frame;
  if (t < M.step[1]) f = travel(S, O.q, t / M.step[1], t, [], M.step[1]);
  else if (t < M.stepIn[0]) f = posed(O.q, t);
  else f = shuffle(O.q, O.a, ease(t, M.stepIn[0], M.stepIn[1]), t);
  const angle = panelDoor({ move: "power_check", phase: "enter", t, cut: false, stopped: null, k: 0 });
  const on = ease(t, M.grab[0], M.grab[1]) * (1 - ease(t, M.free[0], M.free[1]));
  if (on > 1e-3) {
    const hand = angle;
    const r = leafHalf(D.w) - 0.12;
    between(f, "L", panelLeaf(s, "L", hand, r, D.t + 0.03), on);
    between(f, "R", panelLeaf(s, "R", hand, r, D.t + 0.03), on);
  }
  bow(f, 0.28 * on);
  lookAt(f, point(s, 0, D.y0 + D.h / 2, PANEL.body.z + PANEL.body.d / 2), 0.8);
  return f;
}

function panelLoop(s: Spot, t: number): Frame {
  const O = panelOrigins(s);
  const f = posed(O.a, t);
  let look = point(s, 0, PANEL.breakers.rows[1], PANEL.body.z + PANEL.body.d / 2);
  for (const [a, b, row, col] of PANEL_MOVE.flicks) {
    const w = bump(t, a, b, b - a - 0.9);
    if (w <= 0) continue;
    const flick = panelLever({ move: "power_check", phase: "loop", t }, row, col);
    const tip = leverPoint(s, row, col, 0.025);
    hold(f, "R", [tip[0], tip[1] - 0.05 * (flick / PANEL.breakers.flick), tip[2]], smooth(w), [-1, -0.3, 0.1]);
    look = lerp3(look, tip, w);
  }
  const wm = bump(t, PANEL_MOVE.meters[0], PANEL_MOVE.meters[1], 1.0);
  look = lerp3(look, point(s, 0, PANEL.header.y, PANEL.body.z + PANEL.body.d / 2), wm);
  bow(f, 0.05 * (1 - wm));
  lookAt(f, look, 0.9);
  return f;
}

function panelExit(s: Spot, t: number, info: Info): Frame {
  const sec = exitSeconds(PANEL_MOVE.exit, info);
  if (info.cut) return goHome(standOf(s), info.from ?? panelLoop(s, 0), t / PANEL_MOVE.exit, t, sec);
  const O = panelOrigins(s);
  const C = PANEL_MOVE.close;
  const D = PANEL.door;
  let f: Frame;
  if (t < C.back[1]) f = shuffle(O.a, O.q, ease(t, C.back[0], C.back[1]), t);
  else if (t < C.home[0]) f = posed(O.q, t);
  else f = travel(O.q, standOf(s), (t - C.home[0]) / (C.home[1] - C.home[0]), t, [], C.home[1] - C.home[0]);
  const angle = panelDoor({ move: "power_check", phase: "exit", t, cut: false, stopped: null, k: 0 });
  const w = ease(t, C.reach[0], C.reach[1]) * (1 - ease(t, C.shut[0], C.shut[1]));
  if (w > 1e-3) {
    const hand = Math.max(angle, PANEL_MOVE.release);
    const r = leafHalf(D.w) + 0.01;
    hold(f, "L", panelLeaf(s, "L", hand, r, D.t / 2), smooth(w), [0.3, -1, -0.2]);
    hold(f, "R", panelLeaf(s, "R", hand, r, D.t / 2), smooth(w), [-0.3, -1, -0.2]);
  }
  return f;
}

function panelFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return panelEnter(s, t);
  if (phase === "loop") return panelLoop(s, t);
  return panelExit(s, t, info);
}

export const powerCheck: MoveDef = {
  id: "power_check",
  group: "chore",
  item: "power_panel",
  held: null,
  enter: PANEL_MOVE.enter,
  loop: PANEL_MOVE.loop,
  exit: PANEL_MOVE.exit,
  facing: "free",
  allow: [
    { body: /^hand\.[LR]$/, part: /^panel\.(door|lever|breaker|frame|cavity)/ },
    { body: /^forearm\.[LR]$/, part: /^panel\.door\.(leaf|handle)$/ },
  ],
  frame: panelFrame,
};

export function scrubberFx(live: Live) {
  const left = live.part("scrubber.hatch.L");
  const right = live.part("scrubber.hatch.R");
  const home = live.part("scrubber.filter");
  const old = live.part("scrubber.filter.used");
  const port = live.part("scrubber.port.fresh");
  const portY = port?.position.y ?? 0;
  return (st: FxState) => {
    const a = scrubHatch(st as Fx);
    if (left) left.rotation.y = -a;
    if (right) right.rotation.y = a;
    const f = scrubFilter(st as Fx);
    if (home) {
      home.visible = f.home === "fresh";
      fadeAll(home, f.home === "fresh" ? f.homeFade : 1);
    }
    if (old) old.visible = f.home === "used";
    if (port) {
      port.visible = f.port > 0.01;
      port.position.y = portY - SCRUB_RISE * (1 - f.port);
      fadeAll(port, f.port);
    }
  };
}

const SCRUB_RISE = 0.16;

function fadeAll(o: THREE.Object3D, k: number): void {
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m || !(c as THREE.Mesh).isMesh) return;
    const full = (c.userData.opacity as number | undefined) ?? (c.userData.opacity = m.opacity);
    const want = full * k;
    if (m.opacity !== want) {
      m.opacity = want;
      m.transparent = want < 0.999 || full < 0.999;
      m.depthWrite = !m.transparent;
    }
  });
}

export function panelFx(live: Live) {
  const left = live.part("panel.door.L");
  const right = live.part("panel.door.R");
  const levers: { o: THREE.Object3D; r: number; c: number }[] = [];
  for (let r = 0; r < PANEL.breakers.rows.length; r++)
    for (let c = 0; c < PANEL.breakers.cols; c++) {
      const o = live.part(`panel.lever${r}${c}`);
      if (o) levers.push({ o, r, c });
    }
  return (st: FxState) => {
    const a = panelDoor(st as Fx);
    if (left) left.rotation.y = -a;
    if (right) right.rotation.y = a;
    for (const l of levers) l.o.rotation.x = -panelLever(st, l.r, l.c);
  };
}

export function recyclerFx(live: Live) {
  const valve = live.part("recycler.valve");
  return (st: FxState) => {
    if (valve) valve.rotation.z = tankValve(st);
  };
}
