import { describe, expect, it } from "vitest";
import { TOOL_TURN_MAX, TOOL_TURN_MIN, animation, animations, beat, cycleSeconds, validate } from "../src/anim/animations";

describe("animation list", () => {
  it("is valid", () => {
    expect(validate(animations)).toEqual([]);
  });

  it("has the general moves and the typewriter artifact_create", () => {
    expect(animations.map((a) => a.id).slice(0, 3)).toEqual(["idle", "walk", "artifact_create.typewriter"]);
    const a = animation("artifact_create.typewriter");
    expect(a.item).toBe("typewriter");
    expect(a.group).toBe("tool");
    expect(a.turn).toBeGreaterThanOrEqual(TOOL_TURN_MIN);
    expect(a.turn).toBeLessThanOrEqual(TOOL_TURN_MAX);
    expect(cycleSeconds("idle")).toBeGreaterThan(0);
    expect(beat("artifact_create.typewriter", "look_up")).toBe(0);
  });

  it("catches broken entries", () => {
    expect(validate([{ id: "x", group: "tool", item: null, turn: 5, held: null }])).toHaveLength(2);
    expect(validate([{ id: "y", group: "tool", item: "typewriter", turn: 3, held: null, beats: [{ id: "a", at: 2 }, { id: "b", at: 1 }] }])).toHaveLength(1);
    expect(validate([{ id: "z", group: "general", item: null, held: null }])).toHaveLength(1);
  });

  it("throws on unknown ids", () => {
    expect(() => animation("nope")).toThrow();
    expect(() => beat("artifact_create.typewriter", "nope")).toThrow();
  });
});
