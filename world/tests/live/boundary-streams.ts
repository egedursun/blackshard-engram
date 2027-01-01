import { describe, expect, it } from "vitest";
import { inSlice, type Slice } from "../anim/slice";
import { BOUNDARY } from "../../src/anim/boundary";
import { hasMove } from "../../src/anim/kits";
import { data, hitchProblems, play, reconnectProblems, rootProblems, seamProblems, watched, type Found } from "./boundary";

// The registry half (every move sent for a spot the body is not at) is in boundary-moves.test.ts. Split into 2 slices
// (boundary-streams.1.test.ts and boundary-streams.2.test.ts, every other chunk of streams) so no CI shard holds a file
// over about ten minutes; the test names stay the same, so the hitch groups keep their names.
const SLOW = 600_000;

export function suite(slice?: Slice): void {
  describe("the segment boundary gate over the server's own streams for every life kind and variant", () => {
    if (!slice || slice.index === 1) {
      it("covers every life kind the server has and a move of every activity it played", () => {
        expect(data.scenarios.length).toBeGreaterThan(400);
        expect(data.moves.length).toBeGreaterThan(100);
        expect(data.moves.filter((m) => !hasMove(m) && m !== "idle")).toEqual([]);
      });
    }

    const all = data.scenarios;
    const chunks = Math.ceil(all.length / BOUNDARY.chunk);
    for (const k of inSlice(Array.from({ length: chunks }, (_, i) => i), slice)) {
      const part = all.slice(k * BOUNDARY.chunk, (k + 1) * BOUNDARY.chunk);
      it(`streams ${k * BOUNDARY.chunk + 1}–${k * BOUNDARY.chunk + part.length}: every segment starts where the last one left the body, no root ever jumps and no motion hitches`, () => {
        const found: Found[] = [];
        for (const s of part) {
          const { feed, end } = play(s);
          for (const c of feed.cast.values()) found.push(...seamProblems(s.name, c.name, c.actor.seams(watched(s, end))));
          found.push(...rootProblems(s.name, feed, watched(s, end), 0, s.events));
          found.push(...hitchProblems(s.name, feed, watched(s, end), 0, s.events));
          found.push(...reconnectProblems(s, feed, end));
        }
        expect(found.map((f) => `${f.scenario} · ${f.actor}: ${f.what}`)).toEqual([]);
      }, SLOW);
    }
  });
}
