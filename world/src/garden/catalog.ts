import catalog from "../protocol/greenhouse.json";
import type { GreenhouseView } from "../protocol/GreenhouseView";

export type PlantGroup = "fruit" | "leaf" | "flower" | "succulent";

export type Station = "bed" | "pot";

export type PlantInfo = { id: string; tr: string; en: string; group: PlantGroup; station: Station; item: string; default_stage: number; kinds: string[] };

export type PlantState = { id: string; stage: number; wilt: number };

export type GardenState = { plants: PlantState[]; vase: string[]; basket: string[] };

export const PLANTS = catalog.plants as PlantInfo[];

export const GARDEN_KINDS = catalog.kinds as string[];

export const STAGES = catalog.stages.length;

export const TOP = STAGES - 1;

export const WATER = catalog.water;

export const VASE_SLOTS = catalog.vase;

export const BASKET_SLOTS = catalog.basket;

export const STATION_ITEM = "plant_bed";

export function plantInfo(id: string): PlantInfo | undefined {
  return PLANTS.find((p) => p.id === id);
}

export function plantAt(itemId: string): PlantInfo | undefined {
  return PLANTS.find((p) => p.item === itemId);
}

export function waterLevel(wateredAt: number, now: number): number {
  return Math.max(0, Math.min(WATER.full, WATER.full - ((now - wateredAt) / WATER.drain_ms) * WATER.full));
}

export function wiltOf(wateredAt: number, now: number): number {
  const w = waterLevel(wateredAt, now);
  return w < WATER.wilt_below ? 2 : w < WATER.droop_below ? 1 : 0;
}

export function stageOf(n: number): number {
  return Math.max(0, Math.min(TOP, Math.round(n)));
}

export function restingGarden(): GardenState {
  return { plants: PLANTS.map((p) => ({ id: p.id, stage: p.default_stage, wilt: 0 })), vase: [], basket: [] };
}

export function gardenOf(v: GreenhouseView, now: number): GardenState {
  const known = (id: string) => !!plantInfo(id);
  return {
    plants: v.plants.filter((p) => known(p.id)).map((p) => ({ id: p.id, stage: stageOf(p.stage), wilt: wiltOf(p.watered_at, now) })),
    vase: v.vase.filter(known).slice(-VASE_SLOTS),
    basket: v.basket.filter(known).slice(-BASKET_SLOTS),
  };
}

export function gardenParam(search: string): GardenState | null {
  const q = new URLSearchParams(search);
  const raw = q.get("garden");
  const vase = q.get("vase");
  const basket = q.get("basket");
  if (raw === null && vase === null && basket === null) return null;
  const base = restingGarden();
  for (const part of (raw ?? "").split(",").filter(Boolean)) {
    const [id, stage, wilt] = part.split(":");
    for (const p of base.plants.filter((x) => id === "all" || x.id === id)) {
      if (stage !== undefined && stage !== "") p.stage = stageOf(Number(stage));
      if (wilt !== undefined && wilt !== "") p.wilt = Math.max(0, Math.min(2, Math.round(Number(wilt))));
    }
  }
  const ids = (s: string | null) => (s ?? "").split(",").filter((x) => !!plantInfo(x));
  base.vase = ids(vase).slice(-VASE_SLOTS);
  base.basket = ids(basket).slice(-BASKET_SLOTS);
  return base;
}
