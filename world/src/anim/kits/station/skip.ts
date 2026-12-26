import type { Vec3 } from "../../../character/pose";
import { cloneMaterials, fade } from "../../../fx/glow";
import { stationObstacles } from "../../../items/catalog";
import { forwardOf } from "../../../layout";
import { skipCrate } from "../../../station/plaj";
import { PLAJ } from "../../../station/rules";
import type { Frame, Held } from "../../frame";
import { nudge } from "../../stance";
import { body, bump, CAMERA_HEADING, held, lerp3, num, spotOf } from "../kit";
import { exitSeconds } from "../../play";
import { origin, plantStep, posed, reachTo, stand, towards } from "../corridor/common";
import { goHome } from "../corridor/standing";
import type { Ctx, FxState, Info, Live, MoveDef, Origin, Phase, Spot } from "../types";

export const SKIP = {
  enter: 1.2,
  loop: 11.0,
  exit: 1.2,
  gap: 0.44,
  aim: (20 * Math.PI) / 180,
  look: (50 * Math.PI) / 180,
  watch: (80 * Math.PI) / 180,
  hinge: { hips: 0.6, spine: 0.08, head: 0.2, back: 0.06 },
  pick: [0.4, 1.2, 1.7] as [number, number, number],
  study: [1.7, 2.6] as [number, number],
  set: [2.6, 3.2] as [number, number],
  release: 3.55,
  swing: 0.3,
  swap: 0.15,
  sink: 0.3,
  appear: 0.15,
  follow: [3.45, 4.2] as [number, number],
  glance: [6.4, 9.6] as [number, number],
  home: [9.8, 11.0] as [number, number],
  ramp: 0.6,
  study_at: [0.04, 1.08, 0.32] as Vec3,
  carry: [-0.22, 0.98, 0.2] as Vec3,
  wind: [-0.4, 0.98, -0.28] as Vec3,
  balance: [0.26, 1.08, 0.3] as Vec3,
  throwAt: [-0.28, 0.92, 0.28] as Vec3,
  through: [0.12, 1.04, 0.3] as Vec3,
  twist: { wind: -0.62, through: 0.42 },
  hops: [
    [1.9, 0.42, 0.32],
    [1.2, 0.3, 0.12],
    [0.85, 0.24, 0.08],
    [0.6, 0.2, 0.05],
    [0.42, 0.17, 0.03],
  ] as [number, number, number][],
  splash: { grow: 0.5, size: [0.42, 0.36, 0.32, 0.28, 0.4], fade: 0.6, tail: 0.3 },
  ripple: { life: 1.2, from: 0.9, to: 2.6, opacity: 1, lift: 0.01, margin: 0.15, tail: 0.5 },
  surface: 0.03,
  drops: { n: 6, up: 2.4, out: 1.2, g: 9.8, fade: 0.12, size: 0.07, at: 0.9 },
  spin: 22,
  aside: 3.0,
  height: 1.3,
};

const SKIP_TOP = PLAJ.skip.stones - 1;

const ALLOW = [{ body: /^(hand|forearm)\.R$/, part: /^skip\.(stone|crate)$/ }];

type Geo = { s: Spot; home: Origin; pick: Origin; study: Origin; aim: number; watch: Origin; crate: Vec3 };

const geos = new Map<string, Geo>();

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function sm(t: number, a: number, b: number): number {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

function geoOf(s: Spot): Geo {
  const hit = geos.get(s.id);
  if (hit) return hit;
  const C = SKIP;
  const c = skipCrate();
  const crate = s.model(c.x, c.top + 0.03, c.z);
  const home = stand(s);
  const hc = towards(home, { x: crate[0], y: crate[2] });
  const d = Math.hypot(crate[0] - home.x, crate[2] - home.y);
  const fw = forwardOf(hc);
  const step = d - C.gap;
  const pick = origin(home.x + fw.x * step, home.y + fw.y * step, hc);
  const toward = Math.sign(wrap(CAMERA_HEADING - s.look)) || 1;
  const aim = s.look + toward * C.aim;
  const out = { s, home, pick, study: origin(pick.x, pick.y, hc + toward * C.look), aim, watch: origin(pick.x, pick.y, aim + toward * C.watch), crate };
  geos.set(s.id, out);
  return out;
}

function hinged(f: Frame, k: number): Frame {
  if (k <= 0) return f;
  const H = SKIP.hinge;
  f.body.hips = [f.body.hips[0], f.body.hips[1], f.body.hips[2] - H.back * k];
  nudge(f.body, "hips", H.hips * k);
  nudge(f.body, "spine", H.spine * k);
  nudge(f.body, "head", H.head * k);
  return f;
}

function twisted(f: Frame, yaw: number): Frame {
  if (Math.abs(yaw) < 1e-4) return f;
  nudge(f.body, "hips", 0, yaw * 0.4);
  nudge(f.body, "spine", 0, yaw * 0.35);
  nudge(f.body, "chest", 0, yaw * 0.25);
  return f;
}

function twistAt(t: number): number {
  const C = SKIP;
  return num(t, [
    [0, 0],
    [C.set[0], 0],
    [C.set[1], C.twist.wind],
    [C.release - C.swing, C.twist.wind],
    [C.release, 0],
    [C.follow[1], C.twist.through],
    [C.follow[1] + 0.9, 0],
    [C.loop, 0],
  ]);
}

function rightHand(f: Frame, g: Geo, t: number): Vec3 {
  const C = SKIP;
  if (t < C.pick[1]) return lerp3(body(f, C.carry), g.crate, sm(t, C.pick[0], C.pick[1]));
  if (t < C.set[0]) return lerp3(g.crate, body(f, C.study_at), sm(t, C.pick[1], C.study[0] + 0.3));
  if (t < C.set[1]) return lerp3(body(f, C.study_at), body(f, C.wind), sm(t, C.set[0], C.set[1]));
  if (t < C.release - C.swing) return body(f, C.wind);
  if (t < C.release) return lerp3(body(f, C.wind), body(f, C.throwAt), sm(t, C.release - C.swing, C.release));
  if (t < C.follow[1]) return lerp3(body(f, C.throwAt), body(f, C.through), sm(t, C.release, C.follow[1]));
  return lerp3(body(f, C.through), body(f, C.carry), sm(t, C.follow[1], C.follow[1] + 0.9));
}

function bodyAt(g: Geo, t: number): Frame {
  const C = SKIP;
  let f: Frame;
  if (t < C.study[0]) f = posed(g.pick, t);
  else if (t < C.study[1]) f = plantStep(posed(g.pick, t), posed(g.study, t), sm(t, C.study[0], C.study[1]));
  else if (t < C.set[1]) f = plantStep(posed(g.study, t), posed(origin(g.pick.x, g.pick.y, g.aim), t), sm(t, C.set[0], C.set[1]));
  else if (t < C.glance[0]) f = posed(origin(g.pick.x, g.pick.y, g.aim), t);
  else if (t < C.glance[0] + 0.8) f = plantStep(posed(origin(g.pick.x, g.pick.y, g.aim), t), posed(g.watch, t), sm(t, C.glance[0], C.glance[0] + 0.8));
  else if (t < C.home[0]) f = posed(g.watch, t);
  else f = plantStep(posed(g.watch, t), posed(g.pick, t), sm(t, C.home[0], C.home[1]));
  hinged(f, bump(t, C.pick[0] - 0.2, C.pick[2] + 0.3, 0.5));
  return twisted(f, twistAt(t));
}

function releasePoint(g: Geo): Vec3 {
  const C = SKIP;
  const f = bodyAt(g, C.release);
  return body(f, C.throwAt);
}

type Hop = { at: Vec3; t: number; room: number };

function roomAt(p: Vec3): number {
  const inset = PLAJ.lagoon.rim + SKIP.ripple.margin;
  const pool = stationObstacles().find((o) => o.name === "lagun" && p[0] > o.box[0] && p[0] < o.box[2] && p[2] > o.box[1] && p[2] < o.box[3]);
  if (!pool) return 0;
  return Math.max(0, Math.min(p[0] - pool.box[0], pool.box[2] - p[0], p[2] - pool.box[1], pool.box[3] - p[2]) - inset);
}

const flights = new Map<string, Hop[]>();

function hopsOf(g: Geo): Hop[] {
  const hit = flights.get(g.s.id);
  if (hit) return hit;
  const C = SKIP;
  const fw = forwardOf(g.aim);
  const p0 = releasePoint(g);
  const out: Hop[] = [{ at: p0, t: C.release, room: 0 }];
  let d = 0;
  let t = C.release;
  for (const [len, dt] of C.hops) {
    d += len;
    t += dt;
    const at: Vec3 = [p0[0] + fw.x * d, PLAJ.lagoon.level + C.surface, p0[2] + fw.y * d];
    out.push({ at, t, room: roomAt(at) });
  }
  flights.set(g.s.id, out);
  return out;
}

function flight(g: Geo, t: number): Held[] {
  const C = SKIP;
  const hops = hopsOf(g);
  const out: Held[] = [];
  for (let i = 1; i < hops.length; i++) {
    const a = hops[i - 1];
    const b = hops[i];
    if (t >= a.t && t < b.t) {
      const u = (t - a.t) / (b.t - a.t);
      const arc = C.hops[i - 1][2];
      const p: Vec3 = [a.at[0] + (b.at[0] - a.at[0]) * u, a.at[1] + (b.at[1] - a.at[1]) * u + arc * 4 * u * (1 - u), a.at[2] + (b.at[2] - a.at[2]) * u];
      out.push(held("skip_stone", null, 1, { at: p, rot: [0, t * C.spin, 0] }));
    }
    const age = t - b.t;
    if (i === hops.length - 1 && age >= 0 && age < C.sink) out.push(held("skip_stone", null, 1 - age / C.sink, { at: [b.at[0], b.at[1] - 0.04 * (age / C.sink), b.at[2]], rot: [0, t * C.spin, 0] }));
    if (age < 0) continue;
    const size = C.splash.size[i - 1];
    const fadeIn = Math.min(1, age / C.appear);
    if (age < C.splash.grow / C.splash.fade + 0.2) {
      const k = Math.min(1, age / C.splash.grow);
      const o = Math.min(1, Math.max(0, (C.splash.grow / C.splash.fade - age) / C.splash.tail)) * fadeIn;
      if (o > 0.001) out.push(held("skip_splash", null, o, { at: b.at, scale: size * (0.25 + 0.75 * Math.sqrt(k)) }));
    }
    const R = C.ripple;
    if (age < R.life) {
      const o = R.opacity * Math.min(1, (R.life - age) / R.tail) * fadeIn;
      if (o > 0.001) out.push(held("skip_ripple", null, o, { at: [b.at[0], b.at[1] + R.lift, b.at[2]], scale: Math.min(b.room, size * (R.from + (R.to - R.from) * Math.sqrt(age / R.life))) }));
    }
    const D = C.drops;
    const k = size / C.splash.size[0];
    const life = (2 * D.up * k) / D.g;
    if (age < life)
      for (let n = 0; n < D.n; n++) {
        const a = (n / D.n) * Math.PI * 2 + i;
        const r = D.out * k * age;
        const y = D.up * k * age - 0.5 * D.g * age * age;
        const o = fadeIn * Math.min(1, (life - age) / D.fade);
        if (o > 0.001) out.push(held("skip_drop", null, o, { at: [b.at[0] + Math.sin(a) * (size * D.at + r), b.at[1] + y, b.at[2] + Math.cos(a) * (size * D.at + r)], rot: [age * 6, a, 0], scale: D.size * (0.7 + 0.3 * k) }));
      }
  }
  return out;
}

function skipLoop(g: Geo, t: number): Frame {
  const C = SKIP;
  const f = bodyAt(g, t);
  const p = rightHand(f, g, t);
  const elbow: Vec3 = t > C.set[0] && t < C.follow[1] ? [-1, -0.4, -0.5] : [-0.8, -1, -0.2];
  f.hands.R = { p, w: 1, elbow, wrist: [0, 0, 0.2] };
  const bal = bump(t, C.set[0], C.follow[1] + 0.4, 0.8);
  if (bal > 0) reachTo(f, "L", body(f, C.balance), bal, { elbow: [0.9, -0.6, -0.2] });
  const inHand = t >= C.pick[1] - C.swap && t < C.release;
  if (inHand) f.held.push(held("skip_stone", "R", sm(t, C.pick[1] - C.swap, C.pick[1] + C.swap), { rot: [0, t < C.study[1] && t > C.pick[2] ? Math.sin(t * 5) * 0.4 : 0, 0] }));
  f.held.push(...flight(g, t));
  const hops = hopsOf(g);
  const stone = f.held.find((h) => h.kind === "skip_stone" && h.at);
  const last = hops[hops.length - 1].at;
  if (t < C.pick[2]) f.look = { p: g.crate, w: 0.7 };
  else if (t < C.set[0]) f.look = { p: p, w: 0.7 };
  else if (t < C.release) f.look = { p: hops[2].at, w: 0.8 };
  else f.look = { p: stone?.at ?? last, w: 0.8 };
  const gl = bump(t, C.glance[0], C.glance[1] + C.ramp, C.glance[1] - C.glance[0]);
  if (gl > 0) {
    const c = forwardOf(CAMERA_HEADING);
    const cam: Vec3 = [f.x + c.x * C.aside, C.height, f.y + c.y * C.aside];
    f.look = { p: lerp3(f.look.p, cam, gl), w: 0.9 };
    f.face = 2 * gl;
    f.open = gl;
  }
  return f;
}

export function skipGlance(t: number): number {
  const C = SKIP;
  return bump(t, C.glance[0], C.glance[1] + C.ramp, C.glance[1] - C.glance[0]);
}

function skipFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const C = SKIP;
  const g = geoOf(spotOf(ctx));
  if (phase === "loop") return skipLoop(g, t);
  const work = skipLoop(g, 0);
  if (phase === "enter") {
    const k = t / C.enter;
    const f = plantStep(posed(g.home, t), { ...work, hands: {}, held: [] }, k);
    const w = work.hands.R!;
    reachTo(f, "R", w.p, Math.min(1, Math.max(0, (k - 0.3) / 0.7)), { elbow: w.elbow, wrist: w.wrist });
    f.look = work.look;
    return f;
  }
  const from = info.from ?? work;
  const k = t / C.exit;
  const f = goHome(g.home, from, k, t, exitSeconds(C, info.cut));
  const o = 1 - Math.min(1, k / 0.5);
  f.held = o > 0.001 ? from.held.map((h) => ({ ...h, opacity: h.opacity * o })) : [];
  return f;
}

export function skipShown(st: Pick<FxState, "move" | "phase" | "t">, end: number): number {
  const C = SKIP;
  if (st.move !== "stone_skip" || st.phase !== "loop") return 1;
  if (st.t < C.pick[1] - C.swap) return 1;
  if (st.t < end) return 1 - sm(st.t, C.pick[1] - C.swap, C.pick[1] + C.swap);
  return Math.min(1, Math.max(0, (st.t - end - C.sink - 0.4) / 0.6));
}

export function skipFx(live: Live) {
  const stones = live.parts("skip.stone");
  const top = stones[SKIP_TOP];
  if (top) cloneMaterials(top);
  return (st: FxState) => {
    if (!top) return;
    fade(top, skipShown(st, SKIP.release + SKIP.hops.reduce((a, h) => a + h[1], 0)));
  };
}

export const stoneSkip: MoveDef = {
  id: "stone_skip",
  group: "idle_time",
  item: "tas sektirme",
  held: "skip_stone",
  enter: SKIP.enter,
  loop: SKIP.loop,
  exit: SKIP.exit,
  facing: "item",
  allow: ALLOW,
  frame: skipFrame,
};
