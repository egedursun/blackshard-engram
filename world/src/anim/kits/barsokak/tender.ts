import type { Vec3 } from "../../../character/pose";
import type { Drink } from "../../../items/drinks";
import type { Placement } from "../../../items/spec";
import { forwardOf, rightOf, type Point } from "../../../layout";
import type { Frame, Held } from "../../frame";
import { bodyRot, inHand } from "../../face";
import { nudge } from "../../stance";
import { counterGeo, glassGrip, prepFrame, timeline, type BarGeo, type Beat } from "../bar/common";
import { drinkKind } from "../bar/moves";
import { prepBeats } from "../bar/rituals";
import { BAR } from "../../../items/bar";
import { clamp01, reachTo, smooth, stand, step } from "../private/util";
import { sm } from "../salon/common";
import type { Spot } from "../types";
import { SEAT_BAR, TENDER } from "./plan";
import { STEADY, steadied } from "../../play";

// Kafe sokak's bartender: a robot behind the bar that makes every drink with the house bar's own ritual (the same
// beats, tools and bottles as the engram's at home, prepBeats), then picks the glass up from the serve point, walks
// the bar line, steps up to the counter and sets it down in front of the guest's stool, or on the pass for the waiter
// to take to a high table. Every frame is a pure function of time; the same drink takes the same time every time.

// The station as the house bar's rituals see it: its stations, under-counter shelf and stand, and the bottles on the
// shelf behind (the house shelf model, so its slots are the house bar's).
export function stationGeo(s: Spot, shelf: Placement | null): BarGeo {
  const c = counterGeo(s, shelf);
  const zero = (): Vec3 => [0, 0, 0];
  return { ...c, s, seat: { x: s.stand.x, y: s.stand.y, heading: s.look, height: BAR.stool.seat }, front: s.look, aside: s.stand, guest: zero(), path: [], shelf };
}

const beatCache = new Map<string, Beat[]>();

export function tenderBeats(g: BarGeo, d: Drink): Beat[] {
  const key = `${g.s.id}:${d.id}`;
  const hit = beatCache.get(key);
  if (hit) return hit;
  const b = prepBeats(g, d);
  beatCache.set(key, b);
  return b;
}

export function tenderPrep(g: BarGeo, d: Drink): number {
  return timeline(tenderBeats(g, d)).total;
}

// Where a glass is set down and how it is turned there: its base point, the point on the bar line the bartender sets
// it from (facing the counter), and its world yaw (the seat's facing at a stool, the waiter's carrying yaw on the pass).
export type Delivery = { at: Vec3; from: Point; yaw: number };

export function homeOf(g: BarGeo): Point {
  return g.s.stand;
}

// The point on the bar line opposite a glass's spot, stepped up towards the counter.
export function deliveryOf(g: BarGeo, at: Vec3, yaw: number): Delivery {
  const h = g.s.look;
  const r = rightOf(h);
  const home = homeOf(g);
  const along = (at[0] - home.x) * r.x + (at[2] - home.y) * r.y;
  const f = forwardOf(h);
  return { at, from: { x: home.x + r.x * along + f.x * TENDER.front, y: home.y + r.y * along + f.y * TENDER.front }, yaw };
}

function lineOf(g: BarGeo, del: Delivery): Point {
  const f = forwardOf(g.s.look);
  return { x: del.from.x - f.x * TENDER.front, y: del.from.y - f.y * TENDER.front };
}

// The walk from the station to the delivery point on the line (turns in place included), and back.
export function turnTime(from: number, to: number): number {
  const gap = Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
  return gap < 1e-3 ? 0 : 0.3 + (0.5 * gap) / Math.PI;
}

function walkPlan(g: BarGeo, a: Point, b: Point): { dir: number; turn: number; walk: number; total: number } {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < 1e-3) return { dir: g.s.look, turn: 0, walk: 0, total: 0 };
  const dir = Math.atan2(b.x - a.x, b.y - a.y);
  const turn = turnTime(g.s.look, dir);
  const walk = d / TENDER.speed;
  return { dir, turn, walk, total: turn * 2 + walk };
}

export function moveSeconds(g: BarGeo, del: Delivery): number {
  return walkPlan(g, homeOf(g), lineOf(g, del)).total;
}

// The bartender walking from `a` to `b` on the line, `u` seconds in: turn to the walk, walk, turn back to the counter.
function walking(g: BarGeo, a: Point, b: Point, u: number, t: number): Frame {
  const p = walkPlan(g, a, b);
  const H = g.s.look;
  if (p.total === 0) return stand(b, H, t);
  if (u < p.turn) return step(stand(a, H, t), stand(a, p.dir, t), u / p.turn);
  if (u < p.turn + p.walk) return step(stand(a, p.dir, t), stand(b, p.dir, t), (u - p.turn) / p.walk);
  return step(stand(b, p.dir, t), stand(b, H, t), Math.min(1, (u - p.turn - p.walk) / Math.max(1e-6, p.turn)));
}

const ELBOW: Vec3 = [-1, -0.6, 0.1];

function carryAt(f: Frame): Vec3 {
  const C = TENDER.carry;
  const r = rightOf(f.heading);
  const fw = forwardOf(f.heading);
  return [f.x + r.x * -C.side + fw.x * C.out, C.up, f.y + r.y * -C.side + fw.y * C.out];
}

function gripOf(d: Drink, base: Vec3): Vec3 {
  return [base[0], base[1] + glassGrip(d.glass).grip[1], base[2]];
}

// The glass in the right hand at `hand`, turned to the world yaw `yaw`.
function inRight(f: Frame, d: Drink, hand: Vec3, yaw: number, level = 1): Held {
  const h = inHand(glassGrip(d.glass), hand, f.heading, [0, yaw - f.heading, 0]);
  return { kind: drinkKind(d, level), hand: "R", opacity: 1, at: h.at, rot: bodyRot(h, f.heading) };
}

export function standingGlass(d: Drink, at: Vec3, yaw: number, heading: number, level = 1, opacity = 1): Held {
  return { kind: drinkKind(d, level), hand: null, opacity, at, rot: [0, yaw - heading, 0] };
}

function lean(f: Frame, k: number): Frame {
  if (k <= 0) return f;
  nudge(f.body, "spine", TENDER.lean * k);
  nudge(f.body, "chest", TENDER.lean * 0.5 * k);
  nudge(f.body, "head", -TENDER.lean * 0.3 * k);
  return f;
}

// The ritual, with the glass that is being made standing turned to the yaw it will be set down at (a glass is round
// until the garnish goes on, so only the standing glass is turned).
// Its gaze and its arms' hand-over channels are low-passed in ritual time, as the house bar's are for the engram
// (play.ts steadied).
export function prepAt(g: BarGeo, d: Drink, s: number, yaw: number): Frame {
  const beats = tenderBeats(g, d);
  const raw = prepFrame(beats, s);
  const f = steadied(raw, Math.max(0, s), (n) => {
    const at = prepFrame(beats, n * STEADY.step);
    return { look: at.look, hands: at.hands };
  });
  f.held = f.held.map((h) => (h.hand === null && /^bar\.(drink|glass)\./.test(h.kind) ? { ...h, rot: [0, yaw - f.heading, 0] } : h));
  return f;
}

export type TenderFrame = { frame: Frame; busy: boolean; carrying: boolean; set: Held[] };

// The serve after the ritual, `u` seconds after the drink is ready: wait at the station so the delivery takes the fixed
// budget, pick the glass up, walk, step up, set it down and let go, step back and walk home.
export function serveAfter(g: BarGeo, d: Drink, del: Delivery, u: number, t: number): TenderFrame {
  const T = TENDER;
  const home = homeOf(g);
  const H = g.s.look;
  const serve = g.station("serve");
  const line = lineOf(g, del);
  const move = moveSeconds(g, del);
  const wait = T.budget - move;
  const glassServe = (f: Frame) => standingGlass(d, serve, del.yaw, f.heading);
  const done = prepAt(g, d, tenderPrep(g, d), del.yaw);
  if (u < wait) {
    const f = stand(home, H, t);
    f.held = [glassServe(f)];
    return { frame: blendTo(done, f, u), busy: true, carrying: false, set: [] };
  }
  const p = u - wait;
  if (p < T.pick) {
    const f = stand(home, H, t);
    const k = p / T.pick;
    if (k < 0.45) {
      reachTo(f, "R", gripOf(d, serve), smooth(k / 0.45), { elbow: ELBOW });
      f.held = [glassServe(f)];
    } else {
      const hand = mixV(gripOf(d, serve), carryAt(f), sm(k, 0.5, 1));
      reachTo(f, "R", hand, 1, { elbow: ELBOW });
      f.held = [inRight(f, d, hand, del.yaw)];
    }
    return { frame: f, busy: true, carrying: k >= 0.45, set: [] };
  }
  const yawRel = del.yaw - H;
  const carried = (f: Frame) => {
    const hand = carryAt(f);
    reachTo(f, "R", hand, 1, { elbow: ELBOW });
    f.held = [inRight(f, d, hand, f.heading + yawRel)];
    return f;
  };
  const q = p - T.pick;
  if (q < move) return { frame: carried(walking(g, home, line, q, t)), busy: true, carrying: true, set: [] };
  const r = q - move;
  if (r < T.step) return { frame: carried(step(stand(line, H, t), stand(del.from, H, t), r / T.step)), busy: true, carrying: true, set: [] };
  const v = r - T.step;
  if (v < T.place) {
    const f = lean(stand(del.from, H, t), sm(v, 0, 0.5) * (1 - sm(v, T.hand + 0.15, T.place)));
    const carry = carryAt(stand(del.from, H, t));
    const over: Vec3 = [del.at[0], del.at[1] + glassGrip(d.glass).grip[1] + 0.07, del.at[2]];
    if (v < T.hand) {
      const hand = v < 0.5 ? mixV(carry, over, sm(v, 0, 0.5)) : mixV(over, gripOf(d, del.at), sm(v, 0.5, T.set));
      reachTo(f, "R", hand, 1, { elbow: ELBOW });
      f.held = [inRight(f, d, hand, del.yaw)];
      return { frame: f, busy: true, carrying: true, set: [] };
    }
    const off = sm(v, T.hand, T.place);
    const hand: Vec3 = [del.at[0], del.at[1] + glassGrip(d.glass).grip[1] + 0.05 * off, del.at[2]];
    reachTo(f, "R", hand, 1 - off, { elbow: ELBOW });
    f.held = [];
    return { frame: f, busy: true, carrying: false, set: [standingGlass(d, del.at, del.yaw, 0)] };
  }
  const w = v - T.place;
  if (w < T.step) return { frame: step(stand(del.from, H, t), stand(line, H, t), w / T.step), busy: true, carrying: false, set: [standingGlass(d, del.at, del.yaw, 0)] };
  const back = w - T.step;
  if (back < move) return { frame: walking(g, line, home, back, t), busy: true, carrying: false, set: [standingGlass(d, del.at, del.yaw, 0)] };
  return { frame: stand(home, H, t), busy: false, carrying: false, set: [standingGlass(d, del.at, del.yaw, 0)] };
}

// The ritual's last pose eases into the bartender's own standing pose over the first moments of the wait, holding the
// root and the glass where they are.
function blendTo(from: Frame, to: Frame, u: number): Frame {
  const k = clamp01(u / 0.6);
  if (k >= 1) return to;
  const f = step(from, to, k);
  f.held = to.held;
  return f;
}

function mixV(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// The time from the drink being ready to the bartender being back at the station.
export function serveSeconds(g: BarGeo, del: Delivery): number {
  return TENDER.budget + TENDER.pick + TENDER.step * 2 + TENDER.place + moveSeconds(g, del);
}

// Clearing a glass the guest left at a stool: walk over, step up, take it, step back, walk home and put it in the glass
// washer under the counter, where it goes out of sight below the top.
export function clearSeconds(g: BarGeo, del: Delivery): number {
  const C = TENDER.clear;
  return moveSeconds(g, del) * 2 + TENDER.step * 2 + C.pick + C.sink;
}

export function clearFrame(g: BarGeo, d: Drink, del: Delivery, level: number, u: number, t: number): TenderFrame {
  const T = TENDER;
  const C = T.clear;
  const home = homeOf(g);
  const H = g.s.look;
  const line = lineOf(g, del);
  const move = moveSeconds(g, del);
  const left = (f: Frame) => standingGlass(d, del.at, del.yaw, f.heading, level);
  if (u < move) {
    const f = walking(g, home, line, u, t);
    f.held = [left(f)];
    return { frame: f, busy: true, carrying: false, set: [] };
  }
  let r = u - move;
  if (r < T.step) {
    const f = step(stand(line, H, t), stand(del.from, H, t), r / T.step);
    f.held = [left(f)];
    return { frame: f, busy: true, carrying: false, set: [] };
  }
  r -= T.step;
  const yawRel = del.yaw - H;
  const carried = (f: Frame) => {
    const hand = carryAt(f);
    reachTo(f, "R", hand, 1, { elbow: ELBOW });
    f.held = [inRight(f, d, hand, f.heading + yawRel, level)];
    return f;
  };
  if (r < C.pick) {
    const f = lean(stand(del.from, H, t), sm(r, 0, 0.4) * (1 - sm(r, 0.8, C.pick)));
    const grip = gripOf(d, del.at);
    if (r < 0.55) {
      reachTo(f, "R", grip, smooth(r / 0.55), { elbow: ELBOW });
      f.held = [left(f)];
      return { frame: f, busy: true, carrying: false, set: [] };
    }
    const hand = mixV(grip, carryAt(stand(del.from, H, t)), sm(r, 0.6, C.pick));
    reachTo(f, "R", hand, 1, { elbow: ELBOW });
    f.held = [inRight(f, d, hand, del.yaw, level)];
    return { frame: f, busy: true, carrying: true, set: [] };
  }
  r -= C.pick;
  if (r < T.step) return { frame: carried(step(stand(del.from, H, t), stand(line, H, t), r / T.step)), busy: true, carrying: true, set: [] };
  r -= T.step;
  if (r < move) return { frame: carried(walking(g, line, home, r, t)), busy: true, carrying: true, set: [] };
  r -= move;
  // Into the washer under the counter: the glass goes down below the top and is gone with the hand coming back.
  const f = lean(stand(home, H, t), sm(r, 0, 0.4) * (1 - sm(r, 0.8, C.sink)));
  const under = g.under(0);
  const k = clamp01(r / C.sink);
  const carry = carryAt(stand(home, H, t));
  const hand = k < 0.6 ? mixV(carry, gripOf(d, under), sm(k, 0, 0.6)) : gripOf(d, under);
  reachTo(f, "R", hand, 1 - sm(k, 0.7, 1), { elbow: ELBOW });
  f.held = k < 0.65 ? [inRight(f, d, hand, del.yaw, level)] : [];
  return { frame: f, busy: k < 1, carrying: k < 0.65, set: [] };
}

export const TENDER_SEAT = SEAT_BAR;
