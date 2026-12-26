import * as THREE from "three";
import { house } from "../house";
import type { Piece } from "../scene/instancer";
import * as bar from "./bar";
import * as command from "./command";
import * as corridor from "./corridor";
import * as court from "./court";
import * as corridorDecor from "./corridor-decor";
import * as gameroom from "./gameroom";
import * as gameroomGear from "./gameroom-gear";
import * as library from "./library";
import * as muster from "./muster";
import { placeItem, placeObstacle } from "./place";
import * as priv from "./private";
import * as robots from "./robots";
import * as salon from "./salon";
import type { Extra, ModelSpec, Placement } from "./spec";
import type { HouseObstacle } from "../house";
import * as terrace from "./terrace";
import * as tv from "./tv";
import * as workshop from "./workshop";
import * as stationItems from "../station/items";
import * as stationKafe from "../station/kafe";
import * as stationPark from "../station/park";
import * as stationPlaj from "../station/plaj";
import * as stationKamp from "../station/kamp";
import * as stationGaleri from "../station/galeri";
import { station, venueWalls } from "../station/layout";

const groups = [workshop, library, command, salon, priv, robots, muster, corridor, tv, terrace, bar, court, gameroom, gameroomGear, corridorDecor, stationItems, stationKafe, stationPark, stationPlaj, stationKamp, stationGaleri];

export const ITEM_MODELS: Record<string, ModelSpec> = Object.assign({}, ...groups.map((g) => g.ITEMS));
export const DECOR_MODELS: Record<string, ModelSpec> = Object.assign({}, ...groups.map((g) => g.DECOR));

export const PARTITIONS: Record<string, "wall" | "glass"> = {
  "ses odasi duvari": "wall",
  "kurgu duvari": "wall",
  "cam bolme": "glass",
};

export const WALK_IN = new Set(["robot_bay", "jump_rope"]);

export function itemSpec(kind: string): ModelSpec {
  const s = ITEM_MODELS[kind];
  if (!s) throw new Error(`no model for item ${kind}`);
  return s;
}

export function decorSpec(name: string): ModelSpec {
  const s = DECOR_MODELS[name];
  if (!s) throw new Error(`no model for decor ${name}`);
  return s;
}

export function itemPlacements(): Placement[] {
  const seen = new Map<string, number>();
  return house.items.map((h) => {
    const n = seen.get(h.item) ?? 0;
    seen.set(h.item, n + 1);
    return placeItem(h, itemSpec(h.item), n);
  });
}

export function decorPlacements(): Placement[] {
  const seen = new Map<string, number>();
  const out: Placement[] = [];
  house.obstacles.forEach((o, k) => {
    if (PARTITIONS[o.name]) return;
    const n = seen.get(o.name) ?? 0;
    seen.set(o.name, n + 1);
    out.push(placeObstacle(o, decorSpec(o.name), k, n));
  });
  return out;
}

export const STATION_HEDGE = "istasyon citi";

export function stationObstacles(): HouseObstacle[] {
  const hedges = venueWalls().map((w): HouseObstacle => ({ name: STATION_HEDGE, box: w.box, face: w.box[2] - w.box[0] >= w.box[3] - w.box[1] ? "south" : "east" }));
  return [...station.obstacles, ...hedges];
}

export function stationPlacements(): Placement[] {
  const seen = new Map<string, number>();
  const base = house.obstacles.length;
  return stationObstacles().map((o, k) => {
    const n = seen.get(o.name) ?? 0;
    seen.set(o.name, n + 1);
    return placeObstacle(o, decorSpec(o.name), base + k, n);
  });
}

export function stationItemPlacements(): Placement[] {
  const seen = new Map<string, number>();
  return station.items.map((h) => {
    const n = seen.get(h.item) ?? 0;
    seen.set(h.item, n + 1);
    return placeItem(h, itemSpec(h.item), n);
  });
}

export function placements(): Placement[] {
  return [...itemPlacements(), ...decorPlacements(), ...stationPlacements(), ...stationItemPlacements()];
}

export function specOf(p: Placement): ModelSpec {
  return p.source === "item" ? itemSpec(p.kind) : decorSpec(p.kind);
}

export function matrixOf(x: number, z: number, yaw: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
}

export function extrasOf(p: Placement): Extra[] {
  return specOf(p).extras?.(p) ?? [];
}

export function buildModel(p: Placement): THREE.Group {
  const g = specOf(p).build({ w: p.w, d: p.d, glass: p.glass, variant: p.variant });
  g.name = g.name || p.kind;
  return g;
}

export function placed(p: Placement): THREE.Group {
  const holder = new THREE.Group();
  holder.name = p.id;
  holder.position.set(p.x, 0, p.z);
  holder.rotation.y = p.yaw;
  holder.add(buildModel(p));
  return holder;
}

export function placedExtra(e: Extra, name: string): THREE.Group {
  const holder = new THREE.Group();
  holder.name = name;
  holder.position.set(e.x, 0, e.z);
  holder.rotation.y = e.yaw;
  holder.add(e.build());
  return holder;
}

export function pieces(list: Placement[] = placements(), skip: Set<string> = new Set()): Piece[] {
  const out: Piece[] = [];
  for (const p of list) {
    if (skip.has(p.id)) continue;
    out.push({ id: p.id, owner: p.id, key: p.key, index: p.index, matrix: matrixOf(p.x, p.z, p.yaw), build: () => buildModel(p) });
    extrasOf(p).forEach((e, k) => out.push({ id: `${p.id}.extra${k}`, owner: p.id, key: `extra:${e.key}`, index: p.index, matrix: matrixOf(e.x, e.z, e.yaw), build: e.build }));
  }
  return out;
}
