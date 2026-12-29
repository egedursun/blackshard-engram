import { describe, expect, it } from "vitest";
import { Actor } from "../src/anim/actor";
import { floorAt } from "../src/anim/spots";
import { PARK_DIMS } from "../src/station/park/dims";
import { FLOOR_RAMP } from "../src/station/registry";
import { station } from "../src/station/layout";
import { useStation } from "./station-setup";
import { actorProblems } from "./anim/snap";
import { rule } from "./rules";
import { surfaceAt } from "../src/sfx/director";

useStation();

const park = station.venues.find((v) => v.id === "park")!;
const features = (station as unknown as { features: { kind: string; name: string; box: [number, number, number, number]; venue?: string }[] }).features.filter((f) => f.venue === "park" && f.kind === "floor");
const mid = (b: number[]) => ({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 });
const F = PARK_DIMS.floor;
// The steepest a floor's edge may rise: its highest top over the ramp, per metre.
const SLOPE = Math.max(...Object.values(F)) / FLOOR_RAMP;

describe("the park's raised floors under the actor's feet", () => {
  it("stands each floor at its top: the lanes, the paths, the fitness rubber and the turf, and nothing outside the park", () => {
    const at = (name: string) => features.filter((f) => f.name === name).map((f) => floorAt(mid(f.box).x, mid(f.box).y));
    expect(new Set(at("park yuruyus seridi"))).toEqual(new Set([F.walk]));
    expect(new Set(at("park kosu seridi"))).toEqual(new Set([F.run]));
    expect(new Set([...at("park yolu"), ...at("park meydani"), ...at("park giris yolu"), ...at("park bufe onu")])).toEqual(new Set([F.path]));
    expect(new Set(at("park spor zemini"))).toEqual(new Set([F.rubber]));
    // A lawn of the picnic garden, inside the loop and off every path.
    expect(floorAt(park.box[0] + 9.2, park.box[1] + 24)).toBe(F.turf);
    expect(floorAt(park.box[0] - 1, park.box[1] + 10)).toBe(0);
    expect(floorAt(mid(park.gates[0].box).x, park.box[3] + 1)).toBe(0);
  });

  it("is continuous everywhere: across every floor's edge the height rises over the ramp, never in a step", () => {
    let worst = 0;
    const step = 0.01;
    for (const f of [...features.map((x) => x.box), park.box]) {
      const [x0, y0, x1, y1] = f;
      for (const k of [0.1, 0.5, 0.9]) {
        const ys = y0 + (y1 - y0) * k;
        const xs = x0 + (x1 - x0) * k;
        for (const [ax, ay, bx, by] of [
          [x0 - 0.5, ys, x0 + 0.5, ys],
          [x1 - 0.5, ys, x1 + 0.5, ys],
          [xs, y0 - 0.5, xs, y0 + 0.5],
          [xs, y1 - 0.5, xs, y1 + 0.5],
        ]) {
          const n = Math.round(1 / step);
          let prev = floorAt(ax, ay);
          for (let i = 1; i <= n; i++) {
            const h = floorAt(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
            worst = Math.max(worst, Math.abs(h - prev) / step);
            prev = h;
          }
        }
      }
    }
    expect(worst).toBeLessThanOrEqual(SLOPE + 1e-9);
  });

  it("walks from the road through the gate onto the walking lane without a vertical pop, ending on the lane's top", () => {
    const gate = mid(park.gates[0].box);
    const lane = features.find((f) => f.name === "park yuruyus seridi" && f.box[3] > gate.y - 4)!;
    const from = { x: gate.x, y: park.box[3] + 1.5 };
    const to = { x: gate.x, y: mid(lane.box).y };
    const v = rule("walk_speed_mms") / 1000;
    const seconds = Math.hypot(to.x - from.x, to.y - from.y) / v + 0.6;
    const actor = new Actor({ start: { x: from.x, y: from.y, heading: Math.PI } });
    actor.push({ type: "actor_move", start: 0, duration: seconds, path: [from, to] });
    const fps = rule("FRAME_HZ");
    let worst = 0;
    let prev = actor.at(0).rootY;
    for (let i = 1; i <= Math.ceil((seconds + 0.5) * fps); i++) {
      const y = actor.at(i / fps).rootY;
      worst = Math.max(worst, Math.abs(y - prev));
      prev = y;
    }
    // A walk at the top speed rises at most the steepest ramp's slope times a frame's travel.
    expect(worst).toBeLessThanOrEqual((SLOPE * rule("ROOT_FRAME_MM")) / 1000);
    expect(worst).toBeLessThan(0.003);
    expect(actor.at(seconds + 0.5).rootY).toBeCloseTo(F.walk, 6);
    expect(actorProblems(actor, seconds + 0.5)).toEqual([]);
  });

  it("sounds footsteps soft on the rubber lanes, the fitness rubber and the turf, and hard on the stone paths", () => {
    const at = (name: string) => features.filter((f) => f.name === name).map((f) => surfaceAt(mid(f.box).x, mid(f.box).y));
    for (const name of ["park yuruyus seridi", "park kosu seridi", "park spor zemini"]) expect(new Set(at(name)), name).toEqual(new Set(["carpet"]));
    for (const name of ["park yolu", "park meydani"]) expect(new Set(at(name)), name).toEqual(new Set(["tile"]));
    expect(surfaceAt(park.box[0] + 9.2, park.box[1] + 24)).toBe("carpet");
  });
});
