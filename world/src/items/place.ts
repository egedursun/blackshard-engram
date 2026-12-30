import { distanceToBox, house, inside, type Box, type HouseItem, type HouseObstacle, type Pair } from "../house";
import { fitRotated } from "./kit";
import type { Front, ModelSpec, Placement } from "./spec";

export const CAMERA_PLAN: Pair = [Math.SQRT1_2, Math.SQRT1_2];
export const GLASS_BACK_LIMIT = -0.1;
export const CARDINAL_SNAP = (2 * Math.PI) / 180;

export function wrap(a: number): number {
  let x = a % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  if (x <= -Math.PI) x += Math.PI * 2;
  return x;
}

export function angleGap(a: number, b: number): number {
  return Math.abs(wrap(a - b));
}

export function yawOf(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

export function cardinal(yaw: number): number {
  return wrap(Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2));
}

export function seated(item: HouseItem): boolean {
  return inside(item.pose[0], item.pose[1], item.box);
}

export function entryNormal(box: Box, from: Pair, to: Pair): Pair {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  let best = -Infinity;
  let n: Pair = [0, 1];
  const faces: [number, Pair, number, number][] = [
    [box[0], [-1, 0], from[0], dx],
    [box[2], [1, 0], from[0], dx],
    [box[1], [0, -1], from[1], dz],
    [box[3], [0, 1], from[1], dz],
  ];
  for (const [plane, normal, p, v] of faces) {
    if (Math.abs(v) < 1e-9) continue;
    const t = (plane - p) / v;
    const facing = normal[0] * dx + normal[1] * dz < 0;
    if (facing && t > best) {
      best = t;
      n = normal;
    }
  }
  return n;
}

export function rawFacing(item: HouseItem): number {
  if (seated(item)) return yawOf(item.pose_look[0] - item.pose[0], item.pose_look[1] - item.pose[1]);
  const n = entryNormal(item.box, item.stand, item.look);
  return yawOf(n[0], n[1]);
}

export function itemYaw(item: HouseItem, spec: Pick<ModelSpec, "facing">): number {
  const raw = rawFacing(item);
  if (spec.facing === "exact" && angleGap(raw, cardinal(raw)) > CARDINAL_SNAP) return raw;
  return cardinal(raw);
}

const SIDE_DIR: Record<"north" | "south" | "east" | "west", Pair> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

function nearestWallFront(box: Box): Pair {
  let best = Infinity;
  let dir: Pair = [0, 1];
  const cx = (box[0] + box[2]) / 2;
  const cz = (box[1] + box[3]) / 2;
  for (const w of house.walls) {
    const d = Math.max(Math.max(w.box[0] - box[2], box[0] - w.box[2], 0), Math.max(w.box[1] - box[3], box[1] - w.box[3], 0));
    const along = w.box[2] - w.box[0] >= w.box[3] - w.box[1];
    if (d < best - 1e-9) {
      best = d;
      dir = along ? [0, cz > (w.box[1] + w.box[3]) / 2 ? 1 : -1] : [cx > (w.box[0] + w.box[2]) / 2 ? 1 : -1, 0];
    }
  }
  return dir;
}

function nearestStandFront(box: Box): Pair {
  let best = Infinity;
  let at: Pair = [0, 0];
  for (const i of house.items) {
    const d = distanceToBox(i.stand[0], i.stand[1], box);
    if (d < best) {
      best = d;
      at = i.stand;
    }
  }
  const cx = (box[0] + box[2]) / 2;
  const cz = (box[1] + box[3]) / 2;
  const dx = at[0] - cx;
  const dz = at[1] - cz;
  return Math.abs(dx) / (box[2] - box[0]) > Math.abs(dz) / (box[3] - box[1]) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
}

function nearestPoseFront(box: Box): Pair {
  let best = Infinity;
  let at: Pair = [0, 0];
  for (const i of house.items) {
    const d = distanceToBox(i.pose[0], i.pose[1], box);
    if (d < best) {
      best = d;
      at = i.pose;
    }
  }
  return [at[0] - (box[0] + box[2]) / 2, at[1] - (box[1] + box[3]) / 2];
}

export function obstacleYaw(o: HouseObstacle, front: Front = "none"): number {
  if (front === "none") return 0;
  if (front === "pose") {
    const [dx, dz] = nearestPoseFront(o.box);
    return yawOf(dx, dz);
  }
  const dir = front === "wall" ? nearestWallFront(o.box) : front === "stand" ? nearestStandFront(o.box) : SIDE_DIR[front];
  return yawOf(dir[0], dir[1]);
}

export function localSize(box: Box, yaw: number, exact: boolean): { w: number; d: number } {
  const bx = box[2] - box[0];
  const bz = box[3] - box[1];
  if (exact && angleGap(yaw, cardinal(yaw)) > 1e-6) return fitRotated(bx, bz, yaw);
  const side = Math.abs(Math.sin(yaw)) > 0.5;
  return side ? { w: bz, d: bx } : { w: bx, d: bz };
}

export function backToCamera(yaw: number): boolean {
  return Math.sin(yaw) * CAMERA_PLAN[0] + Math.cos(yaw) * CAMERA_PLAN[1] < GLASS_BACK_LIMIT;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function variantKey(kind: string, w: number, d: number, glass: boolean, variant: number, yaw: number, exact: boolean): string {
  const tilt = exact ? `|${r2(wrap(yaw - cardinal(yaw)))}` : "";
  return `${kind}|${r2(w)}|${r2(d)}|${glass ? "g" : "s"}|${variant}${tilt}`;
}

export function placeItem(item: HouseItem, spec: ModelSpec, index: number): Placement {
  const yaw = itemYaw(item, spec);
  const exact = spec.facing === "exact";
  const { w, d } = localSize(item.box, yaw, exact);
  const glass = !!spec.board && backToCamera(yaw);
  // A recipe that fixes an item's design (the gallery's works and sculptures) gives it as the item's variant.
  const variant = spec.variants ? (item.variant ?? index) % spec.variants : 0;
  return {
    id: item.id,
    kind: item.item,
    source: "item",
    index,
    box: item.box,
    x: (item.box[0] + item.box[2]) / 2,
    z: (item.box[1] + item.box[3]) / 2,
    yaw,
    w,
    d,
    glass,
    variant,
    key: variantKey(item.item, w, d, glass, variant, yaw, exact),
    item,
  };
}

export function placeObstacle(o: HouseObstacle, spec: ModelSpec, index: number, ordinal: number): Placement {
  const yaw = obstacleYaw(o, spec.front);
  const { w, d } = localSize(o.box, yaw, false);
  const glass = !!spec.board && backToCamera(yaw);
  const variant = spec.variants ? ordinal % spec.variants : 0;
  return {
    id: `${o.name}#${index}`,
    kind: o.name,
    source: "obstacle",
    index,
    box: o.box,
    x: (o.box[0] + o.box[2]) / 2,
    z: (o.box[1] + o.box[3]) / 2,
    yaw,
    w,
    d,
    glass,
    variant,
    key: variantKey(`decor:${o.name}`, w, d, glass, variant, yaw, false),
    obstacle: o,
  };
}

export function toWorld(p: Pick<Placement, "x" | "z" | "yaw">, lx: number, lz: number): Pair {
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
}

export function toLocal(p: Pick<Placement, "x" | "z" | "yaw">, wx: number, wz: number): Pair {
  const dx = wx - p.x;
  const dz = wz - p.z;
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [dx * c - dz * s, dx * s + dz * c];
}
