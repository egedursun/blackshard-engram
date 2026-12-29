import { house, type HouseItem } from "../house";
import { itemPlacements } from "../items/catalog";
import { toWorld } from "../items/place";
import type { Placement } from "../items/spec";
import { forwardOf, headingOf, rightOf, type Point } from "../layout";
import { route } from "../nav";
import { stationFloorAt, stationItems, stationPlacements } from "../station/registry";
import type { Spot } from "./kits/types";

let placements: Map<string, Placement> | null = null;

function placementOf(id: string): Placement {
  if (!placements?.has(id)) placements = new Map([...itemPlacements(), ...stationPlacements()].map((p) => [p.id, p]));
  const p = placements.get(id);
  if (!p) throw new Error(`unknown item copy: ${id}`);
  return p;
}

const pt = (q: [number, number]): Point => ({ x: q[0], y: q[1] });

const cache = new Map<string, Spot>();

export function spot(id: string): Spot {
  const hit = cache.get(id);
  if (hit) return hit;
  const h = house.items.find((i) => i.id === id) ?? stationItems().find((i) => i.id === id);
  if (!h) throw new Error(`unknown item copy: ${id}`);
  const s = makeSpot(h, placementOf(id));
  cache.set(id, s);
  return s;
}

function makeSpot(h: HouseItem, place: Placement): Spot {
  const stand = pt(h.stand);
  const pose = pt(h.pose);
  const lookAt = pt(h.look);
  const poseLookAt = pt(h.pose_look);
  const poseLook = headingOf(poseLookAt.x - pose.x, poseLookAt.y - pose.y);
  const alt = h.alt
    ? {
        stand: pt(h.alt.stand),
        pose: pt(h.alt.pose),
        lookAt: pt(h.alt.look),
        look: headingOf(h.alt.look[0] - h.alt.pose[0], h.alt.look[1] - h.alt.pose[1]),
      }
    : null;
  return {
    id: h.id,
    kind: h.item,
    house: h,
    place,
    box: h.box,
    stand,
    pose,
    lookAt,
    poseLookAt,
    look: headingOf(lookAt.x - stand.x, lookAt.y - stand.y),
    poseLook,
    alt,
    model(x, y, z) {
      const [wx, wz] = toWorld(place, x, z);
      return [wx, y, wz];
    },
    front(right, up, forward, from = pose, heading = poseLook) {
      const r = rightOf(heading);
      const f = forwardOf(heading);
      return [from.x + r.x * right + f.x * forward, up, from.y + r.y * right + f.y * forward];
    },
  };
}

// Every copy of a kind: the house's first, then the station venues' once the station has loaded.
function copies(kind: string): HouseItem[] {
  return [...house.items, ...stationItems()].filter((i) => i.item === kind);
}

export function copiesOf(kind: string): Spot[] {
  return copies(kind).map((i) => spot(i.id));
}

export function copyId(kind: string, copy: number): string {
  const list = copies(kind);
  const h = list[Math.min(Math.max(copy, 0), list.length - 1)];
  if (!h) throw new Error(`no copy of ${kind}`);
  return h.id;
}

export function nearestOf(kind: string, from: Point): Spot {
  const list = copiesOf(kind);
  if (!list.length) throw new Error(`no item of kind ${kind}`);
  return list.reduce((a, b) => (Math.hypot(b.stand.x - from.x, b.stand.y - from.y) < Math.hypot(a.stand.x - from.x, a.stand.y - from.y) ? b : a));
}

const routes = new Map<string, Point[]>();

export function walkRoute(a: Point, b: Point): Point[] {
  const key = `${a.x.toFixed(3)},${a.y.toFixed(3)}>${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  let r = routes.get(key);
  if (!r) {
    const found = route([a.x, a.y], [b.x, b.y]);
    r = found ? [a, ...found.slice(1, -1), b] : [a, b];
    routes.set(key, r);
  }
  return r;
}

export const PLATE_TOP = 0.031;
const raised = house.items.filter((i) => i.item === "robot_bay").map((i) => i.box);

// The floor under a point: a robot bay's plate, or a raised station floor (the park's lanes, paths and turf).
export function floorAt(x: number, y: number): number {
  return Math.max(raised.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) ? PLATE_TOP : 0, stationFloorAt(x, y));
}
