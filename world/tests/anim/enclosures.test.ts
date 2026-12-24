import { describe, expect, it } from "vitest";
import { ENCLOSURES, enclosureProblems } from "./enclose";
import { bodiesFor, itemsFor, move } from "./harness";
import { ENCLOSED } from "./pending";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;

describe("enclosure coverage", () => {
  it("checks every move listed as enclosed", () => {
    const covered = new Set(ENCLOSURES.flatMap((e) => e.moves));
    expect([...ENCLOSED].filter((id) => !covered.has(id))).toEqual([]);
  });
});

describe("bodies stay inside enclosed items: every bone and mesh point inside the inner volume with a 2 cm margin, hips on the axis while still", () => {
  for (const enc of ENCLOSURES)
    for (const id of enc.moves.filter((x) => !pick || pick.has(x))) {
      const m = move(id);
      it(`${id} stays inside the ${enc.item} at every copy, on both bodies, through the run and the cuts`, () => {
        expect(m.item).toBe(enc.item);
        const problems: string[] = [];
        for (const item of itemsFor(m) as string[])
          for (const body of bodiesFor(m)) {
            const runs: [string, { stop?: number; cut?: boolean }][] = [
              ["run", {}],
              ["cut mid-loop", { stop: m.enter + m.loop * 0.5, cut: true }],
            ];
            if (m.enter > 0.3) runs.push(["cut in enter", { stop: m.enter * 0.6, cut: true }]);
            for (const [label, opts] of runs) problems.push(...enclosureProblems(m, item, body, opts, enc).map((p) => `${item} ${m.group === "robot" ? "robot" : body} ${label}: ${p}`));
          }
        expect(problems).toEqual([]);
      });
    }
});
