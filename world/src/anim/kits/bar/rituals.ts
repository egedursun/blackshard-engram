import type { Vec3 } from "../../../character/pose";
import { BAR } from "../../../items/bar";
import type { Drink } from "../../../items/drinks";
import { BAR_PROP, GLASS, vesselTop } from "../../../fx/props/bar";
import { forwardOf, rightOf } from "../../../layout";
import { glassGrip, TOOL_GRIP, towards, type BarGeo, type Beat, type PropIn, type Root } from "./common";

export const RITUAL = {
  pace: { release: 0.9, reach: 0.7, root: 1.1 },
  lift: { back: 0.1, up: 0.24 },
  lean: 0.42,
  leanStep: 0.05,
  work: -0.12,
  hold: 0.06,
  pour: { side: 0.19, up: 0.1, tilt: 1.9 },
  strain: { side: 0.12, up: 0.12, tilt: 2.1 },
  jug: { side: 0.1, up: 0.14, tilt: 1.7 },
  shake: { amp: 0.055, hz: 4.2, up: 1.34, fwd: 0.24, side: 0.04, beats: 2.6 },
  stir: { r: 0.018, hz: 1.8, beats: 3.0 },
  muddle: { amp: 0.035, hz: 2.0, beats: 2.0 },
  salt: { r: 0.03, hz: 0.6, beats: 1.6 },
  blend: 2.6,
  twist: { r: 0.012, hz: 3, beats: 1.4 },
  pop: 0.5,
  cork: 0.08,
};

type Station = keyof typeof BAR.station;

type Kit = {
  g: BarGeo;
  d: Drink;
  serve: Vec3;
  glass: (full: boolean) => string;
  inGlass: (tilt?: number) => PropIn;
  gripAt: (base: Vec3, kind?: string) => Vec3;
  rimAt: () => Vec3;
  pourAt: (target: Vec3, side?: number, up?: number) => Vec3;
  at: (station: Station) => Root;
  home: Root;
  lean: Root;
};

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function kitOf(g: BarGeo, d: Drink): Kit {
  const home = g.counter(0);
  const serve = g.station("serve");
  const right = rightOf(home.heading);
  const r = (k: number): Vec3 => [right.x * k, 0, right.y * k];
  const glass = (full: boolean) => (full ? `bar.drink.${d.id}` : `bar.glass.${d.glass}`);
  const fwd = forwardOf(home.heading);
  const lean: Root = { p: { x: home.p.x + fwd.x * RITUAL.leanStep, y: home.p.y + fwd.y * RITUAL.leanStep }, heading: home.heading, lean: RITUAL.lean };
  return {
    g,
    d,
    serve,
    home,
    lean,
    glass,
    at: (station) => (station === "serve" ? home : g.counter(BAR.station[station].x + RITUAL.work - BAR.station.serve.x)),
    inGlass: (tilt = 0) => ({ kind: glass(false), grip: glassGrip(d.glass), tilt }),
    gripAt: (base, kind) => add(base, [0, kind ? TOOL_GRIP[kind].grip[1] : GLASS[d.glass].grip, 0]),
    rimAt: () => add(serve, [0, vesselTop(d.glass), 0]),
    pourAt: (target, side = RITUAL.pour.side, up = RITUAL.pour.up) => add(add(target, r(side)), [0, up, 0]),
  };
}

function tool(kind: string, tilt = 0): PropIn {
  return { kind, grip: TOOL_GRIP[kind], tilt };
}

function start(k: Kit): Beat[] {
  return [{ dur: 0.5, root: k.home, R: null, L: null, look: k.serve, inR: null, inL: null, glass: null, bottle: null }];
}

function fromUnder(k: Kit, kind: string | null, dx: number, to: Vec3): Beat[] {
  const low = k.g.under(dx);
  const grab = kind ? k.gripAt(low, kind) : k.gripAt(low);
  return [
    { dur: 0.9, root: k.lean, R: grab, look: low },
    { dur: 0.3, inR: kind ? tool(kind) : k.inGlass() },
    { dur: 0.6, R: towards(k.lean, 0, -RITUAL.lift.back, RITUAL.lift.up, grab) },
    { dur: 0.9, root: k.home, R: to, look: to },
  ];
}

function glassFromUnder(k: Kit): Beat[] {
  return [
    ...fromUnder(k, null, 0, add(k.gripAt(k.serve), [0, 0.05, 0])),
    { dur: 0.4, R: k.gripAt(k.serve) },
    { dur: 0.3, inR: null, glass: { kind: k.glass(false), at: k.serve } },
    { dur: 0.4, R: null },
  ];
}

function fromShelf(k: Kit, kind: string, n: number, back: Root, to: Vec3): Beat[] {
  const sl = k.g.slot(n, kind);
  const grip = TOOL_GRIP[kind].grip[1];
  return [
    { dur: 1.2, root: sl.root, look: sl.at },
    { dur: 0.7, R: add(sl.at, [0, grip, 0]) },
    { dur: 0.3, inR: tool(kind), bottle: sl.index },
    { dur: 0.5, R: add(sl.at, [0, grip + 0.05, 0]) },
    { dur: 1.2, root: back, R: k.pourAt(to, RITUAL.pour.side, RITUAL.pour.up + 0.06), look: to },
  ];
}

function toShelf(k: Kit, kind: string, n: number, then: Root): Beat[] {
  const sl = k.g.slot(n, kind);
  const grip = TOOL_GRIP[kind].grip[1];
  return [
    { dur: 1.2, root: sl.root, R: add(sl.at, [0, grip + 0.05, 0]), look: sl.at },
    { dur: 0.5, R: add(sl.at, [0, grip, 0]) },
    { dur: 0.3, inR: null, bottle: null },
    { dur: 0.5, R: null },
    { dur: 1.1, root: then, look: k.serve },
  ];
}

function pour(k: Kit, kind: string, into: Vec3, seconds: number, fill: boolean, P = RITUAL.pour): Beat[] {
  const flow: Beat = { dur: seconds, tag: "pour" };
  if (fill) flow.glass = { kind: k.glass(true), at: k.serve };
  return [
    { dur: 0.6, R: k.pourAt(into, P.side, P.up), look: into },
    { dur: 0.5, inR: tool(kind, P.tilt) },
    flow,
    { dur: 0.5, inR: tool(kind, 0), R: k.pourAt(into, P.side, P.up + 0.06) },
  ];
}

function bottleInto(k: Kit, kind: string, n: number, work: Root, into: Vec3, seconds: number, fill: boolean): Beat[] {
  return [...fromShelf(k, kind, n, work, into), ...pour(k, kind, into, seconds, fill), ...toShelf(k, kind, n, work)];
}

function iceInto(k: Kit, into: Vec3, back: Root): Beat[] {
  const bucket = k.g.station("ice", BAR.ice.h + 0.02);
  const at = k.at("ice");
  return [
    { dur: 1.0, root: at, R: bucket, look: bucket },
    { dur: 0.4, R: add(bucket, [0, -0.08, 0]) },
    { dur: 0.3, inR: tool("bar.scoop") },
    { dur: 1.0, root: back, R: k.pourAt(into, 0.08, 0.1), look: into },
    { dur: 0.5, inR: tool("bar.scoop", 1.6), tag: "ice" },
    { dur: 0.4, inR: tool("bar.scoop", 0) },
    { dur: 1.0, root: at, R: add(bucket, [0, -0.04, 0]), look: bucket },
    { dur: 0.3, inR: null },
    { dur: 0.4, R: null },
    { dur: 1.0, root: back, look: into },
  ];
}

function garnish(k: Kit): Beat[] {
  if (k.d.garnish === "none") return [];
  const tray = k.g.station("garnish", BAR.garnish.h + 0.02);
  const at = k.at("garnish");
  return [
    { dur: 1.0, root: at, R: tray, look: tray },
    { dur: 0.3, R: add(tray, [0, -0.012, 0]) },
    { dur: 1.0, root: k.home, R: add(k.rimAt(), [0, 0.04, 0]), look: k.rimAt() },
    { dur: 0.3, R: add(k.rimAt(), [0, 0.01, 0]), glass: { kind: k.glass(true), at: k.serve }, tag: "garnish" },
    { dur: 0.4, R: null },
  ];
}

function carryBack(k: Kit, kind: string, from: Vec3, work: Root): Beat[] {
  return [
    { dur: 1.0, root: work, R: k.gripAt(from, kind), look: from },
    { dur: 0.3, inR: null },
    { dur: 0.5, R: null },
    { dur: 1.0, root: k.home, look: k.serve },
  ];
}

function tap(k: Kit): Beat[] {
  const work = k.at("tap");
  const spout = k.g.station("tap", BAR.tapH - 0.13, 0, BAR.spout.reach);
  const handle = k.g.station("tap", BAR.tapH + 0.15, 0, 0.04);
  const f = forwardOf(k.home.heading);
  const pulled: Vec3 = [handle[0] - f.x * 0.07, handle[1] - 0.02, handle[2] - f.y * 0.07];
  const under = add(spout, [0, -0.16, 0]);
  const full = { ...k.inGlass(0), kind: k.glass(true) };
  return [
    { dur: 0.7, R: k.gripAt(k.serve), look: k.serve },
    { dur: 0.3, inR: k.inGlass(), glass: null },
    { dur: 1.0, root: work, R: under, look: spout },
    { dur: 0.4, inR: k.inGlass(0.7) },
    { dur: 0.6, L: handle },
    { dur: 0.5, L: pulled, tag: "pull" },
    { dur: 1.6, inR: { ...full, tilt: 0.2 }, tag: "fill" },
    { dur: 0.6, inR: full, L: handle, tag: "release" },
    { dur: 0.4, L: null },
    { dur: 1.0, root: k.home, R: add(k.gripAt(k.serve), [0, 0.04, 0]), look: k.serve },
    { dur: 0.4, R: k.gripAt(k.serve) },
    { dur: 0.3, inR: null, glass: { kind: k.glass(true), at: k.serve } },
    { dur: 0.4, R: null },
  ];
}

function bottleBeer(k: Kit): Beat[] {
  const kind = "bar.beer_bottle";
  const held = k.pourAt(k.rimAt(), 0.2, 0.12);
  const cap = add(held, [0, BAR_PROP.beer.lip - BAR_PROP.beer.grip, 0]);
  const low = k.g.under(0.25);
  return [
    ...fromUnder(k, kind, 0.25, held),
    { dur: 0.5, L: cap, look: cap },
    { dur: 0.25, L: add(cap, [0, 0.04, 0]), tag: "open" },
    { dur: 0.4, L: null },
    ...pour(k, kind, k.rimAt(), 1.8, true),
    { dur: 0.9, root: k.lean, R: towards(k.lean, 0, -RITUAL.lift.back, RITUAL.lift.up, k.gripAt(low, kind)), look: low },
    { dur: 0.6, R: k.gripAt(low, kind) },
    { dur: 0.3, inR: null },
    { dur: 0.5, R: null },
    { dur: 0.7, root: k.home, look: k.serve },
  ];
}

function wine(k: Kit): Beat[] {
  return [...(k.d.ice ? iceInto(k, k.rimAt(), k.home) : []), ...bottleInto(k, "bar.wine_bottle", 0, k.home, k.rimAt(), 1.6, true)];
}

function champagne(k: Kit): Beat[] {
  const T = RITUAL.twist;
  const kind = "bar.champagne";
  const work = k.at("ice");
  const bucket = k.g.station("ice", BAR.ice.h - 0.06);
  const lift = add(bucket, [0, 0.12, 0]);
  const chest = k.pourAt(k.rimAt(), 0.05, 0.1);
  const cork = add(chest, [0, BAR_PROP.champagne.lip - BAR_PROP.champagne.grip, 0]);
  return [
    { dur: 1.0, root: work, R: lift, look: bucket },
    { dur: 0.3, inR: tool(kind) },
    { dur: 1.0, root: k.home, R: chest, look: cork },
    { dur: 0.5, L: cork },
    { dur: T.beats, osc: (_k, t) => ({ L: [Math.cos(t * T.hz * Math.PI * 2) * T.r, 0, Math.sin(t * T.hz * Math.PI * 2) * T.r] }), tag: "twist" },
    { dur: RITUAL.pop, L: add(cork, [0, RITUAL.cork, 0]), tag: "pop" },
    { dur: 0.4, L: null },
    ...pour(k, kind, k.rimAt(), 1.0, false),
    { dur: 0.6 },
    ...pour(k, kind, k.rimAt(), 0.9, true),
    { dur: 1.0, root: work, R: add(lift, [0, 0.02, 0]), look: bucket },
    { dur: 0.4, R: lift },
    { dur: 0.3, inR: null },
    { dur: 0.4, R: null },
    { dur: 1.0, root: k.home, look: k.serve },
  ];
}

function spirit(k: Kit, n: number): Beat[] {
  return [...(k.d.touch === "rocks" ? iceInto(k, k.rimAt(), k.home) : []), ...bottleInto(k, "bar.bottle", n, k.home, k.rimAt(), 1.0, true)];
}

function shaken(k: Kit): Beat[] {
  const S = RITUAL.shake;
  const work = k.at("shaker");
  const tin = k.g.station("shaker");
  const tinTop = add(tin, [0, BAR_PROP.shaker.h, 0]);
  const kind = "bar.shaker";
  const f = forwardOf(work.heading);
  const right = rightOf(work.heading);
  const up: Vec3 = [work.p.x + f.x * S.fwd + right.x * S.side, S.up, work.p.y + f.y * S.fwd + right.y * S.side];
  const capAt = add(up, [0, BAR_PROP.shaker.h + BAR_PROP.shaker.cap - BAR_PROP.shaker.grip - 0.02, 0]);
  return [
    { dur: 1.0, root: work, look: tin },
    ...bottleInto(k, "bar.bottle", 1, work, tinTop, 1.0, false),
    ...iceInto(k, tinTop, work),
    { dur: 0.7, R: k.gripAt(tin, kind), look: tin },
    { dur: 0.3, inR: tool(kind) },
    { dur: 0.8, R: up, L: capAt, look: null },
    {
      dur: S.beats,
      osc: (_k, t) => {
        const w = Math.sin(t * S.hz * Math.PI * 2) * S.amp;
        const o: Vec3 = [right.x * w * 0.4, w, right.y * w * 0.4];
        return { R: o, L: o };
      },
      tag: "shake",
    },
    { dur: 0.5, L: null },
    { dur: 1.0, root: k.home, R: k.pourAt(k.rimAt(), RITUAL.strain.side, RITUAL.strain.up), look: k.rimAt() },
    ...pour(k, kind, k.rimAt(), 1.2, true, RITUAL.strain),
    ...carryBack(k, kind, tin, work),
  ];
}

function stirred(k: Kit): Beat[] {
  const S = RITUAL.stir;
  const work = k.g.counter(BAR.station.mixing.x + RITUAL.hold - BAR.station.serve.x);
  const mix = k.g.station("mixing");
  const top = add(mix, [0, BAR_PROP.mixing.h, 0]);
  const spoon = add(top, [0.01, TOOL_GRIP["bar.spoon"].grip[1] - 0.1, 0]);
  return [
    { dur: 1.0, root: work, look: mix },
    ...bottleInto(k, "bar.bottle", 2, work, top, 0.9, false),
    ...iceInto(k, top, work),
    { dur: 0.7, L: k.gripAt(mix, "bar.mixing"), R: spoon, look: top },
    { dur: 0.3, inR: tool("bar.spoon") },
    { dur: S.beats, osc: (_k, t) => ({ R: [Math.cos(t * S.hz * Math.PI * 2) * S.r, 0, Math.sin(t * S.hz * Math.PI * 2) * S.r] }), tag: "stir" },
    { dur: 0.6, R: add(spoon, [0, 0.06, 0]) },
    { dur: 0.3, inR: null },
    { dur: 0.6, R: k.gripAt(mix, "bar.mixing"), L: null },
    { dur: 0.3, inR: tool("bar.mixing") },
    { dur: 1.0, root: k.home, R: k.pourAt(k.rimAt(), RITUAL.strain.side, RITUAL.strain.up - 0.04), look: k.rimAt() },
    ...pour(k, "bar.mixing", k.rimAt(), 1.1, true, { ...RITUAL.strain, tilt: 1.7, up: RITUAL.strain.up - 0.04 }),
    ...carryBack(k, "bar.mixing", mix, work),
  ];
}

function built(k: Kit): Beat[] {
  const out: Beat[] = [];
  if (k.d.touch === "salt_rim") {
    const S = RITUAL.salt;
    const dish = k.g.station("garnish", BAR.garnish.h + 0.02, BAR.garnish.w * 0.375);
    const over = add(dish, [0, vesselTop(k.d.glass) - GLASS[k.d.glass].grip + 0.01, 0]);
    const at = k.at("garnish");
    out.push(
      { dur: 0.7, R: k.gripAt(k.serve), look: k.serve },
      { dur: 0.3, inR: k.inGlass(), glass: null },
      { dur: 1.1, root: at, R: over, inR: k.inGlass(Math.PI), look: dish },
      { dur: S.beats, osc: (_k, t) => ({ R: [Math.cos(t * S.hz * Math.PI * 2) * S.r, 0, Math.sin(t * S.hz * Math.PI * 2) * S.r] }), tag: "salt" },
      { dur: 1.1, root: k.home, R: k.gripAt(k.serve), inR: k.inGlass(0), look: k.serve },
      { dur: 0.3, inR: null, glass: { kind: k.glass(false), at: k.serve } },
      { dur: 0.4, R: null },
    );
  }
  if (k.d.touch === "muddle") {
    const M = RITUAL.muddle;
    const above = add(k.rimAt(), [0, TOOL_GRIP["bar.muddler"].grip[1] - 0.06, 0]);
    const rest = k.g.station("garnish", 0.14);
    const at = k.at("garnish");
    out.push(
      { dur: 1.0, root: at, R: rest, look: rest },
      { dur: 0.3, inR: tool("bar.muddler") },
      { dur: 1.0, root: k.home, R: above, L: k.gripAt(k.serve), look: k.serve },
      { dur: M.beats, osc: (_k, t) => ({ R: [0, -Math.abs(Math.sin(t * M.hz * Math.PI)) * M.amp, 0] }), tag: "muddle" },
      { dur: 0.5, L: null },
      { dur: 1.0, root: at, R: rest, look: rest },
      { dur: 0.3, inR: null },
      { dur: 0.4, R: null },
      { dur: 1.0, root: k.home, look: k.serve },
    );
  }
  if (k.d.ice) out.push(...iceInto(k, k.rimAt(), k.home));
  out.push(...bottleInto(k, "bar.bottle", 3, k.home, k.rimAt(), 1.1, true));
  return out;
}

function blended(k: Kit): Beat[] {
  const work = k.g.counter(BAR.station.blender.x + RITUAL.hold - BAR.station.serve.x);
  const jugBase = k.g.station("blender", BAR.blender.baseH);
  const jugTop = add(jugBase, [0, BAR.blender.jugH + 0.03, 0]);
  const button = k.g.station("blender", 0.058, 0, BAR.blender.base / 2 + 0.01);
  return [
    { dur: 1.0, root: work, look: jugBase },
    ...bottleInto(k, "bar.bottle", 4, work, jugTop, 1.0, false),
    ...iceInto(k, jugTop, work),
    { dur: 0.7, L: button, look: button },
    { dur: RITUAL.blend, look: jugTop, tag: "blend" },
    { dur: 0.4, L: null },
    { dur: 0.7, R: k.gripAt(jugBase, "bar.jug"), look: jugBase },
    { dur: 0.3, inR: tool("bar.jug") },
    { dur: 1.0, root: k.home, R: k.pourAt(k.rimAt(), RITUAL.jug.side, RITUAL.jug.up), look: k.rimAt() },
    ...pour(k, "bar.jug", k.rimAt(), 1.2, true, RITUAL.jug),
    ...carryBack(k, "bar.jug", jugBase, work),
  ];
}

function paced(beats: Beat[]): Beat[] {
  const P = RITUAL.pace;
  return beats.map((b, i) => {
    if (i === 0) return b;
    const release = b.R === null || b.L === null;
    const reach = (b.R !== undefined && b.R !== null) || (b.L !== undefined && b.L !== null);
    const dur = Math.max(b.dur, release ? P.release : reach ? P.reach : 0, b.root ? P.root : 0);
    return dur === b.dur ? b : { ...b, dur };
  });
}

export function prepBeats(g: BarGeo, d: Drink): Beat[] {
  const k = kitOf(g, d);
  const n = [...d.id].reduce((a, c) => a + c.charCodeAt(0), 0);
  const body: Beat[] = (() => {
    switch (d.ritual) {
      case "beer":
        return d.touch === "tap" ? tap(k) : bottleBeer(k);
      case "wine":
        return wine(k);
      case "champagne":
        return champagne(k);
      case "spirit":
        return spirit(k, n);
      case "shaken":
        return shaken(k);
      case "stirred":
        return stirred(k);
      case "built":
        return built(k);
      case "blended":
        return blended(k);
    }
  })();
  return paced([...start(k), ...glassFromUnder(k), ...body, ...garnish(k)]);
}
