import * as THREE from "three";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DRONES, MOTION, chargeAt, docked, pointAt, poseAt } from "../src/items/drones/flight";
import { droneLayer, dronesParam } from "../src/items/drones/layer";
import { buildDock, buildDrone } from "../src/items/drones/model";
import { DRONE_SOUND, WORK_SOUNDS, droneSounds } from "../src/items/drones/sound";
import { SCENES } from "../src/items/drones/still";
import { dronesIn } from "../src/live/drones";
import { house } from "../src/house";
import { corridorRects, FIRST_PERSON_DOOR_HEAD, FULL_WALL_HEIGHT, GREENHOUSE_ROOM, TERRACE } from "../src/scene/building";
import { SHELL } from "../src/scene/greenhouse";
import { CEILING, Collector, DRONE_CLEAR, ceilingMaterials, dockRecesses, houseCeilings } from "../src/scene/ceilings";
import { BODIES, BUILDS, lookFor } from "../src/character/outfit";
import { buildRig } from "../src/character/rig";
import { buildRobotRig } from "../src/character/robot";
import { soundById } from "../src/sfx/catalogue";
import table from "../src/protocol/kinds.json";
import { LAZY } from "../vite.config";
import type { DroneFlight } from "../src/protocol/DroneFlight";
import type { DroneView } from "../src/protocol/DroneView";
import type { DroneWorkKind } from "../src/protocol/DroneWorkKind";
import { clashes, facesOf } from "./coplanar";

const root = join(__dirname, "..");
const inside = (x: number, y: number, b: readonly number[]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

function flight(): DroneFlight {
  const d = DRONES.docks[0];
  return {
    mission: "mist",
    room: "sera",
    target: "plant_bed_1",
    points: [
      [d[0], d[1], d[2]],
      [d[0], d[1], DRONES.lanes[0]],
      [d[0] + 2, d[1], DRONES.lanes[0]],
      [d[0] + 2, d[1], DRONES.hover_z],
      [d[0] + 2, d[1], DRONES.hover_z],
      [d[0], d[1], DRONES.lanes[0]],
      [d[0], d[1], d[2]],
    ],
    times: [0, 2000, 6000, 8000, 15000, 22000, 24000],
    works: [{ kind: "mist", start: 8000, end: 15000, aim: [d[0] + 2.5, d[1] + 0.5, 0.9] }],
  };
}

describe("the maintenance drones' docks", () => {
  it("hang three docks from the ceiling over the corridors, as the server placed them", () => {
    expect(DRONES.count).toBe(3);
    expect(DRONES.docks).toHaveLength(3);
    expect(DRONES.ceiling).toBe(FULL_WALL_HEIGHT);
    const corridors = corridorRects();
    for (const [x, y, z] of DRONES.docks) {
      expect(corridors.some((b) => inside(x, y, b)), `${x},${y}`).toBe(true);
      expect(Object.values(house.rooms).some((r) => inside(x, y, [r.x, r.y, r.x + r.w, r.y + r.h]))).toBe(false);
      expect(z + DRONES.half_h).toBeLessThan(DRONES.ceiling);
      expect(z - DRONES.half_h).toBeGreaterThan(DRONES.ceiling - DRONES.dock_drop);
    }
  });

  it("keeps a head for every door the server flies under, equal to the door the screen draws in first person", () => {
    expect(DRONES.door_heads.map(({ room, side, a, b }) => ({ room, side, a, b }))).toEqual(house.doors.map(({ room, side, a, b }) => ({ room, side, a, b })));
    const drawn = (room: string) => (room === GREENHOUSE_ROOM ? SHELL.doorHead : room === TERRACE.room ? TERRACE.head : FIRST_PERSON_DOOR_HEAD);
    for (const h of DRONES.door_heads) expect(h.head, `the ${h.room} door (${h.side})`).toBeCloseTo(drawn(h.room), 9);
    expect(FIRST_PERSON_DOOR_HEAD).toBe(house.door_head);
    for (const h of DRONES.door_heads) expect(h.head - DRONES.half_h, h.room).toBeGreaterThan(DRONES.min_z);
  });
});

describe("the first-person ceilings over the drones", () => {
  it("hang nothing into the drones' flight band except over the furniture and walls the drones keep clear of", () => {
    const top = Math.max(...DRONES.lanes) + DRONES.half_h + DRONES.radius * Math.sin(DRONES.tilt_max);
    expect(DRONE_CLEAR).toBeCloseTo(top + DRONES.head_margin, 9);
    // A drone's body keeps (clear - radius) from every wall and piece of furniture, so a piece over one is out of its way.
    const keep = DRONES.clear - DRONES.radius - 1e-6;
    const blockers = [...house.walls.map((w) => w.box), ...house.items.map((i) => i.box), ...house.obstacles.map((o) => o.box)];
    const c = new Collector();
    houseCeilings(c);
    const low: string[] = [];
    const lowest = new Map<string, number>();
    const roomAt = (b: THREE.Box3) => Object.entries(house.rooms).find(([, r]) => b.min.x >= r.x - 1e-6 && b.max.x <= r.x + r.w + 1e-6 && b.min.z >= r.y - 1e-6 && b.max.z <= r.y + r.h + 1e-6)?.[0];
    let below = 0;
    for (const mesh of c.meshes("ceilings.house", ceilingMaterials())) {
      const pos = mesh.geometry.getAttribute("position");
      const index = mesh.geometry.index;
      const count = index ? index.count : pos.count;
      const v = new THREE.Vector3();
      for (let t = 0; t + 2 < count; t += 3) {
        const box = new THREE.Box3();
        for (let k = 0; k < 3; k++) box.expandByPoint(v.fromBufferAttribute(pos, index ? index.getX(t + k) : t + k));
        if (box.min.y >= DRONE_CLEAR) continue;
        below++;
        const over = blockers.some((b) => box.min.x >= b[0] - keep && box.max.x <= b[2] + keep && box.min.z >= b[1] - keep && box.max.z <= b[3] + keep);
        const room = over ? undefined : roomAt(box);
        // A room the server knows hangs low: the drones fly under its lowest piece there (body/drones.rs cap_at).
        if (room && DRONES.room_ceilings.some((c) => c.room === room)) {
          lowest.set(room, Math.min(lowest.get(room) ?? Infinity, box.min.y));
          continue;
        }
        if (!over && low.length < 10) low.push(`${mesh.name} at y ${box.min.y.toFixed(3)} over (${box.min.x.toFixed(2)}, ${box.min.z.toFixed(2)})–(${box.max.x.toFixed(2)}, ${box.max.z.toFixed(2)})`);
      }
    }
    expect(below, "the pendants over the tables and beds hang into the band").toBeGreaterThan(0);
    expect(low).toEqual([]);
    for (const c of DRONES.room_ceilings) expect(lowest.get(c.room), `the lowest of the ${c.room} ceiling`).toBeCloseTo(c.low, 6);
    const A = CEILING.baffle;
    expect(FULL_WALL_HEIGHT - CEILING.skin - CEILING.hang - A.carrierH - Math.max(...A.depths), "the deepest baffle").toBeGreaterThanOrEqual(DRONE_CLEAR);
  });

  it("stop the corridor coffer round every drone dock, its plate inside the recess", () => {
    const recesses = dockRecesses();
    expect(recesses).toHaveLength(DRONES.count);
    for (const [k, [x, y]] of DRONES.docks.entries()) {
      const r = recesses[k];
      expect(r[0] + CEILING.coffer.dock).toBeCloseTo(x - DRONES.dock_plate / 2, 9);
      expect(r[3] - CEILING.coffer.dock).toBeCloseTo(y + DRONES.dock_plate / 2, 9);
    }
  });
});

describe("the drone body", () => {
  it("fits the radius and height the server keeps clear, and flies above every body and robot", () => {
    const d = buildDrone(0).root;
    d.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(d);
    const corner = new THREE.Vector3();
    d.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o.name.startsWith("fx.")) return;
      const g = m.geometry;
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        corner.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        expect(Math.hypot(corner.x, corner.z), o.name).toBeLessThanOrEqual(DRONES.radius);
      }
    });
    expect(box.max.y - box.min.y).toBeLessThanOrEqual(2 * DRONES.half_h);
    let tallest = 0;
    for (const body of BODIES)
      for (const build of BUILDS) tallest = Math.max(tallest, new THREE.Box3().setFromObject(buildRig(lookFor(body, undefined, build)).root).max.y);
    tallest = Math.max(tallest, new THREE.Box3().setFromObject(buildRobotRig().root).max.y);
    expect(tallest).toBeGreaterThan(1.5);
    const lowest = DRONES.min_z - DRONES.half_h - DRONES.radius * Math.sin(DRONES.tilt_max);
    expect(tallest + 0.01, `the tallest head is ${tallest.toFixed(3)} m, the lowest drone corner ${lowest.toFixed(3)} m`).toBeLessThanOrEqual(lowest);
    expect(MOTION.waveRoll).toBeLessThanOrEqual(DRONES.tilt_max);
  });

  it("is blocky and has no coplanar faces, nor does its dock", () => {
    const d = buildDrone(0).root;
    const dock = buildDock(0).root;
    dock.position.set(0, DRONES.ceiling, 0);
    const parked = buildDrone(1).root;
    parked.position.set(0, DRONES.dock_z, 0);
    expect(clashes(facesOf([d])).map((c) => `${c.a}|${c.b}`)).toEqual([]);
    expect(clashes(facesOf([dock, parked])).map((c) => `${c.a}|${c.b}`)).toEqual([]);
    const docked = new THREE.Box3().setFromObject(parked);
    const frame = new THREE.Box3();
    dock.updateMatrixWorld(true);
    dock.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.name === "dock.frame") frame.union(new THREE.Box3().setFromObject(o));
    });
    expect(frame.min.y).toBeLessThan(docked.min.y);
    expect(docked.max.y).toBeLessThan(DRONES.ceiling - 0.03);
  });
});

describe("a drone in flight", () => {
  it("follows the server's samples, stays docked outside its flight and faces what it works on", () => {
    const f = flight();
    const view: DroneView = { dock: 0, docked_at: 0, flight: f };
    expect(poseAt(view, -10).docked).toBe(true);
    expect(poseAt(view, 30_000).docked).toBe(true);
    expect(pointAt(f, 4000)).toEqual([DRONES.docks[0][0] + 1, DRONES.docks[0][1], DRONES.lanes[0]]);
    const w = poseAt(view, 10_000);
    expect(w.work?.kind).toBe("mist");
    expect(w.heading).toBeCloseTo(Math.atan2(0.5, 0.5), 6);
    let last = poseAt(view, 0);
    for (let t = 20; t < 24_000; t += 20) {
      const p = poseAt(view, t);
      expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(0.05);
      expect(Math.abs(p.pitch)).toBeLessThanOrEqual(DRONES.tilt_max + 1e-9);
      expect(Math.abs(p.roll)).toBeLessThanOrEqual(DRONES.tilt_max + 1e-9);
      last = p;
    }
  });

  it("charges after docking and waves with its whole body", () => {
    const d: DroneView = { dock: 1, docked_at: 1000, flight: null };
    expect(chargeAt(d, 1000)).toBe(0);
    expect(chargeAt(d, 1000 + DRONES.charge_ms)).toBe(1);
    const at = DRONES.docks[1];
    const wave: DroneView = { dock: 1, docked_at: 0, flight: { mission: "greet", room: "salon", target: "agent", points: [[at[0], at[1], 2.05], [at[0], at[1], 2.05]], times: [0, 10_000], works: [{ kind: "wave", start: 0, end: 10_000, aim: [at[0] + 1, at[1], 1.6] }] } };
    const rolls = [100, 250, 400].map((t) => poseAt(wave, t).roll);
    expect(new Set(rolls.map((r) => r.toFixed(3))).size).toBe(3);
  });

  it("reads the drones from the snapshot and from their own event", () => {
    const view = docked();
    expect(dronesIn({ seq: 1, server_time: 0, event: { type: "drones", ...view } })).toEqual(view);
    expect(dronesIn({ seq: 1, server_time: 0, event: { type: "needs", needs: [], at: 0 } as never })).toBeNull();
  });
});

describe("the drone layer", () => {
  it("shows the mist, the scan, the inspection hologram and the wave, each only while that work runs", () => {
    const want: Record<string, keyof ReturnType<ReturnType<typeof droneLayer>["stats"]>> = { mist: "mist", scan: "scans", holo: "holograms", greet: "waves" };
    for (const scene of SCENES) {
      const l = droneLayer({ still: dronesParam(`?drones=${scene}&actor=5.3,19`) });
      l.update(1000, 0);
      const s = l.stats();
      if (scene === "dock") expect(s.flying).toBe(0);
      else {
        expect(s.flying, scene).toBe(1);
        expect(s[want[scene]], scene).toBe(1);
      }
    }
  });

  it("asks for frames only while a drone flies or charges in sight, and wakes for a flight that starts later", () => {
    const l = droneLayer();
    l.update(1e9, 0);
    expect(l.moving(() => true)).toBe(false);
    expect(l.positions()).toEqual([]);
    const f = flight();
    f.times = f.times.map((t) => t + 5000);
    l.set({ drones: [{ dock: 0, docked_at: 0, flight: f }, { dock: 1, docked_at: 0, flight: null }, { dock: 2, docked_at: 0, flight: null }] });
    l.update(1000, 0);
    expect(l.due(1000)).toBe(4000);
    l.update(12_000, 1);
    expect(l.moving(() => true)).toBe(true);
    expect(l.moving(() => false)).toBe(false);
    expect(l.positions()).toHaveLength(1);
    l.group.updateMatrixWorld(true);
    const mist = l.group.getObjectByName("fx.mist.0") as THREE.InstancedMesh;
    expect(mist.visible).toBe(true);
    expect(mist.frustumCulled).toBe(false);
  });
});

describe("the drones' sound plan and the kinds", () => {
  it("plays a buzz that fades with distance, a dock clack, a mist hiss and a hologram hum, and keeps the wave silent", () => {
    expect(Object.keys(WORK_SOUNDS).sort()).toEqual((["hologram", "mist", "scan", "wave"] satisfies DroneWorkKind[]).sort());
    expect(WORK_SOUNDS.wave).toBe("SILENT");
    for (const id of droneSounds()) expect(soundById(id), id).not.toBeNull();
    expect(soundById(DRONE_SOUND.buzz.sound)!.loop).toBe(true);
    expect(soundById(DRONE_SOUND.buzz.sound)!.category).toBe("robots");
    expect(soundById(DRONE_SOUND.buzz.sound)!.licence).toBe("CC0 1.0");
    expect(soundById(DRONE_SOUND.hologram.sound)!.loop).toBe(true);
    for (const id of [DRONE_SOUND.dock.sound, DRONE_SOUND.undock.sound, DRONE_SOUND.mist.sound, DRONE_SOUND.scan.sound]) expect(soundById(id)!.loop, id).toBe(false);
    expect(DRONE_SOUND.buzz.reach).toBeGreaterThan(0);
  });

  it("adds no activity kind: drone rounds are the house's own and never one of the engram's activities", () => {
    const names = new Set(table.kinds.map((k: { name: string }) => k.name));
    for (const m of ["mist", "check", "inspect", "greet", "drone", "drones"]) expect(names.has(m), m).toBe(false);
  });

  it("loads the drone code after start-up, out of the start-up bundle", () => {
    expect(LAZY.some((r) => r.test("/x/src/items/drones/layer.ts"))).toBe(true);
    const main = readFileSync(join(root, "src", "main.ts"), "utf8");
    expect(main).not.toMatch(/^import [^t].*items\/drones/m);
    expect(main).toContain('import("./items/drones/layer")');
  });
});
