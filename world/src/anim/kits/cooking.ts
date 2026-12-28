import * as THREE from "three";
import { COOKING, dishesOf, isCookMove } from "../../cooking/menu";
import { buildModel, extrasOf, itemPlacements, placed, placedExtra } from "../../items/catalog";
import type { Placement } from "../../items/spec";
import { smooth } from "../sequence";
import { bump, clamp01 } from "./kit";
import { COOK_MOVES, cookChair, stepTimeline } from "./cooking/moves";
import type { FxState, Kit, Live } from "./types";
import "../../fx/props/cooking";

const DOOR_OPEN = 1.35;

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

export function doorOpen(st: Pick<FxState, "move" | "phase" | "t" | "walk">): number {
  const method = methodOfMove(st.move);
  if (method !== "oven" || st.phase !== "enter") return 0;
  let k = 0;
  for (const s of stepTimeline("oven", dishesOf("oven")[0].id, st.walk ?? null)) {
    if (s.move === "oven_in") k = Math.max(k, bump(st.t - s.at, 0.3, 3.3, 1.8));
    if (s.move === "oven_out") k = Math.max(k, bump(st.t - s.at, 0.2, 2.6, 1.6));
  }
  return smooth(clamp01(k));
}

export function burnerOn(st: Pick<FxState, "move" | "phase" | "t" | "walk">): number {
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

export function cookFx(live: Live) {
  const table = owned("studio_table");
  const chair = table ? live.root.getObjectByName(`${table.id}.extra0`) : null;
  const ovenId = owned("studio_oven")?.id;
  const ovenGroup = ovenId ? live.root.getObjectByName(`${ovenId}.live`) : null;
  const door = ovenGroup?.getObjectByName("studio_oven.door") ?? null;
  const rings: THREE.MeshStandardMaterial[] = [];
  live.model.traverse((c) => {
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
    if (door) door.rotation.x = DOOR_OPEN * (method ? doorOpen(st) : 0);
    const hot = method ? burnerOn(st) : 0;
    rings.forEach((m, k) => (m.emissiveIntensity = (base[k] ?? 1) * (0.25 + 1.6 * hot)));
  };
}

export const KITS: Kit[] = [{ kind: "studio_stove", moves: COOK_MOVES, fx: cookFx, build: (p) => cookBuild(p) }];
