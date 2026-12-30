import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { STREAM_LENGTHS, streamKind, surfaceY, TOOL, VESSEL, DRAINS, DRAIN_STEPS, drainKind } from "../../../fx/props/beverages";
import { CAP, DRINK_TONES, type Capped } from "../../../fx/props/beverages";
import type { Poured } from "../../../items/beverages";
import { rightOf } from "../../../layout";
import type { Beat, PropIn, Root } from "../bar/common";
import { along } from "../private/util";
import { handOn, offsetBy, Plan, toolGrip, toolIn, vesselIn, type Tool } from "./plan";
import type { Station } from "./station";

export const RITUAL = {
  chest: { right: 0.07, fwd: 0.27, up: 1.16 },
  pace: { reach: 0.45, swap: 0.2, back: 0.3, appear: 0.35, settle: 0.25, lift: 0.8, step: 0.6 },
  clear: 0.03,
  tilt: { bottle: 1.95, can: 1.9, carton: 2.05, pitcher: 1.7, jar: 1.7, jug: 1.6, teapot: 0.95, icecup: 1.9, bowl: 1.4, whisk: 0 },
  ready: 0.12,
  aside: 0.14,
  steady: 0.045,
  cap: { side: -0.065, toward: 0.06, carry: 0.32, pinch: 0.06, lift: 0.04 },
  fill: { tap: 1.3, pour: 1.2, shot: 1.4, long: 1.1, drip: 2.4, water: 1.5, milk: 1.2 },
  shot: 0.32,
  base: 0.5,
  ice: { fall: 0.35, hold: 0.1 },
  shake: { amp: 0.05, hz: 4.4, at: 1.12 },
  whisk: { r: 0.02, hz: 4 },
  froth: { r: 0.01, hz: 1.2, dur: 1.5 },
  twist: { r: 0.01, hz: 2.5, dur: 0.4 },
  steep: 1.2,
  matcha: { whisk: 0.1 },
  blend: 1.2,
  form: 0.3,
};

type Side = "L" | "R";

const H = (side: Side, p: Vec3 | null): Partial<Beat> => (side === "R" ? { R: p } : { L: p });

const IN = (side: Side, p: PropIn | null): Partial<Beat> => (side === "R" ? { inR: p } : { inL: p });

type K = { st: Station; b: Poured; plan: Plan; full: string; heading: number };

const up = (p: Vec3, dy: number): Vec3 => [p[0], p[1] + dy, p[2]];

function sideways(k: K, p: Vec3, d: number, heading = k.plan.root?.heading ?? k.heading): Vec3 {
  const r = rightOf(heading);
  return [p[0] + r.x * d, p[1], p[2] + r.y * d];
}

export function chestAt(root: Root): Vec3 {
  const C = RITUAL.chest;
  const p = along(root.p, root.heading, C.fwd, C.right);
  return [p.x, C.up, p.y];
}

function toolTop(t: Tool): number {
  const T = TOOL[t] as { grip: number; lip?: number; h?: number };
  return T.lip ?? T.h ?? 0.1;
}

function hd(k: K, root?: Root): number {
  return (root ?? k.plan.root)?.heading ?? k.heading;
}

function toolHand(k: K, at: Vec3, t: Tool, root?: Root): Vec3 {
  return offsetBy(at, toolGrip(t).grip, hd(k, root));
}

function steadyOn(k: K, at: Vec3): Vec3 {
  const h = cupHand(k, at);
  return up(h, Math.max(0, RITUAL.steady - VESSEL[k.b.vessel].grip));
}

function cupHand(k: K, at: Vec3, root?: Root): Vec3 {
  return handOn(at, k.b.vessel, hd(k, root));
}

function mouthOf(t: Tool): Vec3 {
  return (TOOL[t] as { mouth: Vec3 }).mouth;
}

function pourHand(k: K, target: Vec3, t: Tool, tilt: number, heading?: number): Vec3 {
  const g = toolGrip(t).grip;
  const m = mouthOf(t);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, heading ?? hd(k), -tilt, "YXZ"));
  const d = new THREE.Vector3(m[0] - g[0], m[1] - g[1], m[2] - g[2]).applyQuaternion(q);
  const aim = up(target, RITUAL.clear);
  return [aim[0] - d.x, aim[1] - d.y, aim[2] - d.z];
}

function rimOf(k: K, at: Vec3): Vec3 {
  return up(at, VESSEL[k.b.vessel].h);
}

function surfaceOf(k: K, at: Vec3, level: number): number {
  return at[1] + surfaceY(k.b.vessel, level * VESSEL[k.b.vessel].fill);
}

function stream(colour: string, top: Vec3, bottom: number) {
  const len = Math.max(STREAM_LENGTHS[0], top[1] - bottom);
  return { kind: streamKind(colour, len), at: top, o: 1, s: 1 };
}

function appear(k: K, key: string, kind: string, at: Vec3, fill?: number): void {
  const formed = k.st.hot ? 1 : RITUAL.form;
  k.plan.scene.set(key, { kind, at, o: 0, s: formed, fill, yaw: k.heading });
}

function shown(k: K, key: string): void {
  const p = k.plan.scene.get(key);
  if (p) k.plan.scene.set(key, { ...p, o: 1, s: 1 });
}

function begin(k: K, keys: [string, string, Vec3, number?][]): void {
  const P = RITUAL.pace;
  k.plan.beat({ dur: 0.35, root: k.st.home, R: null, L: null, look: k.st.glass, inR: null, inL: null, glass: null, bottle: null });
  k.plan.pulse = k.st.hot ? 0 : 1;
  k.plan.beat({ dur: 0.05, tag: "dispense" }, (s) => {
    for (const [key, kind, at, fill] of keys) appear(k, key, kind, at, fill);
    void s;
  });
  k.plan.beat({ dur: P.appear + 0.25, tag: "dispense" }, () => keys.forEach(([key]) => shown(k, key)));
  k.plan.pulse = 0;
}

function grab(k: K, side: Side, key: string, hand: Vec3, held: PropIn, root?: Root): void {
  const P = RITUAL.pace;
  k.plan.beat({ dur: P.reach, ...(root ? { root } : {}), ...H(side, hand), look: hand });
  k.plan.beat({ dur: P.swap, ...IN(side, held) }, (s) => s.delete(key));
}

function place(k: K, side: Side, key: string, kind: string, at: Vec3, hand: Vec3, fill?: number, root?: Root): void {
  const P = RITUAL.pace;
  k.plan.beat({ dur: P.reach, ...(root ? { root } : {}), ...H(side, hand), look: at });
  k.plan.beat({ dur: P.swap, ...IN(side, null) }, (s) => s.set(key, { kind, at, o: 1, s: 1, fill, yaw: hd(k) }));
  k.plan.beat({ dur: P.back, ...H(side, null) });
}

function fade(k: K, key: string): void {
  const p = k.plan.scene.get(key);
  if (p) k.plan.scene.set(key, { ...p, o: 0, s: k.st.hot ? 1 : RITUAL.form });
}

function drop(k: K, key: string): void {
  k.plan.scene.delete(key);
}

function iceInto(k: K, at: Vec3, from: Vec3 | null): void {
  if (!k.b.ice) return;
  const I = RITUAL.ice;
  const top: Vec3 = from ?? [at[0], k.st.ceiling, at[2]];
  k.plan.beat({ dur: I.hold, tag: "ice" }, (s) => s.set("ice", { kind: "bev.ice", at: top, o: 1, s: 1 }));
  k.plan.beat({ dur: I.fall, tag: "ice" }, (s) => s.set("ice", { kind: "bev.ice", at: up(at, VESSEL[k.b.vessel].foot + 0.01), o: 1, s: 1 }));
  k.plan.beat({ dur: 0.05 }, (s) => s.delete("ice"));
}

function fillFrom(k: K, at: Vec3, from: number, to: number, top: Vec3 | null, colour: string, dur: number, tag = "fill"): void {
  k.plan.beat({ dur: 0.05, tag }, (s) => {
    const g = s.get("glass");
    if (g) s.set("glass", { ...g, fill: from });
    if (top) s.set("stream", stream(colour, top, surfaceOf(k, at, from)));
  });
  k.plan.beat({ dur, tag }, (s) => {
    const g = s.get("glass");
    if (g) s.set("glass", { ...g, fill: to });
    if (top) s.set("stream", stream(colour, top, surfaceOf(k, at, (from + to) / 2)));
  });
  k.plan.beat({ dur: 0.05 }, (s) => s.delete("stream"));
}

// How much of its own drink a pour source gives a glass (a full glass's pour): the bottle a third, the pitcher less,
// the blender jar nearly all of it, the milk jug most, the matcha bowl all it holds.
const DRAIN: Partial<Record<Tool, number>> = { bottle: 0.35, pitcher: 0.3, jar: 0.8, jug: 0.6, bowl: 2.2 };

// Pours from the tool in hand into the glass from `from` to `to` of its fill. A source whose drink shows goes down as
// it pours, in steps (beverages.ts drainKind), and stays down: the kind it is left at is returned, to put it back.
function pourWith(k: K, side: Side, kind: string, t: Tool, at: Vec3, from: number, to: number, colour: string, dur: number, root?: Root): string {
  const P = RITUAL.pace;
  const tilt = RITUAL.tilt[t];
  const hand = pourHand(k, rimOf(k, at), t, tilt, (root ?? k.plan.root)?.heading);
  const heading = (root ?? k.plan.root)?.heading;
  const ready = pourHand(k, up(sideways(k, rimOf(k, at), RITUAL.aside, heading), RITUAL.ready), t, 0, heading);
  const drains = DRAINS.has(kind) && DRAIN[t] !== undefined;
  const left = drains ? Math.max(1 / DRAIN_STEPS, 1 - DRAIN[t]! * (to - from)) : 1;
  const levelAt = (q: number) => drainKind(kind, 1 - (1 - left) * q);
  k.plan.beat({ dur: P.reach, ...(root ? { root } : {}), ...H(side, ready), look: at });
  k.plan.beat({ dur: 0.4, ...H(side, hand), ...IN(side, toolIn(kind, t, tilt)) });
  void colour;
  if (!drains) fillFrom(k, at, from, to, null, colour, dur, "pour");
  else {
    k.plan.beat({ dur: 0.05, tag: "pour" }, (s) => {
      const g = s.get("glass");
      if (g) s.set("glass", { ...g, fill: from });
    });
    const n = POUR_STEPS;
    for (let i = 0; i < n; i++)
      k.plan.beat({ dur: dur / n, tag: "pour", ...IN(side, toolIn(levelAt((i + 1) / n), t, tilt)) }, (s) => {
        const g = s.get("glass");
        if (g) s.set("glass", { ...g, fill: from + ((to - from) * (i + 1)) / n });
      });
    k.plan.beat({ dur: 0.05 }, (s) => s.delete("stream"));
  }
  k.plan.beat({ dur: 0.4, ...H(side, ready), ...IN(side, toolIn(levelAt(1), t, 0)) });
  return levelAt(1);
}

// The steps a draining pour is laid in (the glass rises smoothly through each; the source steps down at each).
const POUR_STEPS = 4;

function takeGlass(k: K, at: Vec3, root?: Root): void {
  const P = RITUAL.pace;
  const v = k.b.vessel;
  k.plan.beat({ dur: P.reach, ...(root ? { root } : {}), R: cupHand(k, at, root), L: null, look: at });
  k.plan.beat({ dur: P.swap, inR: vesselIn(k.full, v) }, (s) => s.delete("glass"));
  k.plan.beat({ dur: P.lift, root: k.st.turn, R: chestAt(k.st.turn), L: null, look: null });
}

function osc(kind: "shake" | "twist" | "whisk" | "froth") {
  return (_k: number, t: number) => {
    if (kind === "shake") {
      const S = RITUAL.shake;
      const a = S.amp * Math.sin(t * Math.PI * 2 * S.hz);
      return { R: [0, a, a * 0.4] as Vec3 };
    }
    const C = kind === "twist" ? RITUAL.twist : kind === "whisk" ? RITUAL.whisk : RITUAL.froth;
    const w = t * Math.PI * 2 * C.hz;
    const p: Vec3 = [C.r * Math.cos(w), 0, C.r * Math.sin(w)];
    return { R: p };
  };
}

function containerOf(b: Poured): { t: Tool; kind: string; open: string | null } {
  switch (b.prep) {
    case "can":
      return { t: "can", kind: `bev.can.${b.id}`, open: `bev.can.${b.id}.open` };
    case "carton":
      return { t: "carton", kind: `bev.carton.${b.id}`, open: `bev.carton.${b.id}.open` };
    case "pitcher":
      return { t: "pitcher", kind: `bev.pitcher.${b.id}`, open: null };
    default:
      return { t: "bottle", kind: `bev.bottle.${b.id}`, open: `bev.bottle.${b.id}.open` };
  }
}

function coldTap(k: K): void {
  const st = k.st;
  begin(k, [["glass", k.full, st.tapGlass, 0]]);
  k.plan.beat({ dur: 0.25, root: st.work, look: st.tap });
  iceInto(k, st.tapGlass, up(st.tap, -0.05));
  fillFrom(k, st.tapGlass, 0, 1, up(st.tap, -0.02), k.b.colour, RITUAL.fill.tap, "tap");
  takeGlass(k, st.tapGlass);
}

function handOff(k: K, from: Vec3, to: Vec3): void {
  const P = RITUAL.pace;
  const v = k.b.vessel;
  if (RITUAL.steady > VESSEL[v].grip) k.plan.beat({ dur: P.swap, L: cupHand(k, from) });
  k.plan.beat({ dur: P.swap, inL: vesselIn(k.full, v) }, (s) => s.delete("glass"));
  k.plan.beat({ dur: P.reach, root: k.st.workL, L: up(cupHand(k, to, k.st.workL), 0.04), look: to });
  k.plan.beat({ dur: 0.25, L: cupHand(k, to, k.st.workL) });
  k.plan.beat({ dur: P.swap, inL: null }, (s) => s.set("glass", { kind: k.full, at: to, o: 1, s: 1, yaw: hd(k) }));
}

function coldPour(k: K): void {
  const st = k.st;
  const c = containerOf(k.b);
  const P = RITUAL.pace;
  begin(k, [
    ["glass", k.full, st.glass, 0],
    ["box", c.kind, st.src],
  ]);
  const body = toolHand(k, st.src, c.t, st.work);
  const capped = !!c.open && c.t !== "can";
  if (!capped) iceInto(k, st.glass, null);
  let held = c.kind;
  if (c.open && c.t === "can") {
    const tab = up(st.src, toolTop(c.t) + 0.012);
    k.plan.beat({ dur: P.reach, root: st.work, R: up(tab, 0.03), look: tab });
    k.plan.beat({ dur: 0.2, R: tab });
    k.plan.beat({ dur: 0.3, tag: "open", R: up(tab, 0.03) }, (s) => s.set("box", { kind: c.open!, at: st.src, o: 1, s: 1, yaw: hd(k) }));
    held = c.open;
  } else if (c.open) {
    uncap(k, "box", c.open, st.src, c.t as Capped, st.work, st.glass);
    held = c.open;
  }
  k.plan.beat({ dur: P.reach, root: st.work, R: body, L: steadyOn(k, st.glass), look: st.src });
  k.plan.beat({ dur: P.swap, inR: toolIn(held, c.t) }, (s) => s.delete("box"));
  const left = pourWith(k, "R", held, c.t, st.glass, 0, 1, k.b.colour, RITUAL.fill.pour, st.workR);
  place(k, "R", "box", left, st.src, toolHand(k, st.src, c.t));
  if (c.open && c.t !== "can") recap(k, "box", left === held ? c.kind : left.replace(/\.open(\.d\d+)$/, "$1"), st.src, c.t as Capped);
  fade(k, "box");
  handOff(k, st.glass, st.pick);
  drop(k, "box");
  takeGlass(k, st.pick, st.workR);
}

function capKind(k: K, t: Capped): string {
  return t === "bottle" ? `bev.cap.bottle.${k.b.id}` : "bev.cap.carton";
}

function capIn(k: K, t: Capped): PropIn {
  return { kind: capKind(k, t), grip: { tip: [0, CAP[t].h, 0], axis: [0, 1, 0], up: [0, 0, -1], grip: [0, CAP[t].h / 2 + RITUAL.cap.pinch, 0] }, tilt: 0 };
}

function capTop(at: Vec3, t: Capped, heading: number): Vec3 {
  const c = CAP[t].at;
  return offsetBy(at, [c[0], c[1] + CAP[t].h / 2 + RITUAL.cap.pinch, c[2]], heading);
}

function capRest(k: K, at: Vec3, heading: number): Vec3 {
  const C = RITUAL.cap;
  const p = sideways(k, at, C.side, heading);
  return [p[0] - Math.sin(heading) * C.toward, p[1], p[2] - Math.cos(heading) * C.toward];
}

function uncap(k: K, key: string, open: string, at: Vec3, t: Capped, root?: Root, ice: Vec3 | null = null): void {
  const P = RITUAL.pace;
  const h = hd(k, root);
  const top = capTop(at, t, h);
  const rest = capRest(k, at, h);
  const held = up(rest, CAP[t].h / 2 + RITUAL.cap.pinch);
  k.plan.beat({ dur: P.reach, ...(root ? { root } : {}), R: up(top, 0.03), look: top });
  k.plan.beat({ dur: 0.15, R: top });
  k.plan.beat({ dur: RITUAL.twist.dur, tag: "twist", osc: osc("twist") });
  const drop = ice && k.b.ice ? ice : null;
  k.plan.beat({ dur: P.swap, inR: capIn(k, t), R: up(top, RITUAL.cap.lift) }, (s) => {
    s.set(key, { kind: open, at, o: 1, s: 1, yaw: h });
    if (drop) s.set("ice", { kind: "bev.ice", at: [drop[0], k.st.ceiling, drop[2]], o: 1, s: 1 });
  });
  k.plan.beat({ dur: RITUAL.cap.carry, R: up(held, 0.03), look: rest, ...(drop ? { tag: "ice" } : {}) }, (s) => {
    if (drop) s.set("ice", { kind: "bev.ice", at: up(drop, VESSEL[k.b.vessel].foot + 0.01), o: 1, s: 1 });
  });
  k.plan.beat({ dur: 0.12, R: held }, (s) => s.delete("ice"));
  k.plan.beat({ dur: P.swap, inR: null }, (s) => s.set("cap", { kind: capKind(k, t), at: rest, o: 1, s: 1, yaw: h }));
}

function recap(k: K, key: string, kind: string, at: Vec3, t: Capped, root?: Root): void {
  const P = RITUAL.pace;
  const h = hd(k, root);
  const top = capTop(at, t, h);
  const rest = capRest(k, at, h);
  const held = up(rest, CAP[t].h / 2 + RITUAL.cap.pinch);
  k.plan.beat({ dur: RITUAL.cap.carry, ...(root ? { root } : {}), R: held, look: rest });
  k.plan.beat({ dur: P.swap, inR: capIn(k, t) }, (s) => s.delete("cap"));
  k.plan.beat({ dur: RITUAL.cap.carry, R: up(top, 0.02), look: top });
  k.plan.beat({ dur: 0.12, R: top });
  k.plan.beat({ dur: RITUAL.twist.dur * 0.6, tag: "recap", osc: osc("twist") });
  k.plan.beat({ dur: P.swap, inR: null }, (s) => s.set(key, { kind, at, o: 1, s: 1, yaw: h }));
  k.plan.beat({ dur: P.back, R: null });
}

function coldBlend(k: K): void {
  const st = k.st;
  const P = RITUAL.pace;
  const jarAt = up(st.src, TOOL.base.h);
  begin(k, [
    ["glass", k.full, st.glass, 0],
    ["base", "bev.blender.base", st.src],
    ["jar", `bev.jar.${k.b.id}.on`, jarAt],
  ]);
  const button = up(st.src, TOOL.base.h * 0.55);
  const front = along({ x: button[0], y: button[2] }, hd(k, st.work) + Math.PI, TOOL.base.w / 2 + 0.03, 0);
  const press: Vec3 = [front.x, button[1], front.y];
  k.plan.beat({ dur: P.reach, root: st.work, R: press, L: up(jarAt, TOOL.jar.h + 0.035), look: jarAt });
  k.plan.beat({ dur: 0.2, R: up(press, -0.006), tag: "press" });
  k.plan.beat({ dur: RITUAL.blend, tag: "blend", R: up(press, 0.02) }, (s) => {
    const j = s.get("jar")!;
    s.set("jar", { ...j, jitter: 0.0025 });
  });
  k.plan.beat({ dur: P.reach, R: toolHand(k, jarAt, "jar"), L: steadyOn(k, st.glass), look: jarAt }, (s) => {
    const j = s.get("jar")!;
    s.set("jar", { ...j, jitter: 0 });
  });
  k.plan.beat({ dur: P.swap, inR: toolIn(`bev.jar.${k.b.id}`, "jar") }, (s) => s.delete("jar"));
  pourWith(k, "R", `bev.jar.${k.b.id}`, "jar", st.glass, 0, 1, k.b.colour, RITUAL.fill.pour, st.workR);
  place(k, "R", "jar", "bev.jar", jarAt, toolHand(k, jarAt, "jar"));
  fade(k, "jar");
  fade(k, "base");
  handOff(k, st.glass, st.pick);
  drop(k, "jar");
  drop(k, "base");
  takeGlass(k, st.pick, st.workR);
}

function coldOwn(k: K): void {
  const st = k.st;
  const v = k.b.vessel;
  const P = RITUAL.pace;
  const pearls = k.b.prep === "pearls";
  const bare = k.b.prep === "straw" || pearls;
  const at = pearls ? st.tapGlass : st.pick;
  begin(k, [["glass", k.full, at, bare ? (pearls ? 0 : 0.9) : 1]]);
  k.plan.beat({ dur: 0.25, root: st.work, look: pearls ? st.tap : at });
  if (pearls) fillFrom(k, at, 0, 0.9, up(st.tap, -0.02), k.b.colour, RITUAL.fill.tap, "tap");
  const top = up(at, VESSEL[v].h + 0.012);
  const hold = handOn(at, v, st.workL.heading);
  if (k.b.prep !== "shaker") {
    k.plan.beat({ dur: P.reach, ...(pearls ? {} : { root: st.workL, L: hold }), R: up(top, 0.08), look: at });
    if (bare) {
      k.plan.beat({ dur: 0.35, R: up(top, 0.03), tag: "straw" }, (s) => {
        const g = s.get("glass")!;
        s.set("glass", { ...g, fill: 1 });
      });
    } else {
      k.plan.beat({ dur: 0.25, R: top });
      k.plan.beat({ dur: 0.3, R: up(top, 0.03), tag: "open" });
    }
  }
  k.plan.beat({ dur: P.reach, ...(pearls ? {} : { root: st.workR }), R: cupHand(k, at, pearls ? undefined : st.workR), L: null, look: at });
  k.plan.beat({ dur: P.swap, inR: vesselIn(k.full, v) }, (s) => s.delete("glass"));
  if (k.b.prep === "shaker") {
    const c = chestAt(st.home);
    const held: Vec3 = [c[0], RITUAL.shake.at, c[2]];
    k.plan.beat({ dur: 0.5, R: held, root: st.home });
    k.plan.beat({ dur: 0.4, L: up(held, VESSEL[v].h - VESSEL[v].grip + 0.01) });
    k.plan.beat({ dur: RITUAL.blend, tag: "shake", osc: (q, t) => ({ R: osc("shake")(q, t).R, L: osc("shake")(q, t).R }) });
    k.plan.beat({ dur: P.back, L: null });
  }
  k.plan.beat({ dur: P.lift, root: k.st.turn, R: chestAt(k.st.turn), L: null, look: null });
}

function hotTo(k: K, key: string, kind: string, from: Vec3, to: Vec3, held: PropIn, hand: (p: Vec3, root: Root) => Vec3, fill?: number, at: Root = k.st.mid): void {
  grab(k, "R", key, hand(from, at), held, at);
  const there = hand(to, k.st.mid);
  k.plan.beat({ dur: RITUAL.pace.reach, root: k.st.mid, R: up(there, 0.03), look: to });
  k.plan.beat({ dur: 0.25, R: there });
  k.plan.beat({ dur: RITUAL.pace.swap, inR: null }, (s) => s.set(key, { kind, at: to, o: 1, s: 1, fill, yaw: hd(k) }));
  k.plan.beat({ dur: RITUAL.pace.back, R: null });
}

function press(k: K): void {
  const st = k.st;
  k.plan.beat({ dur: RITUAL.pace.reach, root: st.mid, R: up(st.button, 0), look: st.button });
  k.plan.beat({ dur: 0.22, R: sideways(k, st.button, 0), tag: "press" });
  k.plan.beat({ dur: RITUAL.pace.back, R: null, look: st.glass });
}

function cupToGrate(k: K): void {
  const v = k.b.vessel;
  hotTo(k, "glass", k.full, k.st.src, k.st.glass, vesselIn(k.full, v), (p, r) => cupHand(k, p, r), 0, k.st.low);
  k.plan.scene.set("glass", { ...k.plan.scene.get("glass")!, fill: 0 });
}

function machineFill(k: K, from: number, to: number, colour: string, dur: number, tag = "shot"): void {
  press(k);
  fillFrom(k, k.st.glass, from, to, up(k.st.spout, -0.01), colour, dur, tag);
}

function frothAndPour(k: K, jug: string, from: number): void {
  const st = k.st;
  const J = TOOL.jug;
  appearBy(k, "jug", jug, st.right);
  grab(k, "R", "jug", toolHand(k, st.right, "jug", st.far), toolIn(jug, "jug"), st.far);
  const under: Vec3 = up(st.wand, -J.h * 0.7 + J.grip);
  k.plan.beat({ dur: RITUAL.pace.reach, R: under, look: st.wand });
  k.plan.beat({ dur: RITUAL.froth.dur, tag: "froth", osc: osc("froth") });
  const left = pourWith(k, "R", jug, "jug", st.glass, from, 1, DRINK_TONES.milk, RITUAL.fill.milk, st.mid);
  place(k, "R", "jug", left, st.right, toolHand(k, st.right, "jug", st.far), undefined, st.far);
  fade(k, "jug");
}

function appearBy(k: K, key: string, kind: string, at: Vec3): void {
  appear(k, key, kind, at);
  k.plan.beats.at(-1)?.props.push({ ...k.plan.scene.get(key)! });
  k.plan.beat({ dur: 0.05 + RITUAL.pace.appear }, () => shown(k, key));
}

function hotStart(k: K, extra: [string, string, Vec3][] = []): void {
  begin(k, [["glass", k.full, k.st.src, 0], ...extra.map(([a, b, c]): [string, string, Vec3, number?] => [a, b, c])]);
}

function hotFinish(k: K): void {
  takeGlass(k, k.st.glass, k.st.mid);
  for (const key of [...k.plan.scene.keys()]) drop(k, key);
}

function hotShot(k: K): void {
  hotStart(k);
  cupToGrate(k);
  const F = RITUAL.fill;
  if (k.b.prep === "shot") machineFill(k, 0, 1, DRINK_TONES.shot, F.shot);
  else if (k.b.prep === "drip") machineFill(k, 0, 1, k.b.colour, F.drip, "drip");
  else {
    machineFill(k, 0, 0.4, DRINK_TONES.shot, F.shot);
    fillFrom(k, k.st.glass, 0.4, 1, up(k.st.spout, -0.01), DRINK_TONES.hotWater, F.long, "water");
  }
  hotFinish(k);
}

function hotMilk(k: K): void {
  hotStart(k);
  cupToGrate(k);
  const share = k.b.prep === "cocoa" || k.b.prep === "warm" ? 0 : k.b.vessel === "demitasse" ? 0.75 : RITUAL.shot;
  if (share > 0) machineFill(k, 0, share, DRINK_TONES.shot, RITUAL.fill.shot);
  frothAndPour(k, k.b.prep === "warm" ? "bev.jug.apple" : "bev.jug", share);
  hotFinish(k);
}

function hotIced(k: K): void {
  const st = k.st;
  hotStart(k, [["cup", "bev.icecup", st.side]]);
  grab(k, "R", "cup", toolHand(k, st.side, "icecup", st.low), toolIn("bev.icecup", "icecup"), st.low);
  const tilt = RITUAL.tilt.icecup;
  const hand = pourHand(k, rimOf(k, st.src), "icecup", tilt);
  k.plan.beat({ dur: RITUAL.pace.reach, R: up(hand, 0.04), look: st.src });
  k.plan.beat({ dur: 0.3, R: hand, inR: toolIn("bev.icecup", "icecup", tilt) });
  iceInto(k, st.src, up(rimOf(k, st.src), 0.04));
  k.plan.beat({ dur: 0.3, inR: toolIn("bev.icecup", "icecup", 0), R: up(hand, 0.05) });
  place(k, "R", "cup", "bev.icecup", st.side, toolHand(k, st.side, "icecup"));
  fade(k, "cup");
  cupToGrate(k);
  if (k.b.prep === "cold_brew") {
    const closed = `bev.bottle.${k.b.id}`;
    const open = `${closed}.open`;
    appearBy(k, "brew", closed, st.right);
    uncap(k, "brew", open, st.right, "bottle", st.far);
    grab(k, "R", "brew", toolHand(k, st.right, "bottle", st.far), toolIn(open, "bottle"), st.far);
    const left = pourWith(k, "R", open, "bottle", st.glass, 0, 1, k.b.colour, RITUAL.fill.pour, st.mid);
    place(k, "R", "brew", left, st.right, toolHand(k, st.right, "bottle", st.far), undefined, st.far);
    recap(k, "brew", left === open ? closed : left.replace(/\.open(\.d\d+)$/, "$1"), st.right, "bottle");
    fade(k, "brew");
  } else {
    machineFill(k, 0, RITUAL.shot, DRINK_TONES.shot, RITUAL.fill.shot);
    if (k.b.prep === "frappe") {
      k.plan.beat({ dur: RITUAL.pace.reach, root: st.mid, R: cupHand(k, st.glass, st.mid), look: st.glass });
      k.plan.beat({ dur: RITUAL.froth.dur, tag: "stir", osc: osc("whisk") });
      k.plan.beat({ dur: RITUAL.pace.back, R: null });
    }
    appearBy(k, "jug", "bev.jug", st.right);
    grab(k, "R", "jug", toolHand(k, st.right, "jug", st.far), toolIn("bev.jug", "jug"), st.far);
    const left = pourWith(k, "R", "bev.jug", "jug", st.glass, RITUAL.shot, 1, DRINK_TONES.milk, RITUAL.fill.milk, st.mid);
    place(k, "R", "jug", left, st.right, toolHand(k, st.right, "jug", st.far), undefined, st.far);
    fade(k, "jug");
  }
  hotFinish(k);
}

function hotTea(k: K): void {
  const st = k.st;
  hotStart(k, [["pot", "bev.teapot", st.right]]);
  hotTo(k, "pot", "bev.teapot", st.right, st.glass, toolIn("bev.teapot", "teapot"), (p, r) => toolHand(k, p, "teapot", r), undefined, st.far);
  press(k);
  k.plan.beat({ dur: 0.05, tag: "water" }, (s) => s.set("stream", stream(DRINK_TONES.hotWater, up(st.spout, -0.01), st.glass[1] + TOOL.teapot.h)));
  k.plan.beat({ dur: RITUAL.fill.water, tag: "water" });
  k.plan.beat({ dur: 0.05 }, (s) => s.delete("stream"));
  k.plan.beat({ dur: RITUAL.steep, tag: "steep", look: st.glass });
  grab(k, "R", "pot", toolHand(k, st.glass, "teapot", st.mid), toolIn("bev.teapot", "teapot"), st.mid);
  pourWith(k, "R", "bev.teapot", "teapot", st.src, 0, k.b.prep === "chai" ? 0.7 : 1, k.b.colour, RITUAL.fill.pour, st.low);
  place(k, "R", "pot", "bev.teapot", st.glass, toolHand(k, st.glass, "teapot", st.mid), undefined, st.mid);
  fade(k, "pot");
  if (k.b.prep === "chai") {
    appearBy(k, "jug", "bev.jug", st.right);
    grab(k, "R", "jug", toolHand(k, st.right, "jug", st.far), toolIn("bev.jug", "jug"), st.far);
    const left = pourWith(k, "R", "bev.jug", "jug", st.src, 0.7, 1, DRINK_TONES.milk, RITUAL.fill.milk, st.low);
    place(k, "R", "jug", left, st.right, toolHand(k, st.right, "jug", st.far), undefined, st.far);
    fade(k, "jug");
  }
  takeGlass(k, st.src, st.low);
  for (const key of [...k.plan.scene.keys()]) drop(k, key);
}

function hotMatcha(k: K): void {
  const st = k.st;
  hotStart(k);
  cupToGrate(k);
  const whiskAt = sideways(k, st.src, RITUAL.matcha.whisk, st.low.heading);
  appearBy(k, "bowl", "bev.matcha.bowl", st.src);
  appearBy(k, "whisk", "bev.whisk", whiskAt);
  grab(k, "R", "whisk", toolHand(k, whiskAt, "whisk", st.low), toolIn("bev.whisk", "whisk"), st.low);
  const inBowl = up(st.src, TOOL.bowl.h * 0.4 + TOOL.whisk.grip);
  k.plan.beat({ dur: RITUAL.pace.reach, R: up(inBowl, 0.05), L: toolHand(k, st.src, "bowl"), look: st.src });
  k.plan.beat({ dur: 0.3, R: inBowl });
  k.plan.beat({ dur: RITUAL.blend, tag: "whisk", osc: osc("whisk") });
  place(k, "R", "whisk", "bev.whisk", whiskAt, toolHand(k, whiskAt, "whisk"));
  fade(k, "whisk");
  k.plan.beat({ dur: RITUAL.pace.back, L: null });
  grab(k, "R", "bowl", toolHand(k, st.src, "bowl", st.low), toolIn("bev.matcha.bowl", "bowl"), st.low);
  drop(k, "whisk");
  const left = pourWith(k, "R", "bev.matcha.bowl", "bowl", st.glass, 0, 0.4, k.b.colour, RITUAL.fill.pour, st.mid);
  place(k, "R", "bowl", left, st.src, toolHand(k, st.src, "bowl", st.low), undefined, st.low);
  fade(k, "bowl");
  frothAndPour(k, "bev.jug", 0.4);
  hotFinish(k);
}

function hotMate(k: K): void {
  hotStart(k);
  cupToGrate(k);
  machineFill(k, 0, 1, DRINK_TONES.hotWater, RITUAL.fill.water, "water");
  hotFinish(k);
}

export function ritualOf(st: Station, b: Poured): Plan {
  const k: K = { st, b, plan: new Plan(), full: `bev.${b.id}`, heading: st.look };
  if (!st.hot) {
    if (b.prep === "tap") coldTap(k);
    else if (b.prep === "blender") coldBlend(k);
    else if (b.prep === "shaker" || b.prep === "tin" || b.prep === "sport" || b.prep === "straw" || b.prep === "pearls") coldOwn(k);
    else coldPour(k);
    return k.plan;
  }
  switch (b.prep) {
    case "milk":
    case "cocoa":
    case "warm":
      hotMilk(k);
      break;
    case "iced":
    case "cold_brew":
    case "frappe":
      hotIced(k);
      break;
    case "teapot":
    case "chai":
      hotTea(k);
      break;
    case "matcha":
      hotMatcha(k);
      break;
    case "mate":
      hotMate(k);
      break;
    default:
      hotShot(k);
  }
  return k.plan;
}
