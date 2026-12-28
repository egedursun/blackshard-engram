import * as THREE from "three";
import { COOKING, dishOf, dishesOf, isCookMove } from "../../cooking/menu";
import { buildModel, extrasOf, itemPlacements, placed, placedExtra } from "../../items/catalog";
import type { Placement } from "../../items/spec";
import { smooth } from "../sequence";
import { bump, clamp01 } from "./kit";
import { COOK_MOVES, cookChair, stepTimeline } from "./cooking/moves";
import { TAKE, WASH } from "./cooking/steps";
import { FRIDGE_STUDIO, PANTRY, SINK } from "../../items/mutfak/dims";
import type { FxState, Kit, Live } from "./types";
import "../../fx/props/cooking";

const DOOR_OPEN = 1.35;

const KNOB_TURN = 1.2;

function owned(kind: string): Placement | null {
  return itemPlacements().find((p) => p.kind === kind) ?? null;
}

export const OWNED = ["studio_fridge", "studio_pantry", "studio_sink", "studio_counter", "fryer", "studio_oven"];

export function cookBuild(place: Placement): { model: THREE.Group; extras: THREE.Group[]; owners: string[] } | null {
  const table = owned("studio_table");
  const rest = OWNED.map(owned);
  if (!table || rest.some((p) => !p)) return null;
  const tableGroup = placed(table);
  tableGroup.name = `${table.id}.live`;
  const chairs = extrasOf(table).map((e, k) => placedExtra(e, `${table.id}.extra${k}`));
  const others = (rest as Placement[]).map((p) => {
    const g = placed(p);
    g.name = `${p.id}.live`;
    return g;
  });
  return { model: buildModel(place), extras: [tableGroup, ...chairs, ...others], owners: [table.id, ...(rest as Placement[]).map((p) => p.id)] };
}

export function methodOfMove(id: string | null): string | null {
  return COOKING.methods.find((m) => m.move === id)?.id ?? null;
}

type Fx = Pick<FxState, "move" | "phase" | "t" | "walk" | "dish" | "stopped" | "cut">;

const ease = (t: number, a: number, b: number) => smooth(clamp01((t - a) / Math.max(1e-6, b - a)));

function timeline(st: Fx) {
  const method = methodOfMove(st.move);
  if (!method) return null;
  const dish = dishOf(st.dish ?? null)?.method === method ? st.dish! : dishesOf(method)[0].id;
  return { method, dish, steps: stepTimeline(method, dish, st.walk ?? null) };
}

function during(st: Fx, value: (t: number) => number): number {
  if (st.phase === "enter") return value(st.t);
  if (st.phase === "exit" && st.stopped?.phase === "enter") return value(st.stopped.t) * (1 - ease(st.t, 0, 0.6));
  return 0;
}

export function takeDoors(st: Fx): { fridge: number; pantry: number } {
  const tl = timeline(st);
  if (!tl) return { fridge: 0, pantry: 0 };
  const s = tl.steps.find((x) => x.move === "take");
  if (!s) return { fridge: 0, pantry: 0 };
  const k = during(st, (t) => ease(t - s.at, TAKE.open[0], TAKE.open[1]) * (1 - ease(t - s.at, TAKE.close[0], TAKE.close[1])));
  const pantry = dishOf(tl.dish)?.source === "studio_pantry";
  return { fridge: pantry ? 0 : k, pantry: pantry ? k : 0 };
}

export function tapOn(st: Fx): number {
  const tl = timeline(st);
  if (!tl) return 0;
  const s = tl.steps.find((x) => x.move === "wash");
  if (!s) return 0;
  return during(st, (t) => ease(t - s.at, WASH.on[0], WASH.on[1]) * (1 - ease(t - s.at, WASH.off[0], WASH.off[1])));
}

export function fryerState(st: Fx): { heat: boolean; ready: boolean; bubbles: boolean; basketOut: boolean } {
  const off = { heat: false, ready: false, bubbles: false, basketOut: false };
  const tl = timeline(st);
  if (!tl || tl.method !== "fry" || st.phase !== "enter") return off;
  const knob = tl.steps.find((x) => x.move === "knob" && x.station === "fryer");
  const down = tl.steps.find((x) => x.move === "basket_down");
  const drain = tl.steps.find((x) => x.move === "drain");
  const plate = tl.steps.find((x) => x.move === "plate");
  if (!knob || !down || !drain || !plate) return off;
  const t = st.t;
  const on = t >= knob.at + 1.0 && t < plate.at;
  return { heat: on, ready: on && t >= knob.at + 1.8 && (t < down.at + 1.6 || t >= drain.at + 1.2), bubbles: t >= down.at + 1.6 && t < drain.at + 1.0, basketOut: t >= down.at && t < plate.at + plate.dur };
}

export function doorOpen(st: Fx): number {
  const method = methodOfMove(st.move);
  if (method !== "oven" || st.phase !== "enter") return 0;
  let k = 0;
  for (const s of stepTimeline("oven", dishesOf("oven")[0].id, st.walk ?? null)) {
    if (s.move === "oven_in") k = Math.max(k, bump(st.t - s.at, 0.3, 3.3, 1.8));
    if (s.move === "oven_out") k = Math.max(k, bump(st.t - s.at, 0.2, 2.6, 1.6));
  }
  return smooth(clamp01(k));
}

export function burnerOn(st: Fx): number {
  const method = methodOfMove(st.move);
  if (!method || st.phase !== "enter") return 0;
  let on = -1;
  let off = Infinity;
  for (const s of stepTimeline(method, dishesOf(method)[0].id, st.walk ?? null)) {
    if ((s.move === "vessel_on" || s.move === "finish") && on < 0) on = s.at + 1.6;
    if (s.move === "knob" && s.station === "studio_stove") off = s.at + 1.0;
    if (s.move === "plate" && off === Infinity && on >= 0) off = s.at;
  }
  return on >= 0 && st.t >= on && st.t < off ? 1 : 0;
}

function live(root: THREE.Object3D, kind: string): THREE.Object3D | null {
  const id = owned(kind)?.id;
  return id ? root.getObjectByName(`${id}.live`) ?? null : null;
}

export function cookFx(l: Live) {
  const table = owned("studio_table");
  const chair = table ? l.root.getObjectByName(`${table.id}.extra0`) : null;
  const oven = live(l.root, "studio_oven");
  const door = oven?.getObjectByName("studio_oven.door") ?? null;
  const ovenLamp = oven?.getObjectByName("studio_oven.lamp") ?? null;
  const fridge = live(l.root, "studio_fridge");
  const fridgeDoors = ["studio_fridge.door.L", "studio_fridge.door.R"].map((n) => fridge?.getObjectByName(n) ?? null);
  const fridgeLamp = fridge?.getObjectByName("studio_fridge.lamp") ?? null;
  const pantry = live(l.root, "studio_pantry");
  const pantryDoors = [0, 1].map((k) => pantry?.getObjectByName(`studio_pantry.door.${k}`) ?? null);
  const sink = live(l.root, "studio_sink");
  const lever = sink?.getObjectByName("studio_sink.lever") ?? null;
  const water = sink?.getObjectByName("studio_sink.water") ?? null;
  const fryer = live(l.root, "fryer");
  const basket = fryer?.getObjectByName("fryer.basket") ?? null;
  const bubbles = fryer?.getObjectByName("fryer.bubbles") ?? null;
  const heat = fryer?.getObjectByName("glow.fryer.heat") ?? null;
  const ready = fryer?.getObjectByName("glow.fryer.ready") ?? null;
  const stoveKnob = l.model.getObjectByName("studio_stove.knob") ?? null;
  const fryerKnob = fryer?.getObjectByName("fryer.knob") ?? null;
  const rings: THREE.MeshStandardMaterial[] = [];
  l.model.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.name === "glow.studio_stove.ring") rings.push(m.material as THREE.MeshStandardMaterial);
  });
  const base = rings.map((m) => m.emissiveIntensity);
  return (st: FxState) => {
    const method = isCookMove(st.move) ? methodOfMove(st.move) : null;
    if (chair) {
      const c = cookChair(method ?? "pan", method ? st.phase : "idle", st.t, st.cut, st.stopped, st.walk ?? null);
      chair.position.set(c.x, 0, c.y);
      chair.rotation.y = c.heading;
    }
    const oven = method ? doorOpen(st) : 0;
    if (door) door.rotation.x = DOOR_OPEN * oven;
    if (ovenLamp) ovenLamp.visible = oven > 0.05 || (method === "oven" && st.phase === "enter");
    const doors = method ? takeDoors(st) : { fridge: 0, pantry: 0 };
    fridgeDoors.forEach((d, k) => d && (d.rotation.y = (k === 0 ? -1 : 1) * FRIDGE_STUDIO.open * doors.fridge));
    if (fridgeLamp) fridgeLamp.visible = doors.fridge > 0.05;
    pantryDoors.forEach((d, k) => d && (d.rotation.y = (k === 0 ? -1 : 1) * PANTRY.open * doors.pantry));
    const tap = method ? tapOn(st) : 0;
    if (lever) lever.rotation.x = -SINK.lever * tap;
    if (water) water.visible = tap > 0.5;
    const fr = method ? fryerState(st) : { heat: false, ready: false, bubbles: false, basketOut: false };
    if (basket) basket.visible = !fr.basketOut;
    if (fryerKnob) fryerKnob.rotation.y = fr.heat ? -KNOB_TURN : 0;
    if (bubbles) bubbles.visible = fr.bubbles;
    if (heat) heat.visible = fr.heat;
    if (ready) ready.visible = fr.ready;
    const hot = method ? burnerOn(st) : 0;
    rings.forEach((m, k) => (m.emissiveIntensity = (base[k] ?? 1) * (0.25 + 1.6 * hot)));
    if (stoveKnob) stoveKnob.rotation.y = -KNOB_TURN * hot;
  };
}

export const KITS: Kit[] = [{ kind: "studio_stove", moves: COOK_MOVES, fx: cookFx, build: (p) => cookBuild(p) }];
