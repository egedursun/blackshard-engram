import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Box } from "../src/house";
import { FOLLOW_HEIGHT, FOLLOW_WIDTH, FREE_EASE_FROM, MIN_WIDTH, blendToZone, clampTarget, fitBox, framedTarget, groundTarget, project, screenToGround, type View } from "../src/scene/camera";
import { SITE_FLOOR, siteBox } from "../src/scene/exterior";
import { station } from "../src/station/layout";
import { STATION_VIEW_TOP } from "../src/station/registry";

const ASPECT = 16 / 10;
const hull: Box = station.hull;
const house = fitBox(siteBox(), ASPECT, undefined, undefined, SITE_FLOOR);
const map = fitBox(hull, ASPECT, STATION_VIEW_TOP, undefined, SITE_FLOOR);
const WIDTHS = [MIN_WIDTH, FOLLOW_WIDTH, 30, 60, map.width * 0.8, map.width];
const centre = (b: Box) => new THREE.Vector3((b[0] + b[2]) / 2, 0, (b[1] + b[3]) / 2);

const GOALS: { name: string; at: THREE.Vector3 }[] = [
  ...station.venues.flatMap((v) => v.gates.map((g) => ({ name: `${v.id} gate`, at: centre(g.box) }))),
  ...station.obstacles.filter((o) => o.name === "istasyon seyir banki").map((o, k) => ({ name: `road end ${k + 1}`, at: centre(o.box) })),
];

// Drags the camera the way attachControls does: screen-space steps turned into floor moves, clamped after every step.
function dragTo(view: View, goal: THREE.Vector3): void {
  for (let step = 0; step < 400; step++) {
    const [gx, gy] = project(goal);
    const [vx, vy] = project(framedTarget(view, false, house, map));
    const dx = gx - vx;
    const dy = gy - vy;
    if (Math.hypot(dx, dy) < 1e-4) return;
    const k = Math.min(1, (view.width * 0.25) / Math.hypot(dx, dy));
    view.target.add(screenToGround(dx * k, dy * k));
    clampTarget(view.target, hull);
  }
}

function onScreen(view: View, p: THREE.Vector3): boolean {
  const [px, py] = project(p);
  const [cx, cy] = project(framedTarget(view, false, house, map));
  return Math.abs(px - cx) <= view.width / 2 && Math.abs(py - cy) <= view.width / ASPECT / 2;
}

describe("the camera reaches the whole station", () => {
  it("has a gate for every venue and six road-end viewpoints to reach", () => {
    expect(GOALS.filter((g) => g.name.endsWith("gate"))).toHaveLength(station.venues.length);
    expect(GOALS.filter((g) => g.name.startsWith("road end"))).toHaveLength(6);
  });

  for (const width of WIDTHS)
    it(`drags from the house to centre every venue gate and road end at a ${width.toFixed(1)} m wide view`, () => {
      for (const g of GOALS) {
        const view: View = { target: house.target.clone(), width };
        dragTo(view, g.at);
        if (width < map.width * FREE_EASE_FROM) {
          const [gx, gy] = project(g.at);
          const [vx, vy] = project(framedTarget(view, false, house, map));
          expect(Math.hypot(gx - vx, gy - vy), g.name).toBeLessThan(1e-3);
        }
        expect(onScreen(view, g.at), `${g.name} is on screen`).toBe(true);
      }
    });

  it("never lets a dragged view drift off the station into empty space", () => {
    for (const width of WIDTHS)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, -1],
      ]) {
        const view: View = { target: house.target.clone(), width };
        for (let k = 0; k < 200; k++) {
          view.target.add(screenToGround(dx * width, dy * width));
          clampTarget(view.target, hull);
        }
        const floor = groundTarget(framedTarget(view, false, house, map), 0);
        expect(floor.x).toBeGreaterThanOrEqual(hull[0] - 1e-6);
        expect(floor.x).toBeLessThanOrEqual(hull[2] + 1e-6);
        expect(floor.z).toBeGreaterThanOrEqual(hull[1] - 1e-6);
        expect(floor.z).toBeLessThanOrEqual(hull[3] + 1e-6);
      }
  });

  it("keeps the clamp at the target's own height", () => {
    const t = groundTarget(new THREE.Vector3(500, 0, -500), FOLLOW_HEIGHT);
    clampTarget(t, hull);
    expect(t.y).toBeCloseTo(FOLLOW_HEIGHT, 9);
    const floor = groundTarget(t, 0);
    expect(floor.x).toBeCloseTo(hull[2], 9);
    expect(floor.z).toBeCloseTo(hull[1], 9);
  });

  it("follows the engram exactly as before, and frames the whole map when zoomed all the way out", () => {
    for (const width of WIDTHS) {
      const view: View = { target: groundTarget(new THREE.Vector3(-20, 0, 40), FOLLOW_HEIGHT), width };
      expect(framedTarget(view, true, house, map).distanceTo(blendToZone(view, house, map))).toBeLessThan(1e-9);
    }
    const panned: View = { target: groundTarget(new THREE.Vector3(-30, 0, -40), FOLLOW_HEIGHT), width: map.width };
    expect(framedTarget(panned, false, house, map).distanceTo(map.target)).toBeLessThan(1e-9);
  });
});
