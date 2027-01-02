import * as THREE from "three";
import { house } from "../house";
import type { Piece } from "../scene/instancer";
import * as bar from "./bar";
import * as barroom from "./barroom";
import * as chores from "./chores";
import * as command from "./command";
import * as corridor from "./corridor";
import * as court from "./court";
import * as corridorDecor from "./corridor-decor";
import * as gameroom from "./gameroom";
import * as gameroomGear from "./gameroom-gear";
import * as go from "./go";
import * as library from "./library";
import * as mopDock from "./mop-dock";
import * as muster from "./muster";
import * as pantry from "./pantry";
import { LATE_DECOR, LATE_ITEMS, LATE_ROOMS, isLateItem, isLateRoom } from "./late";
import { placeItem, placeObstacle } from "./place";
import * as priv from "./private";
import * as robots from "./robots";
import * as salon from "./salon";
import type { Extra, ModelSpec, Placement } from "./spec";
import * as terrace from "./terrace";
import * as tv from "./tv";
import * as workshop from "./workshop";

const groups = [workshop, library, command, salon, priv, robots, muster, corridor, tv, terrace, bar, barroom, court, gameroom, gameroomGear, go, corridorDecor, pantry, chores, mopDock];

export const ITEM_MODELS: Record<string, ModelSpec> = Object.assign({}, ...groups.map((g) => g.ITEMS));
export const DECOR_MODELS: Record<string, ModelSpec> = Object.assign({}, ...groups.map((g) => g.DECOR));

export const PARTITIONS: Record<string, "wall" | "glass"> = {
  "ses odasi duvari": "wall",
  "kurgu duvari": "wall",
  "cam bolme": "glass",
};

export const WALK_IN = new Set(["robot_bay", "jump_rope", "dance_mark"]);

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

function lateRoomAt(box: readonly number[]): string | null {
  for (const [id, r] of Object.entries(house.rooms)) if (isLateRoom(id) && box[0] >= r.x - 1e-6 && box[2] <= r.x + r.w + 1e-6 && box[1] >= r.y - 1e-6 && box[3] <= r.y + r.h + 1e-6) return id;
  return null;
}

let version = 0;

export function placementsVersion(): number {
  return version;
}

export function itemPlacements(): Placement[] {
  const seen = new Map<string, number>();
  const out: Placement[] = [];
  for (const h of house.items) {
    if (!ITEM_MODELS[h.item] && (isLateRoom(h.room) || isLateItem(h.item))) continue;
    const n = seen.get(h.item) ?? 0;
    seen.set(h.item, n + 1);
    out.push(placeItem(h, itemSpec(h.item), n));
  }
  return out;
}

export function decorPlacements(): Placement[] {
  const seen = new Map<string, number>();
  const out: Placement[] = [];
  house.obstacles.forEach((o, k) => {
    if (PARTITIONS[o.name]) return;
    if (!DECOR_MODELS[o.name] && (lateRoomAt(o.box) || LATE_DECOR[o.name])) return;
    const n = seen.get(o.name) ?? 0;
    seen.set(o.name, n + 1);
    out.push(placeObstacle(o, decorSpec(o.name), k, n));
  });
  return out;
}

export function placements(): Placement[] {
  return [...itemPlacements(), ...decorPlacements()];
}

let late: Promise<Placement[]> | null = null;

export function lateRooms(): string[] {
  return Object.keys(LATE_ROOMS).filter((room) => house.rooms[room] && (house.items.some((i) => i.room === room) || house.obstacles.some((o) => lateRoomAt(o.box) === room)));
}

export function loadLateItems(): Promise<Placement[]> {
  late ??= (async () => {
    const before = new Set(placements().map((p) => p.id));
    const loads = [...lateRooms().map((room) => LATE_ROOMS[room]), ...Object.keys(LATE_ITEMS).filter((k) => house.items.some((i) => i.item === k)).map((k) => LATE_ITEMS[k]), ...Object.keys(LATE_DECOR).filter((k) => house.obstacles.some((o) => o.name === k)).map((k) => LATE_DECOR[k])];
    for (const load of loads) {
      const g = await load();
      Object.assign(ITEM_MODELS, g.ITEMS);
      Object.assign(DECOR_MODELS, g.DECOR);
    }
    version++;
    return placements().filter((p) => !before.has(p.id));
  })();
  return late;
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
