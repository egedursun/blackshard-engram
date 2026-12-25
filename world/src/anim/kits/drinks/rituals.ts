import type { Vec3 } from "../../../character/pose";
import { STREAM_LENGTHS, streamKind, surfaceY, TOOL, VESSEL } from "../../../fx/props/beverages";
import { DRINK_TONES } from "../../../fx/props/beverages";
import type { Poured } from "../../../items/beverages";
import { rightOf } from "../../../layout";
import type { Beat, PropIn, Root } from "../bar/common";
import { along } from "../private/util";
import { handOn, Plan, toolIn, vesselIn, type Tool } from "./plan";
import type { Station } from "./station";

export const RITUAL = {
  chest: { right: 0.07, fwd: 0.27, up: 1.16 },
  pace: { reach: 0.55, swap: 0.2, back: 0.3, appear: 0.45, settle: 0.25, lift: 0.8, step: 0.6 },
  clear: 0.03,
  tilt: { bottle: 1.95, can: 1.95, carton: 1.7, pitcher: 1.45, jar: 1.6, jug: 1.35, teapot: 1.05, icecup: 2.2, bowl: 1.7, whisk: 0 },
  fill: { tap: 1.3, pour: 1.2, shot: 1.4, long: 1.1, drip: 2.4, water: 1.5, milk: 1.2 },
  shot: 0.32,
  base: 0.5,
  ice: { fall: 0.35, hold: 0.1 },
  shake: { amp: 0.05, hz: 4.4 },
  whisk: { r: 0.02, hz: 4 },
  froth: { r: 0.01, hz: 1.2, dur: 1.5 },
  twist: { r: 0.01, hz: 2.5, dur: 0.6 },
  steep: 1.2,
  blend: 1.6,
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

function toolHand(at: Vec3, t: Tool): Vec3 {
  return up(at, TOOL[t].grip);
}

function pourHand(k: K, target: Vec3, t: Tool, side: Side, tilt: number, heading?: number): Vec3 {
  const L = toolTop(t) - TOOL[t].grip;
  const toward = side === "L" ? 1 : -1;
  const lip = up(target, RITUAL.clear);
  return up(sideways(k, lip, -toward * L * Math.sin(tilt), heading), -L * Math.cos(tilt));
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
  k.plan.beat({ dur: P.swap, ...IN(side, null) }, (s) => s.set(key, { kind, at, o: 1, s: 1, fill, yaw: k.heading }));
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

function fillFrom(k: K, at: Vec3, from: number, to: number, top: Vec3, colour: string, dur: number, tag = "fill"): void {
  k.plan.beat({ dur: 0.05, tag }, (s) => {
    const g = s.get("glass");
    if (g) s.set("glass", { ...g, fill: from });
    s.set("stream", stream(colour, top, surfaceOf(k, at, from)));
  });
  k.plan.beat({ dur, tag }, (s) => {
    const g = s.get("glass");
    if (g) s.set("glass", { ...g, fill: to });
    s.set("stream", stream(colour, top, surfaceOf(k, at, (from + to) / 2)));
  });
  k.plan.beat({ dur: 0.05 }, (s) => s.delete("stream"));
}

function pourWith(k: K, side: Side, kind: string, t: Tool, at: Vec3, from: number, to: number, colour: string, dur: number, root?: Root): void {
  const P = RITUAL.pace;
  const tilt = RITUAL.tilt[t];
  const hand = pourHand(k, rimOf(k, at), t, side, tilt, (root ?? k.plan.root)?.heading);
  k.plan.beat({ dur: P.reach, ...(root ? { root } : {}), ...H(side, up(hand, 0.04)), look: at });
  k.plan.beat({ dur: 0.35, ...H(side, hand), ...IN(side, toolIn(kind, t, tilt)) });
  fillFrom(k, at, from, to, up(rimOf(k, at), RITUAL.clear), colour, dur, "pour");
  k.plan.beat({ dur: 0.35, ...H(side, up(hand, 0.05)), ...IN(side, toolIn(kind, t, 0)) });
}

function takeGlass(k: K, at: Vec3, root?: Root): void {
  const P = RITUAL.pace;
  const v = k.b.vessel;
  k.plan.beat({ dur: P.reach, ...(root ? { root } : {}), R: handOn(at, v), look: at });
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
      return { t: "carton", kind: `bev.carton.${b.id}`, open: null };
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

function coldPour(k: K): void {
  const st = k.st;
  const c = containerOf(k.b);
  begin(k, [
    ["glass", k.full, st.glass, 0],
    ["box", c.kind, st.src],
  ]);
  grab(k, "L", "box", toolHand(st.src, c.t), toolIn(c.kind, c.t), st.work);
  iceInto(k, st.glass, null);
  let held = c.kind;
  if (c.open) {
    const lifted = up(toolHand(st.src, c.t), 0.12);
    k.plan.beat({ dur: 0.4, L: lifted, R: up(lifted, toolTop(c.t) - TOOL[c.t].grip + 0.01), look: lifted });
    k.plan.beat({ dur: c.t === "can" ? 0.3 : RITUAL.twist.dur, tag: c.t === "can" ? "open" : "twist", osc: c.t === "can" ? undefined : osc("twist"), inL: toolIn(c.open, c.t), R: up(lifted, toolTop(c.t) - TOOL[c.t].grip + 0.04) });
    k.plan.beat({ dur: RITUAL.pace.back, R: null });
    held = c.open;
  }
  pourWith(k, "L", held, c.t, st.glass, 0, 1, k.b.colour, RITUAL.fill.pour);
  place(k, "L", "box", held, st.src, toolHand(st.src, c.t));
  fade(k, "box");
  takeGlass(k, st.glass);
  drop(k, "box");
}

function coldBlend(k: K): void {
  const st = k.st;
  const jarAt = up(st.src, TOOL.base.h);
  begin(k, [
    ["glass", k.full, st.glass, 0],
    ["base", "bev.blender.base", st.src],
    ["jar", `bev.jar.${k.b.id}.on`, jarAt],
  ]);
  const button = sideways(k, up(st.src, TOOL.base.h * 0.55), 0);
  const front = along({ x: button[0], y: button[2] }, k.heading + Math.PI, TOOL.base.w / 2 + 0.03, 0);
  const press: Vec3 = [front.x, button[1], front.y];
  k.plan.beat({ dur: RITUAL.pace.reach, root: st.work, L: press, look: jarAt });
  k.plan.beat({ dur: 0.2, L: up(press, -0.006), tag: "press" });
  k.plan.beat({ dur: 0.35, L: up(jarAt, TOOL.jar.h + 0.035) });
  k.plan.beat({ dur: RITUAL.blend, tag: "blend" }, (s) => {
    const j = s.get("jar")!;
    s.set("jar", { ...j, jitter: 0.0025 });
  });
  k.plan.beat({ dur: 0.05 }, (s) => {
    const j = s.get("jar")!;
    s.set("jar", { ...j, jitter: 0 });
  });
  grab(k, "L", "jar", toolHand(jarAt, "jar"), toolIn(`bev.jar.${k.b.id}`, "jar"));
  pourWith(k, "L", `bev.jar.${k.b.id}`, "jar", st.glass, 0, 1, k.b.colour, RITUAL.fill.pour);
  place(k, "L", "jar", "bev.jar", jarAt, toolHand(jarAt, "jar"));
  fade(k, "jar");
  fade(k, "base");
  takeGlass(k, st.glass);
  drop(k, "jar");
  drop(k, "base");
}

function coldOwn(k: K): void {
  const st = k.st;
  const v = k.b.vessel;
  const bare = k.b.prep === "straw" || k.b.prep === "pearls";
  const at = k.b.prep === "pearls" ? st.tapGlass : st.glass;
  begin(k, [["glass", k.full, at, bare ? (k.b.prep === "pearls" ? 0 : 0.9) : 1]]);
  if (k.b.prep === "pearls") {
    k.plan.beat({ dur: 0.25, root: st.work, look: st.tap });
    fillFrom(k, at, 0, 0.9, up(st.tap, -0.02), k.b.colour, RITUAL.fill.tap, "tap");
  }
  if (bare) {
    const top = up(at, VESSEL[v].h + 0.12);
    k.plan.beat({ dur: RITUAL.pace.reach, root: st.work, L: top, look: at });
    k.plan.beat({ dur: 0.35, L: up(at, VESSEL[v].h + 0.05), tag: "straw" }, (s) => {
      const g = s.get("glass")!;
      s.set("glass", { ...g, fill: 1 });
    });
    k.plan.beat({ dur: RITUAL.pace.back, L: null });
  }
  const P = RITUAL.pace;
  k.plan.beat({ dur: P.reach, root: st.work, R: handOn(at, v), look: at });
  k.plan.beat({ dur: P.swap, inR: vesselIn(k.full, v) }, (s) => s.delete("glass"));
  const held = up(handOn(at, v), 0.14);
  k.plan.beat({ dur: 0.5, R: held, root: st.home });
  if (k.b.prep === "shaker") {
    k.plan.beat({ dur: 0.4, L: up(held, VESSEL[v].h - VESSEL[v].grip + 0.01) });
    k.plan.beat({ dur: RITUAL.blend, tag: "shake", osc: (q, t) => ({ R: osc("shake")(q, t).R, L: osc("shake")(q, t).R }) });
    k.plan.beat({ dur: P.back, L: null });
  } else if (!bare) {
    k.plan.beat({ dur: 0.4, L: up(held, VESSEL[v].h - VESSEL[v].grip + 0.012) });
    k.plan.beat({ dur: 0.3, L: up(held, VESSEL[v].h - VESSEL[v].grip + 0.04), tag: "open" });
    k.plan.beat({ dur: P.back, L: null });
  }
  k.plan.beat({ dur: P.lift, root: k.st.turn, R: chestAt(k.st.turn), L: null, look: null });
}

function hotTo(k: K, key: string, kind: string, from: Vec3, to: Vec3, held: PropIn, hand: (p: Vec3) => Vec3, fill?: number, at: Root = k.st.mid): void {
  grab(k, "R", key, hand(from), held, at);
  k.plan.beat({ dur: RITUAL.pace.reach, root: k.st.mid, R: up(hand(to), 0.03), look: to });
  k.plan.beat({ dur: 0.25, R: hand(to) });
  k.plan.beat({ dur: RITUAL.pace.swap, inR: null }, (s) => s.set(key, { kind, at: to, o: 1, s: 1, fill, yaw: k.heading }));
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
  hotTo(k, "glass", k.full, k.st.src, k.st.glass, vesselIn(k.full, v), (p) => handOn(p, v), 0, k.st.low);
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
  grab(k, "R", "jug", toolHand(st.right, "jug"), toolIn(jug, "jug"), st.far);
  const under: Vec3 = up(st.wand, -J.h * 0.7 + J.grip);
  k.plan.beat({ dur: RITUAL.pace.reach, R: under, look: st.wand });
  k.plan.beat({ dur: RITUAL.froth.dur, tag: "froth", osc: osc("froth") });
  pourWith(k, "R", jug, "jug", st.glass, from, 1, DRINK_TONES.milk, RITUAL.fill.milk, st.mid);
  place(k, "R", "jug", jug, st.right, toolHand(st.right, "jug"), undefined, st.far);
  fade(k, "jug");
}

function appearBy(k: K, key: string, kind: string, at: Vec3): void {
  k.plan.beat({ dur: 0.05 }, () => appear(k, key, kind, at));
  k.plan.beat({ dur: RITUAL.pace.appear }, () => shown(k, key));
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
  hotStart(k, [["cup", "bev.icecup", st.left]]);
  grab(k, "R", "cup", toolHand(st.left, "icecup"), toolIn("bev.icecup", "icecup"), st.low);
  const tilt = RITUAL.tilt.icecup;
  const hand = pourHand(k, rimOf(k, st.src), "icecup", "R", tilt);
  k.plan.beat({ dur: RITUAL.pace.reach, R: up(hand, 0.04), look: st.src });
  k.plan.beat({ dur: 0.3, R: hand, inR: toolIn("bev.icecup", "icecup", tilt) });
  iceInto(k, st.src, up(rimOf(k, st.src), 0.04));
  k.plan.beat({ dur: 0.3, inR: toolIn("bev.icecup", "icecup", 0), R: up(hand, 0.05) });
  place(k, "R", "cup", "bev.icecup", st.left, toolHand(st.left, "icecup"));
  fade(k, "cup");
  cupToGrate(k);
  if (k.b.prep === "cold_brew") {
    appearBy(k, "brew", "bev.coldbrew", st.right);
    grab(k, "R", "brew", toolHand(st.right, "bottle"), toolIn("bev.coldbrew", "bottle"), st.far);
    pourWith(k, "R", "bev.coldbrew", "bottle", st.glass, 0, 1, k.b.colour, RITUAL.fill.pour, st.mid);
    place(k, "R", "brew", "bev.coldbrew", st.right, toolHand(st.right, "bottle"), undefined, st.far);
    fade(k, "brew");
  } else {
    machineFill(k, 0, RITUAL.shot, DRINK_TONES.shot, RITUAL.fill.shot);
    if (k.b.prep === "frappe") {
      k.plan.beat({ dur: RITUAL.pace.reach, root: st.mid, R: handOn(st.glass, k.b.vessel), look: st.glass });
      k.plan.beat({ dur: RITUAL.froth.dur, tag: "stir", osc: osc("whisk") });
      k.plan.beat({ dur: RITUAL.pace.back, R: null });
    }
    appearBy(k, "jug", "bev.jug", st.right);
    grab(k, "R", "jug", toolHand(st.right, "jug"), toolIn("bev.jug", "jug"), st.far);
    pourWith(k, "R", "bev.jug", "jug", st.glass, RITUAL.shot, 1, DRINK_TONES.milk, RITUAL.fill.milk, st.mid);
    place(k, "R", "jug", "bev.jug", st.right, toolHand(st.right, "jug"), undefined, st.far);
    fade(k, "jug");
  }
  hotFinish(k);
}

function hotTea(k: K): void {
  const st = k.st;
  hotStart(k, [["pot", "bev.teapot", st.right]]);
  hotTo(k, "pot", "bev.teapot", st.right, st.glass, toolIn("bev.teapot", "teapot"), (p) => toolHand(p, "teapot"), undefined, st.far);
  press(k);
  k.plan.beat({ dur: 0.05, tag: "water" }, (s) => s.set("stream", stream(DRINK_TONES.hotWater, up(st.spout, -0.01), st.glass[1] + TOOL.teapot.h)));
  k.plan.beat({ dur: RITUAL.fill.water, tag: "water" });
  k.plan.beat({ dur: 0.05 }, (s) => s.delete("stream"));
  k.plan.beat({ dur: RITUAL.steep, tag: "steep", look: st.glass });
  grab(k, "R", "pot", toolHand(st.glass, "teapot"), toolIn("bev.teapot", "teapot"), st.mid);
  pourWith(k, "R", "bev.teapot", "teapot", st.src, 0, k.b.prep === "chai" ? 0.7 : 1, k.b.colour, RITUAL.fill.pour, st.low);
  place(k, "R", "pot", "bev.teapot", st.glass, toolHand(st.glass, "teapot"), undefined, st.mid);
  fade(k, "pot");
  if (k.b.prep === "chai") {
    appearBy(k, "jug", "bev.jug", st.left);
    grab(k, "L", "jug", toolHand(st.left, "jug"), toolIn("bev.jug", "jug"), st.low);
    pourWith(k, "L", "bev.jug", "jug", st.src, 0.7, 1, DRINK_TONES.milk, RITUAL.fill.milk);
    place(k, "L", "jug", "bev.jug", st.left, toolHand(st.left, "jug"));
    fade(k, "jug");
  }
  takeGlass(k, st.src, st.low);
  for (const key of [...k.plan.scene.keys()]) drop(k, key);
}

function hotMatcha(k: K): void {
  const st = k.st;
  hotStart(k, [
    ["bowl", "bev.matcha.bowl", st.left],
    ["whisk", "bev.whisk", up(sideways(k, st.left, -0.09), 0)],
  ]);
  cupToGrate(k);
  const whiskAt = up(sideways(k, st.left, -0.09), 0);
  grab(k, "R", "whisk", toolHand(whiskAt, "whisk"), toolIn("bev.whisk", "whisk"), st.low);
  const inBowl = up(st.left, TOOL.bowl.h * 0.4 + TOOL.whisk.grip);
  k.plan.beat({ dur: RITUAL.pace.reach, R: up(inBowl, 0.05), L: toolHand(st.left, "bowl"), look: st.left });
  k.plan.beat({ dur: 0.3, R: inBowl });
  k.plan.beat({ dur: RITUAL.blend, tag: "whisk", osc: osc("whisk") });
  place(k, "R", "whisk", "bev.whisk", whiskAt, toolHand(whiskAt, "whisk"));
  fade(k, "whisk");
  k.plan.beat({ dur: RITUAL.pace.swap, inL: toolIn("bev.matcha.bowl", "bowl") }, (s) => s.delete("bowl"));
  pourWith(k, "L", "bev.matcha.bowl", "bowl", st.glass, 0, 0.4, k.b.colour, RITUAL.fill.pour, st.mid);
  place(k, "L", "bowl", "bev.matcha.bowl", st.left, toolHand(st.left, "bowl"), undefined, st.low);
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
