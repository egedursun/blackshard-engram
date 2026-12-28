import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { RESTING, calendarIn, calendarParam, stationIn } from "../src/live/calendar";
import type { CalendarView, ServerEnvelope } from "../src/protocol";
import { Daylight, inputOf, lightOf, seen, type LightState, type SkyInput } from "../src/scene/daylight";
import { materialClass, setGlow } from "../src/scene/instancer";
import { buildPools, lampSpots } from "../src/scene/pools";
import { applyLight } from "../src/scene/stage";
import { DAY_LIGHT, LIGHTS, NIGHT_LIGHT, POOLS } from "../src/scene/theme";

const at = (daylight: number, dusk: number, hour: number, mix: Partial<SkyInput["mix"]> = { summer: 1 }): SkyInput => ({
  mix: { winter: 0, spring: 0, summer: 0, autumn: 0, ...mix },
  daylight,
  dusk,
  turn: 2 * Math.PI * (hour / 24 - 0.5),
});

const NIGHT_FLOOR = 0.25;
const NOON = at(1, 0, 12);
const GOLDEN = at(0.55, 0.95, 19.4);
const NIGHT = at(0, 0, 23.5);

const numbers = (l: LightState) => [l.hemi, l.keyIntensity, l.fillIntensity, l.rimIntensity, l.environment, l.exposure, l.glow, l.pools, l.wallFill, l.keyTurn, l.keyLow];
const colors = (l: LightState) => [l.hemiSky, l.hemiGround, l.key, l.fill, l.rim].flatMap((c) => [c.r, c.g, c.b]);
const gap = (a: LightState, b: LightState) => Math.max(...numbers(a).map((v, i) => Math.abs(v - numbers(b)[i])), ...colors(a).map((v, i) => Math.abs(v - colors(b)[i])));
const hsl = (c: THREE.Color) => c.getHSL({ h: 0, s: 0, l: 0 });

describe("the light follows the server's calendar", () => {
  it("takes the calendar from a snapshot or a calendar event and a dev view from the address", () => {
    const env = (event: Record<string, unknown>) => ({ seq: 1, server_time: 0, event }) as unknown as ServerEnvelope;
    expect(calendarIn(env({ type: "snapshot", calendar: RESTING }))).toEqual(RESTING);
    expect(calendarIn(env({ type: "calendar", ...RESTING }))).toEqual(RESTING);
    expect(calendarIn(env({ type: "needs", open: true, at: 0, needs: [] }))).toBeNull();
    expect(calendarParam(`?calendar=${encodeURIComponent(JSON.stringify(RESTING))}`)).toEqual(RESTING);
    expect(calendarParam("?calendar=%7B%22mix%22%3A1%7D")).toBeNull();
    expect(calendarParam("?calendar=nope")).toBeNull();
  });

  it("takes the station readings from a station event as well as from a calendar or a snapshot, and leaves the rest of the calendar to the calendar", () => {
    const env = (event: Record<string, unknown>) => ({ seq: 1, server_time: 0, event }) as unknown as ServerEnvelope;
    const restored = { ...RESTING.station, oxygen: 96, oxygen_normal: 96 };
    expect(stationIn(env({ type: "station", ...restored }))).toEqual(restored);
    expect(stationIn(env({ type: "calendar", ...RESTING }))).toEqual(RESTING.station);
    expect(stationIn(env({ type: "snapshot", calendar: RESTING }))).toEqual(RESTING.station);
    expect(stationIn(env({ type: "needs", open: true, at: 0, needs: [] }))).toBeNull();
    expect(calendarIn(env({ type: "station", ...restored }))).toBeNull();
  });

  it("keeps the noon light of a summer day as it was, only toned by the season", () => {
    const l = lightOf(inputOf(RESTING));
    expect(l.hemi).toBeCloseTo(LIGHTS.hemi, 9);
    expect(l.fillIntensity).toBeCloseTo(LIGHTS.fillIntensity, 9);
    expect(l.rimIntensity).toBeCloseTo(LIGHTS.rimIntensity, 9);
    expect(l.environment).toBeCloseTo(LIGHTS.environment, 9);
    expect([l.exposure, l.glow, l.pools, l.wallFill, l.keyTurn, l.keyLow]).toEqual([1, 1, 0, 1, 0, 1]);
    expect(l.fill.getHexString()).toBe(new THREE.Color(LIGHTS.fill).getHexString());
  });

  it("makes the evening golden with a warm low key and the night cool blue with lamps and glows up, never too dark to see", () => {
    const day = lightOf(NOON);
    const eve = lightOf(GOLDEN);
    const night = lightOf(NIGHT);
    expect(hsl(eve.key).h).toBeLessThan(0.1);
    expect(eve.key.r).toBeGreaterThan(eve.key.b * 1.6);
    expect(eve.keyIntensity).toBeGreaterThan(day.keyIntensity * 0.9);
    expect(eve.keyLow).toBeLessThan(0.75);
    expect(hsl(eve.hemiSky).h).toBeGreaterThan(0.04);
    expect(hsl(eve.hemiSky).h).toBeLessThan(0.12);
    expect(night.hemiSky.b).toBeGreaterThan(night.hemiSky.r * 1.5);
    expect(night.key.b).toBeGreaterThan(night.key.r);
    expect(night.glow).toBeGreaterThan(day.glow * 1.5);
    expect(night.pools).toBe(NIGHT_LIGHT.pools);
    expect(night.wallFill).toBeLessThan(day.wallFill);
    expect(seen(night)).toBeLessThan(seen(day) * 0.8);
    expect(seen(night)).toBeGreaterThan(seen(day) * NIGHT_FLOOR);
    for (const season of ["winter", "spring", "summer", "autumn"] as const) expect(seen(lightOf(at(0, 0, 3, { [season]: 1 })))).toBeGreaterThan(seen(day) * NIGHT_FLOOR);
  });

  it("changes by a small step for a small step of its inputs, so a minute never jumps", () => {
    let worst = 0;
    for (let i = 0; i < 2000; i++) {
      const r = (k: number) => Math.abs(Math.sin(i * 12.9898 + k * 78.233)) % 1;
      const w = [r(1), r(2), r(3), r(4)];
      const sum = w.reduce((a, b) => a + b, 0);
      const a: SkyInput = { mix: { winter: w[0] / sum, spring: w[1] / sum, summer: w[2] / sum, autumn: w[3] / sum }, daylight: r(5), dusk: r(6), turn: r(7) * 2 * Math.PI };
      const d = 1e-3;
      const b: SkyInput = { mix: { ...a.mix }, daylight: Math.min(1, a.daylight + d), dusk: Math.min(1, a.dusk + d), turn: a.turn + d };
      worst = Math.max(worst, gap(lightOf(a), lightOf(b)) / d);
    }
    expect(worst).toBeLessThan(12);
    expect(gap(lightOf(at(0, 0, 23.999)), lightOf(at(0, 0, 0.001)))).toBeLessThan(1e-3);
  });

  it("eases each new calendar in over a few seconds without a jump, the short way round midnight", () => {
    const view = (over: Partial<CalendarView>): CalendarView => ({ ...RESTING, ...over });
    const d = new Daylight(view({ daylight: 1, dusk: 0, day_fraction: 0.5 }));
    expect(d.step(1 / 60)).toBe(true);
    d.set(view({ daylight: 0, dusk: 0, day_fraction: 0.99, mix: { winter: 1, spring: 0, summer: 0, autumn: 0 } }));
    let last = lightOf(d.input);
    let worst = 0;
    for (let f = 0; f < 600; f++) {
      d.step(1 / 60);
      const now = lightOf(d.input);
      worst = Math.max(worst, gap(now, last));
      last = now;
    }
    expect(worst).toBeLessThan(0.15);
    expect(d.input.daylight).toBeLessThan(1e-3);
    d.set(view({ daylight: 0, dusk: 0, day_fraction: 0.01, mix: { winter: 1, spring: 0, summer: 0, autumn: 0 } }));
    const before = d.input.turn;
    d.step(1 / 60);
    expect(Math.abs(Math.atan2(Math.sin(d.input.turn - before), Math.cos(d.input.turn - before)))).toBeLessThan(0.01);
    for (let f = 0; f < 1200 && d.busy; f++) d.step(1 / 60);
    expect(d.busy).toBe(false);
    expect(d.step(1 / 60)).toBe(false);
    const snap = new Daylight(RESTING);
    snap.set(view({ daylight: 0 }), true);
    expect(snap.input.daylight).toBe(0);
  });

  it("only moves light values and uniforms: no light, program define or material version changes over a day and a year", () => {
    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight();
    const key = new THREE.DirectionalLight();
    const fill = new THREE.DirectionalLight();
    const rim = new THREE.DirectionalLight();
    scene.add(hemi, key, fill, rim);
    const renderer = { toneMappingExposure: 1 };
    const glow = materialClass(new THREE.MeshStandardMaterial({ color: "#22d3ee", emissive: "#22d3ee", emissiveIntensity: 1.5, roughness: 0.4 }))!;
    const wall = materialClass(new THREE.MeshStandardMaterial({ color: "#f3f5f8", emissive: "#f3f5f8", emissiveIntensity: 0.5, roughness: 0.82 }))!;
    const pools = buildPools([{ x: 1, z: 2, r: 1 }]);
    scene.add(pools.mesh);
    const versions = () => [glow.version, wall.version, pools.material.version, ...[hemi, key, fill, rim].map((l) => l.castShadow)];
    const lights = () => scene.children.filter((o) => (o as THREE.Light).isLight).length;
    const before = { v: versions(), lights: lights(), defines: JSON.stringify([glow.defines, pools.material.defines]) };
    const where = { key: new THREE.Vector3(), fill: new THREE.Vector3(), rim: new THREE.Vector3() };
    const exposures = new Set<number>();
    for (let day = 0; day < 365; day += 7)
      for (let minute = 0; minute < 1440; minute += 30) {
        const season = Math.floor(day / 92) % 4;
        const mix = { winter: 0, spring: 0, summer: 0, autumn: 0, [["winter", "spring", "summer", "autumn"][season]]: 1 };
        const l = lightOf({ mix, daylight: Math.max(0, Math.sin(((minute - 360) / 720) * Math.PI)), dusk: Math.abs(Math.cos(((minute - 360) / 720) * Math.PI)) * 0.8, turn: 2 * Math.PI * (minute / 1440 - 0.5) });
        applyLight({ hemi, key, fill, rim, scene, renderer }, l, where);
        setGlow(l.glow, { material: wall, scale: l.wallFill });
        pools.set(l.pools);
        exposures.add(Math.round(l.exposure * 100));
      }
    expect(versions()).toEqual(before.v);
    expect(lights()).toBe(before.lights);
    expect(JSON.stringify([glow.defines, pools.material.defines])).toBe(before.defines);
    expect(exposures.size).toBeGreaterThan(1);
    expect(glow.emissive.r).not.toBe(wall.emissive.r);
  });

  it("puts a warm pool under every lamp shade and bulb of the items, sized by the lamp's height", () => {
    const lamp = new THREE.Group();
    const shade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
    shade.name = POOLS.names[0];
    shade.position.set(0.2, 1.4, 0);
    lamp.add(shade, Object.assign(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1)), { name: "lamp.base" }));
    const m = new THREE.Matrix4().makeTranslation(5, 0, 3);
    const spots = lampSpots([{ id: "a", owner: "a", key: "lamp", index: 0, matrix: m, build: () => lamp }], () => lamp);
    expect(spots).toHaveLength(1);
    expect(spots[0].x).toBeCloseTo(5.2, 6);
    expect(spots[0].z).toBeCloseTo(3, 6);
    expect(spots[0].r).toBeCloseTo(Math.min(POOLS.radius.max, 1.4 * POOLS.radius.perHeight), 6);
    const pools = buildPools(spots);
    expect(pools.material.opacity).toBe(0);
    expect(pools.mesh.count).toBe(1);
    expect(DAY_LIGHT.pools).toBe(0);
  });
});
