import type { Vec3 } from "../../../../character/pose";
import { BASKET, basketCaddyX, basketToolZ } from "../../../../items/chores";
import { LINEN } from "../../../../fx/props/chores/linen";
import { headingOf, type Point } from "../../../../layout";
import type { Frame } from "../../../frame";
import { angleLerp } from "../../../path";
import { copiesOf, nearestOf, walkRoute } from "../../../spots";
import { roomBox } from "../../../../house";
import { route } from "../../../../nav";
import { easedWalk, pathOf, walkSeconds } from "../../kit";
import { crouchBody, plantedFeet } from "../../../stance";
import { spotOf } from "../../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../../types";
import { bow, pivot } from "../../salon/common";
import { clamp01, fadeHeld, lookTo, pt, seg, smooth, stand, step } from "../../private/util";
import { COMMON, cutStand, hinge, hump, local, mix, reachTo, rounded, seamed, settled, shown } from "./common";

export const SCRUB = {
  reachIn: 0.12,
  gap: 0.42,
  quarter: 0.45,
  corner: 0.55,
  stoop: { bow: 1.9, knees: 0.35, turn: 1 },
  shelfUp: 0.02,
  glass: 0.03,
  hold: { R: [0.18, 1.02, 0.22] as Vec3, L: [-0.18, 1.02, 0.22] as Vec3 },
  aim: { side: 0.12, y: 1.32, out: 0.27 },
  upper: { y: 1.32, side: 0.12, r: 0.09, turns: 4 },
  lower: { y: 0.98, side: 0.3, r: 0.08, turns: 3, crouch: 0, bow: 2.2, lean: 0.1, back: 0.32 },
  pass: { y: 1.08, out: 0.3, gap: 0.05, over: 0.04, meet: 0.4, hand: 0.6 },
  clear: 0.03,
  loop: 6.4,
  loopMarks: [0, 0.4, 2.8, 3.4, 5.4, 6.4],
  squirts: 2,
  stepLift: 0.06,
  turnBack: 0.15,
  exitBlend: 0.05,
  marks: { stepIn: 0.7, grab: 0.8, lift: 0.6, turn: 0.6, pivot: 0.8, raise: 0.6, spray: 1.5, swap: 0.9, place: 0.9, stepOut: 0.6 },
};

const C = SCRUB;

function basketOf(): Spot {
  return copiesOf("laundry_basket")[0];
}

function showerOf(from: Point): Spot {
  return nearestOf("shower", from);
}

function inPoint(b: Spot): Point {
  const p = b.front(0, 0, C.reachIn, b.stand, b.look);
  return pt(p[0], p[2]);
}

function sides(sh: Spot): { at: Point; face: number }[] {
  const b = sh.box;
  const q = C.quarter;
  const cx = sh.stand.x < (b[0] + b[2]) / 2 ? b[0] + q : b[2] - q;
  const cy = sh.stand.y < (b[1] + b[3]) / 2 ? b[1] + q : b[3] - q;
  const d = C.gap;
  return [
    { at: pt(cx, b[1] - d), face: headingOf(0, 1) },
    { at: pt(cx, b[3] + d), face: headingOf(0, -1) },
    { at: pt(b[0] - d, cy), face: headingOf(1, 0) },
    { at: pt(b[2] + d, cy), face: headingOf(-1, 0) },
  ];
}

function scrubSide(sh: Spot): { at: Point; face: number } {
  const ok = sides(sh).filter((c) => {
    const r = walkRoute(sh.stand, c.at);
    const end = r[r.length - 1];
    return r.length >= 2 && Math.hypot(end.x - c.at.x, end.y - c.at.y) < 0.05 && reachable(c.at) && inRoom(sh, c.at);
  });
  return ok.reduce((a, c) => (Math.hypot(c.at.x - sh.stand.x, c.at.y - sh.stand.y) > Math.hypot(a.at.x - sh.stand.x, a.at.y - sh.stand.y) ? c : a), ok[0] ?? sides(sh)[0]);
}

function inRoom(sh: Spot, p: Point): boolean {
  const r = roomBox(sh.house.room);
  return p.x > r[0] && p.x < r[2] && p.y > r[1] && p.y < r[3];
}

function reachable(p: Point): boolean {
  const r = route([p.x, p.y], [p.x + 0.01, p.y]);
  return !!r;
}

function corner(sh: Spot, side: Point): Point {
  const b = sh.box;
  const w = C.corner;
  const x = side.x < b[0] ? b[0] - w : side.x > b[2] ? b[2] + w : sh.stand.x < (b[0] + b[2]) / 2 ? b[0] - w : b[2] + w;
  const y = side.y < b[1] ? b[1] - w : side.y > b[3] ? b[3] + w : sh.stand.y < (b[1] + b[3]) / 2 ? b[1] - w : b[3] + w;
  return pt(x, y);
}

function around(sh: Spot, from: Point, to: Point): Point[] {
  const c = corner(sh, scrubSide(sh).at);
  const r1 = walkRoute(from, c);
  const r2 = walkRoute(c, to);
  return [...r1, ...r2.slice(1)];
}

function turnAt(sh: Spot): Point {
  const c = { x: (sh.box[0] + sh.box[2]) / 2, y: (sh.box[1] + sh.box[3]) / 2 };
  const d = Math.hypot(sh.stand.x - c.x, sh.stand.y - c.y);
  return pt(sh.stand.x + ((sh.stand.x - c.x) / d) * C.turnBack, sh.stand.y + ((sh.stand.y - c.y) / d) * C.turnBack);
}

function toShower(b: Spot, sh: Spot): Point[] {
  return rounded(walkRoute(b.stand, turnAt(sh)));
}

function scrubPath(sh: Spot): Point[] {
  return rounded(around(sh, turnAt(sh), scrubSide(sh).at));
}

function backPath(b: Spot, sh: Spot): Point[] {
  const c = corner(sh, scrubSide(sh).at);
  return rounded([...walkRoute(scrubSide(sh).at, c), ...walkRoute(c, b.stand).slice(1)]);
}

const TO = walkSeconds(toShower(basketOf(), showerOf(basketOf().stand))) * COMMON.ease;
const WALK = walkSeconds(scrubPath(showerOf(basketOf().stand))) * COMMON.ease;
const BACK = walkSeconds(backPath(basketOf(), showerOf(basketOf().stand))) * COMMON.ease;
const M = C.marks;
const ENTER_SPANS = [M.stepIn, M.grab, M.lift, M.turn, TO, M.pivot, WALK, M.raise, M.spray, M.swap];
const ENTER_MARKS = ENTER_SPANS.reduce<number[]>((a, d) => [...a, a[a.length - 1] + d], [0]);
const EXIT_SPANS = [M.swap, M.turn, BACK, M.stepIn, M.place, M.stepOut];
const EXIT_MARKS = EXIT_SPANS.reduce<number[]>((a, d) => [...a, a[a.length - 1] + d], [0]);

export const CLEAN_ENTER = ENTER_MARKS[ENTER_MARKS.length - 1];
export const CLEAN_EXIT = EXIT_MARKS[EXIT_MARKS.length - 1];
export const CLEAN_MARKS = { enter: ENTER_MARKS, exit: EXIT_MARKS, walk: WALK };

type Geo = { b: Spot; sh: Spot; inAt: Point; at: Point; face: number; gap: number; spray: Vec3; brush: Vec3; caddy: number; to: Point[]; there: Point[]; back: Point[] };

const geos = new Map<string, Geo>();

function geo(ctx: Ctx): Geo {
  const b = spotOf(ctx);
  const sh = ctx.stops[1] && ctx.stops[1].kind === "shower" ? ctx.stops[1] : showerOf(b.stand);
  const key = `${b.id}>${sh.id}`;
  const hit = geos.get(key);
  if (hit) return hit;
  const g = build(b, sh);
  geos.set(key, g);
  return g;
}

function build(b: Spot, sh: Spot): Geo {
  const side = scrubSide(sh);
  const face = side.face;
  const z = basketToolZ(b.place.d);
  const top = BASKET.shelfY;
  const cx = basketCaddyX(b.place.w);
  const spray = b.model(cx, top, z + BASKET.spray.z);
  const brush = b.model(cx, top, z + BASKET.brush.z);
  const inAt = inPoint(b);
  const caddy = headingOf((spray[0] + brush[0]) / 2 - inAt.x, (spray[2] + brush[2]) / 2 - inAt.y);
  return { b, sh, inAt, at: side.at, face, gap: C.gap, spray, brush, caddy, to: toShower(b, sh), there: scrubPath(sh), back: backPath(b, sh) };
}

function sprayHeld(palm: Vec3, aim = 0, opacity = 1): Frame["held"][number] {
  const g = LINEN.spray.grip;
  return shown("spray_bottle", [palm[0], palm[1] - g[1], palm[2]], [-aim, 0, 0], opacity);
}

function brushHeld(f: Frame, palm: Vec3, onGlass: number, opacity = 1): Frame["held"][number] {
  const grip = LINEN.brush.grip[1];
  const fw = { x: Math.sin(f.heading), y: Math.cos(f.heading) };
  const lift = grip * (1 - onGlass);
  const ahead = grip * onGlass;
  return shown("scrub_brush", [palm[0] + fw.x * ahead, palm[1] - lift, palm[2] + fw.y * ahead], [(-Math.PI / 2) * onGlass, 0, 0], opacity);
}

function holdPair(f: Frame, sprayPalm: Vec3, brushPalm: Vec3, aim = 0, onGlass = 0): Frame {
  reachTo(f, "R", sprayPalm, 1, { elbow: [-1, -0.6, -0.2], wrist: [0, 0, 0.3] });
  reachTo(f, "L", brushPalm, 1, { elbow: [1, -0.6, -0.2], wrist: [0, 0, -0.3] });
  f.held = [sprayHeld(sprayPalm, aim), brushHeld(f, brushPalm, onGlass)];
  return f;
}

function holdWorking(f: Frame, brushPalm: Vec3, sprayPalm: Vec3, onGlass = 0): Frame {
  reachTo(f, "R", brushPalm, 1, { elbow: [-1, -0.6, -0.2], wrist: [0, 0, 0.3] });
  reachTo(f, "L", sprayPalm, 1, { elbow: [1, -0.6, -0.2], wrist: [0, 0, -0.3] });
  f.held = [brushHeld(f, brushPalm, onGlass), sprayHeld(sprayPalm)];
  return f;
}

function restPalms(f: Frame): [Vec3, Vec3] {
  const H = C.hold;
  return [local(f, H.R[0], H.R[1], H.R[2]), local(f, H.L[0], H.L[1], H.L[2])];
}

function swapTools(f: Frame, k: number, fromR: Vec3, fromL: Vec3, toWork: boolean, aim = 0): Frame {
  const S = C.pass;
  const [rR, rL] = restPalms(f);
  const mR = local(f, S.gap, S.y, S.out);
  const mL = local(f, -S.gap, S.y, S.out);
  const a = smooth(clamp01(k / S.meet));
  const q = smooth(clamp01((k - S.meet) / (S.hand - S.meet)));
  const b = smooth(clamp01((k - S.hand) / (1 - S.hand)));
  const R = k < S.meet ? mix(fromR, mR, a, 0.03) : k < S.hand ? mR : mix(mR, rR, b, 0.03);
  const L = k < S.meet ? mix(fromL, mL, a, 0.03) : k < S.hand ? mL : mix(mL, rL, b, 0.03);
  reachTo(f, "R", R, 1, { elbow: [-1, -0.6, -0.2], wrist: [0, 0, 0.3] });
  reachTo(f, "L", L, 1, { elbow: [1, -0.6, -0.2], wrist: [0, 0, -0.3] });
  const sprayFrom = toWork ? R : L;
  const sprayTo = toWork ? L : R;
  const brushFrom = toWork ? L : R;
  const brushTo = toWork ? R : L;
  const sprayAt = k < S.meet ? sprayFrom : k < S.hand ? mix(sprayFrom, sprayTo, q, S.over) : sprayTo;
  const brushAt = k < S.meet ? brushFrom : k < S.hand ? mix(brushFrom, brushTo, q, -S.over) : brushTo;
  f.held = [sprayHeld(sprayAt, aim * (1 - a)), brushHeld(f, brushAt, 0)];
  lookTo(f, mix(mR, mL, 0.5), 0.5 * hump(k, 0, 1));
  return f;
}

function atShower(g: Geo, t: number, depth = 0, bowK = 0, back = 0): Frame {
  const base = depth > 0 ? crouchBody(depth, C.lower.lean) : undefined;
  const p = pt(g.at.x - Math.sin(g.face) * back, g.at.y - Math.cos(g.face) * back);
  const f = stand(p, g.face, t, 0, base);
  return bowK > 0 ? hinge(f, bowK) : f;
}

function glassAt(f: Frame, g: Geo, side: number, y: number, back = 0): Vec3 {
  return local(f, side, y, g.gap + back - LINEN.brush.grip[1] - C.clear);
}

function aimPoint(f: Frame): Vec3 {
  return local(f, C.aim.side, C.aim.y, C.aim.out);
}

function spraying(g: Geo, t: number, k: number, raise: boolean): Frame {
  const f = atShower(g, t);
  const [rR, rL] = restPalms(f);
  const aimAt = aimPoint(f);
  lookTo(f, local(f, 0, C.upper.y, g.gap), 0.6);
  if (raise) return holdPair(f, mix(rR, aimAt, k), rL, 0.3 * smooth(k));
  const q = (k * C.squirts) % 1;
  const press = hump(q, 0.1, 0.5);
  const p: Vec3 = [aimAt[0], aimAt[1] - 0.006 * press, aimAt[2]];
  holdPair(f, p, rL, 0.3);
  const nozzle = LINEN.spray.nozzle;
  const fw = { x: Math.sin(f.heading), y: Math.cos(f.heading) };
  const tip: Vec3 = [p[0] + fw.x * nozzle[2], p[1] - LINEN.spray.grip[1] + nozzle[1], p[2] + fw.y * nozzle[2]];
  const mist = hump(q, 0.1, 0.9);
  if (mist > 0.01) f.held.push(shown("spray_mist", tip, [-0.3, 0, 0], mist * 0.9, 0.6 + 0.4 * mist));
  return f;
}

function stepFeet(f: Frame, k: number, away: boolean, shift: number): void {
  const L = C.lower;
  const feet = plantedFeet();
  const first = smooth(clamp01(k * 2));
  const second = smooth(clamp01((k - 0.5) * 2));
  const lead = away ? -L.back * first : -L.back * (1 - first);
  const trail = away ? -L.back * second : -L.back * (1 - second);
  const lift = (q: number) => C.stepLift * Math.sin(Math.PI * q);
  const R = feet.R!;
  const Lf = feet.L!;
  R.p = [R.p[0], R.p[1] + lift(clamp01(k * 2)) * (k < 0.5 ? 1 : 0), R.p[2] + lead + shift];
  Lf.p = [Lf.p[0], Lf.p[1] + lift(clamp01((k - 0.5) * 2)) * (k >= 0.5 ? 1 : 0), Lf.p[2] + trail + shift];
  f.feet = { L: Lf, R };
}

export function scrubLoop(g: Geo, t: number): Frame {
  const m = C.loopMarks;
  const { i, k } = seg(t, m);
  const U = C.upper;
  const L = C.lower;
  const crouch = i === 2 ? smooth(k) : i === 3 ? 1 : i === 4 ? 1 - smooth(k) : 0;
  const back = L.back * crouch;
  const f = atShower(g, t, L.crouch * crouch, L.bow * crouch, back);
  if (i === 2 || i === 4) stepFeet(f, k, i === 2, back);
  const [rR, rL] = restPalms(f);
  const circle = (q: number, turns: number, r: number, side: number, y: number): Vec3 => {
    const a = q * Math.PI * 2 * turns;
    return glassAt(f, g, side + r * Math.cos(a), y + r * Math.sin(a), back);
  };
  lookTo(f, local(f, 0, i >= 2 && i <= 3 ? L.y : U.y, g.gap), 0.6);
  if (i === 0) return holdWorking(f, mix(rR, circle(0, U.turns, U.r, U.side, U.y), k, 0.05), rL, smooth(k));
  if (i === 1) return holdWorking(f, circle(k, U.turns, U.r, U.side, U.y), rL, 1);
  if (i === 2) return holdWorking(f, mix(circle(1, U.turns, U.r, U.side, U.y), circle(0, L.turns, L.r, L.side, L.y), k, -0.02), rL, 1);
  if (i === 3) return holdWorking(f, circle(k, L.turns, L.r, L.side, L.y), rL, 1);
  return holdWorking(f, mix(circle(1, L.turns, L.r, L.side, L.y), rR, k, 0.04), rL, 1 - smooth(k));
}

function shelfPalm(p: Vec3, grip: number): Vec3 {
  return [p[0], p[1] + grip + SCRUB.shelfUp, p[2]];
}

function atBasket(g: Geo, t: number, k: number, mode: "take" | "put"): Frame {
  const b = g.b;
  const into = mode === "take" ? k : 1 - k;
  const q = smooth(into);
  const p = pt(b.stand.x + (g.inAt.x - b.stand.x) * q, b.stand.y + (g.inAt.y - b.stand.y) * q);
  return bow(stand(p, angleLerp(b.look, g.caddy, q * C.stoop.turn), t, 0, crouchBody(C.stoop.knees * q, 0.3)), C.stoop.bow * q);
}

function reachShelf(g: Geo, f: Frame, k: number, holding: boolean): Frame {
  const sp = shelfPalm(g.spray, LINEN.spray.grip[1]);
  const bp = shelfPalm(g.brush, LINEN.brush.grip[1]);
  const [rR, rL] = restPalms(f);
  const R = mix(rR, sp, k, 0.05);
  const L = mix(rL, bp, k, 0.05);
  reachTo(f, "R", R, 1, { elbow: [-1, -0.5, -0.2] });
  reachTo(f, "L", L, 1, { elbow: [1, -0.5, -0.2] });
  if (holding) f.held = [sprayHeld(R), brushHeld(f, L, 0)];
  lookTo(f, mix(sp, bp, 0.5), 0.6);
  return f;
}

function enterFrame(g: Geo, t: number): Frame {
  const m = ENTER_MARKS;
  const { i, k } = seg(t, m);
  if (i === 0) {
    const f = atBasket(g, t, k, "take");
    const w = smooth(clamp01((k - 0.3) / 0.7));
    return reachShelf(g, f, w, false);
  }
  if (i === 1) {
    const f = atBasket(g, t, 1, "take");
    return reachShelf(g, f, 1, k >= 0.4);
  }
  if (i === 2) {
    const f = atBasket(g, t, 1 - k, "take");
    return reachShelf(g, f, 1 - smooth(k), true);
  }
  if (i === 3) {
    const w = easedWalk(pathOf(g.to), 0, TO, t);
    const f = step(stand(g.b.stand, g.b.look, t), stand(g.b.stand, w.heading, t), k);
    const [rR, rL] = restPalms(f);
    return holdPair(f, rR, rL);
  }
  if (i === 4) {
    const f = easedWalk(pathOf(g.to), k, TO, t);
    const [rR, rL] = restPalms(f);
    return holdPair(f, rR, rL);
  }
  if (i === 5) {
    const from = easedWalk(pathOf(g.to), 1, TO, t).heading;
    const to = easedWalk(pathOf(g.there), 0, WALK, t, g.face).heading;
    const f = pivot(stand(turnAt(g.sh), from, t), from, to, k);
    const [rR, rL] = restPalms(f);
    return holdPair(f, rR, rL);
  }
  if (i === 6) {
    const f = easedWalk(pathOf(g.there), k, WALK, t, g.face);
    const [rR, rL] = restPalms(f);
    return holdPair(f, rR, rL);
  }
  if (i === 7) return spraying(g, t, k, true);
  if (i === 8) return spraying(g, t, k, false);
  const f = atShower(g, t);
  const [, rL] = restPalms(f);
  return swapTools(f, k, aimPoint(f), rL, true, 0.3);
}

function exitFrame(g: Geo, t: number, info: Info): Frame {
  const m = EXIT_MARKS;
  const { i, k } = seg(t, m);
  if (i === 0) {
    const f = atShower(g, t);
    const [rR, rL] = restPalms(f);
    return settled(info, swapTools(f, k, rR, rL, false), k);
  }
  if (i === 1) {
    const w = easedWalk(pathOf(g.back), 0, BACK, t, g.b.look);
    const f = step(stand(g.at, g.face, t), stand(g.at, w.heading, t), k);
    const [rR, rL] = restPalms(f);
    return holdPair(f, rR, rL);
  }
  if (i === 2) {
    const f = easedWalk(pathOf(g.back), k, BACK, t, g.b.look);
    const [rR, rL] = restPalms(f);
    return holdPair(f, rR, rL);
  }
  if (i === 3) {
    const f = atBasket(g, t, k, "take");
    return reachShelf(g, f, smooth(k), true);
  }
  if (i === 4) {
    const f = atBasket(g, t, 1, "take");
    return reachShelf(g, f, 1, k < 0.6);
  }
  const f = atBasket(g, t, 1 - k, "take");
  return reachShelf(g, f, 1 - smooth(k), false);
}

function cleanFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geo(ctx);
  if (phase === "loop") return seamed((u) => scrubLoop(g, u), C.loopMarks)(t);
  if (phase === "enter") return seamed((u) => enterFrame(g, u), ENTER_MARKS.filter((_, i) => i < 4 || i > 9))(t);
  if (info.cut && info.from) return settled(info, cutStand(info, [], t), t / CLEAN_EXIT);
  return seamed((u) => exitFrame(g, u, info), EXIT_MARKS.filter((_, i) => i !== 2 && i !== 3))(t);
}

export function toolsHeld(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "k" | "stopped">): boolean {
  if (st.move !== "clean_bathroom" || st.phase === "idle") return false;
  const grabbed = ENTER_MARKS[1] + M.grab * 0.4;
  if (st.phase === "enter") return st.t >= grabbed;
  if (st.phase === "loop") return true;
  if (st.cut) {
    const was = st.stopped?.phase === "enter" ? st.stopped.t >= grabbed : st.stopped?.phase === "exit" ? st.stopped.t < EXIT_MARKS[4] + M.place * 0.6 : true;
    return was && st.k < 0.7;
  }
  return st.t < EXIT_MARKS[4] + M.place * 0.6;
}

function basketFx(live: Live) {
  const spray = live.part("basket.spray");
  const brush = live.part("basket.brush");
  return (st: FxState) => {
    const held = toolsHeld(st);
    if (spray) spray.visible = !held;
    if (brush) brush.visible = !held;
  };
}

export const CLEAN_KITS: Kit[] = [
  {
    kind: "laundry_basket",
    moves: [
      {
        id: "clean_bathroom",
        group: "chore",
        item: "laundry_basket",
        held: "spray_bottle",
        enter: CLEAN_ENTER,
        loop: C.loop,
        exit: CLEAN_EXIT,
        exitBlend: C.exitBlend,
        stops: ["laundry_basket", "shower", "laundry_basket"],
        facing: "free",
        allow: [{ body: /^(hand|forearm)\./, part: /^basket\.(shelf|caddy|stand|spray.*|brush.*|rim)$/ }],
        frame: fadeHeld(cleanFrame),
      },
    ],
    fx: basketFx,
  },
];

