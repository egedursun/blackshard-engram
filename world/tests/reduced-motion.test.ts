import { describe, expect, it } from "vitest";
import { evaluate, timeline } from "../src/anim/sequence";
import { TELEPORT_SECONDS, start, typewriter } from "../src/layout";

const reduced = { reducedMotion: true };

describe("reduced motion", () => {
  const tl = timeline(reduced);

  it("replaces the walk with a 1 second teleport", () => {
    expect(TELEPORT_SECONDS).toBe(1);
    expect(tl.moveSeconds).toBe(1);
    expect(tl.walkEnd - tl.idleEnd).toBe(1);
    expect(timeline({ reducedMotion: false }).moveSeconds).toBeGreaterThan(1);
  });

  it("never shows the character between the start and the stand point", () => {
    for (let t = tl.idleEnd; t < tl.walkEnd; t += 0.02) {
      const s = evaluate(t, reduced);
      expect(s.phase).toBe("teleporting");
      const atStart = s.x === start.x && s.y === start.y;
      const atStand = s.x === typewriter.stand.x && s.y === typewriter.stand.y;
      expect(atStart || atStand).toBe(true);
      expect(s.stride).toBe(0);
    }
  });

  it("fades out at the start and in at the stand point", () => {
    expect(evaluate(tl.idleEnd + 0.001, reduced).opacity).toBeGreaterThan(0.99);
    const gone = evaluate(tl.idleEnd + 0.5, reduced);
    expect(gone.opacity).toBeLessThan(0.01);
    const back = evaluate(tl.walkEnd - 0.001, reduced);
    expect(back.opacity).toBeGreaterThan(0.99);
    expect(back.x).toBe(typewriter.stand.x);
    expect(back.y).toBe(typewriter.stand.y);
  });

  it("then sits and types exactly like the full motion version", () => {
    const full = timeline({ reducedMotion: false });
    const a = evaluate(tl.sitEnd + 2, reduced);
    const b = evaluate(full.sitEnd + 2, { reducedMotion: false });
    expect(a.phase).toBe("working");
    expect(a.beat).toBe(b.beat);
    expect(a.cycleTime).toBeCloseTo(b.cycleTime, 9);
    expect(a.opacity).toBe(1);
  });
});
