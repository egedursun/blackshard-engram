import { KITS } from "../../src/anim/kits";
import type { MoveDef } from "../../src/anim/kits/types";
import { spot } from "../../src/anim/spots";
import { buildLive } from "../../src/fx/live";
import { BEARD_STYLES, HAIR_STYLES, OUTFITS, SERVED, armBulk, bellyOf, lookFor, outfitOf, proportionsFor, type BodyType, type Build, type Look } from "../../src/character/outfit";
import { bend, fitFor, holdFace, holdSeed, legSeed, type Bend, type Hold } from "../../src/anim/fit";
import { ANKLE, fk } from "../../src/anim/ik";
import { FOLD } from "../../src/character/rig";
import { clonePose } from "../../src/anim/frame";
import type { Channels, Table } from "../../src/anim/bake";
import type { Pose } from "../../src/character/pose";
import { CLIP, apart, depth, near, pose, pressed, rigOf, seen, softPair, HANGING, CORE, type Part, type Place, type Seen } from "./clip";
import { areaOf, bodiesFor, itemsFor, runFor, solidsOf, staticSolids } from "./harness";
import { pending } from "./pending";
import { staged } from "./view";

export const SOLVE = {
  turn: 0.9,
  fine: 0.075,
  coarse: 0.15,
  slides: [0.015, 0.03],
  knee: 0.4,
  kneeStep: 0.05,
  // A leg whose foot is this far over its ankle height is in the air, and only there may it swing out about the hip
  // (Bend aL/aR) up to `abduct` in `abductStep`s, where everything else leaves it in contact.
  air: 0.05,
  abduct: 0.3,
  abductStep: 0.05,
  swing: 1.1,
  swingStep: 0.1,
  head: [0.08, 0.16],
  tuck: [0.25, 0.5, 0.75, 1],
  refine: [
    [0.01, 0.15],
    [0.005, 0.075],
    [0.0025, 0.0375],
  ] as [number, number][],
  rounds: 8,
  hit: 0.01,
  mag: 0.002,
  margin: 0.0002,
  slideMag: 0.02,
  ramp: 3,
  scale: 10000,
  sleeve: "long_sleeve",
};

export const HAIR = /^body\.(hair|beard|stubble)/;

const NONE = new Map();

type Sample = { place: Place; held: Record<"L" | "R", boolean>; face: Record<"L" | "R", boolean>; air: Record<"L" | "R", boolean> };

type Copy = { item: string | null; samples: Sample[]; was: Seen[] };

export function samplesOf(m: MoveDef, item: string | null, body: BodyType, build: Build): Sample[] {
  const run = runFor(m, item, { body, build, loops: 1, stop: null, curves: NONE });
  const live = item ? buildLive(spot(item).place) : null;
  const statics = staticSolids(areaOf(m, run), new Set(live ? live.owners : []));
  const n = Math.max(1, Math.round(m.loop / CLIP.step));
  const out: Sample[] = [];
  for (let i = 0; i < n; i++) {
    const t = m.enter + (m.loop * i) / n;
    const af = run.actor.at(t);
    let dyn: ReturnType<typeof solidsOf> = [];
    if (live) {
      const s = af.items.find((x) => x.id === live.id);
      if (s) live.update(s);
      dyn = solidsOf(live.root);
    }
    const held = { L: (af.frame.hands.L?.w ?? 0) >= 0.5, R: (af.frame.hands.R?.w ?? 0) >= 0.5 };
    const up = (side: "L" | "R") => (af.frame.feet[side]?.p[1] ?? -Infinity) + (af.frame.rootY ?? 0) > ANKLE + SOLVE.air;
    out.push({
      place: { pose: af.pose, x: af.x, y: af.y, rootY: af.rootY, heading: af.heading, props: [...statics, ...dyn], allow: m.allow, t },
      held,
      face: { L: held.L && holdFace(af.pose, "L"), R: held.R && holdFace(af.pose, "R") },
      air: { L: up("L"), R: up("R") },
    });
  }
  return out;
}

function cost(parts: Part[], at: Place, was: Seen, bones: Set<string> | null, only: RegExp | null): number {
  let c = 0;
  const mine = (p: Part) => !bones || bones.has(p.bone);
  if (!only)
    for (const p of parts) {
      if (!mine(p)) continue;
      for (const s of at.props) {
        if (!p.aabb.intersectsBox(s.aabb)) continue;
        if ((at.allow ?? []).some((a) => a.body.test(p.bone) && a.part.test(s.name))) continue;
        const key = `${p.bone}/${s.name}`;
        if (was.hits.has(key)) continue;
        const d = depth(p.obb, s.obb);
        if (d > 0) c += SOLVE.hit + d;
      }
    }
  const core = parts.filter((p) => p.bone === "head" && CORE.test(p.mesh)).map((p) => p.raw);
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i];
      const b = parts[j];
      if (!mine(a) && !mine(b)) continue;
      if (!a.box.intersectsBox(b.box)) continue;
      const soft = softPair(a, b);
      if (soft && soft.piece.mine) {
        const p = pressed(soft.piece.raw, soft.arm.raw, core, HANGING.test(soft.piece.mesh));
        if (p && p.d > p.t - SOLVE.margin) {
          const key = `${soft.piece.mesh}|${soft.arm.bone}`;
          if (p.head) {
            const ex = p.d - (was.inHead.get(soft.arm.bone) ?? 0) - CLIP.slack + SOLVE.margin;
            if (ex > 0) c += SOLVE.hit + ex;
          } else if (only || !was.deep.has(key)) c += SOLVE.hit + p.d - p.t + SOLVE.margin;
        }
      }
      if (only) continue;
      if ((!a.mine && !b.mine) || !apart(a, b) || a.bone === b.bone || near.has(`${a.bone}|${b.bone}`)) continue;
      const d = depth(a.raw, b.raw);
      if (d <= 0) continue;
      const key = [a.bone, b.bone].sort().join("|");
      const ex = d - (was.self.get(key)?.d ?? 0) - CLIP.slack + SOLVE.margin;
      if (ex > 0) c += SOLVE.hit + ex;
    }
  return c;
}

export const ARM_BONES = { L: new Set(["upperArm.L", "forearm.L", "hand.L"]), R: new Set(["upperArm.R", "forearm.R", "hand.R"]) };
const LEG_BONES = { L: new Set(["thigh.L", "shin.L", "foot.L"]), R: new Set(["thigh.R", "shin.R", "foot.R"]) };

export type Params = { L: Hold | null; R: Hold | null; kL: number; kR: number; aL: number; aR: number; head: [number, number] | null; drape: Record<string, number> };

export function zero(): Params {
  return { L: null, R: null, kL: 0, kR: 0, aL: 0, aR: 0, head: null, drape: {} };
}

function toBend(p: Params): Bend {
  const b: Bend = {};
  if (p.L) b.L = p.L;
  if (p.R) b.R = p.R;
  if (p.kL) b.kL = p.kL;
  if (p.kR) b.kR = p.kR;
  if (p.aL) b.aL = p.aL;
  if (p.aR) b.aR = p.aR;
  if (p.head) b.head = p.head;
  if (Object.keys(p.drape).length) b.drape = p.drape;
  return b;
}

function posed(base: Pose, p: Params): Pose {
  const q = clonePose(base);
  bend(q, toBend(p), 1);
  return q;
}

export type Ctx = { body: BodyType; build: Build; look: Look; copies: Copy[]; key: string };

export function evalAt(ctx: Ctx, i: number, p: Params, bones: Set<string> | null, all: boolean, variant?: { look: Look; key: string; was: Seen[][]; sleeve?: Look }): number {
  let c = 0;
  const copies = all ? ctx.copies : ctx.copies.slice(0, 1);
  copies.forEach((copy, k) => {
    const s = copy.samples[i];
    const at = { ...s.place, pose: posed(s.place.pose, p) };
    if (variant) {
      const parts = pose(rigOf(variant.key, variant.look), at, HAIR);
      c += cost(parts, at, variant.was[k][i], bones, HAIR);
      if (variant.sleeve) c += cost(pose(rigOf(`${variant.key}:sleeve`, variant.sleeve), at, HAIR), at, variant.was[k][i], bones, HAIR);
    } else {
      const parts = pose(rigOf(ctx.key, ctx.look), at);
      c += cost(parts, at, copy.was[i], bones, null);
    }
  });
  return c;
}

function magArm(h: Hold | null): number {
  if (!h) return 0;
  return SOLVE.mag * Math.abs(h.turn) + SOLVE.slideMag * Math.hypot(...h.slide);
}

function grid(span: number, step: number): number[] {
  const out: number[] = [];
  const n = Math.round(span / step);
  for (let i = -n; i <= n; i++) out.push((span * i) / n);
  return out;
}

const DIRS: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function searchArm(ctx: Ctx, i: number, p: Params, side: "L" | "R", seed: Hold | null, all: boolean): Hold | null {
  const bones = ARM_BONES[side];
  const score = (h: Hold | null) => evalAt(ctx, i, { ...p, [side]: h }, bones, all) + magArm(h);
  let best: Hold | null = null;
  let low = score(null);
  if (low <= 0) return null;
  const tryIt = (h: Hold | null) => {
    const c = score(h);
    if (c < low - 1e-9) {
      low = c;
      best = h;
    }
  };
  if (seed) tryIt(seed);
  for (const t of grid(SOLVE.turn, SOLVE.fine)) if (t) tryIt({ turn: t, slide: [0, 0, 0] });
  const face = ctx.copies[0].samples[i].face[side];
  const top = face ? SOLVE.slides[0] : SOLVE.slides[SOLVE.slides.length - 1];
  if (low > magArm(best) + 1e-9)
    for (const d of DIRS)
      for (const s of SOLVE.slides.filter((x) => x <= top))
        for (const t of grid(SOLVE.turn, SOLVE.coarse)) tryIt({ turn: t, slide: [d[0] * s, d[1] * s, d[2] * s] });
  const cap = (h: Hold): Hold => {
    const m = Math.hypot(...h.slide);
    const turn = Math.max(-SOLVE.turn, Math.min(SOLVE.turn, h.turn));
    return m > top ? { turn, slide: [(h.slide[0] * top) / m, (h.slide[1] * top) / m, (h.slide[2] * top) / m] } : { turn, slide: h.slide };
  };
  for (const [ds, dt] of SOLVE.refine) {
    for (let k = 0; k < SOLVE.rounds; k++) {
      const b = (best as Hold | null) ?? { turn: 0, slide: [0, 0, 0] as [number, number, number] };
      if (low <= magArm(best) + 1e-9) break;
      const before = low;
      for (const d of [-1, 1]) tryIt(cap({ turn: b.turn + d * dt, slide: b.slide }));
      for (let a = 0; a < 3; a++)
          for (const d of [-1, 1]) {
            const sl = [...b.slide] as [number, number, number];
            sl[a] += d * ds;
            tryIt(cap({ turn: b.turn, slide: sl }));
          }
      if (low >= before - 1e-9) break;
    }
  }
  return best;
}

function searchLeg(ctx: Ctx, i: number, p: Params, side: "L" | "R", seed: number, all: boolean): number {
  const bones = LEG_BONES[side];
  const k = side === "L" ? "kL" : "kR";
  const score = (v: number) => evalAt(ctx, i, { ...p, [k]: v }, bones, all) + SOLVE.mag * Math.abs(v);
  let best = 0;
  let low = score(0);
  if (low <= 0) return 0;
  for (const v of [seed, ...grid(SOLVE.knee, SOLVE.kneeStep)]) {
    if (!v) continue;
    const c = score(v);
    if (c < low - 1e-9) {
      low = c;
      best = v;
    }
  }
  return best;
}

const SPINE = new Set(["spine"]);

function widerWaist(body: BodyType, build: Build): boolean {
  return proportionsFor(body, build).waist.w > proportionsFor(body, "medium").waist.w;
}

function searchTuck(ctx: Ctx, i: number, p: Params, all: boolean): number {
  const score = (t: number) => evalAt(ctx, i, { ...p, drape: { ...p.drape, belly: t } }, SPINE, all) + SOLVE.mag * t;
  let best = 0;
  let low = score(0);
  if (low <= 0) return 0;
  for (const t of SOLVE.tuck) {
    const c = score(t);
    if (c < low - 1e-9) {
      low = c;
      best = t;
    }
  }
  return best;
}

function armOk(a: Hold | null, b: Hold | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function scaleHold(h: Hold | null, f: number): Hold | null {
  return h && f > 0 ? { turn: h.turn * f, slide: [h.slide[0] * f, h.slide[1] * f, h.slide[2] * f] } : null;
}

function ramped<T>(vals: T[], mag: (v: T) => number, scale: (v: T, f: number) => T, none: T): T[] {
  const n = vals.length;
  const out = vals.slice();
  for (let i = 0; i < n; i++) {
    if (mag(vals[i]) > 0) continue;
    let pick: T = none;
    let pm = 0;
    for (let d = 1; d <= SOLVE.ramp; d++)
      for (const j of [i - d, i + d]) {
        const v = vals[((j % n) + n) % n];
        const f = 1 - d / (SOLVE.ramp + 1);
        if (mag(v) * f > pm) {
          pm = mag(v) * f;
          pick = scale(v, f);
        }
      }
    out[i] = pick;
  }
  return out;
}

// Last, a leg in the air that is still in contact (with the other leg, as where a move's own path swings a foot
// across the standing leg) swings out about the hip, as little as clears it; the swing eases into its neighbouring
// samples only while that foot is still in the air, so a planted foot never moves.
function abductLegs(ctx: Ctx, P: Params[]): void {
  const n = P.length;
  const air = (i: number, side: "L" | "R") => ctx.copies.every((c) => c.samples[i].air[side]);
  for (const side of ["L", "R"] as const) {
    const key = side === "L" ? "aL" : "aR";
    for (let i = 0; i < n; i++) {
      if (!air(i, side) || evalAt(ctx, i, P[i], null, true) <= 0) continue;
      const score = (a: number) => evalAt(ctx, i, { ...P[i], [key]: a }, null, true) + SOLVE.mag * Math.abs(a);
      let low = score(0);
      let best = 0;
      for (const a of grid(SOLVE.abduct, SOLVE.abductStep)) {
        if (!a) continue;
        const c = score(a);
        if (c < low - 1e-9) {
          low = c;
          best = a;
        }
      }
      P[i][key] = best;
    }
    const was = P.map((p) => p[key]);
    const r = ramped(was, Math.abs, (v, f) => v * f, 0);
    for (let i = 0; i < n; i++) {
      if (r[i] === was[i] || !air(i, side)) continue;
      const tryP = { ...P[i], [key]: r[i] };
      if (evalAt(ctx, i, tryP, null, true) <= evalAt(ctx, i, P[i], null, true)) P[i] = tryP;
    }
  }
}

export type Report = { move: string; key: string; left: number[]; worst: number };

function bakeBuild(m: MoveDef, body: BodyType, build: Build, log: (s: string) => void): { ch: Channels; report: Report } {
  const look = lookFor(body, undefined, build);
  const ctx: Ctx = { body, build, look, copies: [], key: `bake:${body}:${build}` };
  const mLook = lookFor(body, undefined, "medium");
  for (const item of itemsFor(m)) {
    const samples = samplesOf(m, item, body, build);
    const medium = build === "medium" ? samples : samplesOf(m, item, body, "medium");
    const was = medium.map((s) => seen(pose(rigOf(`bake:${body}:medium`, mLook), s.place), s.place));
    ctx.copies.push({ item, samples, was });
  }
  const n = ctx.copies[0].samples.length;
  const P: Params[] = Array.from({ length: n }, zero);
  const fit = fitFor(body, build);
  if (build !== "medium" && fit) {
    const belly = !!bellyOf(body, build);
    for (let i = 0; i < n; i++) {
      const s = ctx.copies[0].samples[i];
      if (belly) {
        const t = searchTuck(ctx, i, P[i], false);
        if (t) P[i].drape.belly = t;
      }
      for (const side of ["L", "R"] as const) {
        if (evalAt(ctx, i, P[i], LEG_BONES[side], false) <= 0) continue;
        const seed = legSeed(posed(s.place.pose, P[i]), fk(s.place.pose), fit, side);
        P[i][side === "L" ? "kL" : "kR"] = searchLeg(ctx, i, P[i], side, seed, false);
      }
      for (let round = 0; round < 2; round++)
        for (const side of ["L", "R"] as const) {
          const now = posed(s.place.pose, P[i]);
          const seed = s.held[side] ? holdSeed(now, fk(now), fit, side, s.face[side]) : null;
          P[i][side] = searchArm(ctx, i, P[i], side, seed ?? P[i][side], false);
        }
    }
    for (const side of ["L", "R"] as const) {
      const was = P.map((p) => p[side]);
      const r = ramped(was, (h) => (h ? Math.abs(h.turn) + Math.hypot(...h.slide) * 10 : 0), scaleHold, null);
      for (let i = 0; i < n; i++) {
        if (armOk(r[i], was[i])) continue;
        const before = evalAt(ctx, i, P[i], null, false);
        const tryP = { ...P[i], [side]: r[i] };
        if (evalAt(ctx, i, tryP, null, false) <= before) P[i] = tryP;
      }
      const k = side === "L" ? "kL" : "kR";
      const kw = P.map((p) => p[k]);
      const kr = ramped(kw, Math.abs, (v, f) => v * f, 0);
      for (let i = 0; i < n; i++) {
        if (kr[i] === kw[i]) continue;
        const before = evalAt(ctx, i, P[i], null, false);
        const tryP = { ...P[i], [k]: kr[i] };
        if (evalAt(ctx, i, tryP, null, false) <= before) P[i] = tryP;
      }
    }
    if (armBulk(body, build))
      for (let i = 0; i < n; i++) {
        if (evalAt(ctx, i, P[i], null, true) <= 0) continue;
        const score = (t: number) => evalAt(ctx, i, { ...P[i], drape: { ...P[i].drape, bulk: t } }, null, true) + SOLVE.mag * t;
        let low = score(0);
        let best = 0;
        for (const t of SOLVE.tuck) {
          const c = score(t);
          if (c < low - 1e-9) {
            low = c;
            best = t;
          }
        }
        if (best) P[i].drape.bulk = best;
      }
    if (armBulk(body, build)) {
      const was = P.map((p) => p.drape.bulk ?? 0);
      const r = ramped(was, Math.abs, (v, f) => v * f, 0);
      for (let i = 0; i < n; i++) {
        if (r[i] === was[i]) continue;
        const before = evalAt(ctx, i, P[i], null, false);
        const tryP = { ...P[i], drape: { ...P[i].drape, bulk: r[i] } };
        if (evalAt(ctx, i, tryP, null, false) <= before) P[i] = tryP;
      }
    }
    if (widerWaist(body, build))
      for (let i = 0; i < n; i++) {
        if (evalAt(ctx, i, P[i], SPINE, true) <= 0) continue;
        const score = (t: number) => evalAt(ctx, i, { ...P[i], drape: { ...P[i].drape, waist: t } }, null, true) + SOLVE.mag * t;
        let low = score(0);
        let best = 0;
        for (const t of SOLVE.tuck) {
          const c = score(t);
          if (c < low - 1e-9) {
            low = c;
            best = t;
          }
        }
        if (best) P[i].drape.waist = best;
      }
    if (widerWaist(body, build)) {
      const was = P.map((p) => p.drape.waist ?? 0);
      const r = ramped(was, Math.abs, (v, f) => v * f, 0);
      for (let i = 0; i < n; i++) {
        if (r[i] === was[i]) continue;
        const before = evalAt(ctx, i, P[i], null, false);
        const tryP = { ...P[i], drape: { ...P[i].drape, waist: r[i] } };
        if (evalAt(ctx, i, tryP, null, false) <= before) P[i] = tryP;
      }
    }
    if (belly) {
      const was = P.map((p) => p.drape.belly ?? 0);
      const r = ramped(was, Math.abs, (v, f) => v * f, 0);
      for (let i = 0; i < n; i++) {
        if (r[i] === was[i]) continue;
        const before = evalAt(ctx, i, P[i], null, false);
        const tryP = { ...P[i], drape: { ...P[i].drape, belly: r[i] } };
        if (evalAt(ctx, i, tryP, null, false) <= before) P[i] = tryP;
      }
    }
    if (ctx.copies.length > 1)
      for (let i = 0; i < n; i++) {
        if (evalAt(ctx, i, P[i], null, true) <= 0) continue;
        for (const side of ["L", "R"] as const) {
          const h = searchArm(ctx, i, P[i], side, P[i][side], true);
          if (h || evalAt(ctx, i, { ...P[i], [side]: null }, ARM_BONES[side], true) <= evalAt(ctx, i, P[i], ARM_BONES[side], true)) P[i][side] = h;
        }
      }
    abductLegs(ctx, P);
  }
  bakeDrapes(m, ctx, P, log);
  for (let i = 0; i < n; i++) P[i] = shipped(P[i]);
  const left: number[] = [];
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const c = build === "medium" ? 0 : evalAt(ctx, i, P[i], null, true);
    if (c > 0) left.push(i);
    worst = Math.max(worst, c);
  }
  return { ch: encode(P), report: { move: m.id, key: `${body}:${build}`, left, worst } };
}

export function drapeLooks(body: BodyType, build: Build): { key: string; look: Look; sleeve?: Look }[] {
  const base = OUTFITS[body];
  const sleeved = outfitOf({ ...SERVED[body], top: { piece: SOLVE.sleeve, colour: SERVED[body].top?.colour ?? "grey", pattern: "plain", tone: null }, outer: null }, body);
  const out: { key: string; look: Look; mesh: string; sleeve?: Look }[] = [];
  for (const style of HAIR_STYLES)
    out.push({ key: `hair:${style}`, look: lookFor(body, { ...base, hair: { ...base.hair, style } }, build), sleeve: lookFor(body, { ...sleeved, hair: { ...sleeved.hair, style } }, build), mesh: "body.hair.drape" });
  for (const style of BEARD_STYLES) out.push({ key: `beard:${style}`, look: lookFor(body, { ...base, beard: { style, color: base.hair.color, stubble: base.skin.shade } }, build), mesh: "body.beard.drape" });
  return out.filter((v) => {
    let has = false;
    rigOf(`bake:${body}:${v.key}:${build}`, v.look).root.traverse((o) => {
      if (o.name === v.mesh) has = true;
    });
    return has;
  });
}

type Variant = { look: Look; key: string; was: Seen[][]; name: string; sleeve?: Look };

function wasFor(ctx: Ctx, i: number, p: Params): Seen[] {
  const dLook = lookFor(ctx.body, undefined, ctx.build);
  return ctx.copies.map((copy) => {
    const s = copy.samples[i];
    const at = { ...s.place, pose: posed(s.place.pose, p) };
    return seen(pose(rigOf(`bake:${ctx.body}:${ctx.build}`, dLook), at), at);
  });
}

function swingFor(ctx: Ctx, i: number, p: Params, v: Variant, steps: number[], prev = 0): { t: number; c: number } {
  const score = (t: number) => evalAt(ctx, i, { ...p, drape: { ...p.drape, [v.name]: t } }, null, true, v) + SOLVE.mag * (Math.abs(t) + Math.abs(t - prev));
  let best = 0;
  let low = score(0);
  if (low <= 0) return { t: 0, c: 0 };
  for (const t of steps) {
    if (!t) continue;
    const c = score(t);
    if (c < low - 1e-9) {
      low = c;
      best = t;
    }
  }
  return { t: best, c: Math.max(0, low - SOLVE.mag * (Math.abs(best) + Math.abs(best - prev))) };
}

function bakeDrapes(m: MoveDef, ctx: Ctx, P: Params[], log: (s: string) => void): void {
  swingDrapes(m, ctx, P, log);
  limitDrapes(m, ctx, P);
}

function limitDrapes(m: MoveDef, ctx: Ctx, P: Params[]): void {
  const n = P.length;
  const step = (m.loop / n) * FOLD.rate + 1e-9;
  const looks = drapeLooks(ctx.body, ctx.build);
  if (!looks.some((v) => P.some((p) => p.drape[v.key]))) return;
  const base = Array.from({ length: n }, (_, i) => wasFor(ctx, i, P[i]));
  const was = ctx.copies.map((_, k) => base.map((b) => b[k]));
  const values = grid(SOLVE.swing, SOLVE.swingStep);
  for (const v of looks) {
    const now = P.map((p) => p.drape[v.key] ?? 0);
    if (!now.some((x) => x)) continue;
    let fast = false;
    for (let i = 0; i < n; i++) if (Math.abs(now[i] - now[(i + n - 1) % n]) > step) fast = true;
    if (!fast) continue;
    const variant: Variant = { look: v.look, key: `bake:${ctx.body}:${v.key}:${ctx.build}`, was, name: v.key, sleeve: v.sleeve };
    const reach = Math.ceil(SOLVE.swing / step) + 1;
    const active = new Array(n).fill(false);
    for (let i = 0; i < n; i++) if (now[i]) for (let d = -reach; d <= reach; d++) active[(((i + d) % n) + n) % n] = true;
    const cost = (i: number, t: number) => evalAt(ctx, i, { ...P[i], drape: { ...P[i].drape, [v.key]: t } }, null, true, variant) + SOLVE.mag * Math.abs(t);
    const C = Array.from({ length: n }, (_, i) => (active[i] ? values.map((t) => cost(i, t)) : values.map((t) => (t ? Infinity : 0))));
    const start = active.findIndex((a) => !a);
    const order = start < 0 ? Array.from({ length: n }, (_, i) => i) : Array.from({ length: n }, (_, i) => (start + i) % n);
    const D: number[][] = [];
    const B: number[][] = [];
    order.forEach((i, k) => {
      D.push(values.map((t, g) => {
        if (!k) return C[i][g];
        let best = Infinity;
        let arg = -1;
        values.forEach((u, h) => {
          if (Math.abs(t - u) > step) return;
          const c = D[k - 1][h] + SOLVE.mag * Math.abs(t - u);
          if (c < best) {
            best = c;
            arg = h;
          }
        });
        B[k] ??= [];
        B[k][g] = arg;
        return best + C[i][g];
      }));
    });
    let g = D[n - 1].indexOf(Math.min(...D[n - 1]));
    for (let k = n - 1; k >= 0; k--) {
      const i = order[k];
      if (values[g]) P[i].drape[v.key] = values[g];
      else delete P[i].drape[v.key];
      if (k) g = B[k][g];
    }
    const left = order.filter((i) => C[i][values.indexOf(P[i].drape[v.key] ?? 0)] > SOLVE.mag * Math.abs(P[i].drape[v.key] ?? 0) + 1e-9);
    if (left.length) throw new Error(`${m.id} ${ctx.body}:${ctx.build} ${v.key}: ${left.length} samples cannot meet FOLD.rate`);
  }
}

function swingDrapes(m: MoveDef, ctx: Ctx, P: Params[], log: (s: string) => void): void {
  const n = P.length;
  const looks = drapeLooks(ctx.body, ctx.build);
  if (!looks.length) return;
  const base = Array.from({ length: n }, (_, i) => wasFor(ctx, i, P[i]));
  const was = ctx.copies.map((_, k) => base.map((b) => b[k]));
  const variants: Variant[] = looks.map((v) => ({ look: v.look, key: `bake:${ctx.body}:${v.key}:${ctx.build}`, was, name: v.key, sleeve: v.sleeve }));
  const fine = grid(SOLVE.swing, SOLVE.swingStep);
  const left = new Set<number>();
  for (const v of variants) {
    const vals: number[] = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const got = swingFor(ctx, i, P[i], v, fine, i > 0 ? vals[i - 1] : 0);
      vals[i] = got.t;
      if (got.c > 0) left.add(i);
    }
    const r = ramped(vals, Math.abs, (x, f) => x * f, 0);
    for (let i = 0; i < n; i++) {
      if (r[i] === vals[i]) continue;
      const score = (t: number) => evalAt(ctx, i, { ...P[i], drape: { ...P[i].drape, [v.name]: t } }, null, true, v);
      if (score(r[i]) <= score(vals[i])) vals[i] = r[i];
    }
    for (let i = 0; i < n; i++) if (vals[i]) P[i].drape[v.name] = vals[i];
  }
  if (ctx.build !== "medium") for (let i = 0; i < n; i++) if (evalAt(ctx, i, P[i], null, true) > 0) left.add(i);
  if (ctx.build === "medium" || !left.size) {
    for (const i of left) log(`${m.id} ${ctx.body}:${ctx.build} sample ${i} drape left`);
    return;
  }
  const coarse = grid(SOLVE.swing, SOLVE.swingStep * 2);
  const total = (i: number, p: Params): { c: number; drape: Record<string, number> } => {
    const fresh = wasFor(ctx, i, p);
    const drape: Record<string, number> = {};
    let c = evalAt(ctx, i, p, null, true);
    for (const v of variants) {
      const vv = { ...v, was: v.was.map((w, k) => w.map((x, j) => (j === i ? fresh[k] : x))) };
      const got = swingFor(ctx, i, { ...p, drape }, vv, coarse);
      if (got.t) drape[v.name] = got.t;
      c += got.c;
    }
    return { c: c + (p.head ? SOLVE.mag * (Math.abs(p.head[0]) + Math.abs(p.head[1])) : 0), drape };
  };
  const heads: (number | null)[] = new Array(n).fill(null);
  const turns = staged(m) ? [] : [0, ...SOLVE.head, ...SOLVE.head.map((x) => -x)];
  for (const i of left) {
    let best = total(i, P[i]);
    let pick: [number, number] | null = null;
    for (const a of turns)
      for (const b of turns) {
        if (!a && !b) continue;
        const got = total(i, { ...P[i], head: [a, b] });
        if (got.c < best.c - 1e-9) {
          best = got;
          pick = [a, b];
        }
      }
    if (pick) {
      P[i] = { ...P[i], head: pick, drape: { ...P[i].drape, ...best.drape } };
      heads[i] = 1;
    }
    if (best.c > 0) log(`${m.id} ${ctx.body}:${ctx.build} sample ${i} drape left ${(best.c * 1000).toFixed(1)} after head`);
  }
  const hv = P.map((p) => p.head);
  const hr = ramped(hv, (h) => (h ? Math.abs(h[0]) + Math.abs(h[1]) : 0), (h, f) => (h && f > 0 ? ([h[0] * f, h[1] * f] as [number, number]) : null), null);
  const full = (i: number, p: Params): number => {
    const fresh = wasFor(ctx, i, p);
    let c = evalAt(ctx, i, p, null, true);
    for (const v of variants) c += evalAt(ctx, i, p, null, true, { ...v, was: v.was.map((w, k) => w.map((x, j) => (j === i ? fresh[k] : x))) });
    return c;
  };
  for (let i = 0; i < n; i++) {
    if (heads[i] || !hr[i]) continue;
    const tryP = { ...P[i], head: hr[i] };
    if (full(i, tryP) <= full(i, P[i])) P[i] = tryP;
  }
}

function q(x: number): number {
  return Math.round(x * SOLVE.scale);
}

function shipped(p: Params): Params {
  const r = (x: number) => q(x) / SOLVE.scale;
  const hold = (h: Hold | null): Hold | null => (h ? { turn: r(h.turn), slide: h.slide.map(r) as Hold["slide"] } : null);
  return { L: hold(p.L), R: hold(p.R), kL: r(p.kL), kR: r(p.kR), aL: r(p.aL), aR: r(p.aR), head: p.head ? [r(p.head[0]), r(p.head[1])] : null, drape: Object.fromEntries(Object.entries(p.drape).map(([k, v]) => [k, r(v)])) };
}

function encode(P: Params[]): Channels {
  const ch: Channels = {};
  for (const side of ["L", "R"] as const) {
    const v = P.flatMap((p) => (p[side] ? [q(p[side]!.turn), ...p[side]!.slide.map(q)] : [0, 0, 0, 0]));
    if (v.some((x) => x)) ch[side] = v;
  }
  for (const k of ["kL", "kR", "aL", "aR"] as const) {
    const v = P.map((p) => q(p[k]));
    if (v.some((x) => x)) ch[k] = v;
  }
  const h = P.flatMap((p) => (p.head ? p.head.map(q) : [0, 0]));
  if (h.some((x) => x)) ch.head = h;
  const keys = new Set(P.flatMap((p) => Object.keys(p.drape)));
  for (const key of keys) ch[key] = P.map((p) => q(p.drape[key] ?? 0));
  return ch;
}

export function bakeMoves(ids: Set<string> | null, log: (s: string) => void): { table: Table["moves"]; reports: Report[] } {
  const moves = KITS.flatMap((k) => k.moves).filter((m) => m.group !== "robot" && (!ids || ids.has(m.id)) && !pending(m.id, "clear"));
  const table: Table["moves"] = {};
  const reports: Report[] = [];
  for (const m of moves) {
    const n = Math.max(1, Math.round(m.loop / CLIP.step));
    const at: Record<string, Channels> = {};
    for (const body of bodiesFor(m))
      for (const build of ["slim", "medium", "large"] as Build[]) {
        const started = Date.now();
        const { ch, report } = bakeBuild(m, body, build, log);
        reports.push(report);
        if (Object.keys(ch).length) at[`${body}:${build}`] = ch;
        log(`${m.id} ${body}:${build} ${Object.keys(ch).join(",") || "-"} left ${report.left.length} worst ${(report.worst * 1000).toFixed(1)} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      }
    if (Object.keys(at).length) table[m.id] = { n, at };
  }
  return { table, reports };
}
