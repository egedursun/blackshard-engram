import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { DESK_HEIGHT } from "../../../items/furniture";
import { OBSIDIAN } from "../../../items/command/lab";
import type { Frame, Hand } from "../../frame";
import { smooth } from "../../sequence";
import { spot } from "../../spots";
import { hunch } from "../../stance";
import { body, bump, clamp01, ramp, spotOf, vec } from "../kit";
import { chairNow, chairPlan, deskFrame, placeChair, DESK_SIT } from "../seat";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { mixV } from "./common";

export const TABLE = {
  enter: DESK_SIT.enter,
  exit: DESK_SIT.exit,
  seat: 0.48,
  top: DESK_HEIGHT + 0.002,
  palm: 0.055,
  plate: 0.47,
  toe: 0.17,
  hunch: 0.4,
  figureScale: 1.7,
  plateW: 0.32,
  plateD: 0.21,
  coinR: 0.04,
  cardScale: 1.45,
  reachZ: 0.45,
  slotLit: "#e8fdff",
  slotDim: "#3b4656",
  slotR: OBSIDIAN.radius - 0.09,
  rippleAt: [0, 0.15] as [number, number],
  rippleMax: 0.5,
  figure: 0.15,
  violet: "#8b6cff",
  cyan: "#59d6e8",
  gold: "#fbbf24",
  pink: "#f472b6",
  green: "#34d399",
  red: "#ff5f7e",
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
  },
};

type Id = keyof typeof TABLE.loops;

type Reach = { x: number; y: number; z: number; w: number; down?: boolean; up?: boolean; fist?: number };

type Figure = { x: number; y: number; z: number; s: number; a: number; color: string };

type Disc = { x: number; y: number; z: number; a: number };

type Look = {
  L?: Reach;
  R?: Reach;
  eye?: Vec3;
  mouth?: number;
  ripples: { r: number; a: number }[];
  figures: Figure[];
  card: { y: number; a: number; layers: { dx: number; a: number }[] } | null;
  stone: (Disc & { crack: number }) | null;
  slots: number[];
  plate: (Disc & { flip: number; seal: number }) | null;
  pack: Disc | null;
  coins: Disc[];
  bars: Disc[];
  heldStone: number;
};

function blank(): Look {
  return { ripples: [], figures: [], card: null, stone: null, slots: [], plate: null, pack: null, coins: [], bars: [], heldStone: 0 };
}

export function slotAt(k: number): [number, number] {
  const a = ((k + 0.5) * Math.PI) / 4;
  return [Math.sin(a) * TABLE.slotR, Math.cos(a) * TABLE.slotR];
}

const Y = (lift = 0) => TABLE.top + TABLE.palm + lift;

function rest(side: "L" | "R"): Reach {
  return { x: side === "L" ? -0.17 : 0.17, y: Y(), z: 0.56, w: 1, down: true };
}

const SCRIPTS: Record<Id, (t: number) => Look> = {
  engram_search(t) {
    const L = TABLE.loops.engram_search;
    const o = blank();
    const press = bump(t, 0.1, L - 0.1, L - 0.9);
    o.R = { x: 0.02, y: Y(0.1 * (1 - press)), z: 0.46, w: 1, down: true };
    o.L = rest("L");
    for (let i = 0; i < 3; i++) {
      const k = ramp(t, 0.45 + i * 0.35, 1.6 + i * 0.35);
      if (k > 0 && k < 1) o.ripples.push({ r: 0.06 + k * TABLE.rippleMax, a: Math.sin(Math.PI * k) });
    }
    const spots: [number, number][] = [
      [-0.28, -0.05],
      [0.26, -0.12],
      [0.0, -0.32],
    ];
    spots.forEach(([x, z], i) => {
      const k = ramp(t, 0.9 + i * 0.3, 1.4 + i * 0.3) * (1 - ramp(t, L - 0.35, L - 0.05));
      if (k > 0.001) o.figures.push({ x, y: TABLE.top - TABLE.figure * (1 - k), z, s: 1, a: k, color: i === 1 ? TABLE.cyan : TABLE.violet });
    });
    o.eye = [0, TABLE.top, 0.1];
    return o;
  },
  engram_inspect(t) {
    const L = TABLE.loops.engram_inspect;
    const o = blank();
    const pull = ramp(t, 0.4, 1.4);
    const spread = ramp(t, 1.3, 1.9);
    const reach = bump(t, 0.1, 1.6, 0.5);
    const home = 1 - ramp(t, 2.0, L - 0.05);
    for (const [side, sx] of [["L", -1], ["R", 1]] as const) {
      const z = 0.45 + 0.1 * pull * home;
      o[side] = { x: sx * (0.06 + 0.12 * spread * home), y: Y(0.16 * reach + 0.05), z, w: 1, up: true };
    }
    const vis = ramp(t, 0, 0.25) * (1 - ramp(t, L - 0.35, L - 0.05));
    for (const sx of [-1, 1]) {
      o.figures.push({ x: sx * (0.12 + 0.03 * spread), y: TABLE.top, z: -0.25 + 0.55 * pull, s: 1 + 0.6 * pull, a: vis, color: sx < 0 ? TABLE.violet : TABLE.cyan });
      const b = ramp(t, 1.5, 1.9) * vis;
      if (b > 0.001) {
        o.bars.push({ x: sx * 0.15, y: TABLE.top, z: 0.42, a: b });
        o.bars.push({ x: sx * 0.15, y: TABLE.top, z: 0.47, a: b * 0.6 });
      }
    }
    o.eye = [0, TABLE.top + 0.15, 0.3];
    return o;
  },
  engram_card(t) {
    const L = TABLE.loops.engram_card;
    const o = blank();
    const rise = ramp(t, 0.1, 0.7) * (1 - ramp(t, L - 0.35, L - 0.05));
    const layers = [0, 1, 2].map((i) => {
      const k = ramp(t, 0.9 + i * 0.6, 1.35 + i * 0.6);
      return { dx: k * 0.22, a: 1 - k * 0.85 };
    });
    o.card = { y: TABLE.top + 0.1 + 0.12 * rise, a: rise, layers };
    const which = Math.min(2, Math.max(0, Math.floor((t - 0.8) / 0.6)));
    const local = clamp01((t - 0.8 - which * 0.6) / 0.6);
    const swipe = t > 0.8 && t < 2.6 ? Math.sin(local * Math.PI) : 0;
    const up = bump(t, 0.3, L - 0.05, L - 1.1);
    const active = t > 0.8 && t < 2.6 ? 1 : 0;
    const swipePos: Vec3 = [0.02 + 0.2 * swipe * active, TABLE.top + 0.2 + 0.04 * Math.max(0, Math.sin(local * Math.PI * 2 - Math.PI)) * active, 0.42 - 0.03 * swipe * active];
    const r = rest("R");
    const hand = mixV([r.x, r.y, r.z], swipePos, up);
    hand[1] += 0.08 * Math.sin(Math.PI * up);
    o.R = { x: hand[0], y: hand[1], z: hand[2], w: 1, down: up < 0.5 };
    o.L = rest("L");
    o.eye = [0, TABLE.top + 0.2, 0.36];
    return o;
  },
  engram_contact(t) {
    const L = TABLE.loops.engram_contact;
    const o = blank();
    const home: [number, number] = [0.14, 0.5];
    const lift = ramp(t, 0.45, 0.95);
    const back = ramp(t, 1.9, 2.3);
    const holdingStone = t > 0.45 && t < 2.3;
    const hand = vec(t, [
      [0, [home[0], Y(0.06), home[1]]],
      [0.4, [home[0], Y(0.01), home[1]]],
      [1.0, [0.06, TABLE.top + 0.6, 0.7]],
      [1.9, [0.06, TABLE.top + 0.6, 0.7]],
      [2.3, [home[0], Y(0.01), home[1]]],
      [2.7, [0.17, Y(0.06), 0.56]],
      [L, [home[0], Y(0.06), home[1]]],
    ]);
    o.R = { x: hand[0], y: hand[1], z: hand[2], w: 1, down: !holdingStone || back > 0.5 || lift < 0.5 };
    o.L = rest("L");
    o.heldStone = holdingStone ? 1 : 0;
    o.mouth = bump(t, 1.0, 1.9, 0.6);
    const sink = ramp(t, 2.4, 3.0);
    const emerge = ramp(t, 3.15, L - 0.05);
    if (!holdingStone) {
      const y = TABLE.top + 0.022 - 0.06 * sink * (1 - emerge);
      o.stone = { x: home[0], y, z: home[1], a: t > 3.0 ? emerge : 1, crack: 0 };
      if (sink > 0 && sink < 1) o.ripples.push({ r: 0.04 + sink * 0.18, a: Math.sin(Math.PI * sink) });
    }
    o.eye = holdingStone ? [0.06, TABLE.top + 0.55, 0.75] : [home[0], TABLE.top, home[1]];
    return o;
  },
  engram_save(t) {
    const L = TABLE.loops.engram_save;
    const o = blank();
    const [sx, sz] = slotAt(0);
    const palm = vec(t, [
      [0, [0.05, Y(0.12), 0.5]],
      [1.0, [0.05, Y(0.12), 0.5]],
      [1.7, [sx, Y(0.03), sz]],
      [2.2, [sx, Y(0.03), sz]],
      [2.7, [0.05, Y(0.12), 0.5]],
      [L, [0.05, Y(0.12), 0.5]],
    ]);
    o.R = { x: palm[0], y: palm[1], z: palm[2], w: 1, up: t < 1.8 };
    o.L = rest("L");
    const come = ramp(t, 0.25, 1.0);
    const into = ramp(t, 1.75, 2.15);
    const vis = ramp(t, 0, 0.25) * (1 - ramp(t, 2.5, 2.9));
    const fig: Vec3 = come < 1 ? mixV([-0.12, TABLE.top + 0.08, 0.05], [palm[0], palm[1] + 0.02, palm[2]], smooth(come)) : [palm[0], palm[1] + 0.02 - 0.06 * into, palm[2]];
    o.figures.push({ x: fig[0], y: fig[1], z: fig[2], s: 0.75 - 0.25 * into, a: vis, color: TABLE.cyan });
    o.slots = [0.3 + 2.2 * ramp(t, 1.95, 2.2) * (1 - ramp(t, 2.6, L - 0.02))];
    o.eye = [fig[0], fig[1], fig[2]];
    return o;
  },
  engram_list(t) {
    const L = TABLE.loops.engram_list;
    const o = blank();
    const sweep = ramp(t, 0.3, 1.9) - ramp(t, 2.0, L - 0.05);
    o.R = { x: 0.18 - 0.36 * sweep, y: Y(0.02 + 0.04 * bump(t, 1.9, L, 0.2)), z: 0.6, w: 1, down: true };
    o.L = { ...rest("L"), x: -0.2, z: 0.6 };
    o.slots = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
      const on = ramp(t, 0.3 + k * 0.2, 0.45 + k * 0.2) * (1 - ramp(t, L - 0.35, L - 0.05));
      return on * (k % 3 === 1 ? 0.35 : 2.4);
    });
    o.eye = [0.24 - 0.48 * sweep, TABLE.top, 0.4];
    return o;
  },
  engram_delete(t) {
    const L = TABLE.loops.engram_delete;
    const o = blank();
    const [sx, sz] = slotAt(7);
    const palm = vec(t, [
      [0, [sx, Y(0.08), sz]],
      [0.5, [sx, Y(0.02), sz]],
      [1.1, [-0.08, TABLE.top + 0.3, 0.5]],
      [1.9, [-0.08, TABLE.top + 0.3, 0.5]],
      [2.4, [sx, Y(0.08), sz]],
      [L, [sx, Y(0.08), sz]],
    ]);
    const open = ramp(t, 1.15, 1.45);
    o.L = { x: palm[0], y: palm[1], z: palm[2], w: 1, up: open > 0.5, down: t < 0.6 };
    o.R = rest("R");
    const carry = ramp(t, 0.5, 1.1);
    const away = ramp(t, 1.35, 2.3);
    const back = ramp(t, 2.4, L - 0.02);
    const base: Vec3 = carry < 1 ? mixV([sx, TABLE.top, sz], [palm[0], palm[1] + 0.03, palm[2]], smooth(carry)) : [palm[0], palm[1] + 0.03, palm[2]];
    const fig: Vec3 = t < 1.35 ? base : [-0.08 - 0.05 * away, TABLE.top + 0.33 + 0.4 * away, 0.5 - 0.25 * away];
    if (t < 2.3) o.figures.push({ x: fig[0], y: fig[1], z: fig[2], s: 0.7, a: 1 - away, color: TABLE.violet });
    if (back > 0) o.figures.push({ x: sx, y: TABLE.top, z: sz, s: 0.7, a: back, color: TABLE.violet });
    o.slots = [];
    o.eye = t < 1.35 ? fig : [fig[0], Math.min(fig[1], TABLE.top + 0.5), fig[2]];
    return o;
  },
  engram_block(t) {
    const L = TABLE.loops.engram_block;
    const o = blank();
    const close = ramp(t, 0.6, 1.1);
    const over = bump(t, 0.1, 1.9, 1.2);
    o.R = { x: 0.02, y: Y(0.14 + 0.05 * (1 - over)), z: 0.46, w: 1, down: true, fist: close * (1 - ramp(t, 1.4, 1.8)) };
    o.L = rest("L");
    const shrink = ramp(t, 0.8, 1.3);
    const crack = ramp(t, 2.6, 3.0);
    const reform = ramp(t, 2.9, 3.5);
    if (shrink < 1) o.figures.push({ x: 0.02, y: TABLE.top, z: 0.42, s: 0.8 * (1 - 0.8 * shrink), a: 1 - shrink, color: TABLE.violet });
    if (shrink > 0 && t < 3.2) o.stone = { x: 0.02, y: TABLE.top + 0.022, z: 0.42, a: shrink * (1 - ramp(t, 2.95, 3.2)), crack };
    if (reform > 0) o.figures.push({ x: 0.02, y: TABLE.top, z: 0.42, s: 0.8 * reform, a: reform * (1 - ramp(t, L - 0.2, L)), color: TABLE.violet });
    if (crack > 0 && crack < 1) o.ripples.push({ r: 0.04 + 0.16 * crack, a: Math.sin(Math.PI * crack) });
    o.eye = [0.02, TABLE.top + 0.05, 0.42];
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
    const hz = 0.58 - 0.13 * push * (1 - ramp(t, 1.35, L - 0.1));
    const lift = bump(t, 1.25, L - 0.05, 0.6);
    for (const [side, sx] of [["L", -1], ["R", 1]] as const) o[side] = { x: sx * 0.11, y: Y(0.05 * lift), z: hz, w: 1, down: true };
    o.eye = [0, TABLE.top, z];
    return o;
  },
  engram_offer_deliver(t) {
    const L = TABLE.loops.engram_offer_deliver;
    const o = blank();
    const push = ramp(t, 0.3, 1.1);
    const vis = ramp(t, 0, 0.2) * (1 - ramp(t, 1.0, 1.4));
    o.pack = { x: 0, y: TABLE.top, z: 0.48 - 0.75 * ramp(t, 0.3, 1.4), a: vis };
    const lift = bump(t, 1.05, L - 0.05, 0.8);
    o.R = { x: 0.04, y: Y(0.05 + 0.04 * lift), z: 0.6 - 0.22 * push * (1 - ramp(t, 1.15, 2.0)), w: 1, down: true };
    o.L = rest("L");
    for (let i = 0; i < 3; i++) {
      const k = ramp(t, 1.3 + i * 0.12, 2.3 + i * 0.12);
      const a = ramp(t, 1.3 + i * 0.12, 1.5 + i * 0.12) * (1 - ramp(t, L - 0.4, L - 0.05));
      if (a > 0.001) o.coins.push({ x: (i - 1) * 0.1, y: TABLE.top, z: -0.45 + 0.85 * k, a });
    }
    o.eye = t < 1.3 ? [0, TABLE.top, o.pack.z] : [0, TABLE.top, 0.2];
    return o;
  },
  engram_offer_accept(t) {
    const L = TABLE.loops.engram_offer_accept;
    const o = blank();
    const press = bump(t, 0.3, 1.6, 0.8);
    const vis = ramp(t, 0, 0.2) * (1 - ramp(t, L - 0.35, L - 0.05));
    const seal = ramp(t, 0.8, 1.2) * (1 - ramp(t, 2.2, 2.6));
    o.plate = { x: 0, y: TABLE.top, z: 0.46, a: vis, flip: 0, seal };
    o.R = { x: 0.0, y: Y(0.08 * (1 - press)), z: 0.47, w: 1, down: true };
    o.L = rest("L");
    for (let i = 0; i < 3; i++) {
      const k = ramp(t, 1.4 + i * 0.1, 2.0 + i * 0.1);
      const sink = ramp(t, 2.0 + i * 0.1, 2.3 + i * 0.1);
      const a = ramp(t, 1.2, 1.4) * (1 - sink);
      if (a > 0.001) o.coins.push({ x: (i - 1) * 0.05 + (-0.26) * k, y: TABLE.top - 0.02 * sink, z: 0.46 - 0.08 * k, a });
    }
    o.slots = [0, 0, 0, 0, 0, 0, 0, seal * 2];
    o.eye = [0, TABLE.top, 0.46];
    return o;
  },
  engram_offer_decline(t) {
    const o = blank();
    const flip = ramp(t, 0.5, 1.2);
    const sink = ramp(t, 1.5, 2.2);
    const back = ramp(t, 2.25, TABLE.loops.engram_offer_decline - 0.02);
    o.plate = { x: 0, y: TABLE.top - (sink < 1 ? 0.02 * sink : 0.02 * (1 - back)), z: 0.46, a: sink < 1 ? 1 - 0.85 * sink : back, flip: sink < 1 ? flip : 0, seal: 0 };
    const edge: Vec3 = [0.0, TABLE.top + TABLE.plateD * Math.sin(Math.PI * flip) + 0.012, 0.46 + (TABLE.plateD / 2) * Math.cos(Math.PI * flip)];
    const grip = bump(t, 0.25, 1.45, 0.6);
    const start: Vec3 = [0.05, Y(0.08), 0.46 + TABLE.plateD / 2 + 0.03];
    const onEdge: Vec3 = [edge[0] + 0.05, Math.max(edge[1] + TABLE.palm, Y(0.02)) + 0.06 * (1 - grip), Math.max(edge[2] + 0.03, TABLE.reachZ)];
    const hand = t < 1.45 ? mixV(start, onEdge, ramp(t, 0, 0.3)) : mixV(onEdge, start, ramp(t, 1.45, TABLE.loops.engram_offer_decline - 0.05));
    o.R = { x: hand[0], y: hand[1], z: hand[2], w: 1, down: true };
    o.L = rest("L");
    o.eye = [0, TABLE.top, 0.46];
    return o;
  },
};

function toHand(ctx: Ctx, r: Reach, side: "L" | "R"): Hand {
  const s = spotOf(ctx);
  const sx = side === "L" ? 1 : -1;
  const wrist: Vec3 = r.down ? [0.55, 0, 0] : r.up ? [-0.7, 0, 0] : [0.15, 0, 0];
  if (r.fist) wrist[0] += 0.5 * r.fist;
  return { p: s.model(r.x, r.y, r.z), w: r.w, elbow: [sx * 0.8, -1, -0.35], twist: r.down ? -sx * 1.1 : r.up ? sx * 1.1 : 0, wrist };
}

function apply(ctx: Ctx, id: Id, f: Frame, t: number): Frame {
  const o = SCRIPTS[id](t);
  f.body = hunch(f.body, TABLE.hunch);
  if (o.L) f.hands.L = toHand(ctx, o.L, "L");
  if (o.R) f.hands.R = toHand(ctx, o.R, "R");
  if (o.eye) f.look = { p: spotOf(ctx).model(o.eye[0], o.eye[1], o.eye[2]), w: 0.85 };
  if (o.mouth) f.body = hunch(f.body, -0.25 * o.mouth);
  if (o.heldStone > 0) f.held = [{ kind: "obsidian_stone", hand: "R", opacity: 1 }];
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
  const m = fxMat(TABLE.violet, 1.6, 0.8);
  const bodyMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.06, 6, 12), m);
  bodyMesh.position.y = 0.06;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), m);
  head.position.y = 0.128;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.006, 20), fxMat(TABLE.violet, 1.2, 0.5));
  base.position.y = 0.003;
  for (const o of [bodyMesh, head, base]) {
    o.name = "fx.figure.part";
    o.castShadow = false;
    inner.add(o);
  }
  return g;
}

function tableFx(live: Live) {
  const plan = chairPlan(spot(live.id), 0, TABLE.seat);
  const root = new THREE.Group();
  root.name = "fx.obsidian";
  live.overlay.add(root);
  const ringGeo = new THREE.RingGeometry(0.94, 1, 64);
  const rings = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(ringGeo, fxMat(TABLE.violet, 1.8, 0.8));
    m.rotation.x = -Math.PI / 2;
    m.name = "fx.ripple";
    root.add(m);
    return m;
  });
  const figures = [0, 1, 2, 3].map(() => {
    const g = figureMesh();
    root.add(g);
    return g;
  });
  const card = new THREE.Group();
  card.name = "fx.card";
  const layers = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.004), fxMat([TABLE.cyan, TABLE.violet, TABLE.pink][i], 0.9, 0.75));
    m.position.z = -i * 0.012;
    m.name = "fx.card.layer";
    card.add(m);
    return m;
  });
  card.scale.setScalar(TABLE.cardScale);
  root.add(card);
  const stoneMat = new THREE.MeshStandardMaterial({ color: "#14161b", roughness: 0.6, metalness: 0, emissive: "#8b6cff", emissiveIntensity: 0.3 });
  const stone = new THREE.Group();
  stone.name = "fx.stone";
  const halves = [-1, 1].map((sx) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 10, sx < 0 ? 0 : Math.PI, Math.PI), stoneMat);
    m.scale.set(1.15, 0.5, 0.9);
    m.name = "fx.stone.half";
    stone.add(m);
    return m;
  });
  const crackGlow = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), fxMat(TABLE.violet, 2.4, 0.8));
  crackGlow.name = "fx.stone.glow";
  stone.add(crackGlow);
  root.add(stone);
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
  const slab = new THREE.Mesh(new THREE.BoxGeometry(TABLE.plateW, 0.012, TABLE.plateD), new THREE.MeshStandardMaterial({ color: "#1b1f27", roughness: 0.2, metalness: 0.4 }));
  slab.position.y = 0.006;
  plate.add(slab);
  const rimMat = fxMat(TABLE.gold, 1.4, 1);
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
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.16 - i * 0.03, 0.002, 0.016), fxMat(i === 0 ? TABLE.gold : TABLE.cyan, 1.6, 1));
    m.position.set(-0.05 + i * 0.015, 0.013, -0.05 + i * 0.045);
    plate.add(m);
    return m;
  });
  const seal = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.05, 32), fxMat(TABLE.gold, 2.2, 1));
  seal.rotation.x = -Math.PI / 2;
  seal.position.set(0.09, 0.014, 0.03);
  plate.add(seal);
  root.add(plate);
  const pack = new THREE.Group();
  pack.name = "fx.package";
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.14), fxMat(TABLE.gold, 1.3, 0.9));
  box.position.y = 0.055;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.144, 0.114, 0.025), fxMat("#ffffff", 1.6, 0.9));
  band.position.y = 0.055;
  pack.add(box, band);
  root.add(pack);
  const coins = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(TABLE.coinR, TABLE.coinR, 0.01, 24), fxMat(TABLE.gold, 1.8, 1));
    m.name = "fx.coin";
    root.add(m);
    return m;
  });
  const bars = [0, 1, 2, 3].map(() => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.003, 0.02), fxMat(TABLE.gold, 1.6, 1));
    m.name = "fx.bar";
    root.add(m);
    return m;
  });
  for (const o of [...rings, ...layers, ...halves, crackGlow, slab, ...price, seal, box, band, ...coins, ...bars, ...slots]) o.castShadow = false;
  const hideAll = () => {
    for (const m of [...rings, ...figures, card, stone, plate, pack, ...coins, ...bars]) m.visible = false;
    for (const m of slots) m.visible = false;
  };
  return (st: FxState) => {
    placeChair(live, 0, chairNow(plan, st, TABLE.enter, TABLE.exit));
    hideAll();
    const id = st.move as Id | null;
    if (!id || !(id in SCRIPTS)) return;
    let vis = 1;
    let t = st.t;
    if (st.phase === "enter") return;
    if (st.phase === "exit" || st.phase === "idle") {
      if (!st.stopped || st.stopped.phase !== "loop") return;
      t = st.stopped.t;
      vis = st.phase === "idle" ? 0 : 1 - ramp(st.k, 0, 0.35);
      if (vis <= 0.001) return;
    }
    const o = SCRIPTS[id](t);
    o.ripples.slice(0, rings.length).forEach((r, i) => {
      const m = rings[i];
      m.visible = true;
      m.position.set(TABLE.rippleAt[0], TABLE.top + 0.002, TABLE.rippleAt[1]);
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
    if (o.card) {
      card.visible = true;
      card.position.set(0.02, o.card.y, 0.3);
      o.card.layers.forEach((l, i) => {
        layers[i].position.x = l.dx;
        fade(layers[i], l.a * o.card!.a * vis);
      });
    }
    if (o.stone) {
      stone.visible = true;
      stone.position.set(o.stone.x, o.stone.y, o.stone.z);
      halves[0].position.x = -0.03 * o.stone.crack;
      halves[1].position.x = 0.03 * o.stone.crack;
      halves[0].rotation.z = 0.5 * o.stone.crack;
      halves[1].rotation.z = -0.5 * o.stone.crack;
      fade(stone, o.stone.a * vis);
      fade(crackGlow, Math.sin(Math.PI * o.stone.crack) * vis);
    }
    o.slots.forEach((v, k) => {
      if (v * vis <= 0.01) return;
      const m = slots[k];
      const mm = m.material as THREE.MeshStandardMaterial;
      const lit = v >= 1;
      m.visible = true;
      mm.color.set(lit ? TABLE.slotLit : TABLE.slotDim);
      mm.emissive.set(lit ? TABLE.slotLit : TABLE.slotDim);
      mm.emissiveIntensity = lit ? v * vis : 0.6 * vis;
      m.scale.y = 0.4 + 0.6 * Math.min(1, v * vis);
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
    o.bars.slice(0, bars.length).forEach((b, i) => {
      bars[i].visible = true;
      bars[i].position.set(b.x, b.y + 0.002, b.z);
      fade(bars[i], b.a * vis);
    });
  };
}

export const KITS: Kit[] = [{ kind: "obsidian_table", moves: MOVES, fx: tableFx }];

