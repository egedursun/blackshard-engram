import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildCtx } from "../../src/anim/actor";
import { CAMERA_HEADING } from "../../src/anim/kits/kit";
import { GREENHOUSE_KITS } from "../../src/anim/kits/greenhouse";
import { GARDEN_GRABS, toolsOut } from "../../src/anim/kits/greenhouse/moves";
import type { MoveDef } from "../../src/anim/kits/types";
import { cutSeconds } from "../../src/anim/play";
import { copiesOf } from "../../src/anim/spots";
import { BASKET_SLOTS, PLANTS, TOP, VASE_SLOTS, WATER, gardenOf, gardenParam, plantAt, restingGarden, wiltOf } from "../../src/garden/catalog";
import { gardenLayer, gardenParts } from "../../src/garden/layer";
import { GROWTH, plantParts } from "../../src/garden/plants";
import { heldLayer } from "../../src/fx/held";
import { buildLive, emptyFx } from "../../src/fx/live";
import { house, overlaps, type Box } from "../../src/house";
import { itemPlacements } from "../../src/items/catalog";
import { DECOR, TOOLS, stationGeo } from "../../src/items/greenhouse";
import { angleGap, obstacleYaw } from "../../src/items/place";
import { findPath, isFree, makeGrid } from "../../src/anim/planner";
import { houseBlockers } from "../../src/nav";
import { houseBounds } from "../../src/house";
import { greenhouseShell } from "../../src/scene/greenhouse";
import { FACE_VIEW } from "../../src/scene/face";
import { intersects, obbFrom } from "../obb";
import { bodiesFor, itemsFor, runFor, solidsOf, staticSolids } from "./harness";
import { QUALITY, quality } from "./quality";
import { VIEW, seen, staged } from "./view";

const MOVES: MoveDef[] = GREENHOUSE_KITS.flatMap((k) => k.moves);
const D = 180 / Math.PI;
const PLACE = 0.04;
const PROP_TOUCH = 0.004;
const ACCESS = 0.8;
const ACCESS_PIECES = ["saksi tezgahi", "fide rafi", "alet dolabi", "bahce muslugu", "alet askisi"];
const SOFT = /^gh_(tool\.|soil|bed\.mulch)/;
const HOUR = 3_600_000;
const HOLDER = /^prop\.gh_(shears|trowel)\/gh_rack\.crock$|^prop\.gh_trowel\/gh_pot\.body$/;

describe("greenhouse catalog", () => {
  it("lists the twelve plants of the spec in order, each on its own station", () => {
    expect(PLANTS.map((p) => p.id)).toEqual(["domates", "cilek", "biber", "marul", "nane", "feslegen", "lale", "aycicegi", "limon", "gul", "orkide", "kaktus"]);
    PLANTS.forEach((p, i) => expect(p.item).toBe(`plant_bed_${i + 1}`));
  });

  it("drains the water over real time and shows drooping then yellowing, and never more", () => {
    const now = 1_000 * HOUR;
    expect(wiltOf(now, now)).toBe(0);
    const droop = WATER.drain_ms * (1 - WATER.droop_below / WATER.full);
    const yellow = WATER.drain_ms * (1 - WATER.wilt_below / WATER.full);
    expect(wiltOf(now - droop + HOUR, now)).toBe(0);
    expect(wiltOf(now - droop - HOUR, now)).toBe(1);
    expect(wiltOf(now - yellow - HOUR, now)).toBe(2);
    expect(wiltOf(now - 100 * WATER.drain_ms, now)).toBe(2);
  });

  it("turns the server view into what the screen draws and keeps only the newest picks", () => {
    const now = 500 * HOUR;
    const g = gardenOf({ plants: [{ id: "domates", stage: 9, watered_at: now }, { id: "nope", stage: 1, watered_at: now }], vase: ["gul", "x", ...Array(VASE_SLOTS).fill("lale")], basket: ["limon", ...Array(BASKET_SLOTS).fill("cilek")] }, now);
    expect(g.plants).toEqual([{ id: "domates", stage: TOP, wilt: 0 }]);
    expect(g.vase).toEqual(Array(VASE_SLOTS).fill("lale"));
    expect(g.basket).toEqual(Array(BASKET_SLOTS).fill("cilek"));
    const shot = gardenParam("?garden=all:1,domates:3:2&vase=gul,lale&basket=domates")!;
    expect(shot.plants.find((p) => p.id === "domates")).toEqual({ id: "domates", stage: 3, wilt: 2 });
    expect(shot.plants.filter((p) => p.id !== "domates").every((p) => p.stage === 1 && p.wilt === 0)).toBe(true);
    expect([shot.vase, shot.basket]).toEqual([["gul", "lale"], ["domates"]]);
    expect(gardenParam("?t=1")).toBeNull();
  });
});

describe("greenhouse plants", () => {
  const bed = { rx: 0.7, rz: 0.36 };
  const top = (parts: ReturnType<typeof plantParts>) => {
    const b = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const p of parts) {
      const pos = p.geo.getAttribute("position");
      for (let i = 0; i < pos.count; i += 7) b.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(p.m));
    }
    return b.max.y;
  };
  const yellow = (parts: ReturnType<typeof plantParts>) => parts.reduce((a, p) => a + (p.color.r > p.color.g * 0.9 ? 1 : 0), 0) / parts.length;

  it("draws every plant at every growth stage, taller as it grows, with fruit or flowers only at the top stage", () => {
    expect(GROWTH.length).toBe(TOP + 1);
    for (const p of PLANTS) {
      const stages = GROWTH.map((_, s) => plantParts(p.id, s, 0, bed));
      for (const [s, parts] of stages.entries()) expect(parts.length, `${p.id} ${s}`).toBeGreaterThan(0);
      expect(stages[2].length, p.id).toBeGreaterThan(stages[0].length);
      expect(top(stages[2]), p.id).toBeGreaterThanOrEqual(top(stages[0]));
      expect(stages[TOP].length, p.id).toBeGreaterThan(stages[1].length);
    }
  });

  it("droops and yellows an unwatered plant without it ever disappearing", () => {
    for (const p of PLANTS) {
      const fresh = plantParts(p.id, 2, 0, bed);
      const dry = plantParts(p.id, 2, 2, bed);
      expect(dry.length, p.id).toBeGreaterThan(0);
      expect(top(dry), p.id).toBeLessThanOrEqual(top(fresh) + 1e-6);
      expect(yellow(dry), p.id).toBeGreaterThan(yellow(fresh));
    }
  });
});

describe("greenhouse display", () => {
  it("draws every plant, the vase and the basket in at most two meshes", () => {
    const layer = gardenLayer();
    const state = { ...restingGarden(), vase: ["gul", "lale", "orkide"], basket: ["domates", "limon"] };
    layer.set(state);
    expect(layer.stats().meshes).toBeLessThanOrEqual(2);
    layer.group.traverse((o) => expect((o as THREE.Light).isLight).toBeFalsy());
    const parts = gardenParts(state);
    const pots = PLANTS.filter((p) => p.station === "pot").length;
    expect(parts.length).toBe(PLANTS.length + pots + 2);
    const empty = gardenParts({ ...state, vase: [] });
    expect(empty.length).toBe(PLANTS.length + pots + 1);
    const before = layer.stats().key;
    layer.set(state);
    expect(layer.stats().key).toBe(before);
    layer.set({ ...state, plants: state.plants.map((p) => ({ ...p, wilt: 2 })) });
    expect(layer.stats().key).not.toBe(before);
  });

  it("puts each plant on its own station in station order", () => {
    const copies = itemPlacements().filter((p) => p.kind === "plant_bed");
    expect(copies.map((c) => c.id)).toEqual(PLANTS.map((p) => p.item));
    for (const c of copies) expect(stationGeo(plantAt(c.id)!.id, c.w, c.d).soil.y).toBeGreaterThan(0.4);
  });
});

const GREENHOUSE_ROOM_ID = "sera";

function greenhouseDecor() {
  const r = house.rooms[GREENHOUSE_ROOM_ID];
  return house.obstacles.filter((o) => o.box[0] >= r.x - 1e-6 && o.box[2] <= r.x + r.w + 1e-6 && o.box[1] >= r.y - 1e-6 && o.box[3] <= r.y + r.h + 1e-6);
}

describe("greenhouse room kit", () => {
  const room = house.rooms[GREENHOUSE_ROOM_ID];

  it("is a 12 m square with every piece inside it", () => {
    expect([room.w, room.h]).toEqual([12, 12]);
    const inside = (b: Box) => b[0] >= room.x - 1e-6 && b[1] >= room.y - 1e-6 && b[2] <= room.x + room.w + 1e-6 && b[3] <= room.y + room.h + 1e-6;
    for (const i of house.items.filter((x) => x.room === GREENHOUSE_ROOM_ID)) expect(inside(i.box), i.id).toBe(true);
    for (const o of greenhouseDecor()) expect(inside(o.box), o.name).toBe(true);
  });

  it("reaches every stand from the door", () => {
    const grid = makeGrid(houseBounds(), houseBlockers(), house.actor_radius, house.grid);
    const door = { x: room.x + room.w / 2, y: room.y + 0.4 };
    expect(isFree(grid, door)).toBe(true);
    for (const i of house.items.filter((x) => x.room === GREENHOUSE_ROOM_ID)) {
      const stand = { x: i.stand[0], y: i.stand[1] };
      expect(isFree(grid, stand), i.id).toBe(true);
      expect(findPath(grid, door, stand), i.id).not.toBeNull();
    }
  });

  it("keeps a clear zone of at least 0.8 m in front of everything that implies access", () => {
    const blockers: { name: string; box: Box }[] = [
      ...house.items.filter((x) => x.room === GREENHOUSE_ROOM_ID).map((i) => ({ name: i.id, box: i.box })),
      ...greenhouseDecor().map((o) => ({ name: o.name, box: o.box })),
      ...house.walls.map((w) => ({ name: "wall", box: w.box })),
    ];
    for (const o of greenhouseDecor().filter((x) => ACCESS_PIECES.includes(x.name))) {
      const yaw = obstacleYaw(o, DECOR[o.name].front);
      const nx = Math.round(Math.sin(yaw));
      const nz = Math.round(Math.cos(yaw));
      const b = o.box;
      const zone: Box = nx > 0 ? [b[2], b[1], b[2] + ACCESS, b[3]] : nx < 0 ? [b[0] - ACCESS, b[1], b[0], b[3]] : nz > 0 ? [b[0], b[3], b[2], b[3] + ACCESS] : [b[0], b[1] - ACCESS, b[2], b[1]];
      const hit = blockers.filter((x) => x.box !== o.box && overlaps(x.box, zone, -0.005)).map((x) => x.name);
      expect(hit, o.name).toEqual([]);
    }
    for (const i of house.items.filter((x) => x.item === "plant_bed")) {
      const zone: Box = [i.box[0], i.box[1] - ACCESS, i.box[2], i.box[1]];
      expect(blockers.filter((x) => x.name !== i.id && overlaps(x.box, zone, -0.005)).map((x) => x.name), i.id).toEqual([]);
    }
  });

  it("works every station from its north side, facing the camera across the bed", () => {
    for (const s of copiesOf("plant_bed")) {
      const i = house.items.find((x) => x.id === s.id)!;
      expect(i.stand[1] < i.box[1] && i.pose[1] < i.box[1], s.id).toBe(true);
      expect(angleGap(s.poseLook, CAMERA_HEADING), s.id).toBeLessThanOrEqual(FACE_VIEW.angle);
    }
  });

  it("builds a glass shell with a gabled roof in a handful of draws and no lights", () => {
    const shell = greenhouseShell(room, [{ side: "top", a: room.x + 5.3, b: room.x + 6.7 }]);
    expect(shell.children.length).toBeLessThanOrEqual(8);
    shell.traverse((o) => expect((o as THREE.Light).isLight).toBeFalsy());
    const glass = shell.getObjectByName("greenhouse.glass") as THREE.Mesh;
    const roof = shell.getObjectByName("greenhouse.roof") as THREE.Mesh;
    expect((glass.material as THREE.Material).transparent && (roof.material as THREE.Material).transparent).toBe(true);
    roof.geometry.computeBoundingBox();
    expect(roof.geometry.boundingBox!.max.y).toBeGreaterThan(3.5);
  });
});

describe("greenhouse moves", () => {
  for (const m of MOVES) {
    it(`${m.id} meets the motion and staging rules on both bodies`, () => {
      const problems: string[] = [];
      const item = itemsFor(m)[0];
      for (const body of bodiesFor(m)) {
        const q = quality(m, item, body);
        problems.push(...q.limits.map((x) => `${body}: ${x}`), ...q.squats.map((x) => `${body}: ${x}`));
        if (m.facing !== "free" && q.facing > QUALITY.facing) problems.push(`${body}: faces ${(q.facing * D).toFixed(0)}° away from the camera on average`);
        if (q.frames > 0 && q.occluded / q.frames > QUALITY.face) problems.push(`${body}: face hidden in ${q.occluded} of ${q.frames} loop frames`);
        if (q.seam > QUALITY.seam) problems.push(`${body}: loop seam jumps ${q.seam.toFixed(3)} m`);
        const s = seen(m, item, body);
        if (staged(m) && s.frames && s.away > FACE_VIEW.glance + 1e-6) problems.push(`${body}: face away from the camera for ${s.away.toFixed(2)} s`);
        const v = seen(m, item, body, true);
        if (v.frames && v.hidden / v.frames > VIEW.hidden) problems.push(`${body}: head and torso hidden behind the item in ${v.hidden} of ${v.frames} loop frames`);
      }
      expect(problems).toEqual([]);
    });

    it(`${m.id} keeps its held props out of the furniture and its own station`, () => {
      const hits = new Map<string, number>();
      for (const item of itemsFor(m).filter((_, i) => i % 3 === 0)) {
        const run = runFor(m, item, { loops: 1 });
        const s = run.spot!;
        const live = buildLive(s.place);
        const statics = staticSolids([s.box[0] - 1, s.box[1] - 1, s.box[2] + 1, s.box[3] + 1], new Set(live.owners));
        const held = heldLayer();
        for (let t = 0; t <= run.end; t += 1 / 15) {
          const af = run.actor.at(t);
          held.update(af);
          held.group.updateMatrixWorld(true);
          const st = af.items.find((x) => x.id === live.id);
          live.update(st ? { ...st, time: t } : emptyFx(t));
          const own = solidsOf(live.root).filter((x) => !SOFT.test(x.name) && !x.name.startsWith("fx."));
          held.group.children.forEach((o) => {
            if (!o.visible) return;
            o.traverse((c) => {
              const mesh = c as THREE.Mesh;
              if (!mesh.isMesh || !mesh.visible || mesh.name.startsWith("fx.")) return;
              const box = obbFrom(mesh.geometry, mesh.matrixWorld);
              const shrunk = { ...box, half: box.half.map((h) => Math.max(0, h - PROP_TOUCH)) };
              for (const x of [...statics, ...own]) {
                if (x.name === "floor") continue;
                if (HOLDER.test(`${o.name}/${x.name}`)) continue;
                const key = `${item} ${o.name} x ${x.name}`;
                if (intersects(shrunk, x.obb) && !hits.has(key)) hits.set(key, t);
              }
            });
          });
        }
      }
      expect([...hits].map(([k, t]) => `${k} at ${t.toFixed(2)}`)).toEqual([]);
    });

    it(`${m.id} cut exits step back to the cart and the tool goes back on it`, () => {
      const item = itemsFor(m)[0];
      const problems: string[] = [];
      const tools = GARDEN_GRABS[m.id].map((g) => g.tool);
      for (const at of [m.enter * 0.8, m.enter + m.loop * 0.5]) {
        const run = runFor(m, item, { stop: at, cut: true });
        const stand = copiesOf("plant_bed").find((s) => s.id === item)!.stand;
        const got = run.actor.at(at + cutSeconds(m) + 0.02);
        if (Math.hypot(got.x - stand.x, got.y - stand.y) > PLACE) problems.push(`cut ${at.toFixed(2)} ends ${Math.hypot(got.x - stand.x, got.y - stand.y).toFixed(2)} m from the cart`);
        const later = run.actor.at(at + cutSeconds(m) + 0.6);
        if (Math.hypot(later.x - got.x, later.y - got.y) > 0.01) problems.push(`cut ${at.toFixed(2)} still moves after the exit`);
        const st = got.items.find((x) => x.id === item);
        const out = toolsOut(st ?? emptyFx(0));
        for (const t of tools) if ((out.get(t) ?? 0) > 0.01) problems.push(`cut ${at.toFixed(2)}: ${t} not back on the cart`);
        if (got.held.some((h) => h.opacity > 0.01)) problems.push(`cut ${at.toFixed(2)}: still holding ${got.held.map((h) => h.kind).join(",")}`);
      }
      expect(problems).toEqual([]);
    });

    it(`${m.id} takes its tools from the cart, hides them there while it works and puts them back`, () => {
      const item = itemsFor(m)[0]!;
      const run = runFor(m, item, { loops: 1 });
      const tools = GARDEN_GRABS[m.id].map((g) => g.tool);
      const at = (t: number) => toolsOut(run.actor.at(t).items.find((x) => x.id === item) ?? emptyFx(t));
      for (const t of tools) {
        expect(at(0.1).get(t), t).toBe(0);
        expect(at(m.enter + m.loop * 0.5).get(t), t).toBe(1);
        expect(at(m.enter + m.loop).get(t) ?? 0, t).toBe(1);
        expect(at(run.end).get(t) ?? 0, t).toBe(0);
      }
      const last = run.actor.at(run.end - 0.05);
      expect(last.held.filter((h) => h.opacity > 0.01).map((h) => h.kind)).toEqual([]);
      const live = buildLive(copiesOf("plant_bed")[0].place);
      for (const t of TOOLS) expect(live.parts(`gh_tool.${t}`).length, t).toBeGreaterThan(0);
      const ctx = buildCtx(m, item, { x: 0, y: 0, heading: 0 }, null, false);
      expect(ctx.spot?.id).toBe(item);
    });
  }
});
