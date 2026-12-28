import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { AQUA_TIN, EGG, SCOPE_EP, TANK_BASE, TANK_H, scopeEye, scopeKnob, scopePoint } from "../../../items/private/bedroom";
import { fxMat } from "../../../fx/glow";
import { blend, type Frame, type Held } from "../../frame";
import { ANKLE } from "../../ik";
import { crouchBody, leanBody, nudge, seatBody } from "../../stance";
import { DRESSING } from "../../dress";
import wardrobe from "../../../protocol/wardrobe.json";
import { BARE_FEET, LEGACY_WEAR } from "../../../character/wear-rules";
import type { Look as Dressed, Worn } from "../../../protocol";
import { sitPhase, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { fadeHeld, plantTurn, clamp01, local, lookTo, near, partsNamed, pt, reachTo, seg, smooth, stand, step, through, toCam } from "./util";
import * as Facet from "../../../items/facet";

const mix3 = (a: Vec3, b: Vec3, k: number, lift = 0): Vec3 => {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
};

export const WARDROBE = {
  enter: 3.4,
  loop: 2.8,
  exit: 3.2,
  slide: 0.56,
  side: -0.88,
  doorAt: -0.05,
  close: 0.53,
  doorClose: 0.64,
  gripOut: 0.01,
  rod: 1.72,
  hangerZ: 0.09,
  garments: [-0.86, -0.79, -0.72, -0.65, -0.58],
  pick: 2,
  colors: ["#9fb7d9", "#d98f7e", "#b3a3c6", "#7fae96", "#e2c58f"],
  enterMarks: [0, 0.18, 0.5, 0.78, 1],
  loopMarks: [0, 1.6, 2.25, 2.8, 4.3, 4.95, 5.6],
  exitMarks: [0, 0.22, 0.48, 0.8, 1],
  stage: 1.25,
  show: 0.3,
  beatMarks: [0, 0.4, 0.7, 1.0, 2.25, 2.8],
  hangMarks: [2.25, 2.55, 2.8],
  fade: 0.4,
  squat: 0.15,
  depth: 1.0,
  offMarks: [0, 0.6, 1.9, 2.8],
  dropMarks: [1.9, 2.45, 2.8],
  dropAt: [-0.55, 1.37, 0.2],
  dressAt: [-0.8, 0.86],
};

export type DressFamily = "over" | "arms" | "legs" | "feet" | "head" | "chin" | "eyes" | "neck" | "ears" | "wrist" | "back";

export const DRESS_FAMILY: Record<string, DressFamily> = {
  body: "head",
  build: "head",
  skin: "head",
  eyes: "head",
  one_piece: "over",
  top: "over",
  outer: "arms",
  bottom: "legs",
  socks: "feet",
  shoes: "feet",
  hair: "head",
  beard: "chin",
  eyewear: "eyes",
  head: "head",
  extra: "neck",
};

const IDENTITY_SLOTS = { body: true, build: true, skin: true, eyes: true };

export const DRESS_HELD: Partial<Record<DressFamily, string>> = { over: "jacket", arms: "jacket", legs: "trousers", feet: "shoes" };

export const EXTRA_SLOT = "extra:";

export const EXTRA_FAMILY: Record<string, DressFamily> = { scarf: "neck", tie: "neck", necklace: "neck", earrings: "ears", headphones: "ears", watch: "wrist", backpack: "back" };

export const WEAR_PROP = "wear_";

export const WEAR_HELD = ["hat", "beanie", "cap", "glasses", "sunglasses", "scarf", "tie", "necklace", "earrings", "watch", "backpack", "headphones"];

export const WEAR_HAND: Record<string, Side> = { earrings: "L", watch: "R", backpack: "L" };

type Side = "L" | "R";

type Key = { L: Vec3; R: Vec3; lean?: number; crouch?: number; shrug?: number; up?: number };

export const DRESS_KEYS: Record<DressFamily, Key[]> = {
  over: [
    { L: [-0.12, 0.3, 1.45], R: [0.12, 0.3, 1.45] },
    { L: [-0.12, 0.16, 1.95], R: [0.12, 0.16, 1.95], up: 1 },
    { L: [-0.25, 0.1, 1.8], R: [0.25, 0.1, 1.8], up: 1 },
    { L: [-0.22, 0.22, 1.18], R: [0.22, 0.22, 1.18] },
    { L: [-0.19, 0.18, 1.02], R: [0.19, 0.18, 1.02] },
  ],
  arms: [
    { L: [-0.12, 0.3, 1.45], R: [0.12, 0.3, 1.45] },
    { L: [-0.32, 0.02, 1.12], R: [0.32, 0.02, 1.12] },
    { L: [-0.12, 0.26, 1.4], R: [0.12, 0.26, 1.4], shrug: 1 },
    { L: [-0.12, 0.2, 1.3], R: [0.12, 0.2, 1.3], shrug: 0.4 },
    { L: [-0.12, 0.21, 1.18], R: [0.12, 0.21, 1.18] },
  ],
  legs: [
    { L: [-0.12, 0.3, 1.3], R: [0.12, 0.3, 1.3] },
    { L: [-0.15, 0.34, 0.74], R: [0.15, 0.34, 0.74], crouch: 0.6 },
    { L: [-0.16, 0.32, 0.8], R: [0.16, 0.32, 0.8], crouch: 0.55 },
    { L: [-0.19, 0.22, 0.99], R: [0.19, 0.22, 0.99] },
    { L: [-0.2, 0.18, 1.0], R: [0.2, 0.18, 1.0] },
  ],
  feet: [
    { L: [-0.12, 0.32, 1.2], R: [0.12, 0.32, 1.2] },
    { L: [-0.14, 0.34, 0.56], R: [0.14, 0.34, 0.56], crouch: 1 },
    { L: [-0.11, 0.35, 0.57], R: [0.18, 0.34, 0.59], crouch: 1 },
    { L: [-0.18, 0.34, 0.59], R: [0.11, 0.35, 0.57], crouch: 1 },
    { L: [-0.2, 0.18, 0.96], R: [0.2, 0.18, 0.96] },
  ],
  head: [
    { L: [-0.27, 0.3, 1.42], R: [0.27, 0.3, 1.42], up: 0.3 },
    { L: [-0.235, 0.1, 1.76], R: [0.235, 0.1, 1.76], up: 0.6 },
    { L: [-0.235, -0.02, 1.73], R: [0.235, -0.02, 1.73], up: 0.6 },
    { L: [-0.235, 0.08, 1.7], R: [0.235, 0.08, 1.7], up: 0.6 },
    { L: [-0.27, 0.3, 1.42], R: [0.27, 0.3, 1.42], up: 0.3 },
  ],
  chin: [
    { L: [-0.2, 0.15, 0.95], R: [0.12, 0.26, 1.3] },
    { L: [-0.2, 0.15, 0.95], R: [0.04, 0.25, 1.58] },
    { L: [-0.2, 0.15, 0.95], R: [0.04, 0.26, 1.5] },
    { L: [-0.2, 0.15, 0.95], R: [0.05, 0.25, 1.56] },
    { L: [-0.2, 0.15, 0.95], R: [0.12, 0.26, 1.3] },
  ],
  eyes: [
    { L: [-0.12, 0.3, 1.45], R: [0.12, 0.3, 1.45] },
    { L: [-0.17, 0.21, 1.68], R: [0.17, 0.21, 1.68] },
    { L: [-0.2, 0.17, 1.68], R: [0.2, 0.17, 1.68] },
    { L: [-0.2, 0.15, 1.3], R: [0.2, 0.15, 1.3] },
    { L: [-0.2, 0.15, 1.0], R: [0.2, 0.15, 1.0] },
  ],
  neck: [
    { L: [-0.12, 0.3, 1.45], R: [0.12, 0.3, 1.45] },
    { L: [-0.09, 0.24, 1.47], R: [0.09, 0.24, 1.47] },
    { L: [-0.07, 0.23, 1.42], R: [0.07, 0.23, 1.42] },
    { L: [-0.1, 0.24, 1.32], R: [0.1, 0.24, 1.32] },
    { L: [-0.2, 0.17, 1.0], R: [0.2, 0.17, 1.0] },
  ],
  ears: [
    { L: [-0.12, 0.3, 1.45], R: [0.12, 0.3, 1.45] },
    { L: [-0.19, 0.14, 1.7], R: [0.19, 0.14, 1.7], up: 0.6 },
    { L: [-0.155, 0.07, 1.62], R: [0.155, 0.07, 1.62], up: 0.6 },
    { L: [-0.14, 0.2, 1.42], R: [0.14, 0.2, 1.42], up: 0.3 },
    { L: [-0.2, 0.17, 1.0], R: [0.2, 0.17, 1.0] },
  ],
  wrist: [
    { L: [-0.04, 0.3, 1.34], R: [0.04, 0.3, 1.36] },
    { L: [-0.05, 0.32, 1.18], R: [0.06, 0.3, 1.3] },
    { L: [-0.03, 0.32, 1.18], R: [-0.08, 0.3, 1.25] },
    { L: [-0.05, 0.32, 1.18], R: [-0.11, 0.3, 1.24] },
    { L: [-0.2, 0.17, 1.0], R: [0.2, 0.17, 1.0] },
  ],
  back: [
    { L: [-0.12, 0.3, 1.45], R: [0.12, 0.3, 1.45] },
    { L: [-0.22, 0.2, 1.42], R: [0.2, 0.22, 1.4], shrug: 1 },
    { L: [-0.21, 0.16, 1.38], R: [0.21, 0.16, 1.38], shrug: 1 },
    { L: [-0.1, 0.14, 1.3], R: [0.1, 0.14, 1.3], shrug: 0.4 },
    { L: [-0.2, 0.17, 1.0], R: [0.2, 0.17, 1.0] },
  ],
};

export type DressPlace = {
  work: [number, number];
  door: [number, number];
  handle: (s: Spot) => Vec3;
  open: (s: Spot) => Vec3;
  rod: number;
  hangerZ: number;
  garments: number[];
  dressAt: [number, number];
  dropAt: Vec3;
  turn: number;
};

const AT_WARDROBE: DressPlace = {
  work: [WARDROBE.side, WARDROBE.close],
  door: [WARDROBE.doorAt, WARDROBE.doorClose],
  handle: (s) => s.model(-0.08, 1.1, s.place.d / 2 + WARDROBE.gripOut),
  open: (s) => s.model(-0.08 + WARDROBE.slide, 1.1, s.place.d / 2 + WARDROBE.gripOut),
  rod: WARDROBE.rod,
  hangerZ: WARDROBE.hangerZ,
  garments: WARDROBE.garments,
  dressAt: [WARDROBE.dressAt[0], WARDROBE.dressAt[1]],
  dropAt: [WARDROBE.dropAt[0], WARDROBE.dropAt[1], WARDROBE.dropAt[2]],
  turn: 0,
};

export const DRESS_PLACES: Record<string, DressPlace> = { wardrobe: AT_WARDROBE };

export function placeOf(ctx: Pick<Ctx, "spot">): DressPlace {
  return (ctx.spot && DRESS_PLACES[ctx.spot.kind]) || AT_WARDROBE;
}

function wardrobeGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const P = placeOf(ctx);
  const at = s.model(P.work[0], 0, P.work[1]);
  const door = s.model(P.door[0], 0, P.door[1]);
  const handle = P.handle(s);
  const doorClosed = handle;
  const doorOpen = P.open(s);
  const look = s.poseLook + P.turn;
  return { s, look, work: pt(at[0], at[2]), door: pt(door[0], door[2]), handle, doorClosed, doorOpen };
}

function garmentTop(ctx: Ctx, i: number, shift: number): Vec3 {
  const s = spotOf(ctx);
  const P = placeOf(ctx);
  return s.model(P.garments[i % P.garments.length] + shift, P.rod, P.hangerZ);
}

export function rackShift(t: number): number {
  const q = seg(t, WARDROBE.loopMarks);
  if (q.i === 0) return 0.1 * Math.sin(Math.PI * q.k);
  return 0;
}

export type DressMotion = { slot: string; family: DressFamily; off: boolean; tint: string | null; kind: string | null; hand: Side | null };

function pieceOf(slot: string): string | null {
  return slot.startsWith(EXTRA_SLOT) ? slot.slice(EXTRA_SLOT.length) : null;
}

export function familyOf(slot: string): DressFamily {
  const piece = pieceOf(slot);
  if (piece !== null) return EXTRA_FAMILY[piece] ?? "neck";
  return DRESS_FAMILY[slot] ?? "over";
}

export function heldOf(slot: string, look: Dressed, before: Dressed | null): { kind: string | null; hand: Side | null } {
  const accessory = slot === "head" || slot === "eyewear" || slot === "extra" || pieceOf(slot) !== null;
  if (!accessory) return { kind: DRESS_HELD[familyOf(slot)] ?? null, hand: null };
  const piece = (slotWorn(look, slot) ?? (before ? slotWorn(before, slot) : null))?.piece ?? null;
  if (!piece || !WEAR_HELD.includes(piece)) return { kind: null, hand: null };
  return { kind: WEAR_PROP + piece, hand: WEAR_HAND[piece] ?? null };
}

export function beatOf(ctx: Pick<Ctx, "dress">, cycle: number): DressMotion | null {
  const beats = ctx.dress?.beats ?? [];
  if (!beats.length) return null;
  const n = Math.min(cycle, beats.length - 1);
  const b = beats[n];
  const slot = b.slots[0] ?? "top";
  const before = n > 0 ? beats[n - 1].look : null;
  return { slot, family: familyOf(slot), off: !wornIn(b.look, slot), tint: tintOf(b.look, slot) ?? (before ? tintOf(before, slot) : null), ...heldOf(slot, b.look, before) };
}

function slotWorn(look: Dressed, slot: string): Worn | null {
  switch (slot) {
    case "one_piece":
      return look.one_piece ?? null;
    case "top":
      return look.top ?? null;
    case "outer":
      return look.outer ?? null;
    case "bottom":
      return look.bottom ?? null;
    case "socks":
      return look.socks.piece === LEGACY_WEAR.socks[0] ? null : look.socks;
    case "shoes":
      return look.shoes.piece === BARE_FEET ? null : look.shoes;
    case "head":
      return look.head ?? null;
    case "eyewear":
      return look.eyewear ?? null;
    case "extra":
      return look.extras[look.extras.length - 1] ?? null;
    default: {
      const piece = pieceOf(slot);
      return piece === null ? null : (look.extras.find((w) => w.piece === piece) ?? null);
    }
  }
}

function wornIn(look: Dressed, slot: string): boolean {
  if (slot === "hair" || slot === "beard" || slot in IDENTITY_SLOTS) return true;
  return slotWorn(look, slot) !== null;
}

function tintOf(look: Dressed, slot: string): string | null {
  const w = slotWorn(look, slot);
  if (!w) return null;
  return w.tone?.main ?? wardrobe.colours.find((c) => c.id === w.colour)?.tone ?? null;
}

function keyAt(keys: Key[], k: number): Key {
  const n = keys.length - 1;
  const x = clamp01(k) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const q = smooth(x - i);
  const a = keys[i];
  const b = keys[i + 1];
  const mid = (u: number | undefined, v: number | undefined) => (u ?? 0) + ((v ?? 0) - (u ?? 0)) * q;
  const at = (p: Vec3, r: Vec3): Vec3 => [p[0] + (r[0] - p[0]) * q, p[1] + (r[1] - p[1]) * q, p[2] + (r[2] - p[2]) * q];
  return { L: at(a.L, b.L), R: at(a.R, b.R), lean: mid(a.lean, b.lean), crouch: mid(a.crouch, b.crouch), shrug: mid(a.shrug, b.shrug), up: mid(a.up, b.up) };
}

const ELBOW = { L: [0.4, -1, -0.35] as Vec3, R: [-0.4, -1, -0.3] as Vec3, upL: [1, -0.25, -0.15] as Vec3, upR: [-1, -0.25, -0.15] as Vec3 };

function elbow(side: "L" | "R", up: number): Vec3 {
  const a = side === "L" ? ELBOW.L : ELBOW.R;
  const b = side === "L" ? ELBOW.upL : ELBOW.upR;
  return [a[0] + (b[0] - a[0]) * up, a[1] + (b[1] - a[1]) * up, a[2] + (b[2] - a[2]) * up];
}

function dressPoint(ctx: Ctx) {
  const s = spotOf(ctx);
  const P = placeOf(ctx);
  const at = s.model(P.dressAt[0], 0, P.dressAt[1]);
  return pt(at[0], at[2]);
}

function posed(ctx: Ctx, t: number, key: Key): Frame {
  const g = wardrobeGeo(ctx);
  const heading = toCam(g.look, WARDROBE.stage);
  const p = dressPoint(ctx);
  const up = stand(p, heading, t);
  let f = up;
  const crouch = clamp01(((key.crouch ?? 0) - WARDROBE.squat) / (1 - WARDROBE.squat));
  if (crouch > 0) {
    const low = stand(p, heading, t, 0, crouchBody(WARDROBE.depth, 0.5));
    low.feet = { L: { p: [0.15, ANKLE, 0.0], knee: [0.35, 0.3, 1] }, R: { p: [-0.15, ANKLE, 0.0], knee: [-0.35, 0.3, 1] } };
    f = blend(up, low, crouch);
  }
  if ((key.lean ?? 0) > 0) f.body = leanBody(f.body, key.lean ?? 0);
  if ((key.shrug ?? 0) > 0) {
    nudge(f.body, "chest", -0.08 * (key.shrug ?? 0));
    nudge(f.body, "spine", 0.04 * (key.shrug ?? 0));
  }
  const at = (q: Vec3) => near(f, q[0], q[1], q[2]);
  reachTo(f, "L", at(key.L), 1, { elbow: elbow("L", key.up ?? 0) });
  reachTo(f, "R", at(key.R), 1, { elbow: elbow("R", key.up ?? 0) });
  return f;
}

function rest(ctx: Ctx, t: number): Frame {
  const g = wardrobeGeo(ctx);
  const f = stand(g.work, toCam(g.look, WARDROBE.stage), t);
  reachTo(f, "R", near(f, 0.2, 0.15, 0.95), 1, { elbow: ELBOW.R });
  reachTo(f, "L", near(f, -0.2, 0.15, 0.95), 1, { elbow: ELBOW.L });
  return f;
}

function handL(f: Frame): Vec3 {
  const p = f.hands.L!.p;
  return [p[0], p[1] + (f.rootY ?? 0), p[2]];
}

function dressBeat(ctx: Ctx, t: number, cycle: number, beat: DressMotion): Frame {
  const keys = DRESS_KEYS[beat.family];
  const kind = beat.kind;
  const tint = beat.tint ? { tint: beat.tint } : {};
  const q = seg(t, WARDROBE.beatMarks);
  const pick = cycle % placeOf(ctx).garments.length;
  const top = garmentTop(ctx, pick, 0);
  const grab: Vec3 = [top[0], top[1] - 0.12, top[2]];
  const between = (f: Frame, opacity: number): Frame => {
    if (kind && opacity > 0.001) f.held = [holding(f, kind, beat.hand, opacity, tint)];
    return f;
  };
  const swapT = DRESSING.swap * WARDROBE.loop;
  if (beat.off) return undress(ctx, t, keys, kind, beat.hand, tint);
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (q.i <= 2 && !kind) {
    const k = (t - WARDROBE.beatMarks[0]) / (WARDROBE.beatMarks[3] - WARDROBE.beatMarks[0]);
    const f = step(rest(ctx, t), posed(ctx, t, first), k);
    lookTo(f, [f.x, 1.2, f.y], 0.3);
    return f;
  }
  if (q.i <= 1) {
    const f = rest(ctx, t);
    const reachIn = q.i === 0 ? smooth(q.k) : 1;
    nudge(f.body, "spine", 0.16 * reachIn);
    nudge(f.body, "chest", 0.1 * reachIn);
    const l = q.i === 0 ? mix3(handL(f), grab, q.k, 0.04) : mix3(grab, top, q.k);
    reachTo(f, "L", l, 1, { elbow: ELBOW.L });
    if (q.i === 1) f.held = [{ kind: kind!, hand: "L", opacity: 1, ...tint }];
    lookTo(f, grab, 0.5);
    return f;
  }
  if (q.i === 2) {
    const from = rest(ctx, t);
    nudge(from.body, "spine", 0.16 * (1 - smooth(q.k)));
    nudge(from.body, "chest", 0.1 * (1 - smooth(q.k)));
    reachTo(from, "L", top, 1, { elbow: ELBOW.L });
    const to = posed(ctx, t, first);
    const f = step(from, to, q.k);
    reachTo(f, "L", mix3(top, handL(to), q.k, 0.05), 1, { elbow: ELBOW.L });
    f.held = [{ kind: kind!, hand: "L", opacity: 1, ...tint }];
    lookTo(f, handL(f), 0.4);
    return f;
  }
  if (q.i === 3) {
    const f = posed(ctx, t, keyAt(keys, q.k));
    const swap = (swapT - WARDROBE.beatMarks[3]) / (WARDROBE.beatMarks[4] - WARDROBE.beatMarks[3]);
    between(f, 1 - smooth(q.k / swap));
    lookTo(f, FACING.includes(beat.family) ? [f.x, 1.2, f.y] : beat.family === "wrist" ? handOf(f, "R") : handL(f), 0.4);
    return f;
  }
  return step(posed(ctx, t, last), rest(ctx, t), q.k);
}

const FACING: DressFamily[] = ["head", "chin", "eyes", "ears", "back"];

function handOf(f: Frame, side: Side): Vec3 {
  const p = f.hands[side]!.p;
  return [p[0], p[1] + (f.rootY ?? 0), p[2]];
}

function holding(f: Frame, kind: string, hand: Side | null, opacity: number, tint: { tint?: string }): Held {
  if (hand) return { kind, hand, opacity, ...tint };
  const L = f.hands.L!.p;
  const R = f.hands.R!.p;
  return { kind, hand: null, at: [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2 + (f.rootY ?? 0), (L[2] + R[2]) / 2], opacity, ...tint };
}

function undress(ctx: Ctx, t: number, keys: Key[], kind: string | null, hand: Side | null, tint: { tint?: string }): Frame {
  const q = seg(t, WARDROBE.offMarks);
  const swap = (DRESSING.swap * WARDROBE.loop - WARDROBE.offMarks[1]) / (WARDROBE.offMarks[2] - WARDROBE.offMarks[1]);
  const P = placeOf(ctx);
  const drop = spotOf(ctx).model(P.dropAt[0], P.dropAt[1], P.dropAt[2]);
  const carry = (f: Frame, opacity: number) => {
    if (kind) f.held = [holding(f, kind, hand, opacity, tint)];
    return f;
  };
  if (q.i === 0) {
    const f = step(rest(ctx, t), posed(ctx, t, keys[keys.length - 1]), q.k);
    lookTo(f, [f.x, 1.2, f.y], 0.3);
    return f;
  }
  if (q.i === 1) {
    const f = posed(ctx, t, keyAt(keys, 1 - q.k));
    if (q.k > swap) carry(f, smooth((q.k - swap) / WARDROBE.fade));
    lookTo(f, handL(f), 0.4);
    return f;
  }
  const end = posed(ctx, t, keys[0]);
  if (!kind) return step(end, rest(ctx, t), q.k);
  const h = seg(t, WARDROBE.dropMarks);
  if (h.i === 0) {
    const f = step(end, rest(ctx, t), h.k);
    const l = mix3(handL(end), drop, h.k, 0.04);
    reachTo(f, "L", l, 1, { elbow: ELBOW.L });
    f.held = [{ kind, hand: "L", opacity: 1, ...tint }];
    lookTo(f, drop, 0.5);
    return f;
  }
  const f = rest(ctx, t);
  reachTo(f, "L", mix3(drop, handL(f), h.k), 1, { elbow: ELBOW.L });
  lookTo(f, drop, 0.5 * (1 - h.k));
  return f;
}

function browseLoop(ctx: Ctx, t: number): Frame {
  const g = wardrobeGeo(ctx);
  const q = seg(t, WARDROBE.loopMarks);
  const show = q.i === 3 ? Math.sin(Math.PI * q.k) : 0;
  const base = toCam(g.look, WARDROBE.stage);
  const f = stand(g.work, toCam(g.look, WARDROBE.stage + WARDROBE.show * show), t);
  plantTurn(f, f.heading - base);
  const top = garmentTop(ctx, WARDROBE.pick, 0);
  const grab: Vec3 = [top[0], top[1] - 0.12, top[2]];
  const holdR = near(f, 0.12, 0.3, 1.45);
  const holdL = near(f, -0.12, 0.3, 1.45);
  const idleR = near(f, 0.2, 0.15, 0.95);
  const idleL = near(f, -0.2, 0.15, 0.95);
  let r = idleR;
  let l = idleL;
  let held: Held[] = [];
  const reachIn = q.i === 0 ? smooth(Math.min(1, q.k * 4)) : q.i === 1 ? 1 : q.i === 2 ? 1 - smooth(q.k) : q.i === 4 ? smooth(q.k) : q.i === 5 ? 1 - smooth(q.k) : 0;
  nudge(f.body, "spine", 0.16 * reachIn);
  nudge(f.body, "chest", 0.1 * reachIn);
  if (q.i === 0) {
    const k = q.k;
    const n = Math.min(4, Math.floor(k * 4));
    const flick = garmentTop(ctx, n, 0.03);
    const at: Vec3 = [flick[0], flick[1] - 0.12, flick[2]];
    l = k < 0.2 ? mix3(idleL, at, k / 0.2) : k > 0.8 ? mix3(at, grab, (k - 0.8) / 0.2) : at;
  } else if (q.i === 1) {
    l = mix3(grab, top, q.k);
  } else if (q.i === 2) {
    l = mix3(top, holdL, q.k, 0.05);
    held = [{ kind: "jacket", hand: "L", opacity: 1 }];
  } else if (q.i === 3) {
    const sway = Math.sin(q.k * Math.PI * 2) * 0.15;
    l = holdL;
    r = mix3(idleR, holdR, Math.min(1, q.k * 3));
    nudge(f.body, "chest", 0.06, sway, 0);
    nudge(f.body, "head", 0.1, -sway * 0.5, 0);
    held = q.k < 0.33 ? [{ kind: "jacket", hand: "L", opacity: 1 }] : [{ kind: "jacket", hand: null, at: mix3(holdR, holdL, 0.5), opacity: 1 }];
  } else if (q.i === 4) {
    l = mix3(holdL, top, q.k, 0.05);
    r = mix3(holdR, idleR, q.k);
    held = [{ kind: "jacket", hand: "L", opacity: 1 }];
  } else {
    l = mix3(top, idleL, q.k);
  }
  reachTo(f, "R", r, 1, { elbow: [-0.2, -1, -0.2] });
  reachTo(f, "L", l, 1, { elbow: [0.3, -1, -0.4] });
  f.held = held;
  lookTo(f, q.i === 3 ? [f.x, 1.0, f.y] : top, 0.5);
  return f;
}

export function browseAt(cycle: number, t: number): number {
  return (cycle % DRESSING.browse) * WARDROBE.loop + t;
}

function wardrobeLoop(ctx: Ctx, t: number, cycle = 0): Frame {
  const beat = beatOf(ctx, cycle);
  if (beat && cycle < (ctx.dress?.beats.length ?? 0)) return dressBeat(ctx, t, cycle, beat);
  if (beat) return rest(ctx, t);
  return browseLoop(ctx, browseAt(cycle, t));
}

export function wardrobeDoor(st: FxState): number {
  if (st.move !== "wardrobe" || st.phase === "idle") return 0;
  if (st.phase === "loop") return 1;
  const m = WARDROBE.enterMarks;
  if (st.phase === "enter") return smooth(((st.t / WARDROBE.enter - m[1]) / (m[2] - m[1]) - 0.2) / 0.6);
  const k = st.t / WARDROBE.exit;
  const e = WARDROBE.exitMarks;
  if (st.cut) return 1 - smooth((k - 0.7) / 0.3);
  return 1 - smooth(((k - e[2]) / (e[3] - e[2]) - 0.2) / 0.6);
}

function wardrobeFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = wardrobeGeo(ctx);
  if (phase === "loop") return wardrobeLoop(ctx, t, info.cycle);
  const rest = stand(g.s.stand, g.s.look, t);
  const work = stand(g.work, toCam(g.look, WARDROBE.stage), t);
  const atDoor = stand(g.door, g.look, t);
  const slideHand = (k: number, open: boolean) => {
    const f = stand(g.door, g.look, t);
    const from = open ? g.doorClosed : g.doorOpen;
    const to = open ? g.doorOpen : g.doorClosed;
    const w = Math.sin(Math.PI * clamp01(k));
    reachTo(f, "R", mix3(from, to, (k - 0.2) / 0.6), Math.min(1, w * 1.8), { elbow: [-1, -0.8, -0.2] });
    return f;
  };
  if (phase === "enter") {
    const q = seg(t / WARDROBE.enter, WARDROBE.enterMarks);
    if (q.i === 0) return step(rest, atDoor, q.k);
    if (q.i === 1) return slideHand(q.k, true);
    if (q.i === 2) return step(atDoor, work, q.k);
    return blend(work, wardrobeLoop(ctx, 0), smooth(q.k));
  }
  if (info.cut) {
    const k = t / WARDROBE.exit;
    const walk = through([work, atDoor, rest], k);
    return k < 0.35 ? blend(info.from ?? work, walk, k / 0.35) : walk;
  }
  const q = seg(t / WARDROBE.exit, WARDROBE.exitMarks);
  if (q.i === 0) return blend(info.from ?? wardrobeLoop(ctx, 0), work, smooth(q.k));
  if (q.i === 1) return step(work, atDoor, q.k);
  if (q.i === 2) return slideHand(q.k, false);
  return step(atDoor, rest, q.k);
}

export const WARDROBE_MOVE: MoveDef = { id: "wardrobe", group: "idle_time", item: "wardrobe", held: "jacket", enter: WARDROBE.enter, loop: WARDROBE.loop, exit: WARDROBE.exit, facing: "item", face: 1, allow: [{ body: /^(hand|forearm)\.[LR]$/, part: /^wardrobe\.(door|handle|rod)$/ }], frame: fadeHeld(wardrobeFrame) };

function wardrobeFx(live: Live) {
  const doors = partsNamed(live, "wardrobe.door").filter((d) => d.position.x < 0);
  const handles = partsNamed(live, "wardrobe.handle").filter((d) => d.position.x < 0);
  const slide = new THREE.Group();
  slide.name = "wardrobe.slide";
  live.model.add(slide);
  for (const d of [...doors, ...handles]) slide.add(d);
  const rack = new THREE.Group();
  rack.name = "wardrobe.rack";
  live.overlay.add(rack);
  const rod = new THREE.Mesh(Facet.cylinder(0.012, 0.012, 1.0, 12), new THREE.MeshStandardMaterial({ color: "#d6dce4", metalness: 0.8, roughness: 0.25 }));
  rod.rotation.z = Math.PI / 2;
  rod.position.set(-0.55, WARDROBE.rod + 0.03, WARDROBE.hangerZ);
  rod.name = "wardrobe.rod";
  rack.add(rod);
  const items = WARDROBE.garments.map((x, i) => {
    const gr = new THREE.Group();
    gr.name = "wardrobe.garment";
    const hook = new THREE.Mesh(Facet.band(0.03, 0.005, 12, Math.PI), new THREE.MeshStandardMaterial({ color: "#aeb8c6", metalness: 0.5 }));
    hook.position.y = 0.0;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.36), new THREE.MeshStandardMaterial({ color: "#c9a27e" }));
    bar.position.y = -0.05;
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.34), new THREE.MeshStandardMaterial({ color: WARDROBE.colors[i], roughness: 0.9 }));
    cloth.position.y = -0.38;
    for (const m of [hook, bar, cloth]) {
      m.name = "fx.wardrobe.cloth";
      gr.add(m);
    }
    gr.position.set(x, WARDROBE.rod, WARDROBE.hangerZ);
    rack.add(gr);
    return gr;
  });
  return (st: FxState) => {
    const open = wardrobeDoor(st);
    slide.position.x = WARDROBE.slide * open;
    rack.visible = open > 0.02;
    const busy = st.move === "wardrobe" && st.phase === "loop";
    const beats = st.dress?.beats.length ?? 0;
    if (beats) {
      items.forEach((gr, i) => {
        gr.position.x = WARDROBE.garments[i];
        gr.rotation.z = 0;
        let gone = false;
        for (let n = 0; n < beats && n <= st.cycle; n++) {
          if (n % WARDROBE.garments.length !== i) continue;
          const b = st.dress!.beats[n];
          const slot = b.slots[0] ?? "top";
          if (!DRESS_HELD[familyOf(slot)] || !wornIn(b.look, slot)) continue;
          if (n < st.cycle || st.phase !== "loop" || st.t >= WARDROBE.beatMarks[1]) gone = true;
        }
        gr.visible = !(gone && st.phase !== "enter");
      });
      return;
    }
    const q = busy ? seg(browseAt(st.cycle, st.t), WARDROBE.loopMarks) : null;
    items.forEach((gr, i) => {
      const push = q && q.i === 0 ? Math.max(0, Math.min(1, q.k * 4 - i)) * 0.06 : 0;
      gr.position.x = WARDROBE.garments[i] + push;
      gr.rotation.z = q && q.i === 0 ? 0.08 * Math.sin(q.k * 12 + i) * Math.max(0, 1 - Math.abs(q.k * 4 - i)) : 0;
      gr.visible = !(i === WARDROBE.pick && q && q.i >= 2 && q.i <= 4);
    });
  };
}

export const MIRROR = { enter: 1.0, loop: 4.4, exit: 1.0, marks: [0, 1.1, 1.9, 2.7, 3.5, 4.4], turn: 0.38 };

function mirrorLoop(ctx: Ctx, t: number): Frame {
  const s = spotOf(ctx);
  const q = seg(t, MIRROR.marks);
  const turn = q.i === 1 ? MIRROR.turn * Math.sin(Math.PI * q.k) : q.i === 2 ? -MIRROR.turn * Math.sin(Math.PI * q.k) : 0;
  const f = plantTurn(stand(s.pose, s.poseLook + turn, t), turn);
  const tug = q.i === 0 ? Math.sin(q.k * Math.PI * 3) * 0.03 : 0;
  const tl = near(f, -0.15, 0.16, 1.0 - tug);
  const tr = near(f, 0.15, 0.16, 1.0 - tug);
  const il = near(f, -0.2, 0.1, 0.92);
  const ir = near(f, 0.2, 0.1, 0.92);
  const pl = near(f, -0.2, -0.02, 1.0);
  const pr = near(f, 0.1, 0.17, 1.42);
  let l = tl;
  let r = tr;
  if (q.i === 1) {
    l = mix3(tl, il, q.k);
    r = mix3(tr, ir, q.k);
  } else if (q.i === 2) {
    l = il;
    r = ir;
  } else if (q.i === 3) {
    l = mix3(il, pl, q.k);
    r = mix3(ir, pr, q.k);
    nudge(f.body, "head", -0.12 * smooth(q.k), 0, 0.12 * smooth(q.k));
  } else if (q.i === 4) {
    l = mix3(pl, near(f, -0.15, 0.16, 1.0), q.k);
    r = mix3(pr, near(f, 0.15, 0.16, 1.0), q.k);
    nudge(f.body, "head", -0.12 * (1 - smooth(q.k)), 0, 0.12 * (1 - smooth(q.k)));
  }
  reachTo(f, "L", l, 1, { elbow: [1, -0.6, -0.4] });
  reachTo(f, "R", r, 1, { elbow: [-1, -0.8, -0.1] });
  lookTo(f, [s.poseLookAt.x, 1.6, s.poseLookAt.y], 0.7);
  return f;
}

function mirrorFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return mirrorLoop(ctx, t);
  const rest = stand(s.stand, s.look, t);
  if (phase === "enter") return blend(rest, mirrorLoop(ctx, 0), smooth(t / MIRROR.enter));
  return blend(mirrorLoop(ctx, 0), rest, smooth(t / MIRROR.exit));
}

export const AQUA = {
  enter: 1.6,
  loop: 4.6,
  exit: 1.6,
  marks: [0, 1.3, 1.8, 4.1, 4.6],
  lid: TANK_BASE + 0.03 + TANK_H + 0.05,
  tin: AQUA_TIN,
  glassY: TANK_BASE + 0.3,
  sweep: 0.18,
  center: 0.16,
  stage: 1.25,
  lean: 0.15,
  look: 0.45,
  at: { x: 0.22, z: 0.64 },
  twist: 0.45,
  done: Math.PI / 2,
};

function aquaGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const p = s.model(AQUA.at.x, 0, AQUA.at.z);
  return { s, at: pt(p[0], p[2]), tin: s.model(AQUA.tin.x, AQUA.lid + 0.08, AQUA.tin.z), front: s.place.d / 2 + 0.05 };
}

function aquaLoop(ctx: Ctx, t: number): Frame {
  const g = aquaGeo(ctx);
  const q = seg(t, AQUA.marks);
  const crouch = q.i === 1 ? smooth(q.k) : q.i === 2 ? 1 : q.i === 3 ? 1 - smooth(q.k) : 0;
  const f = stand(g.at, toCam(g.s.poseLook, AQUA.stage), t);
  f.body = leanBody(f.body, AQUA.lean * crouch);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + 0.02 * crouch, f.body.hips[2]];
  f.feet = { L: { p: [0.12, ANKLE, -0.03], knee: [0.2, 0, 1] }, R: { p: [-0.12, ANKLE, -0.03], knee: [-0.2, 0, 1] } };
  const tw = AQUA.twist * (q.i === 0 ? 1 : q.i === 1 ? 1 - smooth(q.k) : q.i === 3 ? smooth(q.k) : 0);
  nudge(f.body, "spine", 0, tw * 0.4, 0);
  nudge(f.body, "chest", 0, tw * 0.6, 0);
  const shake = q.i === 0 ? Math.sin(q.k * Math.PI * 8) * 0.025 * Math.sin(Math.PI * q.k) : 0;
  const tinHand: Vec3 = [g.tin[0], g.tin[1] + shake, g.tin[2]];
  const rest = near(f, 0.18, 0.12, 0.95 - 0.02 * crouch);
  reachTo(f, "R", q.i === 0 ? tinHand : q.i === 1 ? mix3(tinHand, rest, q.k) : q.i === 3 ? mix3(rest, tinHand, q.k) : rest, 1, { elbow: [-1, -0.7, -0.2] });
  const x = q.i === 2 ? AQUA.center + AQUA.sweep * Math.sin((q.k * 2 - 0.5) * Math.PI) : AQUA.center - AQUA.sweep;
  const finger = g.s.model(x, AQUA.glassY + 0.08 * Math.sin(q.k * 9), g.front);
  const idleL = near(f, -0.18, 0.12, 0.95 - 0.02 * crouch);
  reachTo(f, "L", q.i === 1 ? mix3(idleL, finger, q.k) : q.i === 2 ? finger : q.i === 3 ? mix3(finger, idleL, q.k) : idleL, 1, { elbow: [1, -0.6, -0.7], wrist: [-0.2, 0, 0] });
  lookTo(f, q.i >= 1 && q.i <= 3 ? finger : [g.tin[0], AQUA.lid, g.tin[2]], AQUA.look);
  f.held = [{ kind: "fish_food", hand: "R", opacity: 1 }];
  return f;
}

function aquaFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return aquaLoop(ctx, t);
  const rest = stand(s.stand, s.look, t);
  const g = aquaGeo(ctx);
  const at = (k: number) => {
    const f = stand(g.at, toCam(s.poseLook, AQUA.stage), t);
    nudge(f.body, "spine", 0, AQUA.twist * 0.4, 0);
    nudge(f.body, "chest", 0, AQUA.twist * 0.6, 0);
    reachTo(f, "R", [g.tin[0], g.tin[1] + 0.02, g.tin[2]], Math.sin(Math.PI * clamp01(k)), { elbow: [-1, -0.7, -0.2] });
    return f;
  };
  if (phase === "enter") {
    const k = t / AQUA.enter;
    if (k < 0.5) return blend(rest, at(0.5), smooth(k / 0.5));
    const f = blend(at(0.5), aquaLoop(ctx, 0), smooth((k - 0.5) / 0.5));
    f.held = [{ kind: "fish_food", hand: "R", opacity: 1 }];
    return f;
  }
  const k = t / AQUA.exit;
  const done = stand(s.stand, toCam(s.look, AQUA.done), t);
  if (info.cut) return blend(info.from ?? aquaLoop(ctx, 0), done, smooth(k));
  if (k < 0.5) {
    const f = blend(info.from ?? aquaLoop(ctx, 0), at(0.5), smooth(k / 0.5));
    f.held = [{ kind: "fish_food", hand: "R", opacity: 1 }];
    return f;
  }
  return blend(at(0.5), done, smooth((k - 0.5) / 0.5));
}

function aquaFx(live: Live) {
  const fish = new THREE.Group();
  fish.name = "fx.aquarium.fish";
  const body = new THREE.Mesh(Facet.ball(0.048), fxMat("#f472b6", 0.6));
  body.scale.set(1.5, 0.9, 0.55);
  const tail = new THREE.Mesh(Facet.cone(0.034, 0.05, 8), fxMat("#f472b6", 0.6));
  tail.rotation.z = Math.PI / 2;
  tail.position.x = -0.088;
  fish.add(body, tail);
  live.overlay.add(fish);
  const flakes: THREE.Mesh[] = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.012), fxMat("#fbbf24", 0.6));
    m.name = "fx.aquarium.flake";
    live.overlay.add(m);
    flakes.push(m);
  }
  const tin = partsNamed(live, "aquarium.tin");
  return (st: FxState) => {
    const busy = st.move === "aquarium" && st.phase === "loop";
    const q = busy ? seg(st.t, AQUA.marks) : null;
    const x = q && q.i === 2 ? AQUA.center + AQUA.sweep * Math.sin((q.k * 2 - 0.5) * Math.PI) : AQUA.center - AQUA.sweep + 0.1 * Math.sin(st.time);
    const dir = q && q.i === 2 ? Math.cos((q.k * 2 - 0.5) * Math.PI) : 1;
    fish.position.set(x - 0.02 * Math.sign(dir), AQUA.glassY + (q && q.i === 2 ? 0.08 * Math.sin(q.k * 9) : 0.05), live.place.d / 2 - 0.06);
    fish.rotation.y = dir >= 0 ? 0 : Math.PI;
    flakes.forEach((m, i) => {
      const fall = q && q.i === 0 ? clamp01(q.k * 1.4 - i * 0.04) : q ? 1 : 0;
      m.visible = !!q && fall > 0;
      m.position.set(AQUA.tin.x - 0.06 + (i % 4) * 0.03, AQUA.lid - 0.05 - fall * 0.35, AQUA.tin.z - 0.05 + (i % 3) * 0.03);
      m.rotation.y = i + fall * 4;
    });
    const out = st.move === "aquarium" && st.phase !== "idle" && !(st.phase === "enter" && st.t / AQUA.enter < 0.5) && !(st.phase === "exit" && (st.cut || st.t / AQUA.exit > 0.5));
    for (const t of tin) t.visible = !out;
  };
}

export const SCOPE = {
  enter: 1.4,
  loop: 4.6,
  exit: 1.2,
  marks: [0, 1.4, 2.0, 2.6, 3.2, 4.6],
  bend: 0.3,
  wow: 0.55,
  reach: 0.3,
  gaze: 1.2,
  lift: 0.55,
  sky: { up: 2.6, out: 3 },
};

function scopeBody(t: number, bend: number): Frame["body"] {
  const b = stand(pt(0, 0), 0, t).body;
  b.hips = [0, 0, -0.05 * bend];
  nudge(b, "hips", 1.06 * bend);
  nudge(b, "spine", 0.1 * bend);
  nudge(b, "chest", 0.06 * bend);
  return b;
}

function scopeAt(ctx: Ctx) {
  const s = spotOf(ctx);
  const eye = s.model(...scopeEye());
  const o = s.model(0, 0, 0);
  const x = s.model(-1, 0, 0);
  const heading = Math.atan2(x[0] - o[0], x[2] - o[2]);
  const p = pt(eye[0] - Math.sin(heading) * SCOPE.reach, eye[2] - Math.cos(heading) * SCOPE.reach);
  const knob = s.model(...scopeKnob());
  const out = s.model(...scopePoint(-SCOPE.gaze, SCOPE_EP.along));
  return { s, p, heading, eye, knob, out };
}

function scopeLoop(ctx: Ctx, t: number): Frame {
  const q = seg(t, SCOPE.marks);
  const bend = q.i === 0 ? 1 : q.i === 1 ? 1 - smooth(q.k) : q.i === 2 ? 0 : q.i === 3 ? smooth(q.k) : 1;
  const wow = q.i === 1 ? smooth(q.k) : q.i === 2 ? 1 : q.i === 3 ? 1 - smooth(q.k) : 0;
  const g = scopeAt(ctx);
  const heading = toCam(g.heading, SCOPE.wow * wow);
  const f = stand(g.p, heading, t, 0, scopeBody(t, bend * SCOPE.bend));
  f.feet = { L: { p: [0.12, ANKLE, 0.02], knee: [0.2, 0, 1] }, R: { p: [-0.12, ANKLE, -0.02], knee: [-0.2, 0, 1] } };
  plantTurn(f, heading - g.heading);
  const twist = q.i === 0 ? Math.sin(q.k * Math.PI * 4) * 0.4 : 0;
  const idle = near(f, 0.2, 0.12 + 0.1 * bend, 0.95 - 0.04 * bend);
  const up = near(f, 0.16, 0.22, 1.2);
  const r = q.i === 0 ? g.knob : q.i === 1 ? mix3(g.knob, up, q.k) : q.i === 2 ? up : q.i === 3 ? mix3(up, idle, q.k) : mix3(idle, g.knob, (q.k - 0.55) / 0.45);
  reachTo(f, "R", r, 1, { elbow: [-0.4, -1, -0.2], twist });
  reachTo(f, "L", near(f, -0.18, 0.12 + 0.06 * bend, 0.95 - 0.06 * bend), 1, { elbow: [1, -1, -0.2] });
  const sky = local(f, -0.4, SCOPE.sky.up, SCOPE.sky.out);
  lookTo(f, mix3(g.out, sky, wow), 0.9);
  return f;
}

function scopeFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return scopeLoop(ctx, t);
  const rest = stand(s.stand, s.look, t);
  if (phase === "enter") {
    const k = t / SCOPE.enter;
    const f = step(rest, scopeLoop(ctx, 0), k);
    const low = near(f, 0.2, 0.15, 0.92);
    const r = k < SCOPE.lift ? low : mix3(low, scopeAt(ctx).knob, smooth((k - SCOPE.lift) / (1 - SCOPE.lift)));
    reachTo(f, "R", r, smooth(clamp01(k / SCOPE.lift)), { elbow: [-0.4, -1, -0.2] });
    return f;
  }
  const k = t / SCOPE.exit;
  const f = step(scopeLoop(ctx, 0), rest, k);
  const low = near(f, 0.2, 0.15, 0.92);
  const r = k < 1 - SCOPE.lift ? mix3(scopeAt(ctx).knob, low, smooth(k / (1 - SCOPE.lift))) : low;
  reachTo(f, "R", r, smooth(clamp01((1 - k) / SCOPE.lift)), { elbow: [-0.4, -1, -0.2] });
  return f;
}

export const SWING = {
  enter: 2.6,
  loop: 3.6,
  exit: 2.4,
  amp: 0.05,
  enterMarks: [0, 0.55, 1],
  exitMarks: [0, 0.4, 1],
  cutMarks: [0, 0.26, 1],
  enterCut: [0, 0.14, 1],
  seatIn: 0.02,
};

function swingGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const c = s.model(0, 0, EGG.z + SWING.seatIn);
  const hook = s.model(0, EGG.hook, EGG.z);
  return { s, seat: { x: c[0], y: c[2], heading: s.poseLook, height: EGG.seat }, hook };
}

export function swingAngle(t: number): number {
  return SWING.amp * Math.sin((t / SWING.loop) * Math.PI * 2);
}

export function curled(ctx: Ctx, t: number, a: number): Frame {
  const g = swingGeo(ctx);
  const drop = EGG.hook - EGG.seat;
  const shift = Math.sin(a) * drop;
  const fx = Math.sin(g.seat.heading);
  const fz = Math.cos(g.seat.heading);
  const p = seatBody(EGG.seat, 0.02);
  nudge(p, "hips", -0.18 - a);
  nudge(p, "spine", 0.1);
  nudge(p, "chest", 0.12);
  nudge(p, "head", 0.1);
  const f = stand(pt(g.seat.x + fx * shift, g.seat.y + fz * shift), g.seat.heading, t, 0, p);
  f.feet = {
    L: { p: [0.1, EGG.seat + 0.06, 0.36], knee: [0.3, 1, 0.6] },
    R: { p: [-0.1, EGG.seat + 0.06, 0.34], knee: [-0.3, 1, 0.6] },
  };
  reachTo(f, "L", near(f, -0.08, 0.38, EGG.seat + 0.42), 1, { elbow: [1, -0.4, 0.2] });
  reachTo(f, "R", near(f, 0.08, 0.38, EGG.seat + 0.4), 1, { elbow: [-1, -0.4, 0.2] });
  return f;
}

function swingFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = swingGeo(ctx);
  if (phase === "loop") return curled(ctx, t, swingAngle(t));
  const rest = stand(g.s.stand, g.s.look, t);
  if (phase === "enter") {
    const q = seg(t / SWING.enter, SWING.enterMarks);
    if (q.i === 0) return sitPhase(rest, g.seat, q.k, t);
    return blend(sitPhase(rest, g.seat, 1, t), curled(ctx, t, 0), smooth(q.k));
  }
  const st = info.stopped;
  const e = st && st.phase === "enter" ? seg(st.t / SWING.enter, SWING.enterMarks) : null;
  if (e && e.i === 0) return sitPhase(rest, g.seat, e.k * (1 - t / SWING.exit), t);
  const curl = e ? [0, SWING.enterCut[1] + (SWING.cutMarks[1] - SWING.enterCut[1]) * e.k, 1] : null;
  const q = seg(t / SWING.exit, curl ?? (info.cut ? SWING.cutMarks : SWING.exitMarks));
  if (q.i === 0) return blend(info.from ?? curled(ctx, t, 0), sitPhase(rest, g.seat, 1, t), smooth(q.k));
  return sitPhase(rest, g.seat, 1 - q.k, t);
}

function swingFx(live: Live) {
  const pod = live.part("swing.pod");
  const chain = live.part("swing.chain");
  const pivot = new THREE.Group();
  pivot.name = "swing.pivot";
  pivot.position.set(0, EGG.hook, EGG.z);
  live.overlay.add(pivot);
  for (const o of [pod, chain]) {
    if (!o) continue;
    o.position.sub(pivot.position);
    pivot.add(o);
  }
  return (st: FxState) => {
    pivot.rotation.x = st.move === "swing" && st.phase === "loop" ? -swingAngle(st.t) : 0;
  };
}

const shell = { body: /.*/, part: /^swing\.(egg|cap|weave|cushion|backcushion|arc|chain)$/ };

export const swing: MoveDef = { id: "swing", group: "idle_time", item: "hanging_chair", held: null, enter: SWING.enter, loop: SWING.loop, exit: SWING.exit, facing: "pose", face: 1, exitBlend: 0.05, allow: [shell, { body: /^foot\./, part: /^swing\.(base|basetop)$/ }], frame: swingFrame };

export const ROOM_KITS: Kit[] = [
  { kind: "wardrobe", moves: [WARDROBE_MOVE], fx: wardrobeFx },
  { kind: "mirror", moves: [{ id: "mirror", group: "idle_time", item: "mirror", held: null, enter: MIRROR.enter, loop: MIRROR.loop, exit: MIRROR.exit, facing: "free", frame: mirrorFrame }] },
  { kind: "aquarium", moves: [{ id: "aquarium", group: "idle_time", item: "aquarium", held: "fish_food", enter: AQUA.enter, loop: AQUA.loop, exit: AQUA.exit, facing: "item", face: 1, allow: [{ body: /^hand\./, part: /^aquarium\.(lid|tin|glass|water)$/ }], frame: fadeHeld(aquaFrame) }], fx: aquaFx },
  { kind: "telescope", moves: [{ id: "telescope", group: "idle_time", item: "telescope", held: null, enter: SCOPE.enter, loop: SCOPE.loop, exit: SCOPE.exit, facing: "item", face: 1, allow: [{ body: /^hand\.R$/, part: /^telescope\.(knob|tube|focuser|ring)$/ }], frame: scopeFrame }] },
  { kind: "hanging_chair", moves: [swing], fx: swingFx },
];

