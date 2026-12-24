import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { findPath, makeGrid, pathLength, type Grid } from "../src/anim/planner";
import { GENERAL } from "../src/anim/kits/general";
import { SCENE } from "../src/anim/scenes";
import { IN_PLACE_SPOT } from "../src/anim/scripts";
import { DOOR_SIDE, distanceToBox, house, houseBounds, inside, roomBox, type Box } from "../src/house";
import { buildModel, decorPlacements, extrasOf } from "../src/items/catalog";
import { RING, RING_NAME, RING_QUADRANTS, ringBox, ringCenter } from "../src/items/muster";
import { ACTOR_RADIUS, type Point } from "../src/layout";
import { houseBlockers, houseGrid, snapToFree } from "../src/nav";
import { nonSolid } from "../src/scene/occlusion";

const robot = roomBox("robot");
const rings = house.obstacles.filter((o) => o.name === RING_NAME);
const bays = house.items.filter((i) => i.item === "robot_bay");
const middle = house.items.find((i) => i.id === "robot_bay_3")!;
const station = house.items.find((i) => i.item === "robot_station")!;
const pt = (p: [number, number]): Point => ({ x: p[0], y: p[1] });

function gap(p: Point): number {
  return Math.min(...rings.map((o) => distanceToBox(p.x, p.y, o.box)));
}

function segmentGap(a: Point, b: Point): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02));
  let d = Infinity;
  for (let k = 0; k <= n; k++) d = Math.min(d, gap({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
  return d;
}

function doorCenters(): Point[] {
  return house.doors
    .filter((d) => d.room === "robot")
    .map((d) => {
      const side = DOOR_SIDE[d.side];
      const mid = (d.a + d.b) / 2;
      if (side === "top") return { x: mid, y: robot[1] };
      if (side === "bottom") return { x: mid, y: robot[3] };
      if (side === "left") return { x: robot[0], y: mid };
      return { x: robot[2], y: mid };
    });
}

function walk(g: Grid, a: Point, b: Point): Point[] {
  const p = findPath(g, snapToFree(g, a)!, snapToFree(g, b)!);
  if (!p) throw new Error(`no path ${a.x},${a.y} -> ${b.x},${b.y}`);
  return p;
}

describe("robot bay status ring", () => {
  it("centres the ring on the way out nearest the middle of the open floor, with its arcs south of the middle path", () => {
    const wings = house.obstacles.filter((o) => o.name === "istasyon").map((o) => o.box[2]);
    const open = (Math.max(station.box[2], ...wings) + robot[2]) / 2;
    const nearest = [...bays].sort((a, b) => Math.abs(a.look[0] - open) - Math.abs(b.look[0] - open))[0];
    expect(nearest.look).toEqual(middle.look);
    expect(rings).toHaveLength(RING_QUADRANTS.length);
    for (const o of rings) expect(o.box[1]).toBeGreaterThan(middle.look[1]);
    const center: [number, number] = [middle.look[0], middle.look[1]];
    rings.forEach((o, k) => {
      const want = ringBox(center, RING_QUADRANTS[k]);
      o.box.forEach((v, i) => expect(v, `${RING_NAME}#${k}`).toBeCloseTo(want[i], 6));
      expect(inside((o.box[0] + o.box[2]) / 2, (o.box[1] + o.box[3]) / 2, robot)).toBe(true);
    });
  });

  it("keeps every dock's straight way out, the middle path and the in-place spots clear by more than an actor radius", () => {
    const need = ACTOR_RADIUS + RING.clear - 1e-9;
    for (const b of bays) expect(segmentGap(pt(b.stand), pt(b.look)), b.id).toBeGreaterThanOrEqual(need);
    const outs = bays.map((b) => pt(b.look)).sort((a, b) => a.x - b.x);
    const east = doorCenters().find((d) => d.x === robot[2])!;
    expect(segmentGap(outs[0], { x: east.x, y: outs[0].y }), "middle path").toBeGreaterThanOrEqual(need);
    expect(gap(IN_PLACE_SPOT), "in-place spot").toBeGreaterThanOrEqual(need);
    const h = IN_PLACE_SPOT.heading;
    const loop = { x: IN_PLACE_SPOT.x - Math.cos(h) * GENERAL.walkRadius, y: IN_PLACE_SPOT.y + Math.sin(h) * GENERAL.walkRadius };
    for (let k = 0; k < 72; k++) {
      const a = (k * Math.PI) / 36;
      expect(gap({ x: loop.x + Math.cos(a) * GENERAL.walkRadius, y: loop.y + Math.sin(a) * GENERAL.walkRadius }), "in-place walking loop").toBeGreaterThanOrEqual(need);
    }
    for (const p of [SCENE.capsuleAgent, SCENE.capsuleRobot, SCENE.door]) expect(gap(p), `${p.x},${p.y}`).toBeGreaterThanOrEqual(ACTOR_RADIUS);
  });

  it("is a blocker for the walking grid and every walk past it keeps the radius", () => {
    const g = houseGrid();
    for (const o of rings) expect(houseBlockers()).toContainEqual(o.box);
    for (const o of rings) expect(g.boxes).toContainEqual(o.box);
    const ends = [...bays.map((b) => pt(b.look)), pt(station.stand), ...doorCenters()];
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) {
        const p = walk(g, ends[i], ends[j]);
        for (let k = 1; k < p.length; k++) expect(segmentGap(p[k - 1], p[k])).toBeGreaterThanOrEqual(ACTOR_RADIUS - 1e-9);
      }
  });

  it("never lengthens a walk to the robot station and adds at most a short step round for the docks' ways out", () => {
    const ringBoxes = new Set(rings.map((o) => o.box));
    const without = makeGrid(houseBounds(), houseBlockers().filter((b: Box) => !ringBoxes.has(b)), house.actor_radius, house.grid);
    const g = houseGrid();
    const hub = pt(station.stand);
    const ends = [...bays.map((b) => pt(b.look)), hub, ...doorCenters()];
    const longer: string[] = [];
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) {
        const after = pathLength(walk(g, ends[i], ends[j]));
        const before = pathLength(walk(without, ends[i], ends[j]));
        const allowed = ends[i] === hub || ends[j] === hub ? 0.05 : RING.detour;
        if (after > before + allowed) longer.push(`${ends[i].x},${ends[i].y} -> ${ends[j].x},${ends[j].y}: ${before.toFixed(2)} -> ${after.toFixed(2)}`);
      }
    expect(longer).toEqual([]);
  });

  it("builds the arcs from two shared shapes around the middle dock's way out", () => {
    const placed = decorPlacements().filter((p) => p.kind === RING_NAME);
    expect(new Set(placed.map((p) => p.key)).size).toBe(2);
    for (const p of placed) {
      const c = ringCenter(p);
      expect(c[0], p.id).toBeCloseTo(middle.look[0], 6);
      expect(c[1], p.id).toBeCloseTo(middle.look[1], 6);
    }
    const floor = placed.flatMap((p) => extrasOf(p));
    expect(floor).toHaveLength(1);
    const solid: string[] = [];
    floor[0].build().traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !nonSolid(o.name)) solid.push(o.name);
    });
    expect(solid, "the floor ring and the flush displays on the docks' side are walk-over floor").toEqual([]);
  });

  it("stays low so the docks behind it stay in view", () => {
    for (const p of decorPlacements().filter((q) => q.kind === RING_NAME)) expect(new THREE.Box3().setFromObject(buildModel(p)).max.y).toBeLessThanOrEqual(RING.height + 1e-6);
  });
});
