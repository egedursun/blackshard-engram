import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import fixture from "./fixtures/drone-flights.json";
import { DRONES, poseAt } from "../src/items/drones/flight";
import type { DroneFlight } from "../src/protocol/DroneFlight";
import { house } from "../src/house";
import { buildBuilding, DOOR_RATE, doorInfos, doorOpenTarget } from "../src/scene/building";
import { buildHouseCeilings } from "../src/scene/ceilings";
import { greenhouseShell } from "../src/scene/greenhouse";
import { gardenLayer } from "../src/garden/layer";
import { PLANTS, STAGES } from "../src/garden/catalog";
import { nonSolid } from "../src/scene/occlusion";
import { Motion } from "../src/live/hitch";

type Fixed = { kind: string; drone: number; points: [number, number, number][]; times: number[]; works: { kind: DroneFlight["works"][number]["kind"]; start: number; end: number; aim: [number, number, number] }[] };

const FLIGHTS = (fixture as { flights: Fixed[] }).flights;
const STEP_MS = 50;
const CELL = 1;

function flightOf(f: Fixed): DroneFlight {
  return { mission: "mist", room: "", target: f.kind, points: f.points, times: f.times, works: f.works };
}

type Tri = { name: string; a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3 };

const grid = new Map<string, Tri[]>();

function drawn(o: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
  return true;
}

function add(owner: string, root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const floor = DRONES.min_z - DRONES.half_h - 0.2;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || nonSolid(mesh.name) || !drawn(mesh)) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    if (!mat || mat.visible === false || (mat.transparent && mat.opacity <= 0)) return;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!pos) return;
    const index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    const inst = mesh as THREE.InstancedMesh;
    const mats: THREE.Matrix4[] = [];
    if (inst.isInstancedMesh) {
      const mi = new THREE.Matrix4();
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mi);
        mats.push(mesh.matrixWorld.clone().multiply(mi));
      }
    } else mats.push(mesh.matrixWorld);
    const name = `${owner}/${mesh.name || mesh.parent?.name || "mesh"}`;
    for (const m of mats)
      for (let t = 0; t + 2 < count; t += 3) {
        const at = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(t + k) : t + k).applyMatrix4(m);
        const tri = { name, a: at(0), b: at(1), c: at(2) };
        if (Math.max(tri.a.y, tri.b.y, tri.c.y) < floor) continue;
        const lo = [Math.min(tri.a.x, tri.b.x, tri.c.x), Math.min(tri.a.z, tri.b.z, tri.c.z)];
        const hi = [Math.max(tri.a.x, tri.b.x, tri.c.x), Math.max(tri.a.z, tri.b.z, tri.c.z)];
        if (hi[0] - lo[0] > 40 || hi[1] - lo[1] > 40) continue;
        for (let i = Math.floor(lo[0] / CELL); i <= Math.floor(hi[0] / CELL); i++)
          for (let j = Math.floor(lo[1] / CELL); j <= Math.floor(hi[1] / CELL); j++) {
            const k = `${i},${j}`;
            const list = grid.get(k) ?? [];
            list.push(tri);
            grid.set(k, list);
          }
      }
  });
}

function axisSeparates(axis: THREE.Vector3, v: THREE.Vector3[], h: number[]): boolean {
  if (axis.lengthSq() < 1e-12) return false;
  const p = v.map((x) => x.dot(axis));
  const r = h[0] * Math.abs(axis.x) + h[1] * Math.abs(axis.y) + h[2] * Math.abs(axis.z);
  return Math.min(...p) > r || Math.max(...p) < -r;
}

function triBox(t: Tri, c: THREE.Vector3, h: number[]): boolean {
  const v = [t.a.clone().sub(c), t.b.clone().sub(c), t.c.clone().sub(c)];
  for (let k = 0; k < 3; k++) {
    const vals = v.map((x) => x.getComponent(k));
    if (Math.min(...vals) > h[k] || Math.max(...vals) < -h[k]) return false;
  }
  const e = [v[1].clone().sub(v[0]), v[2].clone().sub(v[1]), v[0].clone().sub(v[2])];
  if (axisSeparates(new THREE.Vector3().crossVectors(e[0], e[1]), v, h)) return false;
  const units = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  for (const u of units) for (const ed of e) if (axisSeparates(new THREE.Vector3().crossVectors(u, ed), v, h)) return false;
  return true;
}

const TURN = new THREE.Matrix4().makeRotationY(Math.PI / 4);

function turned(t: Tri, c: THREE.Vector3): Tri {
  const r = (v: THREE.Vector3) => v.clone().sub(c).applyMatrix4(TURN).add(c);
  return { name: t.name, a: r(t.a), b: r(t.b), c: r(t.c) };
}

function hits(x: number, y: number, z: number): string[] {
  const drop = DRONES.radius * Math.sin(DRONES.tilt_max);
  return boxHits(new THREE.Vector3(x, y, z), [DRONES.radius, DRONES.half_h + drop, DRONES.radius]);
}

// The drawn triangles a box (centre c, half sizes h) touches; a round body's box must also touch them turned by 45°
// round its centre.
function boxHits(c: THREE.Vector3, h: number[], round = true): string[] {
  const { x, z } = c;
  const out = new Set<string>();
  for (let i = Math.floor((x - 0.5) / CELL); i <= Math.floor((x + 0.5) / CELL); i++)
    for (let j = Math.floor((z - 0.5) / CELL); j <= Math.floor((z + 0.5) / CELL); j++)
      for (const t of grid.get(`${i},${j}`) ?? [])
        if (!out.has(t.name) && triBox(t, c, h) && (!round || triBox(turned(t, c), c, h))) {
          out.add(t.name);
          if (process.env.DRONE_TRI) console.error("TRI", t.name, [t.a, t.b, t.c].map((v) => v.toArray().map((n) => n.toFixed(2)).join(",")).join(" | "));
        }
  return [...out];
}

beforeAll(async () => {
  const catalog = await import("../src/items/catalog");
  await catalog.loadLateItems();
  for (const p of catalog.placements()) {
    add(p.id, catalog.placed(p));
    catalog.extrasOf(p).forEach((e, k) => {
      add(`${p.id}.extra${k}`, catalog.placedExtra(e, `${p.id}.extra${k}`));
    });
  }
  const building = buildBuilding();
  // Every door open, as it is when a drone comes through it (the doors' timing is the last test's).
  building.update(0, 10, doorInfos().map((d) => d.center));
  building.group.updateMatrixWorld(true);
  add("building", building.group);
  // First person's house as the screen builds it (scene/ceilings.ts): every room's ceiling with its baffles, beams,
  // pendants and lights, the corridors' coffers, the raised walls with the lintel over every door and the doors'
  // casings. Flights are shared by every view, so a drone clears all of it there too.
  add("first person", buildHouseCeilings());
  if (house.rooms.sera) {
    const shell = greenhouseShell(house.rooms.sera);
    shell.updateMatrixWorld(true);
    add("greenhouse", shell);
    const garden = gardenLayer();
    garden.set({ plants: PLANTS.map((p) => ({ id: p.id, stage: STAGES - 1, wilt: 0 })), vase: [], basket: [] });
    garden.group.updateMatrixWorld(true);
    add("garden", garden.group);
  }
}, 600_000);

describe("every drone flight the server plans, against the house as it is drawn", () => {
  it("has the flights of every mission from every dock and greetings across the house", () => {
    expect(FLIGHTS.length).toBeGreaterThan(40);
    expect(new Set(FLIGHTS.map((f) => f.drone)).size).toBe(DRONES.count);
  });

  it("never touches a wall, a door, a lintel, a lamp, a piece of furniture, a plant or the greenhouse along the whole path", () => {
    const found: string[] = [];
    for (const f of FLIGHTS) {
      const view = { dock: f.drone, docked_at: 0, flight: flightOf(f) };
      const end = f.times[f.times.length - 1];
      for (let t = 0; t <= end; t += STEP_MS) {
        const p = poseAt(view, t, true);
        if (p.docked) continue;
        for (const h of hits(p.x, p.y, p.z)) found.push(`${f.kind} drone ${f.drone} at ${(t / 1000).toFixed(1)} s (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}): ${h}`);
      }
    }
    const first = new Map<string, string>();
    for (const f of found) {
      const k = f.split(": ")[1];
      if (!first.has(k)) first.set(k, f);
    }
    expect([...first.keys()], [...first.values()].join("\n")).toEqual([]);
  });

  it("hangs every dock and its docked drone from the corridor ceiling clear of the coffer and its light", () => {
    const found: string[] = [];
    const P = DRONES.dock_plate / 2;
    for (const [k, [x, y, z]] of DRONES.docks.entries()) {
      // The dock's rails, rings and mounts fill its plate from its drop to just under the slab it is fixed to.
      const top = DRONES.ceiling - 0.002;
      const bottom = DRONES.ceiling - DRONES.dock_drop;
      for (const h of boxHits(new THREE.Vector3(x, (top + bottom) / 2, y), [P, (top - bottom) / 2, P], false)) found.push(`dock ${k}: ${h}`);
      for (const h of hits(x, z, y)) found.push(`docked drone ${k}: ${h}`);
    }
    expect(found).toEqual([]);
  });

  it("moves continuously, with no jump, no snap of heading and a bounded tilt", () => {
    for (const f of FLIGHTS) {
      const view = { dock: f.drone, docked_at: 0, flight: flightOf(f) };
      const end = f.times[f.times.length - 1];
      let last = poseAt(view, -1);
      for (let t = 0; t <= end + 100; t += 16) {
        const p = poseAt(view, t);
        const moved = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
        expect(moved, `${f.kind} ${t}`).toBeLessThan(0.03);
        const turn = Math.abs(Math.atan2(Math.sin(p.heading - last.heading), Math.cos(p.heading - last.heading)));
        expect(turn, `${f.kind} heading at ${t}`).toBeLessThan(0.08);
        expect(Math.abs(p.pitch - last.pitch), `${f.kind} pitch at ${t}`).toBeLessThan(0.05);
        last = p;
      }
    }
  });

  it("flies without a hitch: no turn of its travel or its facing sharper than a body turns, no start or stop at full speed", () => {
    const problems: string[] = [];
    for (const f of FLIGHTS) {
      const view = { dock: f.drone, docked_at: 0, flight: flightOf(f) };
      const m = new Motion();
      for (let t = f.times[0]; t <= f.times[f.times.length - 1]; t += 1000 / 60) {
        const p = poseAt(view, t);
        if (p.docked) m.reset();
        else for (const h of m.push(t / 1000, { x: p.x, y: p.z, heading: p.heading })) problems.push(`${f.kind} ${f.drone}: ${h.kind} ${h.value.toFixed(1)} over ${h.limit.toFixed(1)} at ${(t / 1000).toFixed(2)} s`);
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it("crosses doorways only once the door has opened for it", () => {
    const doors = doorInfos();
    for (const f of FLIGHTS) {
      const view = { dock: f.drone, docked_at: 0, flight: flightOf(f) };
      const end = f.times[f.times.length - 1];
      const open = doors.map(() => 0);
      const dt = 1 / 60;
      for (let t = 0; t <= end; t += 1000 * dt) {
        const p = poseAt(view, t, true);
        doors.forEach((d, k) => {
          const target = doorOpenTarget(d, p.docked ? [] : [{ x: p.x, y: p.z }]);
          open[k] += (target - open[k]) * Math.min(1, dt * DOOR_RATE);
          const along = d.horizontal ? p.x : p.z;
          const across = d.horizontal ? p.z : p.x;
          if (!p.docked && Math.abs(across - d.line) < DRONES.radius && along > d.a && along < d.b) expect(open[k], `${f.kind} through the ${d.room} door at ${(t / 1000).toFixed(1)} s`).toBeGreaterThan(0.9);
        });
      }
    }
  });

  it("does each job at the target itself: the mist lands on the plants and the scan and the hologram meet their item", () => {
    for (const f of FLIGHTS) {
      for (const w of f.works) {
        const view = { dock: f.drone, docked_at: 0, flight: flightOf(f) };
        const p = poseAt(view, (w.start + w.end) / 2, true);
        const reachM = Math.hypot(w.aim[0] - p.x, w.aim[1] - p.z);
        const drop = p.y - w.aim[2];
        if (w.kind === "mist") {
          expect(reachM, `${f.kind}: the mist travels ${reachM.toFixed(2)} m sideways`).toBeLessThanOrEqual(0.7);
          expect(drop).toBeGreaterThan(0.4);
        }
        if (w.kind === "scan" || w.kind === "hologram") expect(reachM, `${f.kind}: ${w.kind} ${reachM.toFixed(2)} m away`).toBeLessThanOrEqual(1.2);
      }
    }
  });
});
