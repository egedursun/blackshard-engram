import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { isFree } from "../src/anim/planner";
import { house, distanceToBox } from "../src/house";
import { houseGrid } from "../src/nav";
import { LAZY } from "../vite.config";
import type { MopView, MopsView, ServerEnvelope } from "../src/protocol";
import { mopsIn, mopsParam } from "../src/live/mops";
import { MOP_PLAN, heldAt, legAt, mopDocks, nextChange, poseOf, trailOf } from "../src/items/mops/plan";
import { MOP_BODY, MopFleet, buildMop, mopParts } from "../src/items/mops/model";
import { MOP_FX, makeScan, scanEnvelope, scanReach, showScan } from "../src/items/mops/fx";
import { DOOR_RATE, DOOR_TRIGGER, doorInfos, doorOpenTarget } from "../src/scene/building";
import { doorwayActors, passThroughDoors } from "../src/scene/doorway";
import { MopLayer } from "../src/items/mops/layer";
import { demoMops } from "../src/items/mops/demo";
import { ITEM_MODELS } from "../src/items/catalog";
import { COPLANAR, clashes, facesOf } from "./coplanar";
import { RUG_STYLE } from "../src/scene/theme";
import { CONTACT_Y } from "../src/scene/shading";
import { MOPS } from "../src/sfx/rules";
import { cueSounds } from "../src/sfx/director";
import { soundById } from "../src/sfx/catalogue";
import { mopRows } from "../src/panel/chores";
import { EMPTY, reduce } from "../src/presence/store";
import { ITEMS as NAMES } from "../src/names";
import { Motion } from "../src/live/hitch";

const ROOT = join(__dirname, "..");
const WALL_T = 0.16;
const docks = house.items.filter((i) => i.item === "mop_dock");

function robot(legs: MopView["legs"], ready_at = 0, index = 0): MopView {
  return { index, dock: docks[index].id, ready_at, legs };
}

const view = (robots: MopView[], frozen_at: number | null = null): MopsView => ({ robots, frozen_at, quiet: false });

describe("mop robot docks in the house plan", () => {
  it("keeps six docks in the corridors, clear of every door and use point, each with a free way out", () => {
    expect(docks).toHaveLength(6);
    const grid = houseGrid();
    const rooms = Object.values(house.rooms).map((r) => [r.x - WALL_T, r.y - WALL_T, r.x + r.w + WALL_T, r.y + r.h + WALL_T] as const);
    for (const d of docks) {
      expect(d.room, d.id).toBe("koridor");
      const [cx, cy] = [(d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2];
      expect(rooms.some((r) => cx > r[0] && cx < r[2] && cy > r[1] && cy < r[3]), d.id).toBe(false);
      for (const door of house.doors) {
        const r = house.rooms[door.room];
        const along = door.side === "üst" || door.side === "alt";
        const y = door.side === "üst" ? r.y : door.side === "alt" ? r.y + r.h : 0;
        const x = door.side === "sol" ? r.x : door.side === "sağ" ? r.x + r.w : 0;
        const mid = along ? { x: (door.a + door.b) / 2, y } : { x, y: (door.a + door.b) / 2 };
        expect(distanceToBox(mid.x, mid.y, d.box), `${d.id} by ${door.room} door`).toBeGreaterThan(1.4);
      }
      for (const i of house.items) if (i.item !== "mop_dock") expect(distanceToBox(i.stand[0], i.stand[1], d.box), `${d.id} by ${i.id}`).toBeGreaterThan(0.99);
      expect(isFree(grid, { x: d.stand[0], y: d.stand[1] }), d.id).toBe(true);
    }
    for (const [k, a] of docks.entries()) for (const b of docks.slice(k + 1)) expect(Math.hypot(a.pose[0] - b.pose[0], a.pose[1] - b.pose[1]), `${a.id} ${b.id}`).toBeGreaterThan(8);
  });

  it("names the dock in both languages and builds it as a regular house item", () => {
    expect(NAMES.mop_dock).toEqual({ tr: "Paspas robotu yuvası", en: "Mop robot dock" });
    expect(ITEM_MODELS.mop_dock).toBeDefined();
  });
});

describe("mop robot timeline", () => {
  const dock = mopDocks().get(docks[0].id)!;
  const lane = [
    { x: dock.stand.x, y: dock.stand.y },
    { x: dock.stand.x + 3, y: dock.stand.y },
  ];
  const r = robot(
    [
      { kind: "undock", path: [dock.pose, dock.stand], start: 1000, duration_ms: 1000, room: null },
      { kind: "scan", path: [dock.stand], start: 2000, duration_ms: 2400, room: "sera" },
      { kind: "mop", path: lane, start: 4400, duration_ms: 6000, room: "sera" },
      { kind: "dock", path: [lane[1], dock.pose], start: 10_400, duration_ms: 1000, room: null },
    ],
    30_000,
  );

  it("follows its legs in time, faces out of the dock and rests charging after the round", () => {
    expect(poseOf(r, 500, dock).kind).toBe("docked");
    expect(legAt(r, 3000)?.kind).toBe("scan");
    const half = poseOf(r, 7400, dock);
    expect(half.kind).toBe("mop");
    expect(half.x).toBeCloseTo(dock.stand.x + 1.5, 6);
    expect(half.heading).toBeCloseTo(Math.PI / 2, 6);
    const out = Math.atan2(dock.stand.x - dock.pose.x, dock.stand.y - dock.pose.y);
    expect(poseOf(r, 1500, dock).heading).toBeCloseTo(out, 6);
    expect(poseOf(r, 10_900, dock).heading).toBeCloseTo(out, 6);
    const after = poseOf(r, 12_000, dock);
    expect([after.kind, after.charging, after.x, after.y]).toEqual(["docked", true, dock.pose.x, dock.pose.y]);
    expect(poseOf(r, 31_000, dock).charging).toBe(false);
    expect(nextChange(view([r]), 4500)).toBe(10_400 - 4500);
  });

  it("drives every leg without a hitch: eased into and out of it, round its lane corners and turning as it goes", () => {
    const problems: string[] = [];
    const runs = [view([r]), ...Object.keys(house.rooms).flatMap((room) => (["mop", "pass"] as const).map((kind) => demoMops({ kind, room, at: 30_000 })))].filter((v) => v.robots[0]?.legs.length);
    expect(runs.length).toBeGreaterThan(10);
    for (const v of runs) {
      const layer = new MopLayer();
      layer.set(v);
      const m = new Motion();
      const legs = v.robots[0].legs;
      const end = legs[legs.length - 1].start + legs[legs.length - 1].duration_ms;
      for (let t = legs[0].start - 500; t < end; t += 1000 / 60) {
        layer.update(t);
        const h = layer.heard.find((x) => x.robot === 0)!;
        for (const f of m.push(t / 1000, h)) problems.push(`${legs.map((l) => l.kind).join("+")} ${legs[0].room ?? ""}: ${f.kind} ${f.value.toFixed(1)} over ${f.limit.toFixed(1)} at ${(t / 1000).toFixed(2)} s`);
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it("holds every robot still from the moment the world closes", () => {
    const v = view([r], 7400);
    expect(heldAt(v, 60_000)).toBe(7400);
    expect(poseOf(r, heldAt(v, 60_000), dock).x).toBeCloseTo(poseOf(r, 7400, dock).x, 9);
  });

  it("leaves a wet sheen only where it mopped, fading out with age", () => {
    const dots = trailOf(r, 7400);
    expect(dots.length).toBeGreaterThan(5);
    for (const d of dots) {
      expect(d.x).toBeLessThanOrEqual(dock.stand.x + 1.5 + 1e-6);
      expect(d.age).toBeGreaterThanOrEqual(0);
    }
    expect(trailOf(r, 10_400 + MOP_PLAN.trailFade + 1)).toEqual([]);
    expect(trailOf(r, 3000)).toEqual([]);
  });
});

describe("mop robot looks and cost", () => {
  it("is a low blocky robot about 0.34 m wide and under 0.13 m tall, with its mop pad on the floor behind it and no coplanar faces", () => {
    const g = buildMop();
    g.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
    expect(size.x).toBeLessThanOrEqual(0.36);
    expect(size.z).toBeLessThanOrEqual(0.38);
    expect(size.y).toBeLessThanOrEqual(0.13);
    expect(MOP_BODY.w).toBeGreaterThan(0.3);
    const pad = new THREE.Box3().setFromObject(g.getObjectByName("mop.pad")!);
    expect(pad.min.y).toBeLessThanOrEqual(0.003);
    expect(pad.min.z).toBeLessThan(-MOP_BODY.w / 2);
    const shell = new THREE.Box3().setFromObject(g.getObjectByName("mop.shell")!);
    expect(pad.max.y).toBeLessThan(shell.min.y);
    expect(g.getObjectByName("mop.brush")).toBeDefined();
    expect(clashes(facesOf([g]))).toEqual([]);
  });

  it("draws all six robots with one instanced mesh per part and the sheen with one more", () => {
    const fleet = new MopFleet(6);
    const meshes = fleet.group.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh);
    expect(meshes).toHaveLength(mopParts().length);
    expect(meshes.every((m) => (m as THREE.InstancedMesh).count === 6)).toBe(true);
    const layer = new MopLayer();
    const instanced = layer.group.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh);
    expect(instanced).toHaveLength(1);
  });

  it("lays the sheen and the scan above every rug, platform, contact shade and room line, with no plane flush", () => {
    const grounds = [0, RUG_STYLE.base + RUG_STYLE.t, RUG_STYLE.inner + RUG_STYLE.t, 0.012, 0.015, 0.0165, CONTACT_Y, 0.02];
    for (const y of [MOP_FX.trail.y, MOP_FX.scan.y]) for (const g of grounds) expect(Math.abs(y - g)).toBeGreaterThan(COPLANAR.gap);
    expect(MOP_FX.trail.y).toBeGreaterThan(Math.max(...grounds));
    expect(Math.abs(MOP_FX.trail.y - MOP_FX.scan.y)).toBeGreaterThan(COPLANAR.gap);
  });

  it("loads all robot, effect and sound code after startup", () => {
    for (const f of ["layer", "model", "fx", "plan", "demo"]) expect(LAZY.some((r) => r.test(`/w/src/items/mops/${f}.ts`)), f).toBe(true);
    expect(LAZY.some((r) => r.test("/w/src/sfx/mops.ts"))).toBe(true);
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    expect(main).toMatch(/import\("\.\/items\/mops\/layer"\)/);
    expect(main).not.toMatch(/from "\.\/items\/mops\//);
  });
});

describe("mop robot sounds", () => {
  it("plays a soft motor hum that fades with distance and drops in quiet hours, a dock chime and undock and scan blips, all CC0, with no hand-mop strokes, and stays silent while waiting or docked", () => {
    const ids = [MOPS.hum.sound, ...MOPS.chime.sounds, ...MOPS.undock.sounds, ...MOPS.scan.sounds];
    expect("stroke" in MOPS).toBe(false);
    for (const id of ids) {
      const s = soundById(id);
      expect(s, id).not.toBeNull();
      expect(s!.licence, id).toBe("CC0 1.0");
      expect(s!.evidence.length, id).toBeGreaterThan(10);
      expect(cueSounds()).toContain(id);
    }
    expect(soundById(MOPS.hum.sound)!.loop).toBe(true);
    expect(MOPS.hum.reach).toBeGreaterThan(0);
    expect(MOPS.hum.gain).toBeLessThan(0.15);
    expect(MOPS.hum.quiet).toBeLessThan(1);
    expect(MOPS.category).toBe("robots");
    expect([...MOPS.silent]).toEqual(["wait", "docked"]);
  });
});

describe("mop robots on the screen and in the panel", () => {
  const dock = mopDocks().get(docks[0].id)!;
  const out = robot([{ kind: "mop", path: [dock.stand, { x: dock.stand.x + 2, y: dock.stand.y }], start: 0, duration_ms: 5000, room: "sera" }], 0, 0);
  const home = robot([], 99_000, 1);

  it("lists each robot like a chore row: on its round with its rooms, or charging, or held while the house is closed", () => {
    const rows = mopRows(view([out, home]), 1000, "tr");
    expect(rows.map((r) => [r.label, r.when, r.busy])).toEqual([
      ["Paspas robotu 1", "Sera · turda", true],
      ["Paspas robotu 2", "yuvasında şarj oluyor", false],
    ]);
    expect(mopRows(view([out, home], 500), 1000, "en").map((r) => r.when)).toEqual(["waiting while the house is closed", "waiting while the house is closed"]);
    expect(mopRows(null, 0, "tr")).toEqual([]);
  });

  it("reads the fleet from the snapshot and from each mops event", () => {
    const v = view([out]);
    const env = (event: unknown) => ({ seq: 1, server_time: 0, event }) as unknown as ServerEnvelope;
    expect(mopsIn(env({ type: "mops", ...v }))).toEqual(v);
    expect(mopsIn(env({ type: "needs", needs: [] }))).toBeUndefined();
    expect(reduce(EMPTY, env({ type: "mops", ...v })).mops).toEqual(v);
    expect(mopsParam("?mops=mop:sera")).toEqual({ kind: "mop", room: "sera", at: 30_000 });
    expect(mopsParam("?mops=nope")).toBeNull();
  });

  it("builds the still-frame demo with one robot mopping a free lane inside the room", () => {
    const d = demoMops({ kind: "mop", room: "sera", at: 30_000 });
    const leg = d.robots[0].legs[0];
    expect(leg.kind).toBe("mop");
    const r = house.rooms.sera;
    for (const p of leg.path) {
      expect(p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h).toBe(true);
      expect(isFree(houseGrid(), p)).toBe(true);
    }
    expect(d.robots).toHaveLength(6);
  });
});

describe("mop robot doors and scan", () => {
  const infos = doorInfos();

  function crossing(door: (typeof infos)[number], speed: number, dt: number): { at: number; open: number; inside: boolean }[] {
    const r = house.rooms[door.room];
    const inward = door.horizontal ? (door.center.y < r.y + r.h / 2 ? 1 : -1) : door.center.x < r.x + r.w / 2 ? 1 : -1;
    const from = -DOOR_TRIGGER - 1;
    const out: { at: number; open: number; inside: boolean }[] = [];
    let open = 0;
    for (let s = from; s <= -from; s += speed * dt) {
      const p = door.horizontal ? { x: door.center.x, y: door.center.y + inward * s } : { x: door.center.x + inward * s, y: door.center.y };
      const target = doorOpenTarget(door, doorwayActors([]).concat([p]));
      open += (target - open) * Math.min(1, dt * DOOR_RATE);
      const band = MOP_BODY.w / 2 + 0.05;
      out.push({ at: s, open, inside: Math.abs(s) <= band });
    }
    return out;
  }

  it("opens every door for a mop as it opens it for the engram, and keeps it open while the mop is in the doorway", () => {
    expect(infos.length).toBeGreaterThan(20);
    for (const speed of [0.15, 0.3, 0.33]) {
      for (const door of infos) {
        const steps = crossing(door, speed, 1 / 60);
        const inside = steps.filter((s) => s.inside);
        expect(inside.length, door.room).toBeGreaterThan(0);
        expect(Math.min(...inside.map((s) => s.open)), `${door.room} door at ${speed} m/s`).toBeGreaterThan(0.98);
      }
    }
  });

  it("feeds every moving mop to the doors through the shared doorway helper, and leaves docked ones out", () => {
    const layer = new MopLayer();
    const dock = mopDocks().get(docks[0].id)!;
    const door = infos.find((d) => d.room === "sera")!;
    const out = robot([{ kind: "travel", path: [{ x: door.center.x, y: door.center.y - 1 }, { x: door.center.x, y: door.center.y + 1 }], start: 0, duration_ms: 6000, room: null }], 0, 0);
    const home = robot([], 99_000, 1);
    layer.set(view([out, home]));
    layer.update(3000);
    const off = passThroughDoors("mops-test", () => layer.positions());
    expect(layer.positions()).toHaveLength(1);
    expect(doorOpenTarget(door, doorwayActors([]))).toBe(1);
    off();
    expect(doorOpenTarget(door, doorwayActors([]))).toBe(0);
    expect(dock).toBeDefined();
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    expect(main).toMatch(/passThroughDoors\("mops", \(\) => layer\.positions\(\)\)/);
    expect(main).toMatch(/passThroughDoors\("drones", \(\) => layer\.positions\(\)\)/);
    const updates = [...main.matchAll(/building\.update\(([^;]*)\);/g)].map((m) => m[1]);
    expect(updates.length).toBe(3);
    for (const u of updates) expect(u, u).toMatch(/doorwayActors\(/);
  });

  it("scans a room as a lidar ping that starts at the robot, grows to the far corner inside the room and fades in and out", () => {
    const s = makeScan();
    const room: [number, number, number, number] = [30, 50, 40, 60];
    const at = { x: 33, y: 52 };
    showScan(s, room, 0, at);
    expect(s.mesh.visible).toBe(true);
    const u = s.material.uniforms;
    expect(u.uOrigin.value.x).toBe(33);
    expect(u.uRadius.value).toBe(0);
    expect(u.uEnvelope.value).toBe(0);
    showScan(s, room, 0.5, at);
    const reach = scanReach([room[0] + MOP_FX.scan.inset, room[1] + MOP_FX.scan.inset, room[2] - MOP_FX.scan.inset, room[3] - MOP_FX.scan.inset], at);
    expect(u.uRadius.value).toBeGreaterThan(reach / 2);
    expect(u.uEnvelope.value).toBe(1);
    showScan(s, room, 1, at);
    expect(u.uRadius.value).toBeCloseTo(reach, 6);
    expect(scanEnvelope(1)).toBe(0);
    expect(s.mesh.position.y).toBe(MOP_FX.scan.y);
    expect(s.mesh.scale.x).toBeCloseTo(10 - 2 * MOP_FX.scan.inset, 6);
    showScan(s, null, 0.5, null);
    expect(s.mesh.visible).toBe(false);
    expect(u.uLevel.value).toBeLessThanOrEqual(0.7);
  });
});
