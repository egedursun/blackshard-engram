import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house, overlaps } from "../src/house";
import { PARTITIONS, pieces } from "../src/items/catalog";
import {
  CUT_WALL_HEIGHT,
  FULL_WALL_HEIGHT,
  ROOM_TINTS,
  buildBuilding,
  corridorBoxes,
  corridorRects,
  doorInfos,
  doorLeaves,
  floorRects,
  hullBox,
  uniqueWalls,
  wallPieces,
} from "../src/scene/building";
import { FOLLOW_WIDTH, ISO, blendToHouse, fitBox, project, screenToGround, zoomAt } from "../src/scene/camera";
import { buildBatches } from "../src/scene/instancer";
import { occluders, ownerBounds } from "../src/scene/occlusion";

describe("wall cut (spec 16.2)", () => {
  const ws = wallPieces();

  it("draws only the top and left outer walls at full height", () => {
    const full = ws.filter((w) => w.y1 > CUT_WALL_HEIGHT + 1e-6);
    expect(full.length).toBeGreaterThan(10);
    for (const w of full) expect(["top", "left"]).toContain(w.outer);
    for (const w of full) expect(w.y1).toBeLessThanOrEqual(FULL_WALL_HEIGHT);
    for (const w of house.walls) if (w.height === "full") expect(["top", "left"]).toContain(w.outer);
  });

  it("keeps every other wall, partition and glass panel at 0.35 m", () => {
    const rest = ws.filter((w) => !(w.outer === "top" || w.outer === "left"));
    expect(rest.length).toBeGreaterThan(60);
    for (const w of rest) expect(w.y1).toBeCloseTo(0.35, 9);
    const declared = (kind: "glass" | "wall") => house.obstacles.filter((o) => PARTITIONS[o.name] === kind).length;
    expect(declared("glass")).toBeGreaterThan(0);
    expect(ws.filter((w) => w.kind === "glass-partition")).toHaveLength(declared("glass"));
    expect(ws.filter((w) => w.kind === "partition")).toHaveLength(declared("wall"));
    expect(ws.filter((w) => w.glass && w.kind === "wall").length).toBeGreaterThan(3);
  });

  it("drops duplicated wall boxes so no two walls overlap face to face", () => {
    expect(uniqueWalls().length).toBeLessThanOrEqual(house.walls.length);
    expect(uniqueWalls()).toHaveLength(new Set(house.walls.map((w) => w.box.map((v) => v.toFixed(6)).join(","))).size);
  });

  it("opens the glass wall from the floor and puts a sill under every other full-wall window", () => {
    const left = ws.filter((w) => w.outer === "left" && w.box[1] >= 13.06 - 1e-6 && w.box[3] <= 18.86 + 1e-6);
    expect(left.every((w) => w.y0 > 2)).toBe(true);
    const top = ws.filter((w) => w.outer === "top" && w.box[0] >= 3.9 - 1e-6 && w.box[2] <= 8.1 + 1e-6);
    expect(top.some((w) => w.y0 === 0 && w.y1 < 1)).toBe(true);
  });
});

describe("floors and corridors", () => {
  it("tints every room and the corridors", () => {
    for (const id of Object.keys(house.rooms)) expect(ROOM_TINTS[id], id).toBeTruthy();
    expect(new Set(Object.values(ROOM_TINTS)).size).toBe(Object.keys(ROOM_TINTS).length);
    expect(floorRects().length).toBe(Object.keys(house.rooms).length + corridorRects().length + Object.keys(house.spaces).length);
  });

  it("finds the four 2.84 m corridors between the five rows", () => {
    const bands = corridorBoxes();
    expect(bands).toHaveLength(4);
    for (const b of bands) expect(b[3] - b[1]).toBeCloseTo(2.84, 2);
    for (const c of corridorRects()) for (const r of Object.values(house.rooms)) expect(overlaps(c, [r.x, r.y, r.x + r.w, r.y + r.h])).toBe(false);
  });
});

describe("doors", () => {
  it("has a sliding leaf for each door of the layout that pockets into a wall", () => {
    const infos = doorInfos();
    expect(house.doors.length).toBeGreaterThan(0);
    expect(infos).toHaveLength(house.doors.length);
    const leaves = doorLeaves();
    expect(new Set(leaves.map((l) => l.door)).size).toBe(house.doors.length);
    const walls = uniqueWalls();
    for (const l of leaves) {
      const d = infos[l.door];
      const shift = l.dir * l.travel;
      const open: [number, number, number, number] = d.horizontal ? [l.closed[0] + shift, l.closed[1], l.closed[2] + shift, l.closed[3]] : [l.closed[0], l.closed[1] + shift, l.closed[2], l.closed[3] + shift];
      const covered = walls.some((w) => w.box[0] <= open[0] + 0.03 && w.box[2] >= open[2] - 0.03 && w.box[1] <= open[1] + 0.03 && w.box[3] >= open[3] - 0.03);
      expect(covered, `${d.room} ${d.side}`).toBe(true);
    }
  });

  it("opens a door when the character comes close and closes it again", () => {
    const b = buildBuilding();
    const d = doorInfos()[0];
    b.update(0, 1, [{ x: d.center.x, y: d.center.y + 1 }]);
    expect(b.doorOpen()[0]).toBe(1);
    b.update(0, 1, [{ x: d.center.x + 10, y: d.center.y + 10 }]);
    expect(b.doorOpen()[0]).toBe(0);
  });
});

describe("camera (spec 16)", () => {
  it("starts at about 14 m across and zooms out to the whole house", () => {
    expect(FOLLOW_WIDTH).toBe(14);
    const aspect = 1440 / 900;
    const all = fitBox(hullBox(), aspect);
    const corners = [hullBox()[0], hullBox()[2]].flatMap((x) => [hullBox()[1], hullBox()[3]].flatMap((z) => [0, 3].map((y) => new THREE.Vector3(x, y, z))));
    const [tx, ty] = project(all.target);
    for (const c of corners) {
      const [sx, sy] = project(c);
      expect(Math.abs(sx - tx)).toBeLessThanOrEqual(all.width / 2 + 1e-6);
      expect(Math.abs(sy - ty)).toBeLessThanOrEqual(all.width / aspect / 2 + 1e-6);
    }
    expect(all.width).toBeGreaterThan(FOLLOW_WIDTH * 2);
    const zoomedOut = blendToHouse({ target: new THREE.Vector3(3, 0.8, 3), width: all.width }, all);
    expect(zoomedOut.distanceTo(all.target)).toBeLessThan(1e-9);
  });

  it("keeps the point under the cursor fixed while zooming and pans along the floor", () => {
    const aspect = 1.6;
    const v = { target: new THREE.Vector3(10, 0.8, 10), width: 14 };
    const z = zoomAt(v, 0.5, -0.3, aspect, 7);
    const under = (view: typeof v) => {
      const p = view.target.clone();
      const g = screenToGround((0.5 * view.width) / 2, (-0.3 * view.width) / aspect / 2);
      return p.add(g);
    };
    expect(under(z).distanceTo(under(v))).toBeLessThan(1e-9);
    expect(screenToGround(1, 0).y).toBeCloseTo(0, 12);
    expect(screenToGround(0, 1).y).toBeCloseTo(0, 12);
    expect(ISO.x).toBeGreaterThan(0);
    expect(ISO.z).toBeGreaterThan(0);
  });
});

describe("translucency for items in front of the character", () => {
  it("fades a tall cabinet that hides the character and nothing behind him", () => {
    const ps = pieces();
    const b = buildBatches(ps);
    const bounds = ownerBounds(ps, b.prototype);
    const hits = occluders(bounds, 10.6, 3.6);
    expect(hits).toContain("orb_cabinet_4");
    expect(hits).not.toContain("orb_cabinet_3");
    const g = b.ghost("orb_cabinet_4");
    let transparent = 0;
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        expect((m.material as THREE.Material).transparent).toBe(true);
        transparent++;
      }
    });
    expect(transparent).toBeGreaterThan(0);
  });
});
