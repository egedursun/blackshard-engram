import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade as fadeObj, fxMat } from "../../../fx/glow";
import { BEVERAGES, beverageOfMove, COLD, HOT, moveOf, VESSELS, type Poured } from "../../../items/beverages";
import { blend, type Frame, type Held } from "../../frame";
import { bodyRot, inHand, mixHold, toFace } from "../../face";
import { elbowOf, restHand, timeline } from "../bar/common";
import { spotOf, wave } from "../kit";
import { clamp01, fadeHeld, reachTo, seg, smooth, stand } from "../private/util";
import { show } from "../salon/common";
import { SYNTH_MOVES } from "../salon/synth";
import { spot } from "../../spots";
import { flowOf, heldSpout, pourStream } from "../../../fx/pour";
import { DRINK_TONES, fillKind, surfaceY, TOOL, VESSEL } from "../../../fx/props/beverages";
import { sipLevel } from "./level";
import type { Tool } from "./plan";
import type { Allow, Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { handOn, lipsOf, Plan, planFrame, propsAt, vesselGrip, vesselIn, type DBeat } from "./plan";
import { chestAt, RITUAL, ritualOf } from "./rituals";
import { stationOf, type Station } from "./station";
import * as Facet from "../../../items/facet";

export const SIP = {
  marks: [0, 0.6, 1.15, 1.6, 2.5, 3.05, 3.6],
  raised: { right: 0.05, fwd: 0.3, up: 1.34 },
  tilt: 0.1,
  elbow: [-0.45, -1, 0.35] as Vec3,
  cut: 0.9,
  exit: { turn: 0.7, down: 0.25, swap: 0.2, off: 0.55 },
  steam: { rise: 0.16, n: 3 },
};

export const SIP_WINDOW: [number, number] = [SIP.marks[3] + 0.05, SIP.marks[4] - 0.05];

const ZERO: Station = (() => {
  const z = (): Vec3 => [0, 0, 0];
  const root = { p: { x: 0, y: 0 }, heading: 0 };
  return { hot: false, look: 0, home: root, turn: root, work: root, low: root, workL: root, workR: root, mid: root, far: root, glass: z(), pick: z(), tapGlass: z(), src: z(), left: z(), side: z(), right: z(), spout: z(), tap: z(), button: z(), wand: z(), ceiling: 1, away: z() };
})();

const shapes = new Map<string, DBeat[]>();

export function shapeBeats(b: Poured): DBeat[] {
  const hit = shapes.get(b.id);
  if (hit) return hit;
  const beats = ritualOf({ ...ZERO, hot: b.served === "hot" }, b).beats;
  shapes.set(b.id, beats);
  return beats;
}

export function prepSeconds(b: Poured): number {
  return timeline(shapeBeats(b)).total;
}

const plans = new Map<string, DBeat[]>();

export function planOf(s: Spot, b: Poured): DBeat[] {
  const key = `${s.id}:${b.id}`;
  const hit = plans.get(key);
  if (hit) return hit;
  const beats = ritualOf(stationOf(s), b).beats;
  plans.set(key, beats);
  return beats;
}

function heldKind(b: Poured): string {
  return `bev.${b.id}`;
}

function raisedAt(f: Pick<Frame, "x" | "y" | "heading">): Vec3 {
  const R = SIP.raised;
  const right: Vec3 = [-Math.cos(f.heading), 0, Math.sin(f.heading)];
  const fwd: Vec3 = [Math.sin(f.heading), 0, Math.cos(f.heading)];
  return [f.x + right[0] * R.right + fwd[0] * R.fwd, R.up, f.y + right[2] * R.right + fwd[2] * R.fwd];
}

// The drink's level through a loop: down by a sip as the glass comes away from the lips (SIP.marks 4 to 5), so it
// is one glass at one level all the while it touches the lips.
export function houseLevel(cycle: number, t: number): number {
  const q = seg(t, SIP.marks);
  return sipLevel(cycle, q.i < 4 ? 0 : q.i === 4 ? smooth(q.k) : 1);
}

// The level an exit starts from: where the stop left it (the stop's own loop time), or full when it came before any
// sip.
function stopLevel(info: Info): number {
  const st = info.stopped;
  if (!st) return houseLevel(info.cycle ?? 0, SIP.marks[SIP.marks.length - 1]);
  return st.phase === "loop" ? houseLevel(info.cycle ?? 0, st.t) : st.phase === "enter" ? 1 : houseLevel(info.cycle ?? 0, SIP.marks[SIP.marks.length - 1]);
}

function sipping(st: Station, b: Poured, t: number, cycle = 0): Frame {
  const f = stand(st.turn.p, st.turn.heading, t);
  const q = seg(t, SIP.marks);
  const sip = q.i === 2 ? smooth(q.k) : q.i === 3 ? 1 : q.i === 4 ? 1 - smooth(q.k) : 0;
  f.body.joints.head[0] -= SIP.tilt * sip;
  f.body.joints.neck[0] -= SIP.tilt * 0.5 * sip;
  const g = vesselGrip(b.vessel);
  const rest = inHand(g, chestAt(st.turn), f.heading, [0, 0, 0]);
  const raised = inHand(g, raisedAt(f), f.heading, [0, 0, 0]);
  const lips = toFace(f, g, lipsOf(b.vessel));
  let h = rest;
  if (q.i === 1) h = mixHold(rest, raised, smooth(q.k));
  else if (q.i === 2) h = mixHold(raised, lips, smooth(q.k));
  else if (q.i === 3) h = lips;
  else if (q.i === 4) h = mixHold(lips, raised, smooth(q.k));
  else if (q.i === 5) h = mixHold(raised, rest, smooth(q.k));
  const lift = q.i === 1 ? smooth(q.k) : q.i >= 2 && q.i <= 4 ? 1 : q.i === 5 ? 1 - smooth(q.k) : 0;
  const e0 = elbowOf("R");
  const e: Vec3 = [e0[0] + (SIP.elbow[0] - e0[0]) * lift, e0[1] + (SIP.elbow[1] - e0[1]) * lift, e0[2] + (SIP.elbow[2] - e0[2]) * lift];
  reachTo(f, "R", h.grip, 1, { elbow: e });
  f.held = [{ kind: fillKind(b.id, houseLevel(cycle, t)), hand: "R", opacity: 1, at: h.at, rot: bodyRot(h, f.heading) }];
  return f;
}

const exits = new Map<string, DBeat[]>();

function exitPlan(s: Spot | null, st: Station, b: Poured, kind = heldKind(b)): DBeat[] {
  const key = `${s?.id ?? "zero"}:${b.id}:${kind}`;
  const hit = exits.get(key);
  if (hit) return hit;
  const E = SIP.exit;
  const p = new Plan();
  const v = b.vessel;
  const at = st.away;
  p.beat({ dur: 0.001, root: st.turn, R: chestAt(st.turn), L: null, look: null, inR: vesselIn(kind, v), inL: null, glass: null, bottle: null });
  const hand = handOn(at, v, st.low.heading);
  p.beat({ dur: E.turn, root: st.low, R: [hand[0], hand[1] + 0.05, hand[2]], look: at });
  p.beat({ dur: E.down, R: hand });
  p.beat({ dur: E.swap, inR: null }, (sc) => sc.set("glass", { kind, at, o: 1, s: 1, yaw: st.low.heading }));
  p.beat({ dur: E.off, root: st.home, R: null, look: null }, (sc) => sc.set("glass", { kind, at, o: 0, s: st.hot ? 1 : 0.3, yaw: st.low.heading }));
  exits.set(key, p.beats);
  return p.beats;
}

export function exitSeconds(): number {
  const E = SIP.exit;
  return 0.001 + E.turn + E.down + E.swap + E.off;
}

function settled(from: Frame, to: Frame, k: number): Frame {
  const q = smooth(clamp01(k));
  const f = blend(from, to, q);
  for (const side of ["L", "R"] as const) {
    const h = from.hands[side];
    if (!h || h.w <= 1e-3) continue;
    const a: Vec3 = [h.p[0], h.p[1] + (from.rootY ?? 0), h.p[2]];
    const b = restHand(to, side);
    const p: Vec3 = [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q];
    reachTo(f, side, p, h.w * (1 - smooth(clamp01((q - 0.7) / 0.3))), { elbow: h.elbow });
  }
  f.held = from.held.map((x: Held) => ({ ...x, opacity: x.opacity * (1 - smooth(clamp01(k / SIP.cut))) }));
  return f;
}

function drinkFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const b = beverageOfMove(ctx.move)!;
  const st = stationOf(s);
  const beats = planOf(s, b);
  const prep = timeline(beats).total;
  if (phase === "enter") return planFrame(beats, Math.min(t, prep), b.id, t, b.vessel);
  if (phase === "loop") return sipping(st, b, t, info.cycle ?? 0);
  if (info.cut) {
    const from = info.from ?? sipping(st, b, 0, info.cycle ?? 0);
    return settled(from, stand(st.home.p, st.home.heading, t), t / exitSeconds());
  }
  // The glass goes back at the level the sips left.
  const f = planFrame(exitPlan(s, st, b, fillKind(b.id, stopLevel(info))), t, b.id, t, b.vessel);
  const at = info.stopped?.phase === "loop" ? info.stopped.t : null;
  if (at === null || t >= SIP.exit.turn) return f;
  return blend(sipping(st, b, at, info.cycle ?? 0), f, smooth(t / SIP.exit.turn));
}

const SYNTH_ALLOW: Allow[] = [
  { body: /^(hand|forearm)\.[LR]$/, part: /^(synth\.(glass|water|floor|divider|side|sill|plate|food|coaster|back)|glow\..*|counter\.top)$/ },
];

const COFFEE_ALLOW: Allow[] = [
  { body: /^(hand|forearm)\.[LR]$/, part: /^(coffee\.(cup|cuphandle|button|grate|tray|body|bezel|hood|wand|group|handle)|screen\.coffee|counter\.(top|splash))$/ },
];

function moveFor(b: Poured): MoveDef {
  const cold = b.served === "cold";
  return {
    id: moveOf(b),
    group: cold ? "activity" : "idle_time",
    item: cold ? "synthesizer_food" : "coffee_machine",
    held: heldKind(b),
    enter: prepSeconds(b),
    loop: SIP.marks[SIP.marks.length - 1],
    exit: exitSeconds(),
    facing: "free",
    exitBlend: 0.1,
    allow: cold ? SYNTH_ALLOW : COFFEE_ALLOW,
    frame: fadeHeld(drinkFrame),
  };
}

export const DRINK_MOVES: MoveDef[] = COLD.map(moveFor);

export const BREW_MOVES: MoveDef[] = HOT.map(moveFor);

export const SIPS: string[] = VESSELS.map((v) => BEVERAGES.find((b) => b.vessel === v)!).map((b) => b.id);

function pulseOf(st: FxState): number {
  const b = beverageOfMove(st.move);
  if (!b || st.phase !== "enter") return 0;
  const beats = shapeBeats(b);
  if (st.t >= timeline(beats).total) return 0;
  return propsAt(beats, st.t).pulse;
}

SYNTH_MOVES.push({ owns: (m) => m.startsWith("drink."), pulse: pulseOf });

export function brewFx(live: Live) {
  const cup = [...live.parts("coffee.cup"), ...live.parts("coffee.cuphandle")];
  const steam = Array.from({ length: SIP.steam.n }, () => {
    const m = new THREE.Mesh(Facet.ball(0.018), fxMat("#c4b5fd", 0.9, 0.55));
    m.name = "fx.steam.brew";
    m.castShadow = false;
    live.overlay.add(m);
    return m;
  });
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  return (st: FxState) => {
    const b = beverageOfMove(st.move);
    const active = !!b && b.served === "hot" && st.phase !== "idle";
    if (active) {
      for (const m of cup) show(m, false);
      for (const name of ["fx.coffee", "fx.coffee.stream"]) live.overlay.traverse((o) => o.name === name && (o.visible = false));
    }
    const kind = b ? heldKind(b) : "";
    const warm = active && !b!.ice && st.phase !== "exit";
    const heldCup = warm ? st.actor?.held.find((h) => h.kind === kind && h.hand && h.at) : undefined;
    let base: THREE.Vector3 | null = null;
    if (heldCup?.at) {
      live.overlay.updateWorldMatrix(true, false);
      inv.copy(live.overlay.matrixWorld).invert();
      base = v.set(heldCup.at[0], heldCup.at[1] + 0.06, heldCup.at[2]).applyMatrix4(inv).clone();
    }
    steam.forEach((m, i) => {
      const k = ((st.time * 0.6 + i / SIP.steam.n) % 1 + 1) % 1;
      m.visible = !!base;
      if (!base) return;
      m.position.set(base.x + 0.012 * wave(st.time + i, 1.3), base.y + k * SIP.steam.rise, base.z + 0.01 * wave(st.time, 1.7, i * 0.3));
      m.scale.setScalar(0.6 + k * 1.4);
      fadeObj(m, (1 - k) * 0.7);
    });
  };
}

const POURING: [RegExp, Tool][] = [
  [/^bev\.bottle\./, "bottle"],
  [/^bev\.can\./, "can"],
  [/^bev\.carton\./, "carton"],
  [/^bev\.pitcher\./, "pitcher"],
  [/^bev\.jar\./, "jar"],
  [/^bev\.jug/, "jug"],
  [/^bev\.teapot$/, "teapot"],
  [/^bev\.matcha\.bowl(\.d\d+)?$/, "bowl"],
];

export const POUR_FLOW = [0.75, 0.95];

function liquidOf(kind: string, b: Poured): string {
  // A draining source (beverages.ts drainKind) pours the same drink at any level.
  const base = kind.replace(/\.d\d+$/, "");
  if (base === "bev.jug") return DRINK_TONES.milk;
  if (base === "bev.matcha.bowl") return DRINK_TONES.matcha;
  return b.colour;
}

export function pourFx(live: Live) {
  const stream = pourStream(live, "fx.drink.pour", DRINK_TONES.milk);
  const tint = (stream.mesh.material as THREE.MeshStandardMaterial).color;
  return (st: FxState) => {
    const b = beverageOfMove(st.move);
    const h = b && st.phase === "enter" ? st.actor?.held.find((x) => x.hand === "R" && x.opacity > 0.5 && POURING.some(([r]) => r.test(x.kind))) : undefined;
    const tool = h ? POURING.find(([r]) => r.test(h.kind))![1] : null;
    if (!b || !h || !tool) {
      stream.set(null, 0, 0);
      return;
    }
    const sp = heldSpout(st.actor, h.kind, (TOOL[tool] as { mouth: Vec3 }).mouth);
    if (!sp) {
      stream.set(null, 0, 0);
      return;
    }
    const full = RITUAL.tilt[tool];
    const glass = propsAt(planOf(spot(live.id), b), st.t).list.find((p) => p.kind === `bev.${b.id}`);
    const toY = glass ? glass.at[1] + surfaceY(b.vessel, (glass.fill ?? 1) * VESSEL[b.vessel].fill) : sp.at.y;
    tint.set(liquidOf(h.kind, b));
    stream.set(sp.at, toY, flowOf(sp.tilt, full * POUR_FLOW[0], full * POUR_FLOW[1]));
  };
}
