import { describe, expect, it } from "vitest";
import { restoranMealMove } from "../../src/anim/kits/kafe/guest";
import { kafeMealMove, timesOfMove } from "../../src/anim/kits/kafe/times";
import { KAFE_ORDERS, SERVE, TABLE_CLOCK, TABLE_STATES } from "../../src/anim/kits/kafe/plan";
import type { FxState } from "../../src/anim/kits/types";
import type { Box } from "../../src/house";
import { SERVED } from "../../src/items/meals";
import { doorPassers, doorwayActors } from "../../src/scene/doorway";
import { kafeScene } from "../../src/station/kafe";
import { station } from "../../src/station/layout";
import type { VenueLayer } from "../../src/station/venues";
import { DoorCues } from "../../src/station/venues/door-sound";
import { VENUE_DOOR } from "../../src/station/venues/doors";
import { DOORS as DOOR_SOUNDS } from "../../src/sfx/rules";
import { installKafeSokak } from "../restoran/fixture";

// Every doorway of Kafe sokak has sliding leaves on the station's door rule, like the house doors and the airlock:
// open while anyone, the engram or one of the venues' own robots, is in or near the doorway, shut otherwise. No leaf
// ever touches a body in the doorway, and no leaf sweeps into a wall, a piece of furniture or another leaf.
installKafeSokak();
const RATE = 60;
const BODY = 0.25;
const DOORS = ["bar kapi", "kafe kapi", "kafe wc kapi", "restoran bahce kapisi", "restoran kapi"];
const venue = station.venues.find((v) => v.id === "kafe")!;

const overlaps = (a: Box, b: Box, pad = 0) => a[0] < b[2] + pad && b[0] < a[2] + pad && a[1] < b[3] + pad && b[1] < a[3] + pad;
const touches = (b: Box, p: { x: number; y: number }, r: number) => {
  const dx = Math.max(b[0] - p.x, 0, p.x - b[2]);
  const dy = Math.max(b[1] - p.y, 0, p.y - b[3]);
  return Math.hypot(dx, dy) < r;
};
const inDoorway = (b: Box, p: { x: number; y: number }) => touches(b, p, BODY);

function settle(layer: VenueLayer, actors: { x: number; y: number }[], seconds = 3) {
  for (let k = 0; k < seconds * RATE; k++) layer.update?.(k / RATE, 1 / RATE, actors);
}

describe("Kafe sokak's doors", () => {
  it("has sliding leaves in every doorway: the café's shopfront and WC, the restaurant's front and garden doors, the bar's door", () => {
    const layer = kafeScene(venue);
    expect((layer.doors?.() ?? []).map((d) => d.name).sort()).toEqual(DOORS);
    for (const d of layer.doors!()) expect(layer.leaves!().filter((l) => l.door === d.name).length, d.name).toBeGreaterThan(0);
  });

  it("is shut with nobody near, opens for someone in the doorway and shuts again after they go", () => {
    const layer = kafeScene(venue);
    settle(layer, []);
    for (const d of layer.doors!()) expect(d.open, `${d.name} shut`).toBe(0);
    for (const d of layer.doors!()) {
      settle(layer, [d.center]);
      expect(layer.doors!().find((x) => x.name === d.name)!.open, `${d.name} open`).toBe(1);
      for (const l of layer.leaves!().filter((x) => x.door === d.name)) expect(inDoorway(l.box, d.center), `${d.name} leaf clear`).toBe(false);
      settle(layer, []);
      expect(layer.doors!().find((x) => x.name === d.name)!.open, `${d.name} shut again`).toBe(0);
    }
  });

  it("is open whenever someone walks through it at the fastest walking pace, from either side", () => {
    for (const d of kafeScene(venue).doors!()) {
      const along = d.box[2] - d.box[0] >= d.box[3] - d.box[1];
      for (const dir of [-1, 1]) {
        const layer = kafeScene(venue);
        settle(layer, []);
        const speed = 2.0;
        const from = 5;
        const hits: string[] = [];
        let crossed = false;
        for (let k = 0; k <= ((2 * from) / speed) * RATE; k++) {
          const s = -from + (k / RATE) * speed;
          const p = along ? { x: d.center.x, y: d.center.y + dir * s } : { x: d.center.x + dir * s, y: d.center.y };
          layer.update?.(k / RATE, 1 / RATE, [p]);
          if (!inDoorway(d.box, p)) continue;
          crossed = true;
          for (const l of layer.leaves!()) if (touches(l.box, p, BODY)) hits.push(`${d.name} leaf at ${s.toFixed(2)} m`);
        }
        expect(crossed).toBe(true);
        expect(hits.slice(0, 3)).toEqual([]);
      }
    }
  });

  it("lists the venues' robots among the house's door passers", () => {
    const layer = kafeScene(venue);
    layer.update?.(0, 1 / RATE, []);
    expect(doorPassers()).toContain("kafe-sokak");
    const passers = doorwayActors([]);
    for (const r of layer.roots!()) expect(passers.some((p) => p.x === r.x && p.y === r.y), r.id).toBe(true);
  });

  // A table the robot can only reach through the door: the guest is not passed as an actor, so only the robot can
  // open it.
  const cases: [string, string, (door: Box, stand: [number, number]) => boolean, (meal: (typeof SERVED)[number]) => string][] = [
    ["kafe kapi", "cafe_table", (d, s) => s[1] > d[3] + 1, kafeMealMove],
    ["restoran bahce kapisi", "restoran_table", (d, s) => s[0] > d[2] + 1, restoranMealMove],
  ];
  for (const [name, kind, beyond, moveOf] of cases)
    it(`opens ${name} for the robot that carries an order through it, and no leaf touches it in the doorway`, () => {
      TABLE_STATES.clear();
      KAFE_ORDERS.clear();
      const layer = kafeScene(venue);
      const door = layer.doors!().find((d) => d.name === name)!;
      const table = station.items.filter((i) => i.item === kind && beyond(door.box, i.stand)).sort((a, b) => Math.hypot(b.stand[0] - door.center.x, b.stand[1] - door.center.y) - Math.hypot(a.stand[0] - door.center.x, a.stand[1] - door.center.y))[0];
      expect(table).toBeDefined();
      const move = moveOf(SERVED.find((m) => m.id === "omelette")!);
      const T = timesOfMove(move);
      const start = 1;
      const leave = start + T.enter + SERVE.loop.eat;
      const base = { cycle: 0, k: 0, after: 0, lit: 0, flash: 0, lock: 0, actor: null, robot: false, stopped: null, cut: false };
      let through = 0;
      const hits: string[] = [];
      for (let k = 0; k <= (leave + SERVE.exit + 40) * RATE; k++) {
        const t = k / RATE;
        const st = t < start ? null : t < leave ? { ...base, move, phase: t - start < T.enter ? "enter" : "loop", t: t - start < T.enter ? t - start : (t - start - T.enter) % SERVE.loop.eat, started: start, origin: start, time: t } : t < leave + SERVE.exit ? { ...base, move, phase: "exit", t: t - leave, started: start, origin: start, stopped: { phase: "loop", t: 0 }, time: t } : { ...base, move: null, phase: "idle", t: 0, time: t };
        if (st) {
          TABLE_STATES.set(table.id, st as FxState);
          TABLE_CLOCK.time = t;
          TABLE_CLOCK.frame = TABLE_CLOCK.now;
        }
        layer.update?.(t, 1 / RATE, []);
        for (const r of layer.roots!()) {
          if (!inDoorway(door.box, r)) continue;
          through++;
          for (const l of layer.leaves!()) if (touches(l.box, r, BODY)) hits.push(`${r.id} at ${t.toFixed(2)} s`);
        }
      }
      expect(through, `a robot walks through ${name}`).toBeGreaterThan(0);
      expect(hits.slice(0, 3)).toEqual([]);
    });

  it("sounds like the house doors: one open sound as someone comes to it and one close sound after they go", () => {
    const layer = kafeScene(venue);
    const cues = new DoorCues();
    const heard: string[] = [];
    const listen = () => heard.push(...cues.step(layer.doors!().map((d) => d.open)).map((c) => `${layer.doors!()[c.door].name}:${c.sound}`));
    const run = (actors: { x: number; y: number }[], seconds: number) => {
      for (let k = 0; k < seconds * RATE; k++) {
        layer.update?.(k / RATE, 1 / RATE, actors);
        listen();
      }
    };
    run([], 1);
    expect(heard).toEqual([]);
    for (const d of layer.doors!()) {
      run([d.center], 2);
      run([], 2);
    }
    expect(heard).toEqual(layer.doors!().flatMap((d) => [`${d.name}:${DOOR_SOUNDS.open}`, `${d.name}:${DOOR_SOUNDS.close}`]));
  });

  it("never sweeps a leaf into a wall, a piece of furniture or another door's leaf", () => {
    const layer = kafeScene(venue);
    const shut = layer.leaves!();
    for (const d of layer.doors!()) settle(layer, [d.center], 1);
    settle(layer, layer.doors!().map((d) => d.center));
    const open = layer.leaves!();
    const swept = shut.map((l, i) => ({ door: l.door, box: [Math.min(l.box[0], open[i].box[0]), Math.min(l.box[1], open[i].box[1]), Math.max(l.box[2], open[i].box[2]), Math.max(l.box[3], open[i].box[3])] as Box }));
    const solid = [...station.walls.map((w) => ({ name: `wall ${w.side ?? ""}`, box: w.box })), ...station.obstacles.map((o) => ({ name: o.name, box: o.box })), ...station.items.map((i) => ({ name: i.id, box: i.box }))];
    const found: string[] = [];
    for (const s of swept) {
      for (const o of solid) if (overlaps(s.box, o.box, 0.005)) found.push(`${s.door} leaf into ${o.name}`);
      for (const t of swept) if (t !== s && overlaps(s.box, t.box, -1e-6)) found.push(`${s.door} leaf into ${t.door} leaf`);
    }
    expect([...new Set(found)]).toEqual([]);
    expect(VENUE_DOOR.trigger).toBeGreaterThan(1.5);
  });
});
