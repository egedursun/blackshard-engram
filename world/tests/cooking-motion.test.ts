import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COOKING, dishOf, dishesOf } from "../src/cooking/menu";
import { move } from "../src/anim/moves";
import { copiesOf } from "../src/anim/spots";
import { exitOf, legTimes, planOf, walkTime, EASED_PEAK } from "../src/anim/kits/cooking/moves";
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

const TABLE = JSON.parse(readFileSync(join(__dirname, "../assets/animations.json"), "utf8")).animations as { id: string; enter: number; loop: number; exit: number; marks: number[]; legs: LegTime[] }[];
const STAGE_WALK = rule("walk_speed_mms") / 1000;
const FPS = rule("FRAME_HZ");
const SEAM = 0.6;
const REACH: Record<string, number> = { studio_oven: 0.45 };
const TURN = 0.7;

function frameAt(id: string, dish: string, phase: "enter" | "exit", t: number, from: Frame | null = null): Frame {
  const spot = copiesOf("studio_stove")[0];
  const ctx = { move: id, copy: 0, spot, stops: [], origin: stationOrigin("studio_fridge"), robot: false, dish };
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

    it(`${m.move} walks between its stations no faster than the stage's walking speed and never crawls`, () => {
      const plan = planOf(m.id);
      const dish = dishesOf(m.id)[0].id;
      const problems: string[] = [];
      const walks = spans(legTimes(m.id), "enter").filter((s) => s.leg.kind === "walk");
      const legs = plan.legs.filter((l) => l.kind === "walk");
      walks.forEach((w, k) => {
        const l = legs[k];
        if (l.kind !== "walk") return;
        expect(w.leg.dur).toBe(walkTime(l.from, l.to, l.path));
        let peak = 0;
        let prev = frameAt(m.move, dish, "enter", w.at + SEAM);
        for (let t = w.at + SEAM + 1 / FPS; t < w.at + w.leg.dur; t += 1 / FPS) {
          const f = frameAt(m.move, dish, "enter", t);
          peak = Math.max(peak, Math.hypot(f.x - prev.x, f.y - prev.y) * FPS);
          prev = f;
        }
        const length = makePath(l.path).length;
        if (peak > STAGE_WALK * 1.03) problems.push(`walk ${k} to ${w.leg.station} peaks at ${peak.toFixed(2)} m/s over ${length.toFixed(2)} m`);
        if (length > 1 && peak < STAGE_WALK * 0.6) problems.push(`walk ${k} to ${w.leg.station} crawls at ${peak.toFixed(2)} m/s`);
      });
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

    it(`${m.move} keeps both feet planted while it works at a station`, () => {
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
        const first = soles(actor.at(a));
        let worst = 0;
        for (let t = a; t <= b; t += 1 / FPS) {
          const now = soles(actor.at(t));
          now.forEach((p, k) => {
            if (p.y < 0.02 && first[k].y < 0.02) worst = Math.max(worst, Math.hypot(p.x - first[k].x, p.z - first[k].z));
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
