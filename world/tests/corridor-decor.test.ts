import * as THREE from "three";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { house, type Box } from "../src/house";
import { DECOR_MODELS, decorPlacements, loadLateItems } from "../src/items/catalog";
import { LATE_DECOR } from "../src/items/late";
import { DECOR as HALL_DECOR } from "../src/items/hallway";
import { isFree } from "../src/anim/planner";
import { houseGrid } from "../src/nav";
import { sortSolids } from "../src/owner/solids";
import { RUGS, RUNNER, corridorRects, doorInfos } from "../src/scene/building";
import { Collector } from "../src/scene/ceilings";
import { PIECE_TOPS, WALL_DRESS, corridorFaces, corridorWalls } from "../src/scene/corridor-walls";
import { viewPlans } from "../src/scene/views";

// The corridors' dressing (the corridor decor PR): the floor pieces stand in the layout as obstacles against the walls,
// the runners lie down the corridors between two rooms, and first person's wall dress hangs on the corridor walls only,
// out of every door, view frame and window, and over nothing tall.

const EPS = 1e-6;
const overlap = (a: Box, b: Box, m = 0) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;
// Inside the corridors' floor, which corridorRects splits into pieces: every point of a fine grid over the box is.
const inCorridor = (b: Box) => {
  const rs = corridorRects();
  const n = 8;
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const x = b[0] + ((b[2] - b[0]) * i) / n;
      const z = b[1] + ((b[3] - b[1]) * j) / n;
      if (!rs.some((r) => x >= r[0] - EPS && x <= r[2] + EPS && z >= r[1] - EPS && z <= r[3] + EPS)) return false;
    }
  return true;
};
const near = (b: Box) => Math.min(...corridorRects().filter((r) => overlap(r, b, 0.01)).flatMap((r) => [b[0] - r[0], r[2] - b[2], b[1] - r[1], r[3] - b[3]]).filter((v) => v > -EPS));

// The corridor runs between two rooms (longer than wide, longer than a runner needs), which the PR dresses.
const halls = corridorRects().filter((r) => r[3] - r[1] >= RUNNER.hall && r[3] - r[1] > r[2] - r[0]);
// The corridor pieces standing in the corridors (a few "koridor" benches also wait in the archery range).
const hallDecor = house.obstacles.filter((o) => o.name.startsWith("koridor ") && corridorRects().some((r) => overlap(r, o.box)));

describe("the corridors' floor pieces", () => {
  it("dresses every corridor run between two rooms with pieces of its own, at least three and of at least two kinds", () => {
    const bare: string[] = [];
    for (const r of halls) {
      const mine = house.obstacles.filter((o) => overlap(o.box, r)).concat(house.items.filter((i) => overlap(i.box, r)).map((i) => ({ name: i.item, box: i.box })));
      if (mine.length < 3 || new Set(mine.map((o) => o.name)).size < 2) bare.push(`${r.map((v) => v.toFixed(2)).join(",")}: ${mine.map((o) => o.name).join(", ") || "nothing"}`);
    }
    expect(bare).toEqual([]);
  });

  it("stands every corridor piece in a corridor against a wall, with its long side along it", () => {
    const off: string[] = [];
    for (const o of hallDecor) {
      if (!inCorridor(o.box)) off.push(`${o.name} ${o.box} is not in a corridor`);
      else if (near(o.box) > 0.05) off.push(`${o.name} ${o.box} stands ${near(o.box).toFixed(2)} m off the wall`);
    }
    expect(off).toEqual([]);
  });

  it("models every late corridor piece, and loads them after the screen starts", async () => {
    expect(Object.keys(LATE_DECOR).sort()).toEqual(Object.keys(HALL_DECOR).sort());
    expect(readFileSync(join(__dirname, "..", "src", "items", "catalog.ts"), "utf8")).not.toMatch(/from "\.\/hallway"/);
    await loadLateItems();
    const late = decorPlacements().filter((p) => p.kind in LATE_DECOR);
    expect(late.length).toBe(house.obstacles.filter((o) => o.name in LATE_DECOR).length);
    expect(new Set(late.map((p) => p.kind))).toEqual(new Set(Object.keys(LATE_DECOR)));
  });

  it("keeps every corridor piece's model inside its box, its back to the wall", async () => {
    await loadLateItems();
    const out: string[] = [];
    for (const p of decorPlacements().filter((q) => q.kind in HALL_DECOR)) {
      const g = DECOR_MODELS[p.kind].build({ w: p.w, d: p.d, glass: p.glass, variant: p.variant });
      const b = new THREE.Box3().setFromObject(g);
      if (b.min.x < -p.w / 2 - 0.005 || b.max.x > p.w / 2 + 0.005 || b.min.z < -p.d / 2 - 0.005 || b.max.z > p.d / 2 + 0.005 || b.min.y < -EPS) out.push(`${p.id} ${b.min.toArray().map((v) => v.toFixed(3))} ${b.max.toArray().map((v) => v.toFixed(3))} in ${p.w} x ${p.d}`);
      const [wx, wz] = [Math.sin(p.yaw), Math.cos(p.yaw)];
      const backX = p.x - (wx * p.d) / 2;
      const backZ = p.z - (wz * p.d) / 2;
      const wall = corridorRects().some((r) => Math.min(Math.abs(backX - r[0]), Math.abs(backX - r[2])) < 0.06 || Math.min(Math.abs(backZ - r[1]), Math.abs(backZ - r[3])) < 0.06);
      if (!wall) out.push(`${p.id} turns its back to no wall`);
    }
    expect(out).toEqual([]);
  });

  it("blocks the nav grid and the owner's body where a piece stands, a furniture stop or a nudge by its size", () => {
    const grid = houseGrid();
    const solids = sortSolids();
    const bad: string[] = [];
    for (const o of hallDecor) {
      const cx = (o.box[0] + o.box[2]) / 2;
      const cz = (o.box[1] + o.box[3]) / 2;
      if (isFree(grid, { x: cx, y: cz })) bad.push(`${o.name} ${o.box} leaves its centre walkable`);
      const hit = [...solids.hard, ...solids.soft].some((s) => s.box.every((v, k) => Math.abs(v - o.box[k]) < 0.11));
      if (!hit) bad.push(`${o.name} ${o.box} is not a solid for the owner's body`);
    }
    expect(bad).toEqual([]);
  });
});

describe("the corridors' runners", () => {
  it("lays a runner down the middle of every corridor run between two rooms whose middle band is clear", () => {
    const runners = RUGS.filter((r) => r.kind === "runner");
    const missing: string[] = [];
    for (const h of halls) {
      const mid = (h[0] + h[2]) / 2;
      const band: Box = [mid - RUNNER.width / 2, h[1] + RUNNER.end, mid + RUNNER.width / 2, h[3] - RUNNER.end];
      const blocked = [...house.items, ...house.obstacles].some((t) => overlap(t.box, band));
      const has = runners.some((r) => r.box.every((v, k) => Math.abs(v - band[k]) < 1e-6));
      if (has === blocked) missing.push(`${h.map((v) => v.toFixed(2))}: ${blocked ? "runner under furniture" : "no runner"}`);
    }
    expect(missing).toEqual([]);
    expect(runners.length).toBeGreaterThanOrEqual(4 + 20);
  });
});

describe("first person's corridor wall dress", () => {
  const c = new Collector();
  const hung = corridorWalls(c);
  const faces = corridorFaces();

  it("hangs on the corridor side of the walls only, no deeper than a shelf, between the wainscot's foot and the ceiling", () => {
    const off: string[] = [];
    for (const h of hung) {
      const f = h.face;
      const [u0, u1] = f.along ? [h.box[0], h.box[2]] : [h.box[1], h.box[3]];
      const same = faces.some((q) => q.along === f.along && q.dir === f.dir && Math.abs(q.line - f.line) < EPS && Math.abs(q.a - f.a) < EPS && Math.abs(q.b - f.b) < EPS);
      if (!same || u0 < f.a - EPS || u1 > f.b + EPS) off.push(`${h.what} ${h.box.map((v) => v.toFixed(3))} runs off its wall (${f.a.toFixed(2)}–${f.b.toFixed(2)})`);
      const depth = f.along ? h.box[3] - h.box[1] : h.box[2] - h.box[0];
      const back = f.along ? (f.dir > 0 ? h.box[1] : h.box[3]) : f.dir > 0 ? h.box[0] : h.box[2];
      if (depth > 0.17 || Math.abs(back - f.line) > 0.14) off.push(`${h.what} ${h.box.map((v) => v.toFixed(3))} stands ${depth.toFixed(3)} m deep, ${Math.abs(back - f.line).toFixed(3)} m off the wall`);
      if (h.y0 < WALL_DRESS.wainscot.y0 - 0.002 - EPS || h.y1 > 2.6) off.push(`${h.what} at ${h.y0.toFixed(2)}–${h.y1.toFixed(2)} m`);
      if (!inCorridor(h.box)) off.push(`${h.what} ${h.box.map((v) => v.toFixed(3))} leaves the corridor`);
    }
    expect(off).toEqual([]);
  });

  it("leaves every door with its casing, every view frame and every window clear", () => {
    const stray: string[] = [];
    for (const h of hung) {
      for (const d of doorInfos()) {
        const zone: Box = d.horizontal ? [d.a - 0.08, d.line - 0.5, d.b + 0.08, d.line + 0.5] : [d.line - 0.5, d.a - 0.08, d.line + 0.5, d.b + 0.08];
        if (overlap(h.box, zone)) stray.push(`${h.what} ${h.box.map((v) => v.toFixed(2))} by the ${d.room} door`);
      }
      for (const v of viewPlans()) {
        const zone: Box = v.along ? [v.a, v.back - 0.5, v.b, v.back + 0.01] : [v.back - 0.5, v.a, v.back + 0.01, v.b];
        if (overlap(h.box, zone)) stray.push(`${h.what} ${h.box.map((x) => x.toFixed(2))} on the ${v.room} view frame`);
      }
    }
    expect(stray).toEqual([]);
  });

  it("hangs art, shelves and sconces over low pieces only, clear of their tops, and nothing over a tall piece", () => {
    const pieces = [...house.items.map((i) => ({ name: i.item, box: i.box })), ...house.obstacles.map((o) => ({ name: o.name, box: o.box }))];
    const clash: string[] = [];
    for (const h of hung.filter((x) => !["wainscot", "rail"].includes(x.what))) {
      for (const p of pieces) {
        const grown: Box = [p.box[0] - 0.05, p.box[1] - 0.05, p.box[2] + 0.05, p.box[3] + 0.05];
        if (!overlap(h.box, grown)) continue;
        const top = PIECE_TOPS[p.name] ?? Infinity;
        if (h.y0 < top + 0.05) clash.push(`${h.what} at ${h.y0.toFixed(2)} m over ${p.name} (${top === Infinity ? "tall" : `${top} m`}) ${p.box}`);
      }
    }
    expect(clash).toEqual([]);
  });

  it("gives every corridor run between two rooms wainscot, art and at least one pair of sconces", () => {
    const thin: string[] = [];
    for (const r of halls) {
      const mine = hung.filter((h) => overlap(h.box, r));
      const kinds = new Set(mine.map((h) => h.what));
      for (const k of ["wainscot", "rail", "frame", "sconce"]) if (!kinds.has(k)) thin.push(`${r.map((v) => v.toFixed(2))} has no ${k}`);
    }
    expect(thin).toEqual([]);
  });

  it("merges into one opaque and one lit mesh with the ceilings' materials", () => {
    expect(c.parts.solid.length).toBeGreaterThan(500);
    expect(c.parts.lamp.length).toBeGreaterThan(20);
    expect(c.parts.glass.length).toBe(0);
    expect(readFileSync(join(__dirname, "..", "src", "scene", "ceilings.ts"), "utf8")).toMatch(/hall\.meshes\("hall\.walls", mats\)/);
  });

  it("is built with first person's ceilings, never at startup, and keeps the walls' faces as the ceilings' gates see them", () => {
    const fpv = readFileSync(join(__dirname, "..", "src", "scene", "first-person-view.ts"), "utf8");
    expect(fpv).toMatch(/import\("\.\/ceilings"\)/);
    const gate = readFileSync(join(__dirname, "first-person-coplanar.test.ts"), "utf8");
    expect(gate).toMatch(/hall\\\.walls/);
  });
});
