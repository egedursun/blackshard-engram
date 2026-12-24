import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { DESK_HEIGHT } from "../../../items/furniture";
import { OBSIDIAN } from "../../../items/command/lab";
import { BRAND } from "../../../scene/theme";
import { rootMatrix, type Frame, type Hand } from "../../frame";
import { smooth } from "../../sequence";
import { spot } from "../../spots";
import { hunch, nudge } from "../../stance";
import { body, bump, clamp01, ramp, spotOf, vec } from "../kit";
import { chairNow, chairPlan, deskFrame, placeChair, DESK_SIT } from "../seat";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Seats, Spot } from "../types";
import { mixV } from "./common";

export const TABLE = {
  enter: DESK_SIT.enter,
  exit: DESK_SIT.exit,
  seat: 0.48,
  top: DESK_HEIGHT + 0.002,
  palm: 0.055,
  plate: 0.47,
  toe: 0.17,
  hunch: 0.25,
  hinge: 0.16,
  gaze: 0.75,
  across: { from: -0.2, keep: 0.2 },
  figureScale: 1.7,
  plateW: 0.32,
  plateD: 0.21,
  coinR: 0.04,
  cardScale: 1.75,
  card: { w: 0.16, h: 0.22, gap: 0.014, z: 0.32, tilt: -0.22 },
  label: { w: 0.2, h: 0.08, tilt: 0.75, ahead: 0.19 },
  stoneR: 0.055,
  reachZ: 0.45,
  slotLit: BRAND.cyan,
  slotDim: BRAND.lavender,
  slotR: OBSIDIAN.radius - 0.09,
  rippleMax: 0.44,
  figure: 0.15,
  fadeIn: 0.82,
  mouth: { up: 0.07, ahead: 0.11 },
  violet: BRAND.violet,
  cyan: BRAND.cyan,
  gold: BRAND.warning,
  pink: BRAND.pink,
  lavender: BRAND.lavender,
  green: BRAND.success,
  red: BRAND.destructive,
  dark: BRAND.background,
  loops: {
    engram_search: 2.6,
    engram_inspect: 2.8,
    engram_card: 3.0,
    engram_contact: 3.6,
    engram_save: 3.0,
    engram_list: 2.6,
    engram_delete: 2.8,
    engram_block: 3.8,
    engram_offer_make: 2.8,
    engram_offer_deliver: 3.0,
    engram_offer_accept: 2.8,
    engram_offer_decline: 2.6,
    engram_room_open: 3.2,
    engram_room_ask: 3.4,
  },
  room: { max: 9, radius: 0.5, span: 0.9, scale: 0.8, rise: 0.07, guess: 3, dim: 0.32 },
};

type Id = keyof typeof TABLE.loops;

type Reach = { x: number; y: number; z: number; w: number; down?: boolean; up?: boolean; fist?: number };

type Figure = { x: number; y: number; z: number; s: number; a: number; color: string };

type Disc = { x: number; y: number; z: number; a: number };

type Look = {
  L?: Reach;
  R?: Reach;
  eye?: Vec3;
  lean?: number;
  ripples: (Disc & { r: number })[];
  figures: Figure[];
  labels: (Disc & { price: string })[];
  card: { y: number; a: number; layers: { dx: number; rot: number }[] } | null;
  stone: (Disc & { crack: number; rim: string; glow: number }) | null;
  whisper: number;
  slots: number[];
  plate: (Disc & { flip: number; seal: number }) | null;
  pack: Disc | null;
  coins: Disc[];
  heldStone: number;
};

function blank(): Look {
  return { ripples: [], figures: [], labels: [], card: null, stone: null, whisper: 0, slots: [], plate: null, pack: null, coins: [], heldStone: 0 };
}

export function slotAt(k: number): [number, number] {
  const a = ((k + 0.5) * Math.PI) / 4;
  return [Math.sin(a) * TABLE.slotR, Math.cos(a) * TABLE.slotR];
}

function slotPath(s: number): [number, number] {
  const a = ((s + 0.5) * Math.PI) / 4;
  return [Math.sin(a) * TABLE.slotR, Math.cos(a) * TABLE.slotR];
}

const Y = (lift = 0) => TABLE.top + TABLE.palm + lift;

function rest(side: "L" | "R"): Reach {
  return { x: side === "L" ? -0.17 : 0.17, y: Y(), z: 0.56, w: 1, down: true };
}

function dims(lit: number[]): number[] {
  return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => Math.max(0.5, lit[k] ?? 0));
}

const SEARCH_SPOTS: [number, number, string][] = [
  [-0.3, 0.14, TABLE.violet],
  [0.32, 0.08, TABLE.cyan],
  [0.02, -0.06, TABLE.pink],
];

export function roomSeat(i: number, n: number): [number, number] {
  const R = TABLE.room;
  const a = n <= 1 ? 0 : -((R.span * Math.PI) / 2) + (i * R.span * Math.PI) / (n - 1);
  return [Math.sin(a) * R.radius, -Math.cos(a) * R.radius];
}

export function seatsOr(seats: Seats | null | undefined): Seats {
  const known = seats && seats.people > 0 ? seats : null;
  const n = Math.min(TABLE.room.max, known ? known.people : TABLE.room.guess);
  const lit = (known ? known.lit : Array.from({ length: n }, (_, i) => i)).filter((i) => i >= 0 && i < n);
  return { people: n, lit };
}

const SCRIPTS: Record<Id, (t: number, seats?: Seats | null) => Look> = {
  engram_room_open(t, seats) {
    const L = TABLE.loops.engram_room_open;
    const R = TABLE.room;
    const o = blank();
    const { people, lit } = seatsOr(seats);
    const raise = bump(t, 0.2, L - 0.2, 0.7);
    o.R = { x: 0.04, y: Y(0.1 * raise), z: 0.4 - 0.06 * raise, w: 1, down: raise < 0.5 };
    o.L = rest("L");
    o.lean = 0.5 * raise;
    const out = 1 - ramp(t, L - 0.35, L - 0.05);
    for (let i = 0; i < people; i++) {
      const [x, z] = roomSeat(i, people);
      const stays = lit.includes(i);
      const rise = ramp(t, 0.35 + i * 0.12, 0.95 + i * 0.12);
      const gone = stays ? 0 : ramp(t, 1.6, 2.4);
      const a = rise * (1 - gone) * out;
      if (a > 0.001) o.figures.push({ x, y: TABLE.top - R.rise * (1 - rise), z, s: R.scale, a, color: stays ? TABLE.violet : TABLE.lavender });
    }
    o.eye = [0, TABLE.top + 0.1, -0.1];
    return o;
  },
  engram_room_ask(t, seats) {
    const L = TABLE.loops.engram_room_ask;
    const R = TABLE.room;
    const o = blank();
    const { people, lit } = seatsOr(seats);
    const say = bump(t, 0.25, 1.6, 0.6);
    o.R = { x: 0.04, y: Y(0.1 * say), z: 0.4 - 0.06 * say, w: 1, up: say > 0.5 };
    o.L = rest("L");
    o.lean = 0.6 * say;
    o.whisper = 0;
    for (let i = 0; i < 3; i++) {
      const k = ramp(t, 0.9 + i * 0.3, 1.9 + i * 0.3);
      if (k > 0 && k < 1) o.ripples.push({ x: 0, y: TABLE.top, z: 0, r: 0.05 + k * R.radius, a: Math.sin(Math.PI * Math.sqrt(k)) });
    }
    const out = 1 - ramp(t, L - 0.35, L - 0.05);
    const shown = ramp(t, 0.1, 0.5) * out;
    for (let i = 0; i < people; i++) {
      const [x, z] = roomSeat(i, people);
      const asked = lit.includes(i);
      const glow = asked ? ramp(t, 1.4, 1.9) : 0;
      const a = shown * (R.dim + (1 - R.dim) * glow);
      if (a > 0.001) o.figures.push({ x, y: TABLE.top, z, s: R.scale * (1 + 0.12 * glow), a, color: asked && glow > 0.5 ? TABLE.cyan : TABLE.lavender });
    }
    o.eye = [0, TABLE.top + 0.04, 0];
    return o;
  },
  engram_search(t) {
    const L = TABLE.loops.engram_search;
    const o = blank();
    const palm: [number, number] = [0.02, 0.36];
    const press = bump(t, 0.1, L - 0.1, L - 0.9);
    o.R = { x: palm[0], y: Y(0.1 * (1 - press)), z: palm[1] + 0.04 * (1 - press), w: 1, down: true };
    o.L = rest("L");
    o.lean = press;
    for (let i = 0; i < 3; i++) {
      const k = ramp(t, 0.45 + i * 0.35, 1.45 + i * 0.35);
      if (k > 0 && k < 1) o.ripples.push({ x: palm[0], y: TABLE.top, z: palm[1], r: 0.05 + k * TABLE.rippleMax, a: Math.sin(Math.PI * Math.sqrt(k)) });
    }
    SEARCH_SPOTS.forEach(([x, z, color]) => {
      const d = Math.hypot(x - palm[0], z - palm[1]);
      const reach = 0.45 + ((d - 0.05) / TABLE.rippleMax) * 1.0;
      const k = ramp(t, reach, reach + 0.45) * (1 - ramp(t, L - 0.35, L - 0.05));
      if (k > 0.001) o.figures.push({ x, y: TABLE.top - TABLE.figure * 0.8 * (1 - k), z, s: 1, a: k, color });
    });
    const look = ramp(t, 1.0, 1.6) * (1 - ramp(t, L - 0.6, L - 0.1));
    o.eye = mixV([palm[0], TABLE.top, palm[1] - 0.05], [0, TABLE.top + 0.12, 0.08], look);
    return o;
  },
  engram_inspect(t) {
    const L = TABLE.loops.engram_inspect;
    const o = blank();
    const pull = ramp(t, 0.45, 1.3);
    const spread = ramp(t, 1.05, 1.55);
    const vis = ramp(t, 0, 0.25) * (1 - ramp(t, L - 0.35, L - 0.05));
    const tag = ramp(t, 1.45, 1.8) * vis;
    for (const [side, sx] of [["L", -1], ["R", 1]] as const) {
      const p = vec(t, [
        [0, [sx * 0.13, Y(0.02), 0.54]],
        [0.45, [sx * 0.1, Y(0.15), 0.32]],
        [1.3, [sx * 0.1, Y(0.12), 0.42]],
        [1.6, [sx * 0.2, Y(0.05), 0.5]],
        [2.2, [sx * 0.2, Y(0.05), 0.5]],
        [L - 0.05, [sx * 0.13, Y(0.02), 0.54]],
      ]);
      o[side] = { x: p[0], y: p[1], z: p[2], w: 1, up: t > 0.3 && t < 1.4, down: t >= 1.4 || t <= 0.3 };
      const fx = sx * (0.09 + 0.09 * spread);
      const fz = -0.22 + 0.48 * pull;
      const fy = TABLE.top + 0.09 * pull;
      o.figures.push({ x: fx, y: fy, z: fz, s: 1 + 0.75 * pull, a: vis, color: sx < 0 ? TABLE.violet : TABLE.cyan });
      if (tag > 0.001) o.labels.push({ x: fx, y: TABLE.top + 0.035, z: fz - TABLE.label.ahead, a: tag, price: sx < 0 ? TABLE.gold : TABLE.green });
    }
    o.lean = pull * (1 - spread * 0.5);
    o.eye = [0, TABLE.top + 0.1 + 0.08 * pull, -0.2 + 0.42 * pull];
    return o;
  },
  engram_card(t) {
    const L = TABLE.loops.engram_card;
    const C = TABLE.card;
    const o = blank();
    const rise = ramp(t, 0.1, 0.7) * (1 - ramp(t, L - 0.4, L - 0.05));
    const fold = ramp(t, 2.25, 2.65);
    const s0 = ramp(t, 0.85, 1.35);
    const s1 = ramp(t, 1.5, 2.0);
    const layers = [
      { dx: 0.2 * s0 * (1 - fold), rot: -0.2 * s0 * (1 - fold) },
      { dx: 0.1 * s1 * (1 - fold), rot: -0.1 * s1 * (1 - fold) },
      { dx: 0, rot: 0 },
    ];
    const cy = TABLE.top + 0.04 + 0.21 * rise;
    o.card = { y: cy, a: rise, layers };
    const w = C.w * TABLE.cardScale;
    const front = C.z + 0.075;
    const p = vec(t, [
      [0, [0.17, Y(0.01), 0.56]],
      [0.7, [0.17, Y(0.01), 0.56]],
      [0.85, [-0.02, cy - 0.04, front + 0.02]],
      [1.35, [0.02 + layers[0].dx + w * 0.2, cy - 0.04, front]],
      [1.5, [0.0, cy - 0.06, front]],
      [2.0, [0.02 + 0.1 + w * 0.15, cy - 0.06, front]],
      [2.25, [0.24, cy - 0.06, front + 0.02]],
      [2.65, [0.1, cy - 0.06, front + 0.02]],
      [L - 0.05, [0.17, Y(0.01), 0.56]],
    ]);
    o.R = { x: p[0], y: p[1], z: p[2], w: 1, down: t < 0.75 || t > L - 0.25 };
    o.L = rest("L");
    o.lean = 0.6 * bump(t, 0.6, L - 0.1, 1.6);
    o.eye = [0.04 + 0.12 * s0 * (1 - fold), cy, C.z];
    return o;
  },
  engram_contact(t) {
    const L = TABLE.loops.engram_contact;
    const o = blank();
    const home: [number, number] = [-0.06, 0.42];
    const near: Vec3 = [0.06, TABLE.top + 0.36, 0.55];
    const park = rest("R");
    const hold = t > 0.45 && t < 2.3;
    const hand = vec(t, [
      [0, [park.x, park.y, park.z]],
      [0.4, [home[0], Y(0.045), home[1]]],
      [1.0, near],
      [1.9, near],
      [2.3, [home[0], Y(0.045), home[1]]],
      [2.65, [park.x, park.y, park.z]],
      [L, [park.x, park.y, park.z]],
    ]);
    o.R = { x: hand[0], y: hand[1], z: hand[2], w: 1, down: !hold || t < 0.6 || t > 2.1, up: hold && t >= 0.6 && t <= 2.1 };
    o.L = rest("L");
    const take = ramp(t, 0.37, 0.53) * (1 - ramp(t, 2.22, 2.38));
    o.heldStone = take;
    o.whisper = bump(t, 1.0, 1.95, 0.75);
    o.lean = 0.5 * o.whisper;
    const sink = ramp(t, 2.45, 3.0);
    const emerge = ramp(t, 3.1, L - 0.05);
    if (take < 0.999) {
      const y = TABLE.top - 0.06 * sink * (1 - emerge);
      const a = (t > 3.0 ? emerge : 1 - 0.6 * sink) * (1 - take);
      o.stone = { x: home[0], y, z: home[1], a, crack: 0, rim: TABLE.lavender, glow: 1 + 1.5 * bump(t, 2.4, 3.05) };
      if (sink > 0 && sink < 1) o.ripples.push({ x: home[0], y: TABLE.top, z: home[1], r: 0.06 + sink * 0.2, a: Math.sin(Math.PI * sink) });
    }
    o.eye = hold && t > 0.8 && t < 2.0 ? [near[0], near[1] - 0.02, near[2] - 0.08] : [home[0], TABLE.top, home[1]];
    return o;
  },
  engram_save(t) {
    const L = TABLE.loops.engram_save;
    const o = blank();
    const [sx, sz] = slotAt(0);
    const cup: Vec3 = [0.05, Y(0.12), 0.48];
    const palm = vec(t, [
      [0, cup],
      [1.0, cup],
      [1.7, [sx, Y(0.04), sz]],
      [2.2, [sx, Y(0.04), sz]],
      [2.7, cup],
      [L, cup],
    ]);
    o.R = { x: palm[0], y: palm[1], z: palm[2], w: 1, up: t < 1.8 };
    o.L = rest("L");
    const come = ramp(t, 0.25, 1.0);
    const into = ramp(t, 1.75, 2.15);
    const vis = ramp(t, 0, 0.25) * (1 - ramp(t, 2.0, 2.2));
    const fig: Vec3 = come < 1 ? mixV([-0.12, TABLE.top + 0.06, 0.08], [palm[0], palm[1] + 0.02, palm[2]], smooth(come)) : [palm[0], palm[1] + 0.02 - 0.07 * into, palm[2]];
    o.figures.push({ x: fig[0], y: fig[1], z: fig[2], s: 0.8 - 0.35 * into, a: vis, color: TABLE.cyan });
    const lit = 2.4 * ramp(t, 1.95, 2.2) * (1 - ramp(t, 2.6, L - 0.02));
    o.slots = dims([lit]);
    o.lean = 0.4 * bump(t, 0.9, 2.6, 0.6);
    o.eye = [fig[0] * vis + sx * (1 - vis), Math.min(fig[1], TABLE.top + 0.15), fig[2] * vis + sz * (1 - vis)];
    return o;
  },
  engram_list(t) {
    const L = TABLE.loops.engram_list;
    const o = blank();
    const step = 0.2;
    const lit = (k: number) => ramp(t, 0.3 + k * step, 0.45 + k * step) * (1 - ramp(t, L - 0.35, L - 0.05));
    o.slots = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
      const on = lit(k);
      return k % 3 === 1 ? 0.15 + 0.6 * on : 0.15 + 2.25 * on;
    });
    const along = clamp01((t - 0.35) / (step * 7)) * 7;
    const back = ramp(t, 0.4 + 7 * step, L - 0.05);
    const [ex, ez] = slotPath(along);
    const [hx, hz] = slotAt(0);
    const eye: [number, number] = [ex + (hx - ex) * back, ez + (hz - ez) * back - 0.12 * Math.sin(Math.PI * back)];
    o.eye = [eye[0], TABLE.top, eye[1]];
    o.R = { x: Math.max(-0.12, Math.min(0.2, 0.17 + (eye[0] - 0.23) * 0.4)), y: Y(0.01 + 0.03 * bump(t, 0.15, 0.6)), z: 0.56, w: 1, down: true };
    o.L = rest("L");
    o.lean = 0.3;
    return o;
  },
  engram_delete(t) {
    const L = TABLE.loops.engram_delete;
    const o = blank();
    const [sx, sz] = slotAt(7);
    const up: Vec3 = [-0.1, TABLE.top + 0.3, 0.48];
    const palm = vec(t, [
      [0, [sx, Y(0.08), sz]],
      [0.5, [sx, Y(0.02), sz]],
      [1.1, up],
      [1.9, up],
      [2.4, [sx, Y(0.08), sz]],
      [L, [sx, Y(0.08), sz]],
    ]);
    const open = ramp(t, 1.15, 1.45);
    o.L = { x: palm[0], y: palm[1], z: palm[2], w: 1, up: open > 0.5, down: open <= 0.5 };
    o.R = rest("R");
    const carry = ramp(t, 0.5, 1.1);
    const away = ramp(t, 1.35, 2.3);
    const back = ramp(t, 2.35, L - 0.05);
    const base: Vec3 = carry < 1 ? mixV([sx, TABLE.top, sz], [palm[0], palm[1] + 0.03, palm[2]], smooth(carry)) : [palm[0], palm[1] + 0.03, palm[2]];
    const drift: Vec3 = [up[0] - 0.08 * away, up[1] + 0.03 + 0.38 * away, up[2] - 0.3 * away];
    const fig: Vec3 = t < 1.35 ? base : drift;
    if (t < 2.3) o.figures.push({ x: fig[0], y: fig[1], z: fig[2], s: 0.75 + 0.15 * away, a: 1 - away, color: TABLE.violet });
    if (back > 0) o.figures.push({ x: sx, y: TABLE.top, z: sz, s: 0.75, a: back, color: TABLE.violet });
    const held = 1 - ramp(t, 0.45, 0.7);
    o.slots = dims([0, 0, 0, 0, 0, 0, 0, 2.2 * Math.max(held, back)]);
    const gaze = t < 1.35 ? fig : drift;
    const home = ramp(t, 1.9, L - 0.1);
    const g: Vec3 = [gaze[0], Math.min(gaze[1], TABLE.top + 0.45), gaze[2]];
    o.eye = mixV(g, [sx, TABLE.top, sz], home);
    o.lean = 0.3 * (1 - bump(t, 0.9, 2.2, 0.6));
    return o;
  },
  engram_block(t) {
    const o = blank();
    const at: [number, number] = [-0.12, 0.38];
    const close = ramp(t, 0.6, 1.0) * (1 - ramp(t, 1.4, 1.8));
    const over = bump(t, 0.25, 1.9, 1.0);
    o.L = { x: at[0], y: Y(0.14 + 0.06 * (1 - over)), z: at[1] + 0.04, w: 1, down: true, fist: close };
    o.R = rest("R");
    const shrink = ramp(t, 0.8, 1.3);
    const crack = ramp(t, 2.6, 3.0);
    const reform = ramp(t, 2.9, 3.5);
    if (shrink < 1) o.figures.push({ x: at[0], y: TABLE.top, z: at[1], s: 0.8 * (1 - 0.8 * shrink), a: 1 - shrink, color: TABLE.violet });
    if (shrink > 0 && t < 3.25) o.stone = { x: at[0], y: TABLE.top, z: at[1], a: Math.min(1, shrink * 1.5) * (1 - ramp(t, 3.0, 3.25)), crack, rim: crack > 0.05 ? TABLE.violet : TABLE.red, glow: 1.2 + 1.2 * bump(t, 2.4, 3.0) };
    if (reform > 0) o.figures.push({ x: at[0], y: TABLE.top, z: at[1], s: 0.8 * reform, a: reform, color: TABLE.violet });
    if (crack > 0 && crack < 1) o.ripples.push({ x: at[0], y: TABLE.top, z: at[1], r: 0.05 + 0.16 * crack, a: Math.sin(Math.PI * crack) });
    o.lean = 0.5 * over;
    o.eye = [at[0], TABLE.top + 0.06, at[1] - 0.02];
    return o;
  },
  engram_offer_make(t) {
    const L = TABLE.loops.engram_offer_make;
    const o = blank();
    const push = ramp(t, 0.45, 1.3);
    const slide = ramp(t, 0.45, 2.0);
    const z = 0.5 - 0.9 * slide;
    const vis = ramp(t, 0, 0.2) * (1 - ramp(t, 2.1, 2.5));
    o.plate = { x: 0, y: TABLE.top, z, a: vis, flip: 0, seal: 0 };
    const hz = 0.58 - 0.16 * push * (1 - ramp(t, 1.35, L - 0.1));
    const lift = bump(t, 1.25, L - 0.05, 0.6);
    for (const [side, sx] of [["L", -1], ["R", 1]] as const) o[side] = { x: sx * 0.11, y: Y(0.05 * lift), z: hz, w: 1, down: true };
    o.lean = push * (1 - ramp(t, 1.35, L - 0.1));
    o.eye = [0, TABLE.top, Math.max(z, -0.2)];
    return o;
  },
  engram_offer_deliver(t) {
    const L = TABLE.loops.engram_offer_deliver;
    const o = blank();
    const push = ramp(t, 0.3, 1.1);
    const vis = ramp(t, 0, 0.2) * (1 - ramp(t, 1.0, 1.4));
    o.pack = { x: 0, y: TABLE.top, z: 0.48 - 0.75 * ramp(t, 0.3, 1.4), a: vis };
    const lift = bump(t, 1.05, L - 0.05, 0.8);
    o.R = { x: 0.04, y: Y(0.05 + 0.04 * lift), z: 0.6 - 0.24 * push * (1 - ramp(t, 1.15, 2.0)), w: 1, down: true };
    o.L = rest("L");
    for (let i = 0; i < 3; i++) {
      const k = ramp(t, 1.3 + i * 0.12, 2.3 + i * 0.12);
      const a = ramp(t, 1.3 + i * 0.12, 1.5 + i * 0.12) * (1 - ramp(t, L - 0.4, L - 0.05));
      if (a > 0.001) o.coins.push({ x: (i - 1) * 0.1, y: TABLE.top, z: -0.45 + 0.85 * k, a });
    }
    o.lean = push * (1 - ramp(t, 1.15, 2.0));
    o.eye = t < 1.3 ? [0, TABLE.top, o.pack.z] : [0, TABLE.top, 0.2 * ramp(t, 1.3, 2.4) - 0.2 * (1 - ramp(t, 1.3, 2.4))];
    return o;
  },
  engram_offer_accept(t) {
    const L = TABLE.loops.engram_offer_accept;
    const o = blank();
    const press = bump(t, 0.3, 1.6, 0.8);
    const vis = ramp(t, 0, 0.2) * (1 - ramp(t, L - 0.35, L - 0.05));
    const seal = ramp(t, 0.8, 1.2) * (1 - ramp(t, 2.2, 2.6));
    o.plate = { x: 0, y: TABLE.top, z: 0.42, a: vis, flip: 0, seal };
    o.R = { x: 0.0, y: Y(0.08 * (1 - press)), z: 0.43, w: 1, down: true };
    o.L = rest("L");
    for (let i = 0; i < 3; i++) {
      const k = ramp(t, 1.4 + i * 0.1, 2.0 + i * 0.1);
      const sink = ramp(t, 2.0 + i * 0.1, 2.3 + i * 0.1);
      const a = ramp(t, 1.2, 1.4) * (1 - sink);
      const [cx, cz] = slotAt(7);
      if (a > 0.001) o.coins.push({ x: (i - 1) * 0.05 + (cx - (i - 1) * 0.05) * k, y: TABLE.top - 0.02 * sink, z: 0.42 + (cz - 0.42) * k, a });
    }
    o.slots = dims([0, 0, 0, 0, 0, 0, 0, 0.5 + 1.9 * ramp(t, 1.9, 2.3) * (1 - ramp(t, L - 0.35, L - 0.05))]);
    o.lean = 0.5 * press;
    o.eye = t < 1.5 ? [0, TABLE.top, 0.4] : mixV([0, TABLE.top, 0.4], [slotAt(7)[0], TABLE.top, slotAt(7)[1]], bump(t, 1.4, L - 0.1, 0.6));
    return o;
  },
  engram_offer_decline(t) {
    const L = TABLE.loops.engram_offer_decline;
    const o = blank();
    const flip = ramp(t, 0.5, 1.2);
    const sink = ramp(t, 1.5, 2.2);
    const back = ramp(t, 2.25, L - 0.02);
    o.plate = { x: 0, y: TABLE.top - (sink < 1 ? 0.02 * sink : 0.02 * (1 - back)), z: 0.46, a: sink < 1 ? 1 - 0.85 * sink : back, flip: sink < 1 ? flip : 0, seal: 0 };
    const edge: Vec3 = [0.0, TABLE.top + TABLE.plateD * Math.sin(Math.PI * flip) + 0.012, 0.46 + (TABLE.plateD / 2) * Math.cos(Math.PI * flip)];
    const grip = bump(t, 0.25, 1.45, 0.6);
    const start: Vec3 = [0.05, Y(0.08), 0.46 + TABLE.plateD / 2 + 0.03];
    const onEdge: Vec3 = [edge[0] + 0.05, Math.max(edge[1] + TABLE.palm, Y(0.02)) + 0.06 * (1 - grip), Math.max(edge[2] + 0.03, TABLE.reachZ)];
    const hand = t < 1.45 ? mixV(start, onEdge, ramp(t, 0, 0.3)) : mixV(onEdge, start, ramp(t, 1.45, L - 0.05));
    o.R = { x: hand[0], y: hand[1], z: hand[2], w: 1, down: true };
    o.L = rest("L");
    o.lean = 0.4 * grip;
    o.eye = [0, TABLE.top, 0.4];
    return o;
  },
};

function across(z: number): number {
  const A = TABLE.across;
  return z <= A.from ? z : A.from + (z - A.from) * A.keep;
}

function toHand(ctx: Ctx, r: Reach, side: "L" | "R"): Hand {
  const s = spotOf(ctx);
  const sx = side === "L" ? 1 : -1;
  const wrist: Vec3 = r.down ? [0.55, 0, 0] : r.up ? [-0.7, 0, 0] : [0.15, 0, 0];
  if (r.fist) wrist[0] += 0.5 * r.fist;
  return { p: s.model(r.x, r.y, r.z), w: r.w, elbow: [sx * 0.8, -1, -0.35], twist: r.down ? -sx * 1.1 : r.up ? sx * 1.1 : 0, wrist };
}

function apply(ctx: Ctx, id: Id, f: Frame, t: number): Frame {
  const o = SCRIPTS[id](t);
  const lean = TABLE.hinge * (0.6 + 0.4 * (o.lean ?? 0));
  f.body = hunch(f.body, TABLE.hunch);
  nudge(f.body, "hips", lean);
  nudge(f.body, "head", -0.5 * lean);
  if (o.L) f.hands.L = toHand(ctx, o.L, "L");
  if (o.R) f.hands.R = toHand(ctx, o.R, "R");
  if (o.eye) f.look = { p: spotOf(ctx).model(o.eye[0], o.eye[1], across(o.eye[2])), w: TABLE.gaze };
  if (o.heldStone > 0.001) f.held = [{ kind: "obsidian_stone", hand: "R", opacity: o.heldStone, scale: 1.25 }];
  return f;
}

function keepFeetOff(ctx: Ctx, f: Frame): Frame {
  const s = spotOf(ctx);
  const c = s.model(0, 0, 0);
  const fx = Math.sin(f.heading);
  const fz = Math.cos(f.heading);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (!ft) continue;
    const w = body(f, ft.p);
    const d = Math.hypot(w[0] + fx * TABLE.toe - c[0], w[2] + fz * TABLE.toe - c[2]);
    if (d < TABLE.plate) ft.p = [ft.p[0], ft.p[1], ft.p[2] - (TABLE.plate - d)];
  }
  return f;
}

function tableMove(id: Id): MoveDef {
  return {
    id,
    group: "tool",
    item: "obsidian_table",
    held: id === "engram_contact" ? "obsidian_stone" : null,
    enter: TABLE.enter,
    loop: TABLE.loops[id],
    exit: TABLE.exit,
    exitBlend: DESK_SIT.blend,
    facing: "pose",
    allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      return keepFeetOff(ctx, deskFrame(s, chairPlan(s, 0, TABLE.seat), phase, t, TABLE.enter, TABLE.exit, info, (f, lt) => apply(ctx, id, f, lt)));
    },
  };
}

const MOVES = (Object.keys(TABLE.loops) as Id[]).map(tableMove);

function figureMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = "fx.figure";
  const inner = new THREE.Group();
  inner.scale.setScalar(TABLE.figureScale);
  g.add(inner);
  const m = fxMat(TABLE.violet, 1.8, 0.85);
  const bodyMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.06, 6, 12), m);
  bodyMesh.position.y = 0.06;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), m);
  head.position.y = 0.128;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.006, 20), fxMat(TABLE.violet, 1.4, 0.6));
  base.position.y = 0.003;
  for (const o of [bodyMesh, head, base]) {
    o.name = "fx.figure.part";
    o.castShadow = false;
    inner.add(o);
  }
  return g;
}

function labelMesh(): { group: THREE.Group; price: THREE.Mesh } {
  const B = TABLE.label;
  const group = new THREE.Group();
  group.name = "fx.label";
  const plate = new THREE.Mesh(new THREE.BoxGeometry(B.w, B.h, 0.004), fxMat(TABLE.dark, 0.4, 0.82));
  (plate.material as THREE.MeshStandardMaterial).emissive.set(TABLE.violet);
  plate.name = "fx.label.plate";
  group.add(plate);
  const edge = fxMat(TABLE.lavender, 1.6, 1);
  for (const sy of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(B.w, 0.004, 0.006), edge);
    e.position.y = (sy * B.h) / 2;
    group.add(e);
  }
  const price = new THREE.Mesh(new THREE.BoxGeometry(B.w * 0.42, B.h * 0.32, 0.008), fxMat(TABLE.gold, 2.2, 1));
  price.position.set(-B.w * 0.22, B.h * 0.16, 0);
  price.name = "fx.label.price";
  group.add(price);
  for (let i = 0; i < 2; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(B.w * (0.8 - i * 0.25), B.h * 0.12, 0.008), fxMat(TABLE.cyan, 1.8, 1));
    line.position.set(-B.w * (0.03 + i * 0.12), -B.h * (0.12 + i * 0.22), 0);
    line.name = "fx.label.text";
    group.add(line);
  }
  group.rotation.x = B.tilt;
  group.traverse((c) => (c.castShadow = false));
  return { group, price };
}

function cardLayer(color: string): THREE.Group {
  const C = TABLE.card;
  const g = new THREE.Group();
  g.name = "fx.card.layer";
  const face = new THREE.Mesh(new THREE.BoxGeometry(C.w, C.h, 0.004), fxMat(color, 0.9, 0.78));
  face.name = "fx.card.face";
  g.add(face);
  const edge = fxMat(color, 2.2, 1);
  for (const sy of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(C.w, 0.005, 0.006), edge);
    e.position.y = (sy * C.h) / 2;
    g.add(e);
  }
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.005, C.h, 0.006), edge);
    e.position.x = (sx * C.w) / 2;
    g.add(e);
  }
  const ink = fxMat(BRAND.foreground, 1.4, 1);
  for (let i = 0; i < 4; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(C.w * (i === 0 ? 0.55 : 0.72 - i * 0.1), i === 0 ? 0.016 : 0.008, 0.007), i === 0 ? ink : fxMat(TABLE.dark, 0.2, 0.9));
    line.position.set(-C.w * 0.06, C.h * (0.32 - i * 0.16), 0);
    g.add(line);
  }
  g.traverse((c) => (c.castShadow = false));
  return g;
}

function stoneMesh(): { group: THREE.Group; halves: THREE.Group[]; rims: THREE.Mesh[]; glow: THREE.Mesh } {
  const R = TABLE.stoneR;
  const group = new THREE.Group();
  group.name = "fx.stone";
  const body = new THREE.MeshStandardMaterial({ color: "#14161b", roughness: 0.5, metalness: 0, emissive: TABLE.violet, emissiveIntensity: 0.85 });
  const rims: THREE.Mesh[] = [];
  const halves = [-1, 1].map((sx) => {
    const h = new THREE.Group();
    h.name = "fx.stone.half";
    const m = new THREE.Mesh(new THREE.SphereGeometry(R, 18, 10, sx < 0 ? 0 : Math.PI, Math.PI), body);
    m.scale.set(1.15, 0.5, 0.9);
    m.position.y = R * 0.45;
    h.add(m);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R * 1.02, 0.011, 8, 24, Math.PI), fxMat(TABLE.lavender, 2.6, 1));
    rim.rotation.set(Math.PI / 2, 0, sx < 0 ? -Math.PI / 2 : Math.PI / 2);
    rim.scale.set(1.13, 0.9, 1);
    rim.position.y = R * 0.45;
    rim.name = "fx.stone.rim";
    h.add(rim);
    rims.push(rim);
    group.add(h);
    return h;
  });
  const glow = new THREE.Mesh(new THREE.SphereGeometry(R * 0.65, 12, 8), fxMat(TABLE.violet, 2.6, 0.85));
  glow.position.y = R * 0.45;
  glow.name = "fx.stone.glow";
  group.add(glow);
  const halo = new THREE.Mesh(new THREE.RingGeometry(R * 1.45, R * 1.85, 40), fxMat(TABLE.lavender, 2.0, 0.8));
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.003;
  halo.name = "fx.stone.halo";
  group.add(halo);
  rims.push(halo);
  group.traverse((c) => (c.castShadow = false));
  return { group, halves, rims, glow };
}

function frameOf(s: Spot): { o: Vec3; ex: Vec3; ez: Vec3 } {
  const o = s.model(0, 0, 0);
  const ax = s.model(1, 0, 0);
  const az = s.model(0, 0, 1);
  return { o, ex: [ax[0] - o[0], 0, ax[2] - o[2]], ez: [az[0] - o[0], 0, az[2] - o[2]] };
}

function toTable(F: { o: Vec3; ex: Vec3; ez: Vec3 }, w: THREE.Vector3): THREE.Vector3 {
  const dx = w.x - F.o[0];
  const dz = w.z - F.o[2];
  return new THREE.Vector3(dx * F.ex[0] + dz * F.ex[2], w.y, dx * F.ez[0] + dz * F.ez[2]);
}

function tableFx(live: Live) {
  const sp = spot(live.id);
  const plan = chairPlan(sp, 0, TABLE.seat);
  const F = frameOf(sp);
  const root = new THREE.Group();
  root.name = "fx.obsidian";
  live.overlay.add(root);
  const ringGeo = new THREE.RingGeometry(0.93, 1, 64);
  const rings = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(ringGeo, fxMat(TABLE.violet, 2.0, 0.85));
    m.rotation.x = -Math.PI / 2;
    m.name = "fx.ripple";
    root.add(m);
    return m;
  });
  const figures = Array.from({ length: TABLE.room.max }, () => {
    const g = figureMesh();
    root.add(g);
    return g;
  });
  const labels = [0, 1].map(() => {
    const l = labelMesh();
    root.add(l.group);
    return l;
  });
  const card = new THREE.Group();
  card.name = "fx.card";
  const layers = [TABLE.violet, TABLE.cyan, TABLE.pink].map((c, i) => {
    const g = cardLayer(c);
    g.position.z = -i * TABLE.card.gap;
    card.add(g);
    return g;
  });
  card.scale.setScalar(TABLE.cardScale);
  card.rotation.x = TABLE.card.tilt;
  root.add(card);
  const stone = stoneMesh();
  root.add(stone.group);
  const whispers = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 20), fxMat(TABLE.cyan, 2.6, 1));
    m.name = "fx.whisper";
    m.castShadow = false;
    root.add(m);
    return m;
  });
  const slots = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
    const [x, z] = slotAt(k);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.016, 0.05), fxMat(TABLE.slotLit, 0, 1));
    m.position.set(x, TABLE.top + 0.008, z);
    m.rotation.y = ((k + 0.5) * Math.PI) / 4;
    m.name = "fx.slot";
    root.add(m);
    return m;
  });
  const plate = new THREE.Group();
  plate.name = "fx.plate";
  const slab = new THREE.Mesh(new THREE.BoxGeometry(TABLE.plateW, 0.012, TABLE.plateD), new THREE.MeshStandardMaterial({ color: TABLE.dark, roughness: 0.55, metalness: 0, emissive: TABLE.violet, emissiveIntensity: 0.25 }));
  slab.position.y = 0.006;
  plate.add(slab);
  const rimMat = fxMat(TABLE.gold, 1.6, 1);
  for (const sz of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(TABLE.plateW, 0.014, 0.008), rimMat);
    m.position.set(0, 0.007, (sz * TABLE.plateD) / 2);
    plate.add(m);
  }
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, TABLE.plateD), rimMat);
    m.position.set((sx * TABLE.plateW) / 2, 0.007, 0);
    plate.add(m);
  }
  const price: THREE.Mesh[] = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.16 - i * 0.03, 0.002, 0.018), fxMat(i === 0 ? TABLE.gold : TABLE.cyan, 2.0, 1));
    m.position.set(-0.05 + i * 0.015, 0.013, -0.05 + i * 0.045);
    plate.add(m);
    return m;
  });
  const seal = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.05, 32), fxMat(TABLE.gold, 2.4, 1));
  seal.rotation.x = -Math.PI / 2;
  seal.position.set(0.09, 0.014, 0.03);
  seal.name = "fx.plate.seal";
  plate.add(seal);
  root.add(plate);
  const pack = new THREE.Group();
  pack.name = "fx.package";
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.14), fxMat(TABLE.gold, 1.3, 0.9));
  box.position.y = 0.055;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.144, 0.114, 0.025), fxMat(BRAND.foreground, 1.6, 0.9));
  band.position.y = 0.055;
  pack.add(box, band);
  root.add(pack);
  const coins = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(TABLE.coinR, TABLE.coinR, 0.01, 24), fxMat(TABLE.gold, 1.8, 1));
    m.name = "fx.coin";
    root.add(m);
    return m;
  });
  for (const o of [...rings, slab, ...price, seal, box, band, ...coins, ...slots]) o.castShadow = false;
  const hideAll = () => {
    for (const m of [...rings, ...figures, ...labels.map((l) => l.group), card, stone.group, ...whispers, plate, pack, ...coins, ...slots]) m.visible = false;
  };
  const Z = new THREE.Vector3(0, 0, 1);
  return (st: FxState) => {
    placeChair(live, 0, chairNow(plan, st, TABLE.enter, TABLE.exit));
    hideAll();
    const id = st.move as Id | null;
    if (!id || !(id in SCRIPTS)) return;
    let vis = 1;
    let t = st.t;
    if (st.phase === "enter") {
      vis = ramp(TABLE.enter > 0 ? st.t / TABLE.enter : 1, TABLE.fadeIn, 1);
      t = 0;
      if (vis <= 0.001) return;
    }
    if (st.phase === "exit" || st.phase === "idle") {
      if (!st.stopped || st.stopped.phase !== "loop") return;
      t = st.stopped.t;
      vis = st.phase === "idle" ? 0 : 1 - ramp(st.k, 0, 0.35);
      if (vis <= 0.001) return;
    }
    const o = SCRIPTS[id](t, st.seats);
    o.ripples.slice(0, rings.length).forEach((r, i) => {
      const m = rings[i];
      m.visible = true;
      m.position.set(r.x, r.y + 0.003, r.z);
      m.scale.setScalar(Math.max(0.01, r.r));
      fade(m, r.a * vis);
    });
    o.figures.slice(0, figures.length).forEach((fg, i) => {
      const g = figures[i];
      g.visible = true;
      g.position.set(fg.x, fg.y, fg.z);
      g.scale.setScalar(fg.s);
      g.traverse((c) => {
        const mm = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (mm && mm.emissive) {
          mm.color.set(fg.color);
          mm.emissive.set(fg.color);
        }
      });
      fade(g, fg.a * vis);
    });
    o.labels.slice(0, labels.length).forEach((l, i) => {
      const g = labels[i];
      g.group.visible = true;
      g.group.position.set(l.x, l.y, l.z);
      const pm = g.price.material as THREE.MeshStandardMaterial;
      pm.color.set(l.price);
      pm.emissive.set(l.price);
      fade(g.group, l.a * vis);
    });
    if (o.card) {
      card.visible = true;
      card.position.set(0.02, o.card.y, TABLE.card.z);
      o.card.layers.forEach((l, i) => {
        layers[i].position.x = l.dx / TABLE.cardScale;
        layers[i].rotation.z = l.rot;
      });
      fade(card, o.card.a * vis);
    }
    if (o.stone) {
      const S = o.stone;
      stone.group.visible = true;
      stone.group.position.set(S.x, S.y, S.z);
      stone.halves[0].position.x = -0.03 * S.crack;
      stone.halves[1].position.x = 0.03 * S.crack;
      stone.halves[0].rotation.z = 0.5 * S.crack;
      stone.halves[1].rotation.z = -0.5 * S.crack;
      for (const r of stone.rims) {
        const mm = r.material as THREE.MeshStandardMaterial;
        mm.color.set(S.rim);
        mm.emissive.set(S.rim);
        mm.emissiveIntensity = 2.6 * S.glow;
      }
      fade(stone.group, S.a * vis);
      fade(stone.glow, Math.sin(Math.PI * S.crack) * S.a * vis);
    }
    if (o.whisper > 0.001 && st.actor) {
      const a = st.actor;
      const place = rootMatrix(a.x, a.y, a.heading, a.rootY);
      const head = new THREE.Vector3().setFromMatrixPosition(a.skeleton.head).applyMatrix4(place);
      const fwd = new THREE.Vector3(Math.sin(a.heading), 0, Math.cos(a.heading));
      const mouth = toTable(F, head.clone().addScaledVector(fwd, TABLE.mouth.ahead).add(new THREE.Vector3(0, TABLE.mouth.up, 0)));
      const pw = new THREE.Vector3().setFromMatrixPosition(a.skeleton["hand.R"]).applyMatrix4(place);
      const stoneAt = toTable(F, pw);
      const dir = stoneAt.clone().sub(mouth);
      const q = new THREE.Quaternion().setFromUnitVectors(Z, dir.clone().normalize());
      whispers.forEach((m, i) => {
        const k = (st.time * 1.6 + i / whispers.length) % 1;
        m.visible = true;
        m.position.copy(mouth).addScaledVector(dir, 0.15 + 0.75 * k);
        m.quaternion.copy(q);
        m.scale.setScalar(0.6 + 0.8 * k);
        fade(m, o.whisper * vis * Math.sin(Math.PI * k));
      });
    }
    o.slots.forEach((v, k) => {
      if (v * vis <= 0.01) return;
      const m = slots[k];
      const mm = m.material as THREE.MeshStandardMaterial;
      const lit = v >= 1;
      m.visible = true;
      mm.color.set(lit ? TABLE.slotLit : TABLE.slotDim);
      mm.emissive.set(lit ? TABLE.slotLit : TABLE.slotDim);
      mm.emissiveIntensity = lit ? 0.6 + v * vis : 0.5 * v * vis;
      mm.transparent = true;
      mm.opacity = lit ? vis : Math.min(1, 0.25 + v) * vis;
      m.scale.y = 0.5 + 0.5 * Math.min(1, v);
    });
    if (o.plate) {
      plate.visible = true;
      plate.position.set(o.plate.x, o.plate.y + (TABLE.plateD / 2) * Math.sin(Math.PI * o.plate.flip), o.plate.z);
      plate.rotation.x = -Math.PI * o.plate.flip;
      fade(plate, o.plate.a * vis);
      fade(seal, o.plate.seal * o.plate.a * vis);
    }
    if (o.pack) {
      pack.visible = true;
      pack.position.set(o.pack.x, o.pack.y, o.pack.z);
      fade(pack, o.pack.a * vis);
    }
    o.coins.slice(0, coins.length).forEach((c, i) => {
      coins[i].visible = true;
      coins[i].position.set(c.x, c.y + 0.004, c.z);
      fade(coins[i], c.a * vis);
    });
  };
}

export const KITS: Kit[] = [{ kind: "obsidian_table", face: 1, moves: MOVES, fx: tableFx }];
