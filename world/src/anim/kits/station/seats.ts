import type { Vec3 } from "../../../character/pose";
import { DIM } from "../../../character/rig";
import { forwardOf, rightOf } from "../../../layout";
import { STATION_SEATS } from "../../../station/rules";
import type { Frame } from "../../frame";
import { hunch, nudge, seatHips } from "../../stance";
import { body, bump, CAMERA_HEADING, clamp01, num, seated, smooth, spotOf, vec, type Seat } from "../kit";
import { posed, reachTo, sitDown, stand } from "../corridor/common";
import { TURN } from "../corridor/seats";
import type { Allow, Ctx, MoveDef, Phase, Spot } from "../types";
import { modelYaw, viewOf } from "./view";

export const VIEW_SEAT = {
  park: { enter: 2.2, loop: 9.0, exit: 2.2, sweep: 0.9, breath: 0.07, glance: [5.6, 8.4] },
  sunset: { enter: 2.2, loop: 9.0, exit: 2.2, recline: 0.2, head: 0.12, glance: [5.8, 8.4] },
  gallery: { enter: 2.2, loop: 9.0, exit: 2.2, lean: 0.42, tilt: 0.2, sweep: 0.35, glance: [6.0, 8.4] },
  fire: { enter: 2.2, loop: 8.0, exit: 2.2, lean: 0.3, reach: 0.5, rub: 0.035, glance: [5.2, 7.4] },
  ramp: 0.6,
  aside: 3.0,
  eye: 1.25,
};

const ALLOW: Allow[] = [{ body: /^(hips|thigh\.[LR]|spine|chest)$/, part: /^(bench\.(seat|slat|block|back|board)|chair\.(seat|back))$/ }];

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function seatTurn(s: Spot): number {
  if (!STATION_SEATS[s.kind]?.turn) return 0;
  const g = wrap(modelYaw(s) - CAMERA_HEADING);
  return Math.abs(g) <= TURN.limit ? 0 : -Math.sign(g) * TURN.max;
}

export function stationSeat(s: Spot, pivot = 1): Seat {
  const k = STATION_SEATS[s.kind];
  const turn = seatTurn(s);
  const turned = Math.abs(turn) / TURN.max;
  const yaw = modelYaw(s);
  const r = rightOf(yaw + turn);
  const side = -Math.sign(turn) * TURN.slide * turned;
  const p = s.model(0, 0, k.z + k.edge * turned);
  return { x: p[0] + r.x * side, y: p[2] + r.y * side, heading: yaw + turn * pivot, height: k.height, feet: k.feet };
}

function settle(s: Spot, st: Frame, k: number, t: number): Frame {
  const front = STATION_SEATS[s.kind].front;
  if (!seatTurn(s)) return sitDown(st, stationSeat(s), front, k, t);
  if (k < TURN.pivot) return sitDown(st, stationSeat(s, 0), front, k / TURN.pivot, t);
  return seated(stationSeat(s, smooth(clamp01((k - TURN.pivot) / (1 - TURN.pivot)))), t);
}

function hipY(s: Spot): number {
  return seatHips(STATION_SEATS[s.kind].height) + DIM.hipHeight;
}

function aside(s: Spot, p: Vec3, d: number): Vec3 {
  const r = rightOf(modelYaw(s));
  return [p[0] + r.x * d, p[1], p[2] + r.y * d];
}

function parkLoop(s: Spot, f: Frame, t: number): Frame {
  const P = VIEW_SEAT.park;
  const v = viewOf(s);
  f.look = {
    p: vec(t, [
      [0, v],
      [1.2, aside(s, v, -P.sweep)],
      [3.0, aside(s, v, -P.sweep)],
      [4.2, aside(s, v, P.sweep)],
      [5.6, aside(s, v, P.sweep)],
      [6.6, v],
      [P.loop, v],
    ]),
    w: 0.8,
  };
  const breath = bump(t, 5.8, 7.6, 0.5);
  nudge(f.body, "chest", -P.breath * 2 * breath);
  nudge(f.body, "spine", -P.breath * breath);
  nudge(f.body, "head", -0.1 * breath);
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) h.p = [h.p[0], h.p[1] + 0.03 * breath, h.p[2]];
  }
  return f;
}

function sunsetLoop(s: Spot, f: Frame, t: number): Frame {
  const S = VIEW_SEAT.sunset;
  const v = viewOf(s);
  const back = bump(t, 0.8, 5.8, 1.6);
  f.body = hunch(f.body, -S.recline * back);
  nudge(f.body, "head", -S.head * back);
  const y = hipY(s);
  reachTo(f, "L", body(f, [0.04, y + 0.14, 0.24]), back, { elbow: [0.7, -1, -0.2], wrist: [0.5, 0, -0.5] });
  reachTo(f, "R", body(f, [-0.04, y + 0.16, 0.26]), back, { elbow: [-0.7, -1, -0.2], wrist: [0.5, 0, 0.5] });
  f.look = { p: [v[0], v[1] + 0.4 * back, v[2]], w: 0.85 };
  return f;
}

function galleryLoop(s: Spot, f: Frame, t: number): Frame {
  const G = VIEW_SEAT.gallery;
  const v = viewOf(s);
  const lean = bump(t, 0.6, 6.8, 1.6);
  f.body = hunch(f.body, G.lean * lean);
  const y = hipY(s);
  reachTo(f, "L", body(f, [0.14, y + 0.12, 0.34]), lean, { elbow: [0.6, -1, -0.2], wrist: [0.4, 0, -0.2] });
  const chin = bump(t, 2.2, 5.4, 1.2);
  reachTo(f, "R", body(f, [-0.12, y + 0.14, 0.36]), lean * (1 - chin), { elbow: [-0.6, -1, -0.2], wrist: [0.4, 0, 0.2] });
  reachTo(f, "R", body(f, [-0.03, y + 0.5, 0.36]), chin, { elbow: [-0.3, -1, 0.4], wrist: [-0.9, 0, 0.3] });
  const tilt = num(t, [
    [0, 0],
    [1.4, G.tilt],
    [2.6, G.tilt],
    [3.8, -G.tilt * 0.6],
    [5.2, -G.tilt * 0.6],
    [6.4, 0],
    [G.loop, 0],
  ]);
  nudge(f.body, "head", 0, 0, tilt);
  f.look = {
    p: vec(t, [
      [0, v],
      [1.6, aside(s, v, -G.sweep)],
      [3.4, aside(s, v, G.sweep)],
      [5.0, [v[0], v[1] - 0.2, v[2]]],
      [6.6, v],
      [G.loop, v],
    ]),
    w: 0.85,
  };
  return f;
}

function fireLoop(s: Spot, f: Frame, t: number): Frame {
  const F = VIEW_SEAT.fire;
  const v = viewOf(s);
  const warm = bump(t, 0.6, 6.2, 1.0);
  f.body = hunch(f.body, F.lean * warm);
  const y = hipY(s);
  const rub = bump(t, 3.0, 4.8, 0.4);
  const o = Math.sin(t * 9) * F.rub * rub;
  for (const [side, x] of [
    ["L", 0.13],
    ["R", -0.13],
  ] as const) {
    const gx = x * (1 - 0.75 * rub) + (x > 0 ? o : -o);
    reachTo(f, side, body(f, [gx, y + 0.2 + 0.04 * rub, F.reach]), warm, { elbow: [x > 0 ? 0.5 : -0.5, -1, -0.3], wrist: [-0.6, 0, x > 0 ? -0.3 : 0.3] });
  }
  f.look = { p: v, w: 0.8 };
  return f;
}

export function glanceAt(span: number[], t: number): number {
  return bump(t, span[0], span[1] + VIEW_SEAT.ramp, span[1] - span[0]);
}

function glance(s: Spot, f: Frame, k: number): Frame {
  if (k <= 0) return f;
  const seat = stationSeat(s);
  const c = forwardOf(CAMERA_HEADING);
  const p: Vec3 = [seat.x + c.x * VIEW_SEAT.aside, VIEW_SEAT.eye, seat.y + c.y * VIEW_SEAT.aside];
  const cur = f.look?.p ?? p;
  f.look = { p: [cur[0] + (p[0] - cur[0]) * k, cur[1] + (p[1] - cur[1]) * k, cur[2] + (p[2] - cur[2]) * k], w: 0.9 };
  f.face = 2 * k;
  f.open = k;
  return f;
}

function seatFrame(ctx: Ctx, phase: Phase, t: number, spans: { enter: number; exit: number; glance: number[] }, loop: (s: Spot, f: Frame, t: number) => Frame): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return glance(s, loop(s, seated(stationSeat(s), t), t), glanceAt(spans.glance, t));
  const st = posed(stand(s), t);
  if (phase === "enter") return settle(s, st, spans.enter > 0 ? t / spans.enter : 1, t);
  return settle(s, st, 1 - (spans.exit > 0 ? t / spans.exit : 1), t);
}

function viewSeat(id: string, item: string, spans: { enter: number; loop: number; exit: number; glance: number[] }, loop: (s: Spot, f: Frame, t: number) => Frame): MoveDef {
  return {
    id,
    group: "idle_time",
    item,
    held: null,
    enter: spans.enter,
    loop: spans.loop,
    exit: spans.exit,
    facing: "item",
    allow: ALLOW,
    frame: (ctx: Ctx, phase: Phase, t: number) => seatFrame(ctx, phase, t, spans, loop),
  };
}

export const parkBench = viewSeat("park_bench", "park banki", VIEW_SEAT.park, parkLoop);
export const sunsetBench = viewSeat("sunset_bench", "gun batimi banki", VIEW_SEAT.sunset, sunsetLoop);
export const galleryBench = viewSeat("gallery_bench", "galeri banki", VIEW_SEAT.gallery, galleryLoop);
export const campfire = viewSeat("campfire", "kamp sandalyesi", VIEW_SEAT.fire, fireLoop);
