import type { Point } from "../layout";
import type { Staged } from "./kits/types";
import type { TvView } from "../protocol/TvView";
import type { BookView } from "../protocol/BookView";
import type { DressView } from "../protocol/DressView";
import type { Look as Dressed } from "../protocol/Look";
import { standBack, type BodyType, type Build } from "../character/outfit";
import type { Vec3 } from "../character/pose";
import { blend, solve, toRoot, toWorld, type Frame, type Solved } from "./frame";
import { fitFor, type Bend, type Fit } from "./fit";
import { BAKE, bakeVersion, bendAt, curvesFor, type Curve } from "./bake";
import { angleLerp, slice } from "./path";
import { IN_PLACE } from "./ekb";
import { handoff as handoffOf, move } from "./moves";
import { footPlants, pathOf, pathTrack, standing, walkAlong, WALK } from "./kits/kit";
import { BOUNDARY } from "./boundary";
import { roundCorners } from "./corners";
import { CATCH_UP } from "../live/catchup";
import type { Ctx, FxState, MoveDef, Origin, Phase, Seats, Spot } from "./kits/types";
import { EXIT_BLEND, keepsHeld, LAP_HALT, playAt, playEnd, type Play } from "./play";
import { smooth } from "./sequence";
import { beatsPut } from "./dress";
import { carried, carryAt, GAIT_IK, phaseMap, trapezoid, trapezoidSpeed, type Carry, type Speed } from "./gait";
import { floorAt, nearestOf, spot } from "./spots";
import { findPath, lineClear } from "./planner";
import { houseGrid, snapToFree } from "../nav";
import { standBody } from "./stance";
import type { TabletCtx } from "./kits/types";

export const TABLET_MOVE = "tablet";

function tabletCtx(e: Extract<ActorEvent, { type: "animation_start" }>): Omit<TabletCtx, "held"> {
  return { tool: e.tablet?.tool ?? null, waiting: e.tablet?.waiting ?? null, since: e.tablet?.since ?? e.start, setDown: !!e.tablet?.setDown, standing: !!e.tablet?.standing, swim: e.tablet?.swim ?? null };
}

// The tablet's timing variant for its play: a swim to an edge, or a set-down first (kits/tablet.ts `vary`).
function varyOf(e: Extract<ActorEvent, { type: "animation_start" }>): string | null {
  if (e.animation !== TABLET_MOVE || !e.tablet) return null;
  if (e.tablet.swim) return `swim:${Math.round(e.tablet.swim.seconds * 1000)}`;
  return e.tablet.setDown ? "set_down" : null;
}

export const SEGMENT_BLEND = 0.3;
export const TURN_PER_RAD = 0.18;
export const TELEPORT_FADE = 0.5;
export const FLASH_SECONDS = 0.9;
export const AFTER_LIVE = 1.2;
export const MIN_WALK = 0.2;
export const TURN_MIN = 0.02;
export const BRIDGE_TURN_SETTLE = 0.2;

// The tablet's state on its play (the server's TabletView, in the screen's seconds): the play it is held over, as it
// was sent, and the moment it is drawn still at.
export type TabletEvent = {
  tool: string | null;
  waiting: "approval" | "answer" | null;
  since: number;
  base: { animation: string; start: number; item: string | null; book?: BookView | null; board?: Staged | null; dress?: DressView | null; track?: string | null; dish?: string | null; walk?: number | null } | null;
  holdFrom: number | null;
  setDown?: boolean;
  standing?: boolean;
  swim?: { seconds: number } | null;
};

export type ActorEvent =
  | { type: "place"; at: number; x: number; y: number; heading: number }
  | { type: "actor_move"; start: number; duration: number; path: Point[]; teleport?: boolean; hold?: number }
  | { type: "animation_start"; start: number; animation: string; item: string | null; seats?: Seats | null; tv?: TvView | null; book?: BookView | null; board?: Staged | null; dress?: DressView | null; track?: string | null; dish?: string | null; walk?: number | null; tablet?: TabletEvent | null; resumed?: number | null }
  | { type: "animation_stop"; at: number; animation: string; cut?: boolean };

export type ItemFx = { id: string } & FxState;

export type ActorFrame = Solved & { phase: Phase | "done" | "walking" | "idle"; move: string | null; items: ItemFx[]; frame: Frame; worn?: Dressed | null };

type Segment =
  | { kind: "idle"; t0: number; origin: Origin }
  | { kind: "walk"; t0: number; t1: number; points: Point[]; teleport: boolean; carry: Carry | null; brisk?: boolean; bridge?: boolean; halt?: boolean }
  | { kind: "play"; t0: number; play: Play; spot: Spot | null; turn: Turn }
  | { kind: "turn"; t0: number; t1: number; x: number; y: number; heading: number; turn: Turn; base: { seg: Segment; from: Frame | null } | null; halt?: boolean };

type Entry = { seg: Segment; from: Frame | null };

export type SegmentInfo = { kind: Segment["kind"]; move: string | null; phase: "enter" | "loop" | "exit" | "cut" | "done" | "walk" | "turn" | "idle"; t0: number; speed?: number };

export type Seam = { t0: number; kind: "play" | "walk"; move: string | null; prev: SegmentInfo; gap: number; speed: number; length: number; bridged: boolean };

function infoOf(seg: Segment, t: number): SegmentInfo {
  if (seg.kind === "play") {
    const pf = playAt(seg.play, t);
    return { kind: "play", move: seg.play.move.id, phase: pf.phase === "exit" && pf.cut ? "cut" : pf.phase, t0: seg.t0 };
  }
  if (seg.kind === "walk") return { kind: "walk", move: null, phase: "walk", t0: seg.t0, speed: pathOf(seg.points).length / Math.max(seg.t1 - seg.t0, 1e-6) };
  return { kind: seg.kind, move: null, phase: seg.kind, t0: seg.t0 };
}

type Fold = { count: number; time: number; segs: Entry[]; lastSpot: Spot | null };

export const FOLD = { after: 30, batch: 16, keep: 3, margin: 1 };

function compact(segs: Entry[], lastSpot: Spot | null, count: number, time: number): Fold {
  let live = segs.length;
  for (let k = 1; k < segs.length; k++) {
    const s = segs[k].seg;
    const end = s.kind === "play" ? playEnd(s.play) : null;
    if (s.t0 > time - FOLD.margin || (end !== null && end + AFTER_LIVE > time - FOLD.margin)) {
      live = k;
      break;
    }
  }
  const from = Math.max(1, live - FOLD.keep);
  return { count, time, segs: [segs[0], ...segs.slice(from)].map((x) => ({ ...x })), lastSpot };
}

function eventTime(e: ActorEvent): number {
  return e.type === "place" ? e.at : e.type === "animation_stop" ? e.at : e.start;
}

export function borrows(m: Pick<MoveDef, "item">): boolean {
  return m.item === null || m.item === IN_PLACE;
}

export function restFx(time: number, robot = false): FxState {
  return { move: null, phase: "idle", t: 0, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time, robot };
}

export function buildCtx(m: MoveDef, item: string | null, origin: Origin, last: Spot | null, robot: boolean, back = 0): Ctx {
  const own = item && item !== IN_PLACE ? spot(item) : null;
  const s = m.item === null || m.item === IN_PLACE ? own ?? last : own;
  const stops = s ? (m.stops?.length ? m.stops.map((k) => (k.replace(/\.alt$/, "") === s.kind ? s : nearestOf(k.replace(/\.alt$/, ""), s.stand))) : [s]) : [];
  return { move: m.id, copy: 0, spot: s, stops, origin, robot, back };
}

export const POSTURE_GAP = 0.15;
export const COALESCE = 0.15;
export const HANDOFF_SLACK = 1 / 60;
export const KEPT = ["denied", "error"];

const postures = new Map<string, number>();

function hipsAt(m: MoveDef, ctx: Ctx): number {
  const key = `${m.id}|${ctx.spot?.id ?? ""}`;
  let h = postures.get(key);
  if (h === undefined) {
    h = m.frame({ ...ctx, move: m.id }, "loop", 0, { cycle: 0, cut: false, from: null, stopped: null }).body.hips[1];
    postures.set(key, h);
  }
  return h;
}

export function samePosture(a: MoveDef, b: MoveDef, ctx: Ctx): boolean {
  return Math.abs(hipsAt(a, ctx) - hipsAt(b, ctx)) < POSTURE_GAP;
}

export const SETTLE = { seconds: 0.5, glide: 0.8, lift: 0.05, reach: 0.12, first: [0, 0.55] as [number, number], second: [0.45, 1] as [number, number] };

// Whether a play is the tablet over a lap held further on than its start, braking to it (kits/tablet.ts baseOf).
function brakes(play: Play): boolean {
  const tab = play.ctx.tablet;
  return !!tab?.standing && !!tab.held && tab.start !== undefined && tab.held.at > tab.start;
}

function settle(from: Frame, out: Frame, target: Frame, dt: number): Frame {
  if (!from.planted || target.planted || dt >= SETTLE.seconds || from.opacity < 1) return out;
  const q = dt / SETTLE.seconds;
  const start = (["L", "R"] as const).map((side) => (from.feet[side] ? toWorld(from, from.feet[side]!.p) : null));
  const goal = (["L", "R"] as const).map((side) => (target.feet[side] ? toWorld(target, target.feet[side]!.p) : null));
  const far = (i: number) => (start[i] && goal[i] ? Math.hypot(goal[i]![0] - start[i]![0], goal[i]![2] - start[i]![2]) : 0);
  const order = far(0) >= far(1) ? [0, 1] : [1, 0];
  const feet = { ...out.feet };
  (["L", "R"] as const).forEach((side, i) => {
    const a = start[i];
    const g = goal[i];
    const foot = target.feet[side];
    if (!a || !g || !foot) return;
    const w = order[0] === i ? SETTLE.first : SETTLE.second;
    const k = Math.min(1, Math.max(0, (q - w[0]) / (w[1] - w[0])));
    const u = smooth(Math.min(1, k / SETTLE.glide));
    const lift = SETTLE.lift * Math.sin(Math.PI * k) * Math.min(1, far(i) / SETTLE.reach);
    const p = toRoot(out, [a[0] + (g[0] - a[0]) * u, a[1] + (g[1] - a[1]) * smooth(k) + lift, a[2] + (g[2] - a[2]) * u]);
    feet[side] = { ...foot, p };
  });
  return { ...out, feet };
}

type Turn = { by: number; lead: 0 | 1 };

type Walk = Extract<Segment, { kind: "walk" }>;

// Every walk's path corners are rounded (anim/corners.ts) at `ROUND.radius`, whatever the speed: a walk at the
// default pace turns at under 7 rad/s on it, and a walk the server re-times mid-stride (a new speed, the same route)
// keeps the same curve, so the feet it carries over land where the new walk expects them (a wider arc made the swing
// foot of a re-timed stride overshoot the one-frame joint limit). An arc that would cut a wall of the house grid is
// shrunk, or the corner stays sharp.
export const ROUND = { radius: 0.3 };

const roundings = new Map<string, Point[]>();

function rounded(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const key = points.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join(";");
  const hit = roundings.get(key);
  if (hit) return hit;
  const g = houseGrid();
  const out = roundCorners(points, ROUND.radius, (a, b) => lineClear(g, a, b));
  if (roundings.size > 256) roundings.clear();
  roundings.set(key, out);
  return out;
}

function plan(seg: Walk): { path: ReturnType<typeof pathOf>; speed: Speed; at(k: number): number } {
  const total = seg.t1 - seg.t0;
  const path = pathOf(rounded(seg.points));
  const kept = seg.carry ? carried(total, path.length, seg.carry.speed, seg.carry.pivot) : null;
  const least = seg.brisk ? GAIT_IK.rampBrisk : undefined;
  return { path, speed: kept ? kept.speed : trapezoidSpeed(total, path.length, least), at: (k) => (kept ? kept.at(k) : trapezoid(k, total, path.length, least)) * path.length };
}

// The rest of `seg`'s rounded path from where it has the body at `t`, when `path` is the rest of the same route
// (its points after the first are the last points of the walk's own).
function restOf(seg: Walk, t: number, path: Point[]): Point[] | null {
  if (seg.teleport || seg.bridge || path.length < 3 || seg.points.length < path.length || t <= seg.t0 || t >= seg.t1) return null;
  const tail = seg.points.slice(seg.points.length - (path.length - 1));
  if (!tail.every((p, i) => Math.hypot(p.x - path[i + 1].x, p.y - path[i + 1].y) < 1e-6)) return null;
  const p = plan(seg);
  const d = p.at((t - seg.t0) / (seg.t1 - seg.t0));
  return d < p.path.length - 1e-3 ? slice(p.path, d, p.path.length) : null;
}

export const JOIN = { near: 0.6, within: 3, reach: 1.2 };

function bridge(p: Point, q: Point): Point[] {
  const g = houseGrid();
  if (lineClear(g, p, q)) return [p, q];
  const a = snapToFree(g, p, JOIN.reach);
  const b = snapToFree(g, q, JOIN.reach);
  const way = a && b ? findPath(g, a, b) : null;
  if (!way) return [p, q];
  const out = [p, ...way.slice(0, -1), q];
  return out.filter((x, i) => i === 0 || Math.hypot(x.x - out[i - 1].x, x.y - out[i - 1].y) > 1e-6);
}

function joined(p: Point, pts: Point[]): Point[] {
  let best = { d: Infinity, i: 0, k: 0, len: 0 };
  let run = 0;
  for (let i = 0; i + 1 < pts.length && run <= JOIN.within; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const k = len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len))) : 0;
    const d = Math.hypot(p.x - (a.x + dx * k), p.y - (a.y + dy * k));
    if (d < best.d) best = { d, i, k, len };
    run += len;
  }
  if (pts.length < 2) return [p];
  if (best.d < JOIN.near) return [p, ...pts.slice(best.i + 1)];
  const a = pts[best.i];
  const b = pts[best.i + 1];
  const ahead = best.len > 0 ? Math.min(1, best.k + best.d / best.len) : 1;
  const q = { x: a.x + (b.x - a.x) * ahead, y: a.y + (b.y - a.y) * ahead };
  const rest = pts.slice(ahead >= 1 ? best.i + 2 : best.i + 1);
  return [...bridge(p, q), ...rest];
}

export const PIVOT = { slack: 0.35, least: 0.6, early: 0.5 };

// The shortest time a walk of `metres` may take for a server walk `e`: its planned pace times CATCH_UP.squeeze.
function paceFloor(e: Extract<ActorEvent, { type: "actor_move" }>, metres: number): number {
  const planned = e.path.length >= 2 ? pathOf(e.path).length : 0;
  const walking = e.duration - (e.hold ?? 0);
  if (metres < 1e-3 || planned < 1e-3 || walking <= 0) return 0;
  return Math.max((walking * (metres / planned)) / CATCH_UP.squeeze, metres / CATCH_UP.fastest);
}

// Memo keys for the frame a bridge walk arrives with (below every event's own keys, i and -1 - i).
const BRIDGED = -1e9;

// How long a bridge walk of `metres` takes: the server's stride time (rules::stride_ms) at the default walk speed.
export function bridgeSeconds(metres: number): number {
  const ramp = GAIT_IK.ramp;
  const seconds = metres < WALK * ramp ? 2 * Math.sqrt((metres * ramp) / WALK) : metres / WALK + ramp;
  return Math.max(seconds, MIN_WALK);
}

export const CARRY = { speed: 0.05, reach: 0.35, sharp: -0.2, brake: 0.6, decel: 4, edge: 1e-4, fast: 1.2, halt: 0.05, stop: 0.45, finish: 0.9, pace: 2.2 };

type Replan = { carry: Carry | null; stop: Walk | Extract<Segment, { kind: "turn" }> | null; halt: boolean; finish?: number };

function carryOf(seg: Walk, from: Frame | null, t: number, next: Walk, now: Frame): Replan | null {
  if (seg.teleport || next.teleport || t <= seg.t0 || t >= seg.t1) return null;
  const halt = pathOf(next.points).length < CARRY.halt;
  if (seg.t1 - t < CARRY.finish && (halt || (next.t1 - seg.t1 >= MIN_WALK && pathOf(next.points).length / (next.t1 - seg.t1) <= CARRY.pace))) return { carry: null, stop: null, halt, finish: seg.t1 };
  if (t - seg.t0 < PIVOT.early) {
    const ahead = pathOf(next.points);
    const heading = halt ? now.heading : pathTrack(ahead).at(0).heading;
    const by = wrap(heading - now.heading);
    const span = SETTLE.seconds;
    const up = (side: "L" | "R") => (now.feet[side] ? toWorld(now, now.feet[side]!.p)[1] : 0);
    if ((halt || Math.cos(by) < CARRY.sharp) && (halt || next.t1 - (next.t0 + span) >= MIN_WALK))
      return { carry: null, stop: { kind: "turn", t0: next.t0, t1: next.t0 + span, x: now.x, y: now.y, heading, turn: { by, lead: up("L") >= up("R") ? 0 : 1 }, base: null }, halt };
  }
  const p = plan(seg);
  const d = p.at((t - seg.t0) / (seg.t1 - seg.t0));
  const v = Math.max(CARRY.speed, p.speed.at(d));
  const track = pathTrack(p.path, undefined, from ? from.heading : undefined, seg.carry ? undefined : from ? footPlants(from) : undefined, seg.carry ?? undefined);
  const map = phaseMap(track.length, 0, p.speed, seg.carry?.phase, seg.carry?.pivot);
  const reach = Math.min(CARRY.reach, d + (seg.carry?.reach ?? 0));
  const ahead = pathOf(next.points);
  const h = track.at(d).heading;
  const cos = halt ? -1 : Math.cos(h - pathTrack(ahead).at(0).heading);
  if (cos < CARRY.sharp && (halt || v >= CARRY.fast)) {
    const at = next.points[0];
    const kept = carryAt(track, map, d, v, reach, 0);
    const lands = halt ? Math.max(0, ...Object.values(kept.feet).map((f) => (f?.next ? (f.next.x - at.x) * Math.sin(h) + (f.next.y - at.y) * Math.cos(h) : 0))) : 0;
    const b = Math.max(lands, Math.min(CARRY.brake, (v * v) / (2 * CARRY.decel)));
    const ts = Math.max(halt ? CARRY.stop : 0, (2 * b) / v);
    const rest = p.path.length - d;
    const points = rest >= b ? slice(p.path, d, d + b).map((q, i) => (i === 0 ? at : q)) : [at, { x: at.x + Math.sin(h) * b, y: at.y + Math.cos(h) * b }];
    const stop: Walk = { kind: "walk", t0: next.t0, t1: next.t0 + ts, points, teleport: false, carry: kept };
    if ((halt || next.t1 - stop.t1 >= MIN_WALK) && carried(ts, pathOf(points).length, v)) return { carry: kept, stop, halt };
  }
  if (halt) return null;
  const c = carryAt(track, map, d, v * Math.max(0, cos), reach, (1 - cos) / 2);
  return carried(next.t1 - next.t0, ahead.length, c.speed, c.pivot) ? { carry: c, stop: null, halt } : null;
}

function feetApart(a: Frame, b: Frame): [number, number] {
  return (["L", "R"] as const).map((side) => {
    const p = a.feet[side];
    const q = b.feet[side];
    if (!p || !q) return 0;
    const u = toWorld(a, p.p);
    const v = toWorld(b, q.p);
    return Math.hypot(v[0] - u[0], v[2] - u[2]);
  }) as [number, number];
}

function turnOf(from: Frame, first: Frame): Turn {
  const [l, r] = feetApart(from, first);
  return { by: wrap(first.heading - from.heading), lead: l >= r ? 0 : 1 };
}

function lagged(f: Frame, by: number): Frame {
  const to = { ...f, heading: f.heading - by };
  const move = (p: Vec3) => toWorld(to, toRoot(f, p));
  const hands: Frame["hands"] = {};
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h) hands[side] = { ...h, p: move(h.p) };
  }
  return { ...to, hands, look: f.look ? { ...f.look, p: move(f.look.p) } : null };
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function turnFeet(from: Frame, out: Frame, target: Frame, dt: number, lead: 0 | 1): Frame {
  const q = dt / SETTLE.seconds;
  const start = (["L", "R"] as const).map((side) => (from.feet[side] ? toWorld(from, from.feet[side]!.p) : null));
  const goal = (["L", "R"] as const).map((side) => (target.feet[side] ? toWorld(target, target.feet[side]!.p) : null));
  const far = (i: number) => (start[i] && goal[i] ? Math.hypot(goal[i]![0] - start[i]![0], goal[i]![2] - start[i]![2]) : 0);
  const feet = { ...out.feet };
  (["L", "R"] as const).forEach((side, i) => {
    const foot = target.feet[side];
    const g = goal[i];
    if (!foot || !g) return;
    const gy = target.heading + (foot.yaw ?? 0);
    const a = start[i];
    if (!a || q >= 1) {
      feet[side] = { ...foot, p: toRoot(out, g), yaw: wrap(gy - out.heading) };
      return;
    }
    const w = lead === i ? SETTLE.first : SETTLE.second;
    const k = Math.min(1, Math.max(0, (q - w[0]) / (w[1] - w[0])));
    const u = smooth(Math.min(1, k / SETTLE.glide));
    const lift = SETTLE.lift * Math.sin(Math.PI * k) * Math.min(1, far(i) / SETTLE.reach);
    const ay = from.heading + (from.feet[side]!.yaw ?? 0);
    feet[side] = { ...foot, p: toRoot(out, [a[0] + (g[0] - a[0]) * u, a[1] + (g[1] - a[1]) * smooth(k) + lift, a[2] + (g[2] - a[2]) * u]), yaw: wrap(angleLerp(ay, gy, u) - out.heading) };
  });
  return { ...out, feet };
}

export type ActorOptions = { robot?: boolean; start?: Origin; body?: BodyType; build?: Build; curves?: Map<string, Curve> };

export class Actor {
  readonly robot: boolean;
  readonly body: BodyType;
  private events: ActorEvent[] = [];
  private origin: Origin;
  private fit: Fit | null = null;
  private back = 0;
  private curves = new Map<string, Curve>();
  private curvesAt = -1;
  private build: Build | undefined;
  private fitBody: BodyType = "male";
  private fixed: Map<string, Curve> | null;

  constructor(opts: ActorOptions = {}) {
    this.robot = !!opts.robot;
    this.body = opts.body ?? "male";
    this.origin = opts.start ?? { x: 0, y: 0, heading: 0 };
    this.fixed = opts.curves ?? null;
    this.fitTo(this.body, opts.build);
  }

  fitTo(body: BodyType, build?: Build): void {
    this.fit = this.robot ? null : fitFor(body, build);
    this.back = this.robot ? 0 : standBack(body, build);
    this.fitBody = body;
    this.build = build;
    this.curves = this.robot ? new Map() : this.fixed ?? curvesFor(body, build);
    this.curvesAt = bakeVersion();
  }

  private bendOf(entry: { seg: Segment; from: Frame | null }, t: number): { bend: Bend; w: number } | null {
    const { seg, from } = entry;
    if (seg.kind !== "play") return null;
    const m = seg.play.move;
    if (!this.robot && !this.fixed && this.curvesAt !== bakeVersion()) {
      this.curves = curvesFor(this.fitBody, this.build);
      this.curvesAt = bakeVersion();
    }
    const c = this.curves.get(m.id);
    if (!c) return null;
    const pf = playAt(seg.play, t);
    const ramp = (tt: number) => (m.enter >= BAKE.ramp ? smooth(Math.min(1, Math.max(0, (tt - m.enter + BAKE.ramp) / BAKE.ramp))) : m.enter > 0 ? smooth(Math.min(1, tt / m.enter)) : 1);
    let ct = 0;
    let w = 1;
    if (pf.phase === "done") return null;
    if (pf.phase === "enter") w = ramp(pf.t);
    else if (pf.phase === "loop") ct = pf.t;
    else {
      const st = pf.stopped;
      if (st?.phase === "loop") ct = st.t;
      else w = ramp(st?.t ?? 0);
      w *= 1 - smooth(Math.min(1, pf.k / (m.exitBlend ?? EXIT_BLEND)));
    }
    if (from && from.opacity >= 1 && t - seg.t0 < SEGMENT_BLEND) w *= smooth((t - seg.t0) / SEGMENT_BLEND);
    return w > 0 ? { bend: bendAt(c, ct, m.loop), w } : null;
  }

  push(e: ActorEvent): void {
    const from = this.fold?.count ?? 0;
    if (e.type === "animation_stop") {
      // A stop at or before its play's start removes the play: it never shows, and an exit from its first frame
      // would pop (the segment boundary rule).
      const ahead = this.events.findIndex((x, i) => i >= from && x.type === "animation_start" && x.animation === e.animation && x.start >= e.at);
      const early = ahead < 0 && from > 0 ? this.events.findIndex((x, i) => i < from && x.type === "animation_start" && x.animation === e.animation && x.start >= e.at) : -1;
      const hit = ahead >= 0 ? ahead : early;
      if (hit >= 0) {
        if (hit < from) this.fold = null;
        this.events.splice(hit, 1);
        this.forget();
        return;
      }
    }
    const at = eventTime(e);
    if (this.fold && at < this.fold.time) this.fold = null;
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (eventTime(this.events[mid]) <= at) lo = mid + 1;
      else hi = mid;
    }
    this.events.splice(lo, 0, e);
    this.forget();
  }

  private forget(): void {
    this.memo.clear();
    this.joins.clear();
    this.turns.clear();
    this.carries.clear();
    this.pivots.clear();
    this.bridges.clear();
  }

  list(): readonly ActorEvent[] {
    return this.events;
  }

  private memo = new Map<number, Frame>();
  private joins = new Map<number, Point[]>();
  private turns = new Map<number, Turn>();
  private carries = new Map<number, Replan | null>();
  private pivots = new Map<number, { seg: Extract<Segment, { kind: "turn" }>; from: Frame } | null>();
  private bridges = new Map<number, { points: Point[]; seconds: number; fade: boolean } | null>();
  private fold: Fold | null = null;

  private join(key: number, at: Frame, pts: Point[]): Point[] {
    let kept = this.joins.get(key);
    if (!kept) {
      kept = joined({ x: at.x, y: at.y }, pts);
      this.joins.set(key, kept);
    }
    return kept;
  }

  folded(): number {
    return this.fold?.count ?? 0;
  }

  nextAfter(t: number): number | null {
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (eventTime(this.events[mid]) <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo < this.events.length ? eventTime(this.events[lo]) : null;
  }

  private segments(upTo: number): { segs: Entry[]; lastSpot: Spot | null } {
    const base = this.fold && upTo >= this.fold.time ? this.fold : null;
    const segs: Entry[] = base ? base.segs.map((x) => ({ ...x })) : [{ seg: { kind: "idle", t0: -Infinity, origin: this.origin }, from: null }];
    let lastSpot: Spot | null = base ? base.lastSpot : null;
    const first = base ? base.count : 0;
    let mark = first;
    while (mark < this.events.length && eventTime(this.events[mark]) <= upTo - FOLD.after) mark++;
    if (mark - first < FOLD.batch) mark = -1;
    const unstarted = (start: number) => {
      while (segs.length > 1) {
        const last = segs[segs.length - 1].seg;
        if (last.kind === "idle" || last.t0 <= start) return;
        segs.pop();
      }
    };
    for (let i = first; i < this.events.length; i++) {
      const e = this.events[i];
      const at = eventTime(e);
      if (at > upTo) break;
      if (i === mark) this.fold = compact(segs, lastSpot, i, eventTime(this.events[i - 1]));
      if (e.type === "place") {
        segs.push({ seg: { kind: "idle", t0: at, origin: { x: e.x, y: e.y, heading: e.heading } }, from: null });
      } else if (e.type === "actor_move") {
        unstarted(e.start);
        // A halt the server replaces with a new walk at the same instant (it re-plans a walk under way as a halt
        // and a walk from where the body is) never stops the body: the new walk carries on from the walk it halted.
        const halting = e.path.length < 2 || pathOf(e.path).length < CARRY.halt;
        while (!halting && segs.length > 1) {
          const last = segs[segs.length - 1].seg;
          if ((last.kind === "walk" || last.kind === "turn") && last.halt && Math.abs(last.t0 - e.start) < 1e-6) segs.pop();
          else break;
        }
        const prev = segs[segs.length - 1].seg;
        const t1 = e.start + Math.max(e.duration, 1e-3);
        let t0 = (e.hold ?? 0) > 0 ? Math.max(e.start, Math.min(e.start + (e.hold ?? 0), t1 - MIN_WALK)) : e.start;
        let free = prev.kind === "walk" ? t0 : e.start;
        if (prev.kind === "play") {
          if (prev.play.stop === null) segs[segs.length - 1].seg = { ...prev, play: { ...prev.play, stop: e.start, cut: true } };
          const cur = segs[segs.length - 1].seg as Extract<Segment, { kind: "play" }>;
          if (cur.play.move.group !== "general" || (cur.play.move.item !== null && cur.play.move.item !== IN_PLACE)) free = Math.max(e.start, playEnd(cur.play) ?? t0);
          t0 = Math.max(e.start, e.duration > 0 ? Math.min(Math.max(t0, playEnd(cur.play) ?? t0), t1 - MIN_WALK) : Math.max(t0, playEnd(cur.play) ?? t0));
        }
        let brisk = false;
        if (!e.teleport && e.path.length >= 2 && t0 - free >= PIVOT.slack) {
          let pivot = this.pivots.get(i);
          if (pivot === undefined) {
            const at = this.rawFrame(segs[segs.length - 1], free);
            const heading = pathTrack(pathOf(joined({ x: at.x, y: at.y }, e.path))).at(0).heading;
            const goal = standing(at.x, at.y, heading, free, standBody(free));
            const turn = turnOf(at, goal);
            const base = prev.kind === "play" && free < t0 && playEnd((segs[segs.length - 1].seg as Extract<Segment, { kind: "play" }>).play)! > free ? segs[segs.length - 1] : null;
            pivot = Math.abs(turn.by) > PIVOT.least && at.opacity >= 1 ? { seg: { kind: "turn", t0: free, t1: t0, x: at.x, y: at.y, heading, turn, base }, from: at } : null;
            this.pivots.set(i, pivot);
          }
          if (pivot) segs.push(pivot);
          brisk = !!pivot;
        }
        let from = this.memo.get(i);
        if (!from) {
          from = this.rawFrame(segs[segs.length - 1], t0);
          this.memo.set(i, from);
        }
        // A walk that re-times the rest of the walk under way (the same route ahead, a new pace) follows the curve the
        // body is already on: the rest of that walk's rounded path, not the same corners rounded afresh from where the
        // body now is, so the feet it carries over still land on the path.
        const pts = e.path.length ? (prev.kind === "walk" ? (restOf(prev, t0, e.path) ?? e.path) : e.path) : [{ x: from.x, y: from.y }];
        const walk: Walk = { kind: "walk", t0, t1: Math.max(t1, t0 + MIN_WALK), points: e.teleport ? [{ x: from.x, y: from.y }, ...pts.slice(1)] : this.join(i, from, pts), teleport: !!e.teleport, carry: null, brisk };
        // The catch-up rule: a walk squeezed behind an exit that ends late, or told late, never plays faster than
        // CATCH_UP.squeeze times the pace the server planned (and never above the fastest walk); it ends late instead.
        if (!e.teleport) walk.t1 = Math.max(walk.t1, walk.t0 + paceFloor(e, pathOf(walk.points).length));
        let r: Replan | null = null;
        if (prev.kind === "walk") {
          const c = this.carries.get(i);
          r = c === undefined ? carryOf(prev, segs[segs.length - 1].from, t0, walk, from) : c;
          this.carries.set(i, r);
        }
        if (r?.finish !== undefined) {
          if (!r.halt) {
            let after = this.memo.get(-1 - i);
            if (!after) {
              after = this.rawFrame(segs[segs.length - 1], r.finish - CARRY.edge);
              this.memo.set(-1 - i, after);
            }
            segs.push({ seg: { ...walk, t0: r.finish, points: this.join(-1 - i, after, pts) }, from: after });
          }
        } else if (r?.stop && r.halt) {
          segs.push({ seg: { ...r.stop, halt: true }, from });
        } else if (r?.stop) {
          segs.push({ seg: r.stop, from });
          let after = this.memo.get(-1 - i);
          if (!after) {
            after = this.rawFrame(segs[segs.length - 1], r.stop.t1 - CARRY.edge);
            this.memo.set(-1 - i, after);
          }
          segs.push({ seg: { ...walk, t0: r.stop.t1, points: this.join(-1 - i, after, pts), brisk: r.stop.kind === "turn" }, from: after });
        } else {
          walk.carry = r?.carry ?? null;
          if (halting) walk.halt = true;
          segs.push({ seg: walk, from });
        }
      } else if (e.type === "animation_start") {
        unstarted(e.start);
        const brief = segs[segs.length - 1].seg;
        if (segs.length > 1 && brief.kind === "play" && brief.play.move.group === "general" && !KEPT.includes(brief.play.move.id) && e.start - brief.t0 < COALESCE && (brief.play.stop === null || brief.play.stop - brief.t0 < COALESCE)) segs.pop();
        const prev = segs[segs.length - 1].seg;
        if (e.board && prev.kind === "play" && prev.play.move.id === e.animation && prev.play.stop === null) {
          const board = e.board;
          segs[segs.length - 1].seg = { ...prev, play: { ...prev.play, board, ctx: { ...prev.play.ctx, board } } };
          continue;
        }
        // The tablet's screen changed (its tool, its wait, the game's board): the same play, updated in place.
        if (e.animation === TABLET_MOVE && prev.kind === "play" && prev.play.move.id === TABLET_MOVE && prev.play.stop === null && Math.abs((prev.play.ctx.tablet?.start ?? -1) - e.start) < 1e-6) {
          const tablet = { ...tabletCtx(e), held: prev.play.ctx.tablet?.held ?? null, start: e.start };
          const board = e.board ?? null;
          segs[segs.length - 1].seg = { ...prev, play: { ...prev.play, board, ctx: { ...prev.play.ctx, tablet, board } } };
          continue;
        }
        const base = move(e.animation);
        const key = varyOf(e);
        const m = key && base.vary ? base.vary(key) : e.walk && base.paced ? base.paced(e.walk) : base;
        // The tablet held over the play now running (a paused activity): no exit, no enter, drawn still underneath.
        const under = e.animation === TABLET_MOVE && e.tablet?.base ? e.tablet.base : null;
        const holds = !!under && prev.kind === "play" && prev.play.stop === null && prev.play.move.id === under.animation;
        const same = prev.kind === "play" && (prev.play.stop === null || prev.play.stop >= e.start - COALESCE) && prev.play.move.group === "tool" && m.group === "tool" && prev.spot !== null && e.item !== null && prev.spot.id === e.item && prev.play.move.item === m.item && m.item !== IN_PLACE && m.item !== null && samePosture(prev.play.move, m, prev.play.ctx);
        const hand = handoffOf(m.id);
        const handoff = !!hand && prev.kind === "play" && prev.play.move.id === hand.from && (prev.play.stop === null || prev.play.stop >= e.start - HANDOFF_SLACK);
        // A second order served at the seat the guest already sits at (the café): no exit and no sitting down; the
        // new move starts at its `seated` offset the moment the last one ended (the server's life_finish does the same).
        const seated = !same && !handoff && m.seated !== undefined && prev.kind === "play" && prev.play.move.seated !== undefined && prev.spot !== null && prev.spot.id === e.item && (prev.play.stop === null || (!prev.play.cut && Math.abs(prev.play.stop - e.start) <= COALESCE));
        let t0 = e.start;
        const heldPlay = holds && prev.kind === "play" ? prev.play : null;
        if ((handoff || seated || holds) && prev.kind === "play") {
          segs[segs.length - 1].seg = { ...prev, play: { ...prev.play, stop: e.start, cut: false } };
        } else if (prev.kind === "play" && !same) {
          if (prev.play.stop === null) segs[segs.length - 1].seg = { ...prev, play: { ...prev.play, stop: e.start, cut: true, fresh: e.start - prev.play.start < prev.play.move.enter } };
          const cur = segs[segs.length - 1].seg as Extract<Segment, { kind: "play" }>;
          t0 = Math.max(e.start, playEnd(cur.play) ?? e.start);
        }
        let from = this.memo.get(i);
        if (!from) {
          from = this.rawFrame(segs[segs.length - 1], t0);
          this.memo.set(i, from);
        }
        let ctx = { ...buildCtx(m, e.item, (same || seated) && prev.kind === "play" ? prev.play.ctx.origin : { x: from.x, y: from.y, heading: from.heading }, lastSpot, this.robot, this.back), book: e.book ?? null, board: e.board ?? null, dress: e.dress ?? null, track: e.track ?? null, dish: e.dish ?? null, walk: e.walk ?? null, started: t0, ...(this.robot ? {} : { body: this.fitBody, build: this.build }) };
        if (e.animation === TABLET_MOVE) {
          // The play the tablet is over: the one running (handed over in place), or, for a screen that connects while
          // the tablet is out, the play the server held, made from what it sent.
          const held = heldPlay ? { play: { ...heldPlay, stop: null }, at: e.tablet?.holdFrom ?? e.start } : under ? { play: this.heldFrom(under, from), at: e.tablet?.holdFrom ?? e.start } : null;
          ctx = { ...ctx, tablet: { ...tabletCtx(e), held, start: e.start } };
        }
        if (ctx.spot && m.item !== null && m.item !== IN_PLACE) lastSpot = ctx.spot;
        const fresh = segs.length === 1 && segs[0].seg.kind === "idle" && segs[0].seg.t0 === -Infinity;
        // A play held under the tablet going on (resumed): from its own clock, where it was drawn still, no enter.
        const resumed = e.resumed !== undefined && e.resumed !== null && !same && !handoff && !seated;
        let play: Play = { move: m, ctx, start: t0, stop: null, cut: false, skip: same, offset: handoff ? hand.at : seated ? m.seated! : resumed ? e.resumed! + Math.max(0, t0 - e.start) : 0, ramp: resumed && m.halts ? LAP_HALT : undefined, seats: e.seats ?? null, tv: e.tv ?? null, board: e.board ?? null };
        // The segment boundary rule: a play starts where the rendered root is. When its first frame stands
        // elsewhere (the body was never walked there, or an exit left it off the stand), the screen walks a short
        // gap at the walk's own pace, or fades across a long one as teleport mode does, and starts the play on
        // arrival, instead of blending or planting the root across in a few frames.
        if (!fresh && !same && !handoff && !seated && !holds && !resumed && from.opacity >= 1) {
          let b = this.bridges.get(i);
          if (b === undefined) {
            const first = playAt(play, t0).frame;
            const gap = Math.hypot(first.x - from.x, first.y - from.y);
            const at = { x: from.x, y: from.y };
            const to = { x: first.x, y: first.y };
            b = gap <= BOUNDARY.start ? null : gap <= BOUNDARY.walk ? { points: bridge(at, to), seconds: 0, fade: false } : { points: [at, to], seconds: TELEPORT_FADE, fade: true };
            // A bridge that must also turn the body round to the play's facing gets the time a turn takes (as a walk's
            // own turn-in does), so its first step never whips the feet round a half turn in a few frames.
            if (b && !b.fade) b.seconds = Math.max(bridgeSeconds(pathOf(b.points).length), SEGMENT_BLEND + TURN_PER_RAD * Math.abs(wrap(first.heading - from.heading)) + BRIDGE_TURN_SETTLE);
            this.bridges.set(i, b);
          }
          if (b) {
            const walk: Walk = { kind: "walk", t0, t1: t0 + b.seconds, points: b.points, teleport: b.fade, carry: null, bridge: true };
            segs.push({ seg: walk, from });
            t0 += b.seconds;
            let after = this.memo.get(BRIDGED - i);
            if (!after) {
              after = this.rawFrame(segs[segs.length - 1], t0);
              this.memo.set(BRIDGED - i, after);
            }
            from = after;
            ctx = { ...ctx, started: t0 };
            play = { ...play, ctx, start: t0 };
          }
        }
        let turn = this.turns.get(i);
        if (turn === undefined) {
          turn = fresh ? { by: 0, lead: 0 } : turnOf(from, playAt(play, t0).frame);
          this.turns.set(i, turn);
        }
        segs.push({ seg: { kind: "play", t0, play, spot: ctx.spot, turn }, from: fresh ? null : from });
      } else {
        const cur = segs[segs.length - 1];
        if (cur.seg.kind === "play" && cur.seg.play.move.id === e.animation && cur.seg.play.stop === null) {
          cur.seg = { ...cur.seg, play: { ...cur.seg.play, stop: Math.max(e.at, cur.seg.play.start), cut: !!e.cut } };
        }
      }
    }
    if (mark === this.events.length) this.fold = compact(segs, lastSpot, mark, eventTime(this.events[mark - 1]));
    while (segs.length > 1 && segs[segs.length - 1].seg.t0 > upTo) segs.pop();
    return { segs, lastSpot };
  }

  private frameOf(entry: { seg: Segment; from: Frame | null }, t: number): Frame {
    const f = this.rawFrame(entry, t);
    return f.floor ? f : { ...f, rootY: (f.rootY ?? 0) + floorAt(f.x, f.y), floor: true };
  }

  private rawFrame(entry: { seg: Segment; from: Frame | null }, t: number): Frame {
    const { seg, from } = entry;
    let f: Frame;
    if (seg.kind === "idle") {
      const o = from ? { x: from.x, y: from.y, heading: from.heading } : seg.origin;
      f = standing(o.x, o.y, o.heading, t, standBody(t));
    } else if (seg.kind === "turn") {
      const goal = standing(seg.x, seg.y, seg.heading, t, standBody(t));
      const span = seg.t1 - seg.t0;
      const dt = t - seg.t0;
      const k = smooth(Math.min(1, dt / span));
      const base = seg.base ? this.rawFrame(seg.base, t) : from && dt < SEGMENT_BLEND ? blend(from, { ...goal, heading: from.heading }, smooth(dt / SEGMENT_BLEND)) : { ...goal, heading: seg.heading - seg.turn.by };
      const out = { ...lagged(base, -seg.turn.by * k), x: seg.x, y: seg.y };
      return from ? turnFeet(from, out, goal, (dt * SETTLE.seconds) / Math.min(SETTLE.seconds, span), seg.turn.lead) : out;
    } else if (seg.kind === "walk") {
      const p = plan(seg);
      const path = p.path;
      const k = Math.min(1, Math.max(0, (t - seg.t0) / (seg.t1 - seg.t0)));
      if (seg.teleport) {
        const end = seg.points[seg.points.length - 1];
        const there = k >= 0.5;
        const p = there ? end : seg.points[0];
        const heading = from ? from.heading : 0;
        f = standing(p.x, p.y, heading, t, standBody(t));
        f.opacity = smooth(there ? (k - 0.5) / 0.5 : 1 - k / 0.5);
        return f;
      }
      const h0 = from ? from.heading : undefined;
      if (k >= 1) {
        const end = walkAlong(path, path.length, t);
        f = standing(end.x, end.y, end.heading, t, standBody(t));
        if (seg.carry && t - seg.t1 < SEGMENT_BLEND) {
          const g = walkAlong(path, path.length, t, undefined, h0, undefined, undefined, p.speed, seg.carry);
          f = { ...blend(g, f, smooth((t - seg.t1) / SEGMENT_BLEND)), x: f.x, y: f.y, heading: f.heading };
        }
      } else {
        const d = p.at(k);
        const speed = p.speed;
        const free = walkAlong(path, d, t);
        let heading: number | undefined;
        if (h0 !== undefined) {
          const ref = pathTrack(path).at(0).heading;
          let first = wrap(ref - h0);
          if (first < -Math.PI + 0.05) first += Math.PI * 2;
          const delta = first + wrap(free.heading - ref);
          const span = Math.min(SEGMENT_BLEND + TURN_PER_RAD * Math.abs(delta), seg.t1 - seg.t0);
          if (t - seg.t0 < span) heading = h0 + delta * smooth((t - seg.t0) / span);
        }
        f = walkAlong(path, d, t, undefined, h0, heading, seg.carry ? undefined : from ? footPlants(from) : undefined, speed, seg.carry ?? undefined);
      }
    } else {
      f = playAt(seg.play, t).frame;
      if (from && from.opacity >= 1 && Math.abs(seg.turn.by) > TURN_MIN) {
        const dt = t - seg.t0;
        const span = SEGMENT_BLEND + TURN_PER_RAD * Math.abs(seg.turn.by);
        if (dt >= Math.max(span, SETTLE.seconds)) return f;
        const g = lagged(f, seg.turn.by * (1 - smooth(Math.min(1, dt / span))));
        const out = { ...(dt < SEGMENT_BLEND ? blend(from, g, smooth(dt / SEGMENT_BLEND)) : g) };
        if (f.planted) {
          out.x = f.x;
          out.y = f.y;
        }
        out.heading = g.heading;
        return turnFeet(from, out, f, dt, seg.turn.lead);
      }
    }
    // The tablet over a lap that brakes to its stand starts on the lap's own moving frame (its clock runs on into the
    // brake), so it is not blended from the still frame of its start: that held the root and the swinging arms back.
    if (from && t - seg.t0 < SEGMENT_BLEND && !(seg.kind === "walk" && seg.teleport) && !(seg.kind === "play" && brakes(seg.play))) {
      const b = from.opacity < 1 ? 1 : smooth((t - seg.t0) / SEGMENT_BLEND);
      const out = blend(from, f, b);
      if (seg.kind === "walk" || f.planted) {
        out.x = f.x;
        out.y = f.y;
        out.heading = f.heading;
      }
      if (f.planted) out.feet = f.feet;
      return settle(from, out, f, seg.kind === "play" ? t - seg.t0 : Infinity);
    }
    return seg.kind === "play" && from ? settle(from, f, f, t - seg.t0) : f;
  }

  // A play the server held under the tablet, made from what it sent (a screen that connects while the tablet is out).
  private heldFrom(b: NonNullable<TabletEvent["base"]>, from: Frame): Play {
    const m = move(b.animation);
    const ctx = { ...buildCtx(m, b.item, { x: from.x, y: from.y, heading: from.heading }, null, this.robot, this.back), book: b.book ?? null, board: b.board ?? null, dress: b.dress ?? null, track: b.track ?? null, dish: b.dish ?? null, walk: b.walk ?? null, started: b.start, ...(this.robot ? {} : { body: this.fitBody, build: this.build }) };
    return { move: b.walk && m.paced ? m.paced(b.walk) : m, ctx, start: b.start, stop: null, cut: false, seats: null, tv: null, board: b.board ?? null };
  }

  frameAt(t: number): Frame {
    const { segs } = this.segments(t);
    return this.frameOf(segs[segs.length - 1], t);
  }

  // The segment the actor is in at `t` and the one before it, for the screen's snap log.
  trail(t: number): { cur: SegmentInfo; prev: SegmentInfo | null } {
    const { segs } = this.segments(t);
    const n = segs.length;
    return { cur: infoOf(segs[n - 1].seg, t), prev: n > 1 ? infoOf(segs[n - 2].seg, segs[n - 1].seg.t0) : null };
  }

  // Every segment boundary up to `upTo`: where the rendered root was when the segment began (`from`) against
  // where the segment's own first frame puts it, and for walks the average speed the segment asks for.
  seams(upTo = Infinity): Seam[] {
    const { segs } = this.segments(upTo);
    const out: Seam[] = [];
    for (let k = 1; k < segs.length; k++) {
      const { seg, from } = segs[k];
      if (!from || seg.kind === "idle" || seg.kind === "turn") continue;
      const prev = infoOf(segs[k - 1].seg, seg.t0);
      if (seg.kind === "walk") {
        if (seg.teleport && !seg.bridge) continue;
        const length = pathOf(seg.points).length;
        const start = seg.points[0];
        out.push({ t0: seg.t0, kind: "walk", move: null, prev, gap: Math.hypot(start.x - from.x, start.y - from.y), speed: length / Math.max(seg.t1 - seg.t0, 1e-6), length, bridged: !!seg.bridge });
      } else {
        const f = playAt(seg.play, seg.t0).frame;
        out.push({ t0: seg.t0, kind: "play", move: seg.play.move.id, prev, gap: from.opacity < 1 ? 0 : Math.hypot(f.x - from.x, f.y - from.y), speed: 0, length: 0, bridged: false });
      }
    }
    return out;
  }

  playedBetween(from: number, to: number): { move: string; t: number }[] {
    const { segs } = this.segments(to);
    const out: { move: string; t: number }[] = [];
    for (let i = 1; i < segs.length; i++) {
      const seg = segs[i].seg;
      const next = i + 1 < segs.length ? segs[i + 1].seg.t0 : to;
      if (seg.kind === "play") {
        const end = Math.min(next, playEnd(seg.play) ?? Infinity, to);
        if (end > from && seg.t0 < to && end > seg.t0) out.push({ move: seg.play.move.id, t: (Math.max(seg.t0, from) + end) / 2 });
      } else if (seg.kind === "walk" || seg.kind === "turn") {
        const end = Math.min(next, seg.t1, to);
        if (end > from && seg.t0 < to && end > seg.t0) out.push({ move: "walk", t: (Math.max(seg.t0, from) + end) / 2 });
      }
    }
    return out;
  }

  at(t: number): ActorFrame {
    const { segs } = this.segments(t);
    const cur = segs[segs.length - 1];
    const f = this.frameOf(cur, t);
    const s = solve(f, this.fit, this.bendOf(cur, t));
    if (this.robot && f.eyes === undefined) s.eyes = segs.length > 1 ? 1 : 0;
    const items: ItemFx[] = [];
    const borrowed = new Map<string, ItemFx>();
    let phase: ActorFrame["phase"] = "idle";
    let id: string | null = null;
    for (let i = segs.length - 1; i >= 1; i--) {
      const seg = segs[i].seg;
      if (seg.kind !== "play" || !seg.spot) continue;
      const end = playEnd(seg.play);
      const stillLit = i === segs.length - 1 || (end !== null && t < end + AFTER_LIVE);
      if (!stillLit || items.some((x) => x.id === seg.spot!.id)) continue;
      // The tablet over a paused activity: the activity's item (the hammock's bed, the tent's bag, the café table's
      // order) sees that activity, still where it was held, so it keeps its state under the tablet.
      const under = seg.play.move.id === TABLET_MOVE ? seg.play.ctx.tablet?.held : null;
      if (under) {
        const hp = playAt(under.play, under.at);
        items.push({ ...restFx(t, this.robot), id: seg.spot.id, move: under.play.move.id, phase: hp.phase === "done" ? "idle" : hp.phase, t: hp.t, cycle: hp.cycle, k: hp.k, cut: false, stopped: null, after: 0, lit: hp.lit, seats: under.play.seats ?? null, tv: under.play.tv ?? null, board: under.play.board ?? null, dress: under.play.ctx.dress ?? null, walk: under.play.ctx.walk ?? null, dish: under.play.ctx.dish ?? null, started: under.play.start, origin: under.play.start - (under.play.offset ?? 0), actor: i === segs.length - 1 ? s : null, body: under.play.ctx.body, build: under.play.ctx.build });
        continue;
      }
      const pf = playAt(seg.play, t);
      const m = seg.play.move;
      const general = m.group === "general";
      const flash = m.id === "error" && t - seg.t0 < FLASH_SECONDS ? Math.sin(((t - seg.t0) / FLASH_SECONDS) * Math.PI) : 0;
      const lock = m.id === "approval" && pf.phase !== "done" && (i === segs.length - 1 || (end !== null && t < end)) ? 1 : 0;
      if (borrows(m)) {
        const lit = general ? 0 : i === segs.length - 1 ? pf.lit : 0;
        const prev = borrowed.get(seg.spot.id) ?? { ...restFx(t, this.robot), id: seg.spot.id };
        borrowed.set(seg.spot.id, { ...prev, flash: Math.max(prev.flash, flash), lock: Math.max(prev.lock, lock), lit: Math.max(prev.lit, lit) });
        continue;
      }
      items.push({
        id: seg.spot.id,
        move: general && m.item === null ? null : m.id,
        phase: pf.phase === "done" ? "idle" : pf.phase,
        t: pf.t,
        cycle: pf.cycle,
        k: pf.k,
        cut: pf.cut,
        stopped: pf.stopped,
        after: pf.after,
        lit: general ? 0 : i === segs.length - 1 ? pf.lit : 0,
        seats: seg.play.seats ?? null,
        tv: seg.play.tv ?? null,
        board: seg.play.board ?? null,
        dress: seg.play.ctx.dress ?? null,
        walk: seg.play.ctx.walk ?? null,
        dish: seg.play.ctx.dish ?? null,
        started: seg.play.start,
        origin: seg.play.start - (seg.play.offset ?? 0),
        loopAt: seg.play.start + Math.max(0, m.enter - (seg.play.skip ? m.enter : 0) - (seg.play.offset ?? 0)),
        enter: m.enter,
        flash,
        lock,
        actor: i === segs.length - 1 ? s : null,
        body: seg.play.ctx.body,
        build: seg.play.ctx.build,
        time: t,
        robot: this.robot,
      });
      // A trip between places (a walkOut move with stops, such as the camp's cooler drinks) works at each of its
      // stops in turn: every stop's item sees the same play, so the cooler's lid and stock follow the hand there.
      if (keepsHeld(m)) {
        const own = items[items.length - 1];
        for (const stop of seg.play.ctx.stops) if (stop && !items.some((x) => x.id === stop.id)) items.push({ ...own, id: stop.id, lit: 0 });
      }
    }
    for (const [key, b] of borrowed) {
      const own = items.findIndex((x) => x.id === key);
      if (own < 0) items.push(b);
      else items[own] = { ...items[own], flash: Math.max(items[own].flash, b.flash), lock: Math.max(items[own].lock, b.lock), lit: Math.max(items[own].lit, b.lit) };
    }
    if (cur.seg.kind === "turn" || (cur.seg.kind === "walk" && t < cur.seg.t1)) phase = "walking";
    else if (cur.seg.kind === "walk") phase = "idle";
    else if (cur.seg.kind === "play") {
      const pf = playAt(cur.seg.play, t);
      phase = pf.phase;
      id = cur.seg.play.move.id;
    }
    return { ...s, phase, move: id, items, frame: f, worn: wornAt(segs, t) };
  }
}

function wornAt(segs: Entry[], t: number): Dressed | null {
  for (let i = segs.length - 1; i >= 1; i--) {
    const seg = segs[i].seg;
    if (seg.kind !== "play" || !seg.play.ctx.dress?.beats.length) continue;
    const put = beatsPut(seg.play, t);
    if (put > 0) return seg.play.ctx.dress.beats[put - 1].look;
  }
  return null;
}
