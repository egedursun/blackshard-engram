import { describe, expect, it } from "vitest";
import type { MarkKind } from "../src/anim/frame";
import { animScript } from "../src/anim/scripts";

const EXPECTED: [string, MarkKind][] = [
  ["think", "think"],
  ["talk", "talk"],
  ["queue", "queue"],
  ["approval", "lock"],
  ["ask_user", "question"],
  ["agent_stop", "orb_red"],
];

function kindsOf(id: string): Set<MarkKind> {
  const run = animScript({ id, body: "male" });
  const actor = run.cast[0].actor;
  const seen = new Set<MarkKind>();
  for (let t = 0; t <= run.length; t += run.length / 200) for (const m of actor.at(t).marks) if (m.k > 0) seen.add(m.kind);
  return seen;
}

describe("moves raise their overhead marks", () => {
  for (const [id, kind] of EXPECTED)
    it(`${id} shows the ${kind} mark above the character`, () => {
      expect([...kindsOf(id)]).toContain(kind);
    });

  it("a plain walk raises no mark", () => {
    expect(kindsOf("walk").size).toBe(0);
  });
});
