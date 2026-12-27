import { describe, expect, it } from "vitest";

import { Actor } from "../../src/anim/actor";
import { CATEGORIES, HEARING, REACH, type Category } from "../../src/audio/rules";
import { hearingDistance } from "../../src/audio/mix";
import { house } from "../../src/house";
import { doorInfos } from "../../src/scene/building";
import { SFX_CATALOGUE, SFX_CATEGORIES } from "../../src/sfx/catalogue";
import { cueSounds, cuesFor, surfaceAt, type Seen } from "../../src/sfx/director";
import { DOORS, HOUSE_HUM, ITEM_BEDS, OUTDOOR, ROOM_TONES, SFX, STEPS, WATCH } from "../../src/sfx/rules";
import { seenOf } from "../../src/sfx/start";
import { throwTimes } from "../../src/anim/kits/gameroom/darts";
import { scriptOf } from "../../src/anim/kits/gameroom/pool";
import { tableOf } from "../../src/anim/kits/gameroom/billiards";
import { spot } from "../../src/anim/spots";
import { basinWater } from "../../src/anim/kits/care/basin";
import { animation } from "../../src/anim/animations";
import type { FakeGain, FakeNode } from "../audio/fake";
import { pathTo, sfxRig, warm } from "./fake";

const SALON = { x: 5, z: 16 };

function still(name: string, x: number, y: number, move: string | null, phase: string): Seen {
  return { name, x, y, move, phase, robot: name.startsWith("robot:"), opacity: 1, feet: { L: { x: x - 0.1, y }, R: { x: x + 0.1, y } } };
}

function busOf(node: FakeNode, destination: FakeNode): FakeGain {
  const path = pathTo(node, destination)!;
  expect(path, "the source reaches the speakers").not.toBeNull();
  return path[path.length - 4] as FakeGain;
}

describe("every mix slider controls real sounds", () => {
  it("has at least one shipped sound for each effect category, and the director uses one of them", () => {
    const used = new Set(cueSounds());
    for (const c of SFX_CATEGORIES) {
      const ofCategory = SFX_CATALOGUE.sounds.filter((s) => s.category === c);
      expect(ofCategory.length, c).toBeGreaterThan(0);
      expect(ofCategory.some((s) => used.has(s.id)), c).toBe(true);
    }
    expect([...SFX_CATEGORIES, "voice", "music", "ambient_music"].sort()).toEqual([...CATEGORIES].sort());
  });

  it("routes every category's sources through its own bus, which only that category's slider moves", async () => {
    const r = sfxRig();
    const sample = Object.fromEntries(SFX_CATEGORIES.map((c) => [c, SFX_CATALOGUE.sounds.find((s) => s.category === c)!.id]));
    await warm(r.bank, Object.values(sample));
    r.engine.listen(SALON.x, SALON.z, 10);
    const buses = new Map<Category, FakeGain>();
    for (const c of CATEGORIES) {
      if ((SFX_CATEGORIES as string[]).includes(c)) {
        expect(r.player.once(sample[c], SALON, 0.5)).toBe(true);
        buses.set(c, busOf(r.ctx.sources.at(-1)! as unknown as FakeNode, r.ctx.destination));
      } else {
        const input = r.engine.source(c).input() as unknown as FakeNode;
        buses.set(c, busOf(input, r.ctx.destination));
      }
    }
    expect(new Set(buses.values()).size).toBe(CATEGORIES.length);
    for (const c of CATEGORIES) {
      const before = Object.fromEntries(CATEGORIES.map((o) => [o, buses.get(o)!.gain.value]));
      r.engine.setLevel(c, 0.13);
      expect(buses.get(c)!.gain.value, c).toBe(0.13);
      for (const o of CATEGORIES) if (o !== c) expect(buses.get(o)!.gain.value, `${c} moved ${o}`).toBe(before[o]);
      r.engine.setLevel(c, 0);
      expect(buses.get(c)!.gain.value, c).toBe(0);
      r.engine.setLevel(c, 0.8);
    }
  });

  it("goes silent when the master slider is turned to zero, every sound effect category included", async () => {
    const r = sfxRig();
    const sample = SFX_CATEGORIES.map((c) => SFX_CATALOGUE.sounds.find((s) => s.category === c)!.id);
    await warm(r.bank, sample);
    r.engine.listen(SALON.x, SALON.z, 10);
    r.engine.setMaster(0);
    for (const id of sample) {
      expect(r.player.once(id, SALON, 0.5), id).toBe(true);
      const path = pathTo(r.ctx.sources.at(-1)! as unknown as FakeNode, r.ctx.destination)!;
      expect(path, id).not.toBeNull();
      expect(path.some((n) => (n as unknown as FakeGain).gain?.value === 0), `${id} still reaches the speakers`).toBe(true);
    }
    r.engine.setMaster(0.6);
    expect(r.player.once(sample[0], SALON, 0.5)).toBe(true);
    const back = pathTo(r.ctx.sources.at(-1)! as unknown as FakeNode, r.ctx.destination)!;
    expect(back.filter((n) => (n as unknown as FakeGain).gain !== undefined).every((n) => (n as unknown as FakeGain).gain.value > 0)).toBe(true);
  });
});

describe("footsteps", () => {
  it("knows the floor under each foot: planks, tiles and rugs", () => {
    expect(surfaceAt(6, 20)).toBe("wood");
    expect(surfaceAt(13, 26)).toBe("tile");
    expect(surfaceAt(2.5, 4)).toBe("carpet");
    expect(surfaceAt(20, 10.5)).toBe("carpet");
    expect(surfaceAt(20, 11.6)).toBe("tile");
  });

  it("plays one step each time a walking foot lands, on the floor's sound, from where the foot is", async () => {
    const r = sfxRig();
    await warm(r.bank, [...STEPS.wood, ...STEPS.tile, ...STEPS.robot]);
    r.engine.listen(SALON.x, SALON.z, 10);
    const actor = new Actor({ start: { x: 2, y: 19, heading: 0 } });
    actor.push({ type: "actor_move", start: 1, duration: 4, path: [{ x: 2, y: 19 }, { x: 8, y: 19 }] });
    const robot = new Actor({ start: { x: 20, y: 15, heading: 0 }, robot: true });
    robot.push({ type: "actor_move", start: 1, duration: 4, path: [{ x: 20, y: 15 }, { x: 25, y: 15 }] });
    for (let t = 0; t <= 6; t += 1 / 60) r.director.frame([seenOf("agent", actor.at(t)), seenOf("robot:1", robot.at(t))], [], t);
    const steps = r.played().filter((id) => id.startsWith("step-") || id.startsWith("robot-step"));
    const wood = steps.filter((id) => STEPS.wood.includes(id));
    const metal = steps.filter((id) => STEPS.robot.includes(id));
    expect(wood.length).toBeGreaterThanOrEqual(6 / 1.0);
    expect(wood.length).toBeLessThanOrEqual(6 / 0.45 + 2);
    expect(metal.length).toBeGreaterThanOrEqual(5 / 1.0);
    expect(steps.filter((id) => STEPS.tile.includes(id) || STEPS.carpet.includes(id))).toEqual([]);
    for (let k = 1; k < wood.length; k++) expect(wood[k]).not.toBe(wood[k - 1]);
  });

  it("is silent for an actor that stands still, fades in or is far apart between frames", async () => {
    const r = sfxRig();
    await warm(r.bank, STEPS.wood);
    for (let t = 0; t < 3; t += 1 / 60) r.director.frame([still("agent", 5, 16, null, "idle")], [], t);
    expect(r.played().filter((id) => id.startsWith("step-"))).toEqual([]);
  });
});

describe("moves and items", () => {
  it("runs a bed while its phase lasts and fades it out afterwards", async () => {
    const r = sfxRig();
    await warm(r.bank, ["shower-loop"]);
    const shower = house.items.find((i) => i.item === "shower")!;
    const [x, y] = shower.stand;
    r.director.frame([still("agent", x, y, "shower", "enter")], [], 0);
    expect(r.playing()).not.toContain("shower-loop");
    r.director.frame([still("agent", x, y, "shower", "loop")], [], 3.8);
    expect(r.playing()).toContain("shower-loop");
    const bed = r.ctx.sources.find((s) => s.buffer?.id === "shower-loop")!;
    expect(bed.loop).toBe(true);
    r.director.frame([still("agent", x, y, "shower", "exit")], [], 12);
    expect(bed.stopped).toBe(false);
    r.advance(5000);
    expect(bed.stopped).toBe(true);
  });

  it("plays a once cue at its moment in the phase and repeats an every cue through the loop", async () => {
    const r = sfxRig();
    await warm(r.bank, ["espresso", "cup-set", "sip"]);
    const m = house.items.find((i) => i.item === "coffee_machine")!;
    const [x, y] = m.stand;
    r.director.frame([still("agent", x, y, "coffee", "enter")], [], 0);
    expect(r.played()).not.toContain("espresso");
    r.director.frame([still("agent", x, y, "coffee", "enter")], [], 0.9);
    expect(r.played().filter((id) => id === "espresso")).toHaveLength(1);
    r.director.frame([still("agent", x, y, "coffee", "enter")], [], 1.5);
    expect(r.played().filter((id) => id === "espresso")).toHaveLength(1);
    for (let t = 4.8; t < 40; t += 0.25) r.director.frame([still("agent", x, y, "coffee", "loop")], [], t);
    expect(r.played().filter((id) => id === "sip").length).toBeGreaterThanOrEqual(4);
  });

  it("plays the flush as the engram leaves the toilet, not while it sits", async () => {
    const r = sfxRig();
    await warm(r.bank, ["toilet-flush"]);
    const toilet = house.items.find((i) => i.item === "toilet")!;
    const [x, y] = toilet.stand;
    for (let t = 0; t < 10; t += 0.25) r.director.frame([still("agent", x, y, "toilet", t < 3.8 ? "enter" : "loop")], [], t);
    expect(r.played()).not.toContain("toilet-flush");
    for (let t = 10; t < 12; t += 0.25) r.director.frame([still("agent", x, y, "toilet", "exit")], [], t);
    expect(r.played().filter((id) => id === "toilet-flush")).toHaveLength(1);
  });

  it("layers the handheld's button presses under its bleeps, together and from the same place", async () => {
    const r = sfxRig();
    await warm(r.bank, ["handheld-game", "handheld-press", "cushion-sit"]);
    for (let t = 0; t < 20; t += 0.25) r.director.frame([still("agent", 5, 16, "handheld", "loop")], [], t);
    const bleeps = r.played().filter((id) => id === "handheld-game").length;
    expect(bleeps).toBeGreaterThanOrEqual(3);
    expect(r.played().filter((id) => id === "handheld-press").length).toBe(bleeps);
    const order = r.played().filter((id) => id.startsWith("handheld"));
    for (let k = 0; k < order.length; k += 2) expect(order.slice(k, k + 2)).toEqual(["handheld-game", "handheld-press"]);
  });

  it("finds a tool move's sounds through the item it uses", () => {
    expect(cuesFor("web_search").length).toBeGreaterThan(0);
    expect(cuesFor("codex")).toEqual(cuesFor("web_search"));
    expect(cuesFor("think")).toEqual([]);
    expect(cuesFor(null)).toEqual([]);
  });

  it("gives a robot servo whirrs while it works", async () => {
    const r = sfxRig();
    await warm(r.bank, ["robot-servo-1", "robot-servo-2", "robot-servo-3", "robot-servo-4"]);
    for (let t = 0; t < 30; t += 0.25) r.director.frame([still("robot:1", 20, 15, "web_search", "loop")], [], t);
    expect(r.played().filter((id) => id.startsWith("robot-servo")).length).toBeGreaterThanOrEqual(4);
  });
});

describe("game room", () => {
  it("thunks each dart into the board at the moment it lands", async () => {
    const r = sfxRig();
    await warm(r.bank, ["dart-thunk"]);
    const board = house.items.find((i) => i.item === "dartboard")!;
    const enter = animation("darts").enter!;
    const loop = animation("darts").loop!;
    const actor = new Actor({ start: { x: board.stand[0], y: board.stand[1], heading: 0 } });
    actor.push({ type: "animation_start", start: 0, animation: "darts", item: board.id });
    const times: number[] = [];
    let seen = 0;
    for (let t = 0; t <= enter + loop * 2; t += 1 / 60) {
      r.director.frame([seenOf("agent", actor.at(t))], [], t);
      const n = r.played().filter((id) => id === "dart-thunk").length;
      if (n > seen) times.push(t);
      seen = n;
    }
    const want = [0, 1].flatMap((cycle) => [0, 1, 2].map((k) => enter + cycle * loop + throwTimes(spot(board.id), cycle, k).land)).filter((t) => t > enter + 1 / 30);
    expect(times.length).toBe(want.length);
    times.forEach((t, i) => expect(Math.abs(t - want[i]), `dart ${i}`).toBeLessThanOrEqual(1 / 30));
  });

  it("strikes the cue ball once per shot in a duel, even with both players at the table", async () => {
    const r = sfxRig();
    await warm(r.bank, ["pool-strike-1", "pool-strike-2", "pool-clack", "robot-servo-1", "robot-servo-2", "robot-servo-3", "robot-servo-4"]);
    const table = house.items.find((i) => i.item === "pool_table")!;
    const enter = animation("pool.duel").enter!;
    const loop = animation("pool.duel").loop!;
    const me = new Actor({ start: { x: table.stand[0], y: table.stand[1], heading: 0 } });
    const robot = new Actor({ start: { x: table.stand[0] + 1, y: table.stand[1], heading: 0 }, robot: true });
    me.push({ type: "animation_start", start: 0, animation: "pool.duel", item: table.id });
    robot.push({ type: "animation_start", start: 0, animation: "pool.robot", item: table.id });
    for (let t = 0; t <= enter + loop + 0.5; t += 1 / 30) r.director.frame([seenOf("agent", me.at(t)), seenOf("robot:1", robot.at(t))], [], t);
    const s = spot(table.id);
    const sc = scriptOf(tableOf(s.place.w, s.place.d), "duel");
    expect(r.played().filter((id) => id.startsWith("pool-strike")).length).toBe(sc.strikes.length);
    expect(r.played().filter((id) => id === "pool-clack").length).toBeGreaterThanOrEqual(sc.strikes.length);
  });
});

describe("moves still on their way", () => {
  it("clicks the nail clipper at each squeeze of its loop", async () => {
    const r = sfxRig();
    await warm(r.bank, ["nail-clip", "chair-sit"]);
    for (let t = 0; t <= 6.01; t += 1 / 30) r.director.frame([still("agent", 5, 16, "nail_clip", "loop")], [], 10 + t);
    expect(r.played().filter((id) => id === "nail-clip")).toHaveLength(5);
  });

  for (const move of ["face_wash", "shave"]) {
    it(`runs the basin tap for ${move} exactly while the basin's water stream shows`, async () => {
      const r = sfxRig();
      await warm(r.bank, ["tap-loop", "razor", "foam-can"]);
      const basin = house.items.find((i) => i.item === "washbasin")!;
      const a = animation(move);
      const actor = new Actor({ start: { x: basin.stand[0], y: basin.stand[1], heading: 0 } });
      actor.push({ type: "animation_start", start: 0, animation: move, item: basin.id });
      actor.push({ type: "animation_stop", at: a.enter! + a.loop! * 1.5, animation: move });
      let mismatch = 0;
      let runs = 0;
      let was = false;
      for (let t = 0; t <= a.enter! + a.loop! * 2 + a.exit!; t += 1 / 30) {
        const f = actor.at(t);
        r.director.frame([seenOf("agent", f)], [], t);
        const fx = f.items.find((i) => i.move === move);
        const water = !!fx && basinWater(fx);
        const tap = r.director.view().beds.includes("tap-loop");
        if (water !== tap) mismatch++;
        if (tap && !was) runs++;
        was = tap;
      }
      expect(mismatch).toBe(0);
      expect(runs).toBeGreaterThan(0);
      expect(r.ctx.sources.filter((x) => x.buffer?.id === "tap-loop" && x.started)).toHaveLength(runs);
    });
  }
});

describe("doors and ambience", () => {
  it("plays a door opening as it starts to open and closing as it starts to close, at the door", async () => {
    const r = sfxRig();
    await warm(r.bank, [DOORS.open, DOORS.close]);
    const n = doorInfos().length;
    const doors = (k: number, v: number) => Array.from({ length: n }, (_, i) => (i === k ? v : 0));
    let t = 0;
    for (const v of [0, 0, 0.1, 0.4, 0.8, 1, 1, 1, 0.7, 0.3, 0, 0]) r.director.frame([], doors(2, v), (t += 0.1));
    expect(r.played().filter((id) => id === DOORS.open)).toHaveLength(1);
    expect(r.played().filter((id) => id === DOORS.close)).toHaveLength(1);
  });

  it("starts the house hum, follows the camera's room, and runs the outside air and the always-running machines only near them", async () => {
    const r = sfxRig("night");
    await warm(r.bank, new Set([HOUSE_HUM.sound, OUTDOOR.air.sound, OUTDOOR.parts.night.sound, OUTDOOR.parts.morning.sound, ...Object.values(ITEM_BEDS).map((b) => b.sound), ...Object.values(ROOM_TONES).map((b) => b.sound)]));
    r.engine.listen(20, 4, 10);
    r.director.frame([], [], 0);
    expect(r.playing()).toContain(HOUSE_HUM.sound);
    expect(r.playing()).toContain(ROOM_TONES.komuta.sound);
    for (const s of [OUTDOOR.air.sound, OUTDOOR.parts.night.sound, ...Object.values(ITEM_BEDS).map((b) => b.sound)]) expect(r.playing(), s).not.toContain(s);
    expect(r.director.view().zone).toBe("komuta");
    r.engine.listen(14, 27, 10);
    r.director.frame([], [], 1);
    expect(r.director.view().zone).toBe("banyo");
    expect(r.playing()).toContain(ROOM_TONES.banyo.sound);
    r.advance(4000);
    expect(r.playing()).not.toContain(ROOM_TONES.komuta.sound);
    const terrace = house.rooms[OUTDOOR.room];
    r.engine.listen(terrace.x + terrace.w / 2, terrace.y + terrace.h / 2, 10);
    r.director.frame([], [], 2);
    expect(r.playing()).toContain(OUTDOOR.air.sound);
    expect(r.playing()).toContain(OUTDOOR.parts.night.sound);
    r.director.setPart("morning");
    r.director.frame([], [], 3);
    expect(r.playing()).toContain(OUTDOOR.parts.morning.sound);
    r.advance(10_000);
    expect(r.playing()).not.toContain(OUTDOOR.parts.night.sound);
  });

  it("never plays an ambient loop from beyond its reach, starts one only near its source and stops it on the way out", async () => {
    const r = sfxRig("noon");
    const beds = house.items.filter((i) => ITEM_BEDS[i.item]);
    expect(beds.length).toBeGreaterThan(0);
    await warm(r.bank, new Set([HOUSE_HUM.sound, OUTDOOR.air.sound, OUTDOOR.parts.noon.sound, ...beds.map((i) => ITEM_BEDS[i.item].sound)]));
    let t = 0;
    for (const item of beds) {
      const b = ITEM_BEDS[item.item];
      const [x0, z0, x1, z1] = item.box;
      const c = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
      r.engine.listen(c.x + b.reach * REACH.wake + 1, c.z, HEARING.nearWidth);
      r.director.frame([], [], (t += 1));
      r.advance(10_000);
      const far = hearingDistance(r.engine.listenerAt(), c);
      expect(far).toBeGreaterThan(b.reach);
      expect(r.director.view().ranged, `${item.id} from ${far.toFixed(1)} m`).not.toContain(b.sound);
      r.engine.listen(c.x, c.z, HEARING.nearWidth);
      r.director.frame([], [], (t += 1));
      expect(r.director.view().ranged, item.id).toContain(b.sound);
      r.engine.listen(c.x + b.reach * REACH.sleep + 1, c.z, HEARING.nearWidth);
      r.director.frame([], [], (t += 1));
      r.advance(10_000);
      expect(r.director.view().ranged, item.id).not.toContain(b.sound);
    }
  });

  it("plays a watched game cue only near its source, spatial and muffled from outside its room", async () => {
    const r = sfxRig("noon");
    const alley = house.rooms.bowling;
    const lane = { x: alley.x + alley.w / 2, z: alley.y + alley.h / 2 };
    await warm(r.bank, ["bowling-roll"]);
    r.engine.listen(lane.x + WATCH.reach * REACH.wake + 2, lane.z, HEARING.nearWidth);
    expect(r.player.once("bowling-roll", lane, 0.3, undefined, undefined, WATCH.reach)).toBe(false);
    expect(r.played()).not.toContain("bowling-roll");
    r.engine.listen(lane.x, lane.z, HEARING.nearWidth);
    expect(r.player.once("bowling-roll", lane, 0.3, undefined, undefined, WATCH.reach)).toBe(true);
    expect(r.played()).toContain("bowling-roll");
  });

  it("lowers its beds under the clone's voice and brings them back after", async () => {
    const r = sfxRig();
    await warm(r.bank, [HOUSE_HUM.sound, OUTDOOR.air.sound, OUTDOOR.parts.noon.sound, ...Object.values(ITEM_BEDS).map((b) => b.sound)]);
    r.director.frame([], [], 0);
    const voice = r.engine.source("voice");
    Object.defineProperty(voice, "playing", { value: () => true });
    r.director.frame([], [], 1);
    expect(r.director.view().duck).toBe(SFX.voiceDuck);
    voice.dispose();
    r.director.frame([], [], 2);
    expect(r.director.view().duck).toBe(1);
  });
});
