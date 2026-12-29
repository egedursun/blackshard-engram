import type { Vec3 } from "../../../character/pose";
import { dishOf, type CookDish } from "../../../cooking/menu";
import { piecesOf } from "../../../cooking/pieces";
import { mealKind } from "../../../fx/props/meals";
import { house } from "../../../house";
import { COUNTER, FRYER_UNIT, OVEN, STOVE, TOP, basketGripLocal } from "../../../items/mutfak/dims";
import { MEALS, type Meal } from "../../../items/meals";
import type { Frame, Held } from "../../frame";
import { copiesOf } from "../../spots";
import { itemYaw } from "../../../items/place";
import { held } from "../kit";
import type { Origin, Spot } from "../types";
import { origin } from "../corridor/common";

export const GAP = 0.28;

export type Loc = "counter" | "stove" | "fryer" | "shelf";

export type Load = "whole" | "bits" | "shaped" | "skewers" | "sheet" | "filled" | "roll" | "cut" | "toast";

export type Scene = {
  board: { at: Loc; load: Load | null } | null;
  bowl: "flour" | "dough" | "mix" | "dressed" | null;
  vessel: { kind: "cook.pan" | "cook.pot" | "cook.grill_pan"; load: "oil" | "water" | "raw" | "cooking" | "cooked" | "lid"; lid: boolean } | null;
  fry: "idle" | "hot" | "in" | "done";
  tray: { at: "counter" | "oven" | "shelf"; load: "raw" | "baking" | "cooked" | "cut" } | null;
  plate: Loc | null;
  hands: Load | "board" | "plate" | null;
};

export const EMPTY: Scene = { board: null, bowl: null, vessel: null, fry: "idle", tray: null, plate: null, hands: null };

export type Sc = { dish: CookDish; meal: Meal; colors: string[]; method: string };

const spots = new Map<string, Spot>();

export function st(kind: string): Spot {
  let s = spots.get(kind);
  if (!s) {
    s = copiesOf(kind)[0];
    spots.set(kind, s);
  }
  return s;
}

export type Raw = { kind: string; stand: { x: number; y: number }; lookAt: { x: number; y: number }; look: number; yaw: number; cx: number; cy: number; d: number; model(x: number, y: number, z: number): Vec3 };

const raws = new Map<string, Raw>();

export function raw(kind: string): Raw {
  const hit = raws.get(kind);
  if (hit) return hit;
  const i = house.items.find((x) => x.item === kind);
  if (!i) throw new Error(`no ${kind} in the house`);
  const yaw = itemYaw(i, {});
  const cx = (i.box[0] + i.box[2]) / 2;
  const cy = (i.box[1] + i.box[3]) / 2;
  const across = Math.abs(Math.sin(yaw)) > 0.5;
  const d = across ? i.box[2] - i.box[0] : i.box[3] - i.box[1];
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const r: Raw = {
    kind,
    stand: { x: i.stand[0], y: i.stand[1] },
    lookAt: { x: i.look[0], y: i.look[1] },
    look: Math.atan2(i.look[0] - i.stand[0], i.look[1] - i.stand[1]),
    yaw,
    cx,
    cy,
    d,
    model: (x, y, z) => [cx + x * c + z * sn, y, cy - x * sn + z * c],
  };
  raws.set(kind, r);
  return r;
}

export function frontZ(s: { d?: number; place?: { d: number } } | Raw): number {
  return ("place" in s && s.place ? s.place.d : (s as Raw).d) / 2;
}

export function workAt(kind: string, dx = 0, gap = GAP): Origin {
  const s = raw(kind);
  const p = s.model(dx, 0, s.d / 2 + gap);
  return origin(p[0], p[2], s.look);
}

export function stationOrigin(kind: string, source?: string): Origin {
  if (kind === "studio_fridge" || kind === "studio_pantry") {
    const s = raw("studio_fridge");
    const look = source ? raw(source).lookAt : s.lookAt;
    return origin(s.stand.x, s.stand.y, Math.atan2(look.x - s.stand.x, look.y - s.stand.y));
  }
  if (kind === "studio_oven" || kind === "studio_table") {
    const s = raw(kind);
    return origin(s.stand.x, s.stand.y, s.look);
  }
  if (kind === "studio_counter") return workAt(kind, COUNTER.board.x);
  return workAt(kind);
}

export function L(kind: string, x: number, y: number, z: number): Vec3 {
  return raw(kind).model(x, y, z);
}

let shelfCache: Vec3 | null = null;

export function shelfTop(dx = 0): Vec3 {
  if (!shelfCache) {
    const o = house.obstacles.find((x) => x.name === "acik raf")!;
    shelfCache = [o.box[2] - 0.32, 0.94, (o.box[1] + o.box[3]) / 2 + 0.03];
  }
  return [shelfCache[0] + dx, shelfCache[1], shelfCache[2]];
}

export function boardAt(at: Loc): Vec3 {
  if (at === "stove") return L("studio_stove", 0.24, TOP + 0.004, 0.18);
  if (at === "fryer") return L("fryer", -0.2, TOP + 0.004, 0.18);
  if (at === "shelf") return shelfTop(-0.4);
  return L("studio_counter", COUNTER.board.x, TOP + 0.004, COUNTER.board.z);
}

export function plateAt(at: Loc): Vec3 {
  if (at === "stove") return L("studio_stove", 0.24, TOP + 0.004, 0.16);
  if (at === "fryer") return L("fryer", -0.2, TOP + 0.004, 0.16);
  if (at === "shelf") return shelfTop(-0.42);
  return L("studio_counter", COUNTER.pass.x, TOP + 0.004, COUNTER.pass.z);
}

let dough = false;

export function doughBowl(on: boolean): void {
  dough = on;
}

export function bowlAt(): Vec3 {
  return dough ? L("studio_counter", COUNTER.board.x, TOP + 0.004, COUNTER.board.z) : L("studio_counter", COUNTER.bowl.x, TOP + 0.004, COUNTER.bowl.z);
}

export function burner(): Vec3 {
  return L("studio_stove", STOVE.use.x, TOP + 0.016, STOVE.use.z);
}

export function oilAt(): Vec3 {
  const U = FRYER_UNIT;
  return L("fryer", U.x, TOP + U.body.y + U.dip, U.body.z + U.well.z);
}

export function basketRest(): Vec3 {
  const U = FRYER_UNIT;
  return L("fryer", U.x, TOP + U.body.y + U.hook.y, U.body.z + U.hook.z);
}

export function basketGrip(at: Vec3): Vec3 {
  const [, gy, gz] = basketGripLocal();
  const yaw = stationYaw("fryer");
  return [at[0] + gz * Math.sin(yaw), at[1] + gy, at[2] + gz * Math.cos(yaw)];
}

export function basketFloor(at: Vec3): Vec3 {
  return [at[0], at[1] - FRYER_UNIT.basket.h - 0.04 + 0.0045, at[2]];
}

export function trayAt(at: "counter" | "oven" | "shelf"): Vec3 {
  if (at === "oven") return L("studio_oven", 0, OVEN.rack - 0.0025, raw("studio_oven").d / 2 - 0.04 - 0.01 - OVEN.cavity.depth / 2);
  if (at === "shelf") return shelfTop(0);
  return L("studio_counter", 0.25, TOP + 0.004, 0.16);
}

export function scOf(dishId: string | null | undefined, method: string): Sc {
  const fallback = { id: MEALS.find((m) => dishOf(m.id)?.method === method)?.id ?? "omelette", method, source: "studio_fridge", alt: false };
  const dish = dishOf(dishId) ?? (dishOf(fallback.id) as CookDish) ?? fallback;
  const meal = MEALS.find((m) => m.id === dish.id)!;
  return { dish, meal, colors: piecesOf(dish.id), method };
}

export function place(f: Frame, kind: string, at: Vec3, yaw: number, extra: Partial<Held> = {}): Held {
  return held(kind, null, extra.opacity ?? 1, { ...extra, at, rot: [extra.rot?.[0] ?? 0, yaw - f.heading + (extra.rot?.[1] ?? 0), extra.rot?.[2] ?? 0] });
}

export function food(f: Frame, sc: Sc, kind: string, at: Vec3, yaw: number, opacity = 1, scale = 1, spread = 0.03): Held[] {
  return sc.colors.slice(0, 3).map((c, k) => place(f, kind, [at[0] + Math.cos(k * 2.1 + yaw) * spread * (k ? 1 : 0), at[1] + k * 0.002, at[2] + Math.sin(k * 2.1 + yaw) * spread * (k ? 1 : 0)], yaw + k * 1.3, { tint: c, opacity, scale }));
}

export function dishHeld(f: Frame, sc: Sc, at: Vec3, yaw: number, opacity = 1): Held {
  return place(f, mealKind(sc.meal, "dish"), at, yaw, { opacity });
}

export function stationYaw(kind: string): number {
  return raw(kind).yaw;
}

export const BOARD_SCALE = 1.35;
export const BOARD_TOP = 0.0285;
export const SOUP = 0.05;
export const FLOOR = { "cook.pan": 0.0075, "cook.pot": 0.0124, "cook.grill_pan": 0.016, "cook.deep_bowl": 0.008, "cook.tray": 0.0042, rim: 0.112 } as const;

export const LID_TINT = "#c3c8cf";

export function lidHeld(f: Frame, top: Vec3, yaw: number, opacity = 1): Held[] {
  return [place(f, "cook.liquid", [top[0], top[1] - 0.004, top[2]], yaw, { tint: LID_TINT, scale: 1.55, opacity }), place(f, "cook.bits", [top[0], top[1] + 0.002, top[2]], yaw, { tint: "#2b2e35", scale: 0.7, opacity })];
}
export const POT_SCALE = 1.55;
export const PAN_SCALE = 1.25;

export function drawScene(f: Frame, sc: Sc, s: Scene, skip: Partial<Record<keyof Scene, boolean>> = {}): Held[] {
  const out: Held[] = [];
  const cy = stationYaw("studio_counter");
  if (s.board && !skip.board) {
    const at = boardAt(s.board.at);
    out.push(place(f, "cook.board", at, cy, { scale: BOARD_SCALE }));
    const top: Vec3 = [at[0], at[1] + BOARD_TOP, at[2]];
    out.push(...loadHeld(f, sc, s.board.load, top, cy));
  }
  if (s.bowl && !skip.bowl) {
    const at = bowlAt();
    out.push(place(f, "cook.deep_bowl", at, cy));
    const inside: Vec3 = [at[0], at[1] + FLOOR["cook.deep_bowl"] + 0.0005, at[2]];
    if (s.bowl === "flour") out.push(place(f, "cook.liquid", inside, cy, { tint: sc.colors[0], scale: 0.9 }));
    if (s.bowl === "dough") out.push(place(f, "cook.lump", inside, cy, { tint: sc.colors[0], scale: 1.2 }));
    if (s.bowl === "mix" || s.bowl === "dressed") out.push(...food(f, sc, "cook.bits", [inside[0], inside[1] + (s.bowl === "dressed" ? 0.006 : 0), inside[2]], cy, 1, 1.25, 0.035));
    if (s.bowl === "dressed") out.push(place(f, "cook.liquid", [inside[0], inside[1] + 0.004, inside[2]], cy, { tint: sc.colors[sc.colors.length - 1], scale: 0.8, opacity: 0.6 }));
  }
  if (s.vessel && !skip.vessel) out.push(...vesselHeld(f, sc, s.vessel, burner(), cy));
  if (!skip.fry && (s.fry === "in" || s.fry === "done")) {
    const at = s.fry === "in" ? oilAt() : basketRest();
    out.push(place(f, "cook.basket", at, stationYaw("fryer")));
    out.push(...food(f, sc, "cook.bits", basketFloor(at), stationYaw("fryer"), 1, 1.1, 0.02));
  }
  if (s.tray && !skip.tray) out.push(...trayHeld(f, sc, s.tray.load, trayAt(s.tray.at), cy));
  if (s.plate && !skip.plate) out.push(dishHeld(f, sc, plateAt(s.plate), cy));
  return out;
}

export function loadHeld(f: Frame, sc: Sc, load: Load | null, top: Vec3, yaw: number, opacity = 1): Held[] {
  if (!load) return [];
  if (load === "whole") return food(f, sc, "cook.whole", top, yaw, opacity, 0.9, 0.05);
  if (load === "bits") return food(f, sc, "cook.bits", top, yaw, opacity, 1.35, 0.045);
  if (load === "shaped") return [0, 1, 2].map((k) => place(f, "cook.lump", [top[0] + (k - 1) * 0.085, top[1], top[2]], yaw, { tint: sc.colors[0], opacity, scale: 0.85 }));
  if (load === "skewers") return [0, 1].map((k) => place(f, "cook.skewer", [top[0], top[1] + 0.0198, top[2] + (k - 0.5) * 0.07], yaw + Math.PI / 2, { tint: sc.colors[0], opacity }));
  if (load === "sheet") return [place(f, "cook.sheet", top, yaw, { tint: sc.colors[0], opacity })];
  if (load === "filled") return [place(f, "cook.sheet", top, yaw, { tint: sc.colors[0], opacity }), ...food(f, { ...sc, colors: sc.colors.slice(1) }, "cook.bits", [top[0], top[1] + 0.006, top[2]], yaw, opacity, 0.8, 0.03)];
  if (load === "roll") return [place(f, "cook.roll", top, yaw, { tint: sc.colors[0], opacity })];
  if (load === "toast") return [place(f, "cook.layer", top, yaw, { tint: sc.colors[0], opacity, scale: 0.6 }), ...food(f, { ...sc, colors: sc.colors.slice(1) }, "cook.bits", [top[0], top[1] + 0.014, top[2]], yaw, opacity, 0.8, 0.03)];
  return [0, 1, 2, 3].map((k) => place(f, "cook.roll", [top[0] + (k - 1.5) * 0.052, top[1], top[2]], yaw, { tint: sc.colors[0], opacity, scale: 0.26, stretch: 1 }));
}

export function vesselHeld(f: Frame, sc: Sc, v: NonNullable<Scene["vessel"]>, at: Vec3, yaw: number, tilt = 0, lift = 0, fill = 1): Held[] {
  const scale = v.kind === "cook.pot" ? POT_SCALE : v.kind === "cook.pan" ? PAN_SCALE : 1;
  const base: Vec3 = [at[0], at[1] + lift, at[2]];
  const out: Held[] = [place(f, v.kind, base, yaw, { scale, rot: [tilt, 0, 0] })];
  const floor = FLOOR[v.kind] + (v.kind === "cook.pot" ? 0 : 0.0005);
  const inside: Vec3 = [base[0], base[1] + floor, base[2]];
  if (v.load === "oil") out.push(place(f, "cook.liquid", inside, yaw, { tint: "#e2b542", scale: v.kind === "cook.pot" ? 1.25 : 1.1, opacity: 0.7 * fill, rot: [tilt, 0, 0] }));
  if (v.load === "water") out.push(place(f, "cook.liquid", inside, yaw, { tint: "#bfd9e6", scale: 1.25, stretch: SOUP / (0.006 * 1.25), opacity: 0.75 * fill }));
  if (v.load === "raw" || v.load === "cooking" || v.load === "cooked") {
    if (v.kind === "cook.pot") out.push(place(f, "cook.liquid", inside, yaw, { tint: sc.colors[0], scale: 1.25, stretch: SOUP / (0.006 * 1.25), opacity: 0.95 }));
    const cooked = v.load === "cooked" ? 0.85 : v.load === "cooking" ? 0.95 : 1;
    if (v.kind === "cook.grill_pan") out.push(...loadHeld(f, sc, sc.dish.id === "kebab" ? "skewers" : "shaped", inside, yaw));
    else out.push(...food(f, sc, "cook.bits", [inside[0], inside[1] + (v.kind === "cook.pot" ? SOUP - 0.001 : 0), inside[2]], yaw, 1, cooked * 1.15, 0.035));
  }
  if (v.lid) out.push(...lidHeld(f, [base[0], base[1] + FLOOR.rim * (POT_SCALE / 1.55), base[2]], yaw));
  return out;
}

export function trayHeld(f: Frame, sc: Sc, load: "raw" | "baking" | "cooked" | "cut", at: Vec3, yaw: number, opacity = 1): Held[] {
  const out: Held[] = [place(f, "cook.tray", at, yaw, { opacity })];
  const top: Vec3 = [at[0], at[1] + FLOOR["cook.tray"], at[2]];
  const tone = load === "raw" ? sc.colors[0] : load === "baking" ? sc.colors[sc.colors.length > 2 ? 2 : 0] : sc.colors[sc.colors.length - 1];
  out.push(place(f, "cook.layer", top, yaw, { tint: tone, opacity, scale: 0.95 }));
  if (load !== "cut") out.push(...food(f, { ...sc, colors: sc.colors.slice(1) }, "cook.bits", [top[0], top[1] + 0.022, top[2]], yaw, opacity, 1.1, 0.06));
  else out.push(...[0, 1].map((k) => place(f, "cook.bits", [top[0] + (k - 0.5) * 0.1, top[1] + 0.022, top[2]], yaw, { tint: sc.colors[1] ?? sc.colors[0], opacity })));
  return out;
}

export const VESSEL: Record<string, "cook.pan" | "cook.pot" | "cook.grill_pan"> = { pan: "cook.pan", pot: "cook.pot", grill: "cook.grill_pan", dough: "cook.pot" };

export function vesselFor(sc: Sc): "cook.pan" | "cook.pot" | "cook.grill_pan" {
  if (sc.method === "dough") return sc.dish.alt ? "cook.pan" : "cook.pot";
  return VESSEL[sc.method] ?? "cook.pan";
}

export function next(s: Scene, step: string, sc: Sc, here: string): Scene {
  const n: Scene = { ...s };
  const m = sc.method;
  switch (step) {
    case "take":
    case "wash":
      n.hands = "whole";
      break;
    case "set_down":
      n.hands = null;
      if (m === "dough") n.bowl = "flour";
      else n.board = { at: "counter", load: "whole" };
      break;
    case "chop":
      n.board = { at: "counter", load: "bits" };
      break;
    case "vessel_on":
      n.vessel = { kind: vesselFor(sc), load: m === "pot" ? "water" : m === "grill" ? "cooking" : "oil", lid: false };
      if (m === "grill") n.vessel.load = "oil";
      break;
    case "pour":
      if (m === "prep") n.bowl = n.bowl ? "dressed" : n.bowl;
      else {
        n.board = null;
        if (n.vessel) n.vessel = { ...n.vessel, load: "raw" };
      }
      if (m === "prep" && n.board?.load === "toast") n.board = { ...n.board };
      break;
    case "stir":
      if (m === "prep") {
        if (n.bowl === "mix") n.bowl = "dressed";
        else if (!n.bowl) {
          n.bowl = "mix";
          n.board = n.board ? { ...n.board, load: null } : null;
        }
      } else if (n.vessel) n.vessel = { ...n.vessel, load: "cooking" };
      break;
    case "flip":
      if (n.vessel) n.vessel = { ...n.vessel, load: "cooking" };
      break;
    case "knob":
      if (m === "fry") n.fry = "hot";
      else if (n.vessel) n.vessel = { ...n.vessel, load: "cooked" };
      break;
    case "stir_wait":
      if (n.vessel) n.vessel = { ...n.vessel, load: "cooked", lid: false };
      break;
    case "ladle":
      n.plate = "stove";
      break;
    case "arrange":
      if (m === "oven") {
        n.board = n.board ? { ...n.board, load: null } : null;
        n.tray = { at: "counter", load: "raw" };
      } else if (m === "grill") {
        n.board = null;
        if (n.vessel) n.vessel = { ...n.vessel, load: "raw" };
      } else if (m === "wrap") n.board = { at: "counter", load: "filled" };
      else if (m === "prep") n.board = { at: "counter", load: "toast" };
      break;
    case "oven_in":
      n.board = null;
      n.tray = { at: "oven", load: "baking" };
      break;
    case "watch":
      n.tray = { at: "oven", load: "baking" };
      break;
    case "oven_out":
      n.tray = { at: "shelf", load: "cut" };
      break;
    case "shape":
      n.board = { at: "counter", load: sc.dish.id === "kebab" ? "skewers" : "shaped" };
      break;
    case "lift":
      if (n.vessel) n.vessel = { ...n.vessel, load: "oil" };
      n.plate = "stove";
      break;
    case "knead":
      n.bowl = "dough";
      break;
    case "roll_out":
      n.bowl = null;
      n.board = { at: "counter", load: "sheet" };
      break;
    case "fill":
      n.board = { at: "counter", load: "shaped" };
      break;
    case "finish":
      n.board = null;
      n.vessel = { kind: vesselFor(sc), load: "cooked", lid: false };
      break;
    case "lay_sheet":
      n.board = { at: "counter", load: "sheet" };
      break;
    case "roll_up":
      n.board = { at: "counter", load: "roll" };
      break;
    case "slice":
    case "press":
      if (m === "wrap") n.board = { at: "counter", load: step === "slice" ? "cut" : "roll" };
      else if (m === "prep") n.board = n.board ? { ...n.board, load: "toast" } : null;
      break;
    case "basket_down":
      n.board = null;
      n.fry = "in";
      break;
    case "shake":
      n.fry = "in";
      break;
    case "drain":
      n.fry = "done";
      break;
    case "plate":
      n.plate = (here === "studio_stove" ? "stove" : here === "fryer" ? "fryer" : here === "studio_oven" ? "shelf" : "counter") as Loc;
      if (m === "wrap" || m === "prep" || m === "dough") n.board = null;
      if (m === "prep") n.bowl = null;
      if (m === "oven") n.tray = { at: "shelf", load: "cut" };
      if (m === "fry") n.fry = "idle";
      break;
    case "garnish":
      break;
    case "carry":
      n.plate = null;
      n.hands = "plate";
      break;
  }
  return n;
}
