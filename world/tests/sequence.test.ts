import { describe, expect, it } from "vitest";
import { TOOL_TURN_MAX, TOOL_TURN_MIN, animation, beat, cycleSeconds } from "../src/anim/animations";
import { IDLE_HOLD, PULL_IN, evaluate, restingSeat, timeline, workSeat, type Phase } from "../src/anim/sequence";
import { TOOL, STROKES_PER_LINE, typingAt } from "../src/anim/typing";
import { WALK_SPEED, start, typewriter } from "../src/layout";

const full = { reducedMotion: false };

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(d, Math.PI * 2 - d);
}

describe("artifact_create sequence", () => {
  const tl = timeline(full);

  it("idles at the start point first", () => {
    for (const t of [0, 0.5, IDLE_HOLD - 0.01]) {
      const s = evaluate(t, full);
      expect(s.phase).toBe("idle");
      expect(s.x).toBe(start.x);
      expect(s.y).toBe(start.y);
      expect(s.lit).toBe(0);
    }
  });

  it("walks for path length over walking speed", () => {
    expect(tl.moveSeconds).toBeCloseTo(tl.path.length / WALK_SPEED, 9);
    expect(evaluate(tl.idleEnd + 0.01, full).phase).toBe("walking");
    expect(evaluate(tl.walkEnd - 0.01, full).phase).toBe("walking");
    const mid = evaluate(tl.idleEnd + tl.moveSeconds / 2, full);
    expect(mid.walkDistance).toBeCloseTo(tl.path.length / 2, 6);
    expect(mid.stride).toBe(1);
  });

  it("moves monotonically toward the stand point", () => {
    let last = -1;
    for (let t = tl.idleEnd; t < tl.walkEnd; t += 0.05) {
      const s = evaluate(t, full);
      expect(s.walkDistance).toBeGreaterThanOrEqual(last);
      last = s.walkDistance;
    }
    const end = evaluate(tl.walkEnd - 1e-6, full);
    expect(end.x).toBeCloseTo(typewriter.stand.x, 3);
    expect(end.y).toBeCloseTo(typewriter.stand.y, 3);
    expect(angleGap(end.heading, typewriter.look)).toBeLessThan(0.01);
  });

  it("sits down at the pose point during the enter part", () => {
    expect(tl.enter).toBe(animation(TOOL).enter);
    const first = evaluate(tl.walkEnd + 0.001, full);
    expect(first.phase).toBe("sitting");
    expect(first.sit).toBe(0);
    const rest = restingSeat(typewriter);
    expect(first.seat.x).toBeCloseTo(rest.x, 9);
    expect(first.seat.y).toBeCloseTo(rest.y, 9);
    expect(angleGap(first.seat.heading, rest.heading)).toBeLessThan(0.001);
    const seated = evaluate(tl.sitEnd - 1e-6, full);
    const work = workSeat(typewriter);
    expect(seated.sit).toBe(1);
    expect(seated.x).toBeCloseTo(work.x, 3);
    expect(seated.y).toBeCloseTo(work.y, 3);
    expect(angleGap(seated.heading, typewriter.pose_look)).toBeLessThan(0.01);
    expect(seated.seat.x).toBeCloseTo(work.x, 3);
    expect(Math.hypot(work.x - typewriter.pose.x, work.y - typewriter.pose.y)).toBeCloseTo(PULL_IN, 9);
    expect(PULL_IN).toBeLessThanOrEqual(0.15);
    const toward = (work.x - typewriter.pose.x) * Math.sin(typewriter.pose_look) + (work.y - typewriter.pose.y) * Math.cos(typewriter.pose_look);
    expect(toward).toBeCloseTo(PULL_IN, 9);
  });

  it("goes walking, sitting, then loops typing in that order", () => {
    const order: Phase[] = [];
    for (let t = 0; t < tl.sitEnd + cycleSeconds(TOOL) * 3; t += 0.02) {
      const p = evaluate(t, full).phase;
      if (order[order.length - 1] !== p) order.push(p);
    }
    expect(order).toEqual(["idle", "walking", "sitting", "working"]);
  });

  it("keeps one tool turn between 2 and 4 seconds", () => {
    const turn = cycleSeconds(TOOL);
    expect(turn).toBeGreaterThanOrEqual(TOOL_TURN_MIN);
    expect(turn).toBeLessThanOrEqual(TOOL_TURN_MAX);
    expect(tl.turn).toBe(turn);
  });

  it("looks up, gets the idea, types fast, then returns the carriage in every turn", () => {
    const turn = cycleSeconds(TOOL);
    for (const cycle of [0, 1, 7]) {
      const at = (ct: number) => evaluate(tl.sitEnd + cycle * turn + ct, full);
      expect(at(0.1).beat).toBe("look_up");
      expect(at(beat(TOOL, "idea") + 0.05).beat).toBe("idea");
      expect(at(beat(TOOL, "type_fast") + 0.05).beat).toBe("type_fast");
      expect(at(beat(TOOL, "carriage_return") + 0.05).beat).toBe("carriage_return");
      expect(at(0.1).cycle).toBe(cycle);
    }
  });

  it("loops with the turn as its period", () => {
    const turn = cycleSeconds(TOOL);
    for (const ct of [0.3, 1.4, 2.2, 3.3]) {
      const a = evaluate(tl.sitEnd + ct, full);
      const b = evaluate(tl.sitEnd + turn * 4 + ct, full);
      expect(b.cycle - a.cycle).toBe(4);
      expect(b.cycleTime).toBeCloseTo(a.cycleTime, 9);
      expect(b.beat).toBe(a.beat);
      expect(b.typing?.strokes).toBe(a.typing?.strokes);
    }
  });

  it("types a whole line fast, then feeds the paper", () => {
    const turn = cycleSeconds(TOOL);
    expect(typingAt(0, 0.5).strokes).toBe(0);
    let last = 0;
    for (let ct = beat(TOOL, "type_fast"); ct < beat(TOOL, "carriage_return"); ct += 0.01) {
      const s = typingAt(0, ct);
      expect(s.strokes).toBeGreaterThanOrEqual(last);
      last = s.strokes;
    }
    expect(last).toBe(STROKES_PER_LINE);
    const typingSeconds = beat(TOOL, "carriage_return") - beat(TOOL, "type_fast");
    expect(STROKES_PER_LINE / typingSeconds).toBeGreaterThan(10);
    expect(typingAt(0, beat(TOOL, "carriage_return") - 0.01).returning).toBe(0);
    expect(typingAt(0, turn - 1e-6).returning).toBeCloseTo(1, 4);
  });

  it("lights the item up once the tool starts and keeps it lit", () => {
    expect(evaluate(tl.walkEnd - 0.01, full).lit).toBe(0);
    expect(evaluate(tl.walkEnd + 0.1, full).lit).toBeGreaterThan(0);
    expect(evaluate(tl.sitEnd + 0.1, full).lit).toBe(1);
    expect(evaluate(tl.sitEnd + 100, full).lit).toBe(1);
  });

  it("never goes before the start", () => {
    expect(evaluate(-5, full)).toEqual(evaluate(0, full));
  });
});
