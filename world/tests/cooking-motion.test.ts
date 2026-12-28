import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COOKING, dishOf, dishesOf } from "../src/cooking/menu";
import { move } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { exitOf, legTimes, planOf, walkSpec, walkTime, EASED_PEAK } from "../src/anim/kits/cooking/moves";
import { PACED_SPEEDS } from "../src/anim/paced";
import { cookCues } from "../src/sfx/cooking";
import { cuesFor } from "../src/sfx/director";
import { stationOrigin } from "../src/anim/kits/cooking/scene";
import { Actor } from "../src/anim/actor";
import { loadLateItems } from "../src/items/catalog";
import { makePath } from "../src/anim/path";
import type { Frame } from "../src/anim/frame";
import type { LegTime } from "../src/anim/kits/types";
import { rule } from "./rules";
import { SNAP, soles } from "./anim/snap";

beforeAll(async () => {
  await loadLateItems();
});

type Paced = { walk_mms: number; enter: number; exit: number; legs: number[] };
const TABLE = JSON.parse(readFileSync(join(__dirname, "../assets/animations.json"), "utf8")).animations as { id: string; enter: number; loop: number; exit: number; marks: number[]; legs: LegTime[]; paced: Paced[] }[];
const FPS = rule("FRAME_HZ");
const SEAM = 0.6;
const REACH: Record<string, number> = { studio_oven: 0.45 };
const TURN = 0.7;

function frameAt(id: string, dish: string, phase: "enter" | "exit", t: number, from: Frame | null = null, walk: number | null = null): Frame {
  const spot = copiesOf("studio_stove")[0];
  const ctx = { move: id, copy: 0, spot, stops: [], origin: stationOrigin("studio_fridge"), robot: false, dish, walk };
  const stopped = phase === "exit" ? { phase: "loop" as const, t: 1 } : null;
  return move(id).frame(ctx as never, phase, t, { cycle: 0, cut: false, from, stopped });
}

function spans(legs: LegTime[], phase: "enter" | "exit"): { leg: LegTime; at: number }[] {
  let at = 0;
  return legs.filter((l) => l.phase === phase).map((leg) => ({ leg, at: (at += leg.dur) - leg.dur }));
}

function boxOf(station: string) {
  return copiesOf(station)[0].box;
}

function toBox(x: number, y: number, b: number[]): number {
  return Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
}

function facing(f: Frame, b: number[]): number {
  const cx = Math.min(Math.max(f.x + Math.sin(f.heading) * 0.5, b[0]), b[2]);
  const cy = Math.min(Math.max(f.y + Math.cos(f.heading) * 0.5, b[1]), b[3]);
  const want = Math.atan2(cx - f.x, cy - f.y);
  const d = Math.abs(Math.atan2(Math.sin(want - f.heading), Math.cos(want - f.heading)));
  return (d * 180) / Math.PI;
}

describe("the eat move walks at the stage's walking speed too", () => {
  it("lists the slowest, default and fastest stage speeds the server allows", () => {
    expect(PACED_SPEEDS).toEqual([rule("walk_speed_min_mms"), rule("walk_speed_mms"), rule("walk_speed_max_mms")]);
  });

  for (const id of ["eat", "eat.omelette"]) {
    it(`${id} matches the server's eat legs at every speed, scaling only the walk from the synthesizer to the table, and its sounds after the walk move with it`, () => {
      const row = TABLE.find((r) => r.id === "eat")!;
      expect(row.paced.map((p) => p.walk_mms)).toEqual(PACED_SPEEDS);
      for (const p of row.paced) {
        const def = move(id).paced!(p.walk_mms);
        expect(def.id).toBe(id);
        expect([def.enter, def.exit]).toEqual([p.enter, p.exit]);
        expect(def.legs!.map((l) => l.dur)).toEqual(p.legs);
      }
      const slow = PACED_SPEEDS[0];
      const at = (v: number | null, sound: string) => cuesFor(id, null, v).flatMap((c) => (c.kind === "once" && c.when === "enter" && c.sounds.includes(sound) ? [c.at] : []));
      const by = Math.round((move("eat").paced!(slow).enter - move("eat").enter) * 100) / 100;
      expect(at(slow, "chair-sit").map((x, k) => Math.round((x - at(null, "chair-sit")[k]) * 100) / 100)).toEqual(at(null, "chair-sit").map(() => by));
      expect(at(slow, "food-synth")).toEqual(at(null, "food-synth"));
    });
  }

  it("plays a paced eat on the actor when the server sends a walking speed", () => {
    const spot = copiesOf("synthesizer_food")[0];
    for (const v of PACED_SPEEDS) {
      const actor = new Actor({ start: { x: spot.stand.x, y: spot.stand.y, heading: spot.look } });
      actor.push({ type: "animation_start", start: 0, animation: "eat", item: spot.id, walk: v });
      const enter = move("eat").paced!(v).enter;
      expect(actor.at(enter - 0.05).phase).toBe("enter");
      expect(actor.at(enter + 0.05).phase).toBe("loop");
    }
  });
});

describe("the cooking moves run at the server's pace and the stage's walking speed", () => {
  for (const m of COOKING.methods) {
    it(`${m.move} lasts exactly as long as the server's timing table, phase by phase and leg by leg`, () => {
      const row = TABLE.find((r) => r.id === m.move)!;
      const def = move(m.move);
      expect([def.enter, def.loop, def.exit]).toEqual([row.enter, row.loop, row.exit]);
      expect(legTimes(m.id)).toEqual(row.legs);
      expect(def.marks).toEqual(row.marks);
      const sum = (p: "enter" | "exit") => Math.round(row.legs.filter((l) => l.phase === p).reduce((s, l) => s + l.dur, 0) * 1000) / 1000;
      expect(sum("enter")).toBe(row.enter);
      expect(sum("exit")).toBe(exitOf(m.id));
      expect(sum("exit")).toBe(row.exit);
    });

    it(`${m.move} matches the server's leg table at the slowest, default and fastest walking speed, scaling only the walks`, () => {
      const row = TABLE.find((r) => r.id === m.move)!;
      expect(row.paced.map((p) => p.walk_mms)).toEqual(PACED_SPEEDS);
      const base = legTimes(m.id);
      for (const p of row.paced) {
        const def = move(m.move).paced!(p.walk_mms);
        const legs = legTimes(m.id, p.walk_mms);
        expect(legs.map((l) => l.dur)).toEqual(p.legs);
        expect([def.enter, def.exit]).toEqual([p.enter, p.exit]);
        expect(def.legs).toEqual(legs);
        legs.forEach((l, k) => {
          if (l.kind !== "walk") expect(l.dur).toBe(base[k].dur);
          else expect(l.ease_mm).toBe(base[k].ease_mm);
        });
        expect(planOf(m.id, p.walk_mms).enter).toBe(p.enter);
        expect(exitOf(m.id, p.walk_mms)).toBe(p.exit);
      }
      const cues = (v: number) => (cookCues(m.move, v) ?? []).flatMap((c) => (c.kind === "once" && c.when === "exit" ? [c.at] : []));
      expect(Math.max(...cues(PACED_SPEEDS[0]))).toBeGreaterThan(Math.max(...cues(PACED_SPEEDS[2])));
    });

    it(`${m.move} walks between its stations at the stage's walking speed, slowest, default and fastest: never faster and never crawling`, () => {
      const dish = dishesOf(m.id)[0].id;
      const problems: string[] = [];
      for (const v of PACED_SPEEDS) {
        const plan = planOf(m.id, v);
        const speed = v / 1000;
        const walks = spans(legTimes(m.id, v), "enter").filter((s) => s.leg.kind === "walk");
        const legs = plan.legs.filter((l) => l.kind === "walk");
        walks.forEach((w, k) => {
          const l = legs[k];
          if (l.kind !== "walk") return;
          expect(w.leg.dur).toBe(walkTime(walkSpec(l.from, l.to, l.path), v));
          let peak = 0;
          const a = w.at + Math.min(SEAM, w.leg.dur / 4);
          let prev = frameAt(m.move, dish, "enter", a, null, v);
          for (let t = a + 1 / FPS; t < w.at + w.leg.dur; t += 1 / FPS) {
            const f = frameAt(m.move, dish, "enter", t, null, v);
            peak = Math.max(peak, Math.hypot(f.x - prev.x, f.y - prev.y) * FPS);
            prev = f;
          }
          const length = makePath(l.path).length;
          if (peak > speed * 1.03) problems.push(`${v} mm/s: walk ${k} to ${w.leg.station} peaks at ${peak.toFixed(2)} m/s over ${length.toFixed(2)} m`);
          if (length > 1 && peak < speed * 0.6) problems.push(`${v} mm/s: walk ${k} to ${w.leg.station} crawls at ${peak.toFixed(2)} m/s`);
        });
      }
      expect(EASED_PEAK).toBe(1.5);
      expect(problems).toEqual([]);
    });

    it(`${m.move} keeps the root continuous through every leg and every station change, enter and exit`, () => {
      const dish = dishesOf(m.id)[0].id;
      const def = move(m.move);
      const problems: string[] = [];
      for (const phase of ["enter", "exit"] as const) {
        const end = phase === "enter" ? def.enter : def.exit;
        const from = frameAt(m.move, dish, "enter", def.enter - 1e-3);
        let prev = frameAt(m.move, dish, phase, 0, from);
        for (let i = 1; i <= Math.ceil(end * FPS); i++) {
          const t = Math.min(end, i / FPS);
          const f = frameAt(m.move, dish, phase, t, from);
          const d = Math.hypot(f.x - prev.x, f.y - prev.y);
          const turn = (Math.abs(Math.atan2(Math.sin(f.heading - prev.heading), Math.cos(f.heading - prev.heading))) * 180) / Math.PI;
          if (d > Math.max(SNAP.root, SNAP.rootSpeed / FPS)) problems.push(`${phase} root jumps ${(d * 100).toFixed(1)} cm at ${t.toFixed(2)} s`);
          if (turn > (SNAP.heading * 180) / Math.PI) problems.push(`${phase} heading jumps ${turn.toFixed(0)}° at ${t.toFixed(2)} s`);
          prev = f;
        }
      }
      expect(problems.slice(0, 8)).toEqual([]);
    });

    it(`${m.move} keeps both feet planted while it works at a station, stepping only by lifting a foot`, () => {
      const dish = dishesOf(m.id)[0].id;
      const spot = copiesOf("studio_stove")[0];
      const o = stationOrigin("studio_fridge");
      const actor = new Actor({ start: o });
      actor.push({ type: "animation_start", start: 0, animation: m.move, item: spot.id, dish });
      const problems: string[] = [];
      for (const s of spans(legTimes(m.id), "enter")) {
        if (s.leg.kind === "walk" || s.leg.kind === "sit") continue;
        const a = s.at + SEAM;
        const b = s.at + s.leg.dur - TURN;
        if (b - a < 0.5) continue;
        const anchor: (THREE.Vector3 | null)[] = [];
        let worst = 0;
        for (let t = a; t <= b; t += 1 / FPS) {
          soles(actor.at(t)).forEach((p, k) => {
            if (p.y >= 0.02) {
              anchor[k] = null;
              return;
            }
            const at = anchor[k] ?? (anchor[k] = p.clone());
            worst = Math.max(worst, Math.hypot(p.x - at.x, p.z - at.z));
          });
        }
        if (worst > 0.03) problems.push(`${s.leg.kind} at ${s.leg.station}: a planted sole slides ${(worst * 100).toFixed(1)} cm`);
      }
      expect(problems).toEqual([]);
    });

    it(`${m.move} faces the station it works at with the working hand on its surface, and sits facing the table with the plate in front`, () => {
      const problems: string[] = [];
      for (const dish of [dishesOf(m.id)[0].id, dishesOf(m.id)[dishesOf(m.id).length - 1].id])
        for (const s of spans(legTimes(m.id), "enter")) {
          if (s.leg.kind === "walk") continue;
          const station = s.leg.kind === "take_ingredients_fridge_or_pantry" ? dishOf(dish)!.source : s.leg.station;
          const b = boxOf(station);
          const room = REACH[station] ?? 0.2;
          for (const k of [0.35, 0.6]) {
            const t = s.at + Math.max(SEAM, s.leg.dur * k);
            if (t > s.at + s.leg.dur - TURN && s.leg.kind !== "sit") continue;
            const f = frameAt(m.move, dish, "enter", t);
            const away = facing(f, b);
            if (away > 50) problems.push(`${dish} ${s.leg.kind} at ${t.toFixed(1)} s turned ${away.toFixed(0)}° away from ${station}`);
            if (s.leg.kind === "sit") continue;
            const hands = (["L", "R"] as const).map((side) => f.hands[side]).filter((h) => h && h.w >= 0.6);
            if (!hands.length) continue;
            const near = Math.min(...hands.map((h) => toBox(h!.p[0], h!.p[2], b)));
            if (near > room) problems.push(`${dish} ${s.leg.kind} at ${t.toFixed(1)} s: the working hand is ${(near * 100).toFixed(0)} cm off ${station}`);
          }
        }
      const b = boxOf("studio_table");
      for (const dish of dishesOf(m.id).map((d) => d.id))
        for (const t of [0.4, 1.6, 2.8]) {
          const spot = copiesOf("studio_stove")[0];
          const ctx = { move: m.move, copy: 0, spot, stops: [], origin: stationOrigin("studio_fridge"), robot: false, dish };
          const f = move(m.move).frame(ctx as never, "loop", t, { cycle: 2, cut: false, from: null, stopped: null });
          const away = facing(f, b);
          if (away > 30) problems.push(`${dish} eats turned ${away.toFixed(0)}° away from the table`);
          const plate = f.held.find((h) => h.at && (h.kind === `meal.${dish}` || h.kind === `meal.${dish}.rest`) && h.opacity > 0.5);
          if (!plate?.at) {
            problems.push(`${dish} has no plate while eating at ${t} s`);
            continue;
          }
          const ahead = (plate.at[0] - f.x) * Math.sin(f.heading) + (plate.at[2] - f.y) * Math.cos(f.heading);
          if (ahead < 0.15 || toBox(plate.at[0], plate.at[2], b) > 0.01) problems.push(`${dish} plate is not on the table in front of the engram at ${t} s (${ahead.toFixed(2)} m ahead)`);
        }
      expect(problems).toEqual([]);
    });
  }
});
