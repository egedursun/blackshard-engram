import { describe, expect, it } from "vitest";

import { move } from "../../src/anim/kits";
import { ENGRAM_REPLY } from "../../src/anim/kits/general";
import { runFor } from "./harness";

describe("engram_reply (Collective reply arrives)", () => {
  it("engram_reply plays in place: the stone shows in the palm, the figure rises over it, the head nods, then both fade into thinking", () => {
    const m = move("engram_reply");
    expect(m.item).toBeNull();
    const run = runFor(m, null, { loops: 1, stop: null });
    const at = (lt: number) => run.actor.at(m.enter + lt);
    const kinds = (lt: number) => new Map(at(lt).held.map((h) => [h.kind, h.opacity] as const));
    expect(kinds(0).size).toBe(0);
    expect(kinds(ENGRAM_REPLY.stoneIn[1] + 0.05).get("engram_stone")).toBeGreaterThan(0.9);
    const risen = at(ENGRAM_REPLY.rise[1] + 0.05).held.find((h) => h.kind === "engram_holo")!;
    const early = at(ENGRAM_REPLY.rise[0] + 0.2).held.find((h) => h.kind === "engram_holo")!;
    expect(risen.at![1]).toBeGreaterThan(early.at![1] + 0.1);
    const stone = at(ENGRAM_REPLY.rise[1]).held.find((h) => h.kind === "engram_stone")!;
    expect(risen.at![1]).toBeGreaterThan(stone.at![1]);
    const start = at(0);
    const end = at(m.loop);
    expect(Math.hypot(start.x - end.x, start.y - end.y)).toBeLessThan(0.01);
    expect(kinds(m.loop - 0.02).size).toBe(0);
    const pitch = (lt: number) => at(lt).skeleton["head"].elements[9];
    const nod = [ENGRAM_REPLY.nod[0], (ENGRAM_REPLY.nod[0] + ENGRAM_REPLY.nod[1]) / 2, ENGRAM_REPLY.nod[1]].map(pitch);
    expect(Math.abs(nod[1] - nod[0])).toBeGreaterThan(0.001);
  });
});
