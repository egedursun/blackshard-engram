import type { Vec3 } from "../../../character/pose";
import { BAR, shelfSlots } from "../../../items/bar";
import { decorPlacements } from "../../../items/catalog";
import { toLocal, toWorld as placeToWorld } from "../../../items/place";
import type { Placement } from "../../../items/spec";
import type { GlassKind } from "../../../items/drinks";
import { BAR_LEVELS, BAR_PROP, GLASS, drinkKind, drinkOfKind, vesselTop } from "../../../fx/props/bar";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { restHands, toRoot, toWorld, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, type Aim, type Grip } from "../../face";
import { nudge } from "../../stance";
import { spotOf, type Seat } from "../kit";
import type { Ctx, Spot } from "../types";
import { clamp01, lookTo, pt, reachTo, smooth, stand, step, toCam } from "../private/util";

export const BAR_MOVE = {
  pick: 0.9,
  walk: 4.4,
  turn: 0.7,
  mount: 2.2,
  loop: 6.4,
  place: 1.4,
  rise: 1.8,
  back: 1.4,
  clear: 0.55,
  aside: 0.55,
  rest: { z: -0.285, lift: 0.004, hand: 0.075 },
  loopMarks: [0, 1.4, 2.4, 3.7, 4.7, 6.4],
  shelfGap: 0.34,
  slots: 3,
  elbowR: [-1, -0.6, 0.1] as Vec3,
  elbowL: [1, -0.6, 0.1] as Vec3,
  feet: { fwd: 0.18, spread: 0.11, floor: 0.3 },
  carry: { side: 0.2, up: 1.04, out: 0.3 },
  lean: 0.34,
  cutSettle: 0.3,
  cutPut: [0.35, 0.6] as [number, number],
  swivel: Math.PI / 4,
  swivelAt: 0.7,
  shoulder: { side: 0.16, ahead: 0.06 },
  settle: 0.66,
  reachLean: 0.14,
};

export const BAR_LIPS: Record<GlassKind, Aim> = {
  pint: { point: "mouth", axis: [0.3, 0.62, -0.72], up: [0.5, 0, -1] },
  wine: { point: "mouth", axis: [0.35, 0.7, -0.6], up: [0.5, 0, -1] },
  flute: { point: "mouth", axis: [0.3, 0.6, -0.74], up: [0.5, 0, -1] },
  rocks: { point: "mouth", axis: [0.3, 0.68, -0.66], up: [0.5, 0, -1] },
  highball: { point: "mouth", axis: [0.3, 0.62, -0.72], up: [0.5, 0, -1] },
  martini: { point: "mouth", axis: [0.3, 0.74, -0.6], up: [0.5, 0, -1] },
  coupe: { point: "mouth", axis: [0.3, 0.74, -0.6], up: [0.5, 0, -1] },
  margarita: { point: "mouth", axis: [0.3, 0.74, -0.6], up: [0.5, 0, -1] },
  sake: { point: "mouth", axis: [0.3, 0.6, -0.74], up: [0.5, 0, -1] },
  shot: { point: "mouth", axis: [0.3, 0.56, -0.78], up: [0.5, 0, -1] },
};

export function glassGrip(kind: GlassKind): Grip {
  const d = GLASS[kind];
  return { tip: [0, vesselTop(kind), -d.rim], axis: [0, 1, 0], up: [0, 0, -1], grip: [0, d.grip, 0] };
}

const toolGrip = (y: number, top: number): Grip => ({ tip: [0, top, 0], axis: [0, 1, 0], up: [0, 0, -1], grip: [0, y, 0] });

export const TOOL_GRIP: Record<string, Grip> = {
  "bar.shaker": toolGrip(BAR_PROP.shaker.grip, BAR_PROP.shaker.h + BAR_PROP.shaker.cap),
  "bar.mixing": toolGrip(BAR_PROP.mixing.grip, BAR_PROP.mixing.h),
  "bar.spoon": toolGrip(BAR_PROP.spoon.grip, BAR_PROP.spoon.len),
  "bar.muddler": toolGrip(BAR_PROP.muddler.grip, BAR_PROP.muddler.len),
  "bar.scoop": toolGrip(BAR_PROP.scoop.grip, BAR_PROP.scoop.len),
  "bar.bottle": toolGrip(BAR_PROP.bottle.grip, BAR_PROP.bottle.lip),
  "bar.wine_bottle": toolGrip(BAR_PROP.bottle.grip, BAR_PROP.bottle.lip),
  "bar.beer_bottle": toolGrip(BAR_PROP.beer.grip, BAR_PROP.beer.lip),
  "bar.champagne": toolGrip(BAR_PROP.champagne.grip, BAR_PROP.champagne.lip),
  "bar.jug": toolGrip(BAR_PROP.jug.grip, BAR_PROP.jug.h),
};

export type Side = "L" | "R";

export type Root = { p: Point; heading: number; lean?: number };

export type PropIn = { kind: string; grip: Grip; tilt?: number };

export type Beat = {
  dur: number;
  root?: Root;
  R?: Vec3 | null;
  L?: Vec3 | null;
  look?: Vec3 | null;
  inR?: PropIn | null;
  inL?: PropIn | null;
  osc?: (k: number, t: number) => { R?: Vec3; L?: Vec3 };
  glass?: { kind: string; at: Vec3 } | null;
  bottle?: number | null;
  tag?: string;
};

export type Slot = { at: Vec3; root: Root; index: number; kind: string };

export type BarGeo = {
  s: Spot;
  H: number;
  station: (k: keyof typeof BAR.station, dy?: number, dx?: number, dz?: number) => Vec3;
  under: (dx: number) => Vec3;
  counter: (dx?: number) => Root;
  slot: (n: number, kind: string) => Slot;
  seat: Seat;
  front: number;
  aside: Point;
  guest: Vec3;
  path: Point[];
  shelf: Placement | null;
};

function localOf(s: Spot, p: Point): { x: number; z: number } {
  return { x: toLocal(s.place, p.x, p.y)[0], z: toLocal(s.place, p.x, p.y)[1] };
}

function worldOf(s: Spot, x: number, z: number): Point {
  const w = placeToWorld(s.place, x, z);
  return pt(w[0], w[1]);
}

export function shelfOf(s: Spot): Placement | null {
  const all = decorPlacements().filter((d) => d.kind === "bar rafi");
  let best: Placement | null = null;
  let gap = Infinity;
  for (const d of all) {
    const g = Math.hypot(d.x - s.place.x, d.z - s.place.z);
    if (g < gap) {
      gap = g;
      best = d;
    }
  }
  return best && gap < 4 ? best : null;
}

const geoCache = new Map<string, BarGeo>();

// The working side of a counter: its height, its stations, the shelf behind under the bartender's reach and the
// bottle slots on it nearest the stand first. Shared by the house bar (geoOf) and Kafe sokak's bartender.
export type CounterGeo = Pick<BarGeo, "H" | "station" | "under" | "counter" | "slot">;

export function counterGeo(s: Spot, shelf: Placement | null): CounterGeo {
  const H = BAR.counterH;
  const st = localOf(s, s.stand);
  const station = (k: keyof typeof BAR.station, dy = 0, dx = 0, dz = 0): Vec3 => s.model(BAR.station[k].x + dx, H + dy, BAR.station[k].z + dz);
  const under = (dx: number): Vec3 => s.model(BAR.station.serve.x + dx, BAR.under.y, BAR.under.z);
  const counter = (dx = 0): Root => ({ p: worldOf(s, st.x + dx, st.z), heading: s.look });
  const slots: Slot[] = (shelf ? shelfSlots(shelf.w, shelf.d) : []).map((b, index) => {
    const w = placeToWorld(shelf!, b.x, b.z);
    const front = placeToWorld(shelf!, b.x, shelf!.d / 2 + BAR_MOVE.shelfGap);
    const heading = Math.atan2(w[0] - front[0], w[1] - front[1]);
    return { at: [w[0], b.y, w[1]] as Vec3, root: { p: pt(front[0], front[1]), heading }, index, kind: b.kind };
  });
  slots.sort((a, b) => Math.hypot(a.root.p.x - s.stand.x, a.root.p.y - s.stand.y) - Math.hypot(b.root.p.x - s.stand.x, b.root.p.y - s.stand.y));
  const fallback = (n: number, kind: string): Slot => ({ at: s.model(st.x + n * 0.2, 1.1, st.z + 0.6), root: { p: worldOf(s, st.x + n * 0.2, st.z + 0.2), heading: s.look + Math.PI }, index: -1, kind });
  const slot = (n: number, kind: string): Slot => {
    const fit = slots.filter((x) => x.kind === kind);
    return fit.length ? fit[n % Math.min(fit.length, BAR_MOVE.slots)] : fallback(n, kind);
  };
  return { H, station, under, counter, slot };
}

export function geoOf(s: Spot): BarGeo {
  const hit = geoCache.get(s.id);
  if (hit && hit.s === s) return hit;
  const shelf = shelfOf(s);
  const { H, station, under, counter, slot } = counterGeo(s, shelf);
  const st = localOf(s, s.stand);
  const alt = s.alt!;
  const front = alt.look;
  const seat: Seat = { x: alt.pose.x, y: alt.pose.y, heading: toCam(front, BAR_MOVE.swivel), height: BAR.stool.seat, feet: BAR_MOVE.feet.fwd };
  const sl = localOf(s, pt(seat.x, seat.y));
  const right = rightOf(seat.heading);
  const fwd = forwardOf(seat.heading);
  const R = BAR_MOVE.shoulder;
  const shoulder = localOf(s, pt(seat.x + right.x * R.side + fwd.x * R.ahead, seat.y + right.y * R.side + fwd.y * R.ahead));
  const half = s.place.w / 2;
  const endX = sl.x > 0 ? half + BAR_MOVE.clear : -half - BAR_MOVE.clear;
  const aside = worldOf(s, sl.x + Math.sign(endX - sl.x) * BAR_MOVE.aside, sl.z);
  const guest = s.model(shoulder.x, H + BAR_MOVE.rest.lift, BAR_MOVE.rest.z);
  const path = [s.stand, worldOf(s, endX, st.z), worldOf(s, endX, sl.z), aside];
  const g: BarGeo = { s, H, station, under, counter, slot, seat, front, aside, guest, path, shelf };
  geoCache.set(s.id, g);
  return g;
}

export function barGeo(ctx: Ctx): BarGeo {
  return geoOf(spotOf(ctx));
}

export function timeline(beats: Beat[]): { at: number[]; total: number } {
  const at = [0];
  for (const b of beats) at.push(at[at.length - 1] + b.dur);
  return { at, total: at[at.length - 1] };
}

type End = { root: Root; R: Vec3 | null; L: Vec3 | null; look: Vec3 | null; inR: PropIn | null; inL: PropIn | null; glass: Beat["glass"]; bottle: number | null };

const resolved = new WeakMap<Beat[], End[]>();

function ends(beats: Beat[]): End[] {
  const hit = resolved.get(beats);
  if (hit) return hit;
  const out: End[] = [];
  let cur: End = { root: beats[0].root!, R: null, L: null, look: null, inR: null, inL: null, glass: null, bottle: null };
  for (const b of beats) {
    cur = {
      root: b.root ?? cur.root,
      R: b.R !== undefined ? b.R : cur.R,
      L: b.L !== undefined ? b.L : cur.L,
      look: b.look !== undefined ? b.look : cur.look,
      inR: b.inR !== undefined ? b.inR : cur.inR,
      inL: b.inL !== undefined ? b.inL : cur.inL,
      glass: b.glass !== undefined ? b.glass : cur.glass,
      bottle: b.bottle !== undefined ? b.bottle : cur.bottle,
    };
    out.push(cur);
  }
  resolved.set(beats, out);
  return out;
}

export type Sample = End & { prev: End; k: number; tag: string | null; beat: number; oscR: Vec3 | null; oscL: Vec3 | null };

export function sampleAt(beats: Beat[], t: number): Sample {
  const e = ends(beats);
  const { at } = timeline(beats);
  let i = 0;
  while (i < beats.length - 1 && t >= at[i + 1]) i++;
  const k = clamp01((t - at[i]) / Math.max(1e-6, beats[i].dur));
  const end = e[i];
  const prev: End = i === 0 ? { ...end, R: null, L: null, inR: null, inL: null } : e[i - 1];
  const osc = beats[i].osc?.(k, t - at[i]) ?? {};
  return { ...end, prev, k, tag: beats[i].tag ?? null, beat: i, oscR: osc.R ?? null, oscL: osc.L ?? null };
}

function rootFrame(r: Root, t: number): Frame {
  const f = stand(r.p, r.heading, t);
  if (r.lean) {
    nudge(f.body, "spine", r.lean);
    nudge(f.body, "chest", r.lean * 0.5);
    nudge(f.body, "head", -r.lean * 0.3);
  }
  return f;
}

function moved(a: Root, b: Root): boolean {
  const turn = Math.abs(Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)));
  return Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) > 1e-4 || turn > 1e-4 || (a.lean ?? 0) !== (b.lean ?? 0);
}

export function restHand(f: Frame, side: Side): Vec3 {
  const p = restHands(f)[side].p;
  return [p[0], p[1] + (f.rootY ?? 0), p[2]];
}

function lerp(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function propHeld(f: Frame, p: PropIn, side: Side, handAt: Vec3, tilt: number): Held {
  const h = inHand(p.grip, handAt, f.heading, [0, 0, side === "R" ? -tilt : tilt]);
  return { kind: p.kind, hand: side, opacity: 1, at: h.at, rot: bodyRot(h, f.heading) };
}

export function standingOn(kind: string, at: Vec3, heading: number): Held {
  return { kind, hand: null, opacity: 1, at, rot: [0, -heading, 0] };
}

export function elbowOf(side: Side): Vec3 {
  return side === "R" ? BAR_MOVE.elbowR : BAR_MOVE.elbowL;
}

export const FILLING = new Set(["pour", "fill"]);

function filling(sm: Sample, kind: string, was: string | undefined): string {
  const d = drinkOfKind(kind);
  if (!d || !sm.tag || !FILLING.has(sm.tag) || was === kind) return kind;
  return drinkKind(d, Math.max(1 / BAR_LEVELS, sm.k));
}


export function prepFrame(beats: Beat[], t: number): Frame {
  const sm = sampleAt(beats, t);
  const a = rootFrame(sm.prev.root, t);
  const b = rootFrame(sm.root, t);
  const f = moved(sm.prev.root, sm.root) ? step(a, b, sm.k) : b;
  const q = smooth(sm.k);
  const held: Held[] = [];
  for (const side of ["R", "L"] as const) {
    const ra = side === "R" ? sm.prev.R : sm.prev.L;
    const rb = side === "R" ? sm.R : sm.L;
    const pa = ra ?? restHand(a, side);
    const pb = rb ?? restHand(b, side);
    const qp = ra && !rb ? smooth(clamp01(sm.k / 0.75)) : q;
    const local = lerp(toRoot(a, pa), toRoot(b, pb), qp);
    const o = side === "R" ? sm.oscR : sm.oscL;
    const base = toWorld(f, local);
    const p: Vec3 = o ? [base[0] + o[0], base[1] + o[1], base[2] + o[2]] : base;
    const w = ra && rb ? 1 : ra ? 1 - smooth(clamp01((sm.k - 0.72) / 0.28)) : rb ? smooth(clamp01(sm.k / 0.4)) : 0;
    if (w > 1e-3) reachTo(f, side, p, w, { elbow: elbowOf(side) });
    const prop = side === "R" ? sm.inR : sm.inL;
    const was = side === "R" ? sm.prev.inR : sm.prev.inL;
    if (prop) {
      const ta = was?.kind === prop.kind ? (was.tilt ?? 0) : (prop.tilt ?? 0);
      held.push(propHeld(f, { ...prop, kind: filling(sm, prop.kind, was?.kind) }, side, p, ta + ((prop.tilt ?? 0) - ta) * q));
    }
  }
  if (sm.glass) held.push(standingOn(filling(sm, sm.glass.kind, sm.prev.glass?.kind), sm.glass.at, f.heading));
  const look = sm.look ?? sm.prev.look;
  if (look) lookTo(f, sm.prev.look && sm.look ? lerp(sm.prev.look, sm.look, q) : look, 0.8);
  f.held = held;
  return f;
}

export function towards(r: Root, right: number, fwd: number, up: number, from: Vec3): Vec3 {
  const rr = rightOf(r.heading);
  const ff = forwardOf(r.heading);
  return [from[0] + rr.x * right + ff.x * fwd, from[1] + up, from[2] + rr.y * right + ff.y * fwd];
}
