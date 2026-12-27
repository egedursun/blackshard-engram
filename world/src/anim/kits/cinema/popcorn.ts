import type { Vec3 } from "../../../character/pose";
import { CINEMA } from "../../../items/cinema/dims";
import { popcornParts } from "../../../items/cinema";
import { forwardOf } from "../../../layout";
import { faceAt } from "../../face";
import { nudge } from "../../stance";
import type { Frame, Held } from "../../frame";
import { add3, body, bump, held, lerp3, spotOf, standing, stepBetween } from "../kit";
import { grip, sm } from "../salon/common";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";

export const POPCORN = {
  enter: 4.4,
  loop: 3.2,
  exit: 1.4,
  near: 0.27,
  step: [0, 0.5] as [number, number],
  back: [3.8, 4.4] as [number, number],
  open: { reach: [0.45, 0.85] as [number, number], swing: [0.85, 1.35] as [number, number], free: [1.35, 1.5] as [number, number], angle: 1 },
  scoop: { reach: [1.45, 1.95] as [number, number], take: 1.95, out: [2.05, 2.65] as [number, number] },
  pass: { at: 2.9, reach: [2.55, 2.9] as [number, number] },
  close: { reach: [2.95, 3.25] as [number, number], swing: [3.25, 3.75] as [number, number], free: [3.75, 4.1] as [number, number] },
  hold: { L: [0.1, 0.98, 0.3] as Vec3, R: [-0.08, 1.02, 0.34] as Vec3 },
  eat: { dip: [0.15, 0.6] as [number, number], mouth: [0.75, 1.35] as [number, number], back: [1.6, 2.3] as [number, number], piece: [0.55, 1.4] as [number, number], chew: [1.4, 2.6] as [number, number] },
  boxTop: 0.13,
  fade: 0.18,
  kettle: { rock: 0.09, rate: 7.5 },
  pop: { rate: 2.3, height: 0.16 },
};

const P = POPCORN;

function near(s: Spot, t: number): Frame {
  const f = forwardOf(s.look);
  return standing(s.stand.x + f.x * P.near, s.stand.y + f.y * P.near, s.look, t);
}

function at(s: Spot, t: number): Frame {
  return standing(s.stand.x, s.stand.y, s.look, t);
}

export function doorAngle(st: Pick<FxState, "phase" | "t" | "cut" | "stopped">): number {
  if (st.phase === "enter") return P.open.angle * (sm(st.t, P.open.swing[0], P.open.swing[1]) - sm(st.t, P.close.swing[0], P.close.swing[1]));
  if (st.phase === "exit" && st.cut && st.stopped?.phase === "enter") {
    const from = doorAngle({ phase: "enter", t: st.stopped.t, cut: false, stopped: null });
    return from * (1 - sm(st.t, 0, 0.8));
  }
  return 0;
}

function handle(s: Spot, open: number): Vec3 {
  const d = popcornParts(s.place);
  return s.model(d.handle[0] - (d.door.w / 2) * open, d.handle[1], d.handle[2] + 0.02);
}

function inside(s: Spot): Vec3 {
  const d = popcornParts(s.place);
  return s.model(d.door.w / 4 - 0.03, d.heap + 0.14, d.door.z - 0.03);
}

function mouthOf(s: Spot): Vec3 {
  const d = popcornParts(s.place);
  return s.model(d.door.w / 4, d.heap + 0.12, d.door.z + 0.14);
}

function box(side: "L" | "R", opacity = 1): Held {
  return held("cinema.popcorn.box", side, opacity);
}

function handTo(f: Frame, side: "L" | "R", p: Vec3, w = 1): void {
  f.hands[side] = grip(p, side === "L" ? { w, elbow: [0.8, -0.9, -0.2], wrist: [-0.2, 0, -0.3] } : { w, elbow: [-0.8, -0.9, -0.2], wrist: [-0.2, 0, 0.3] });
}

function rest(f: Frame, side: "L" | "R"): Vec3 {
  return body(f, side === "L" ? [0.2, 0.86, 0.06] : [-0.2, 0.86, 0.06]);
}

function holding(f: Frame, side: "L" | "R"): Vec3 {
  return body(f, P.hold[side]);
}

function enterFrame(s: Spot, t: number): Frame {
  const f = t < P.step[1] ? stepBetween(at(s, t), near(s, t), t / P.step[1]) : t > P.back[0] ? stepBetween(near(s, t), at(s, t), (t - P.back[0]) / (P.back[1] - P.back[0])) : near(s, t);
  const a = doorAngle({ phase: "enter", t, cut: false, stopped: null });
  const O = P.open;
  const S = P.scoop;
  const passed = t >= P.pass.at;
  if (!passed) {
    const toDoor = sm(t, O.reach[0], O.reach[1]);
    const reach = sm(t, S.reach[0], S.reach[1]);
    const via = sm(t, S.reach[0], S.reach[0] + (S.reach[1] - S.reach[0]) * 0.5);
    const deep = sm(t, S.reach[0] + (S.reach[1] - S.reach[0]) * 0.5, S.reach[1]);
    const back = sm(t, S.out[0], S.out[0] + (S.out[1] - S.out[0]) * 0.5);
    const home = sm(t, S.out[0] + (S.out[1] - S.out[0]) * 0.5, S.out[1]);
    const inner = lerp3(lerp3(handle(s, a), mouthOf(s), via), inside(s), deep * (1 - back));
    const p = lerp3(lerp3(lerp3(rest(f, "R"), handle(s, a), toDoor), reach > 0 ? lerp3(inner, mouthOf(s), back) : handle(s, a), reach > 0 ? 1 : 0), holding(f, "R"), home);
    if (toDoor > 0) handTo(f, "R", p);
    const bend = deep * (1 - back);
    if (bend > 0) {
      nudge(f.body, "spine", 0.22 * bend);
      nudge(f.body, "chest", 0.12 * bend);
      nudge(f.body, "head", -0.1 * bend);
    }
    if (t >= S.take) f.held = [box("R", sm(t, S.take, S.take + P.fade))];
    const give = sm(t, P.pass.reach[0], P.pass.reach[1]);
    if (give > 0) handTo(f, "L", lerp3(rest(f, "L"), body(f, [P.hold.R[0] + 0.09, P.hold.R[1] - 0.02, P.hold.R[2]]), give));
  } else {
    handTo(f, "L", holding(f, "L"));
    f.held = [box("L")];
    const C = P.close;
    const c = bump(t, C.reach[0], C.free[1], C.free[0] - C.reach[1]);
    handTo(f, "R", lerp3(holding(f, "R"), handle(s, a), c));
  }
  const look = t < P.back[0] ? inside(s) : null;
  if (look) f.look = { p: look, w: 0.7 * bump(t, 0.3, P.back[0], 2.4) };
  return f;
}

export function eatFrame(f: Frame, t: number): Frame {
  const E = P.eat;
  const boxAt = add3(holding(f, "L"), [0, P.boxTop, 0]);
  const mouth = faceAt(f, "mouth", {}, [0, -0.02, 0.04]);
  const dip = sm(t, E.dip[0], E.dip[1]) * (1 - sm(t, E.mouth[0], E.mouth[1]));
  const up = sm(t, E.mouth[0], E.mouth[1]) * (1 - sm(t, E.back[0], E.back[1]));
  const restR = holding(f, "R");
  const p = lerp3(lerp3(restR, boxAt, dip), mouth, up);
  handTo(f, "L", holding(f, "L"));
  handTo(f, "R", p);
  const o = sm(t, E.piece[0] - P.fade, E.piece[0]) * (1 - sm(t, E.piece[1], E.piece[1] + P.fade));
  f.held = [box("L"), ...(o > 0.01 ? [held("cinema.popcorn.piece", "R", o)] : [])];
  const chew = bump(t, E.chew[0], E.chew[1], 0.6);
  f.body.joints.head[0] += 0.03 * chew * Math.sin(t * 14);
  f.look = { p: boxAt, w: 0.5 * dip };
  return f;
}

function exitFrame(s: Spot, t: number, info: Info): Frame {
  const f = at(s, t);
  const k = sm(t, 0, P.exit);
  if (info.cut && info.stopped?.phase === "enter" && info.stopped.t < P.pass.at) {
    const had = info.stopped.t >= P.scoop.take;
    if (had) f.held = [box("R", 1 - k)];
    return f;
  }
  handTo(f, "L", lerp3(holding(f, "L"), rest(f, "L"), k), 1 - k * 0.8);
  f.held = [box("L", 1 - sm(t, 0.2, P.exit - 0.2))];
  return f;
}

function frameOf(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return enterFrame(s, t);
  if (phase === "loop") return eatFrame(at(s, t), t);
  return exitFrame(s, t, info);
}

export const popcorn: MoveDef = {
  id: "popcorn",
  group: "idle_time",
  item: "popcorn_machine",
  held: "cinema.popcorn.box",
  enter: P.enter,
  loop: P.loop,
  exit: P.exit,
  facing: "free",
  face: 1,
  allow: [{ body: /^(hand|forearm)\.[LR]$/, part: /^popcorn\.(glass\.door|handle|heap|kettle\.pot)$/ }],
  frame: frameOf,
};

export function popcornFx(live: Live) {
  const slide = live.part("popcorn.door.slide");
  const slideAt = slide?.position.x ?? 0;
  const slideBy = popcornParts(live.place).door.w / 2;
  const kettle = live.part("popcorn.kettle");
  const pops = live.parts("popcorn.pop");
  const heat = live.part("glow.popcorn.heat");
  const base = pops.map((p) => p.position.clone());
  return (st: FxState) => {
    const on = st.move === "popcorn" && st.phase !== "idle";
    if (slide) slide.position.x = slideAt - (on ? doorAngle(st) : 0) * slideBy;
    const running = on && st.phase !== "exit";
    const time = st.time;
    if (kettle) kettle.rotation.z = running ? P.kettle.rock * Math.sin(time * P.kettle.rate) : 0;
    pops.forEach((p, i) => {
      p.visible = running;
      if (!running) return;
      const ph = (time * P.pop.rate + i * 0.37) % 1;
      p.position.set(base[i].x, base[i].y + P.pop.height * Math.sin(Math.PI * ph), base[i].z);
      p.rotation.y = time * 3 + i;
    });
    if (heat) heat.visible = true;
  };
}

export const POPCORN_DIMS = CINEMA.popcorn;
