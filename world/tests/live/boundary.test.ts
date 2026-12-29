import { describe, expect, it } from "vitest";
import { BOUNDARY } from "../../src/anim/boundary";
import { data, play, reconnectProblems, rootProblems, seamProblems, watched, type Found } from "./boundary";

describe("the segment boundary gate over the server's own streams for every life kind and variant", () => {
  it("covers every life kind the server has and a move of every activity it played", () => {
    expect(data.scenarios.length).toBeGreaterThan(400);
    expect(data.moves.length).toBeGreaterThan(100);
  });

  const all = data.scenarios;
  const chunks = Math.ceil(all.length / BOUNDARY.chunk);
  for (let k = 0; k < chunks; k++) {
    const part = all.slice(k * BOUNDARY.chunk, (k + 1) * BOUNDARY.chunk);
    it(`streams ${k * BOUNDARY.chunk + 1}–${k * BOUNDARY.chunk + part.length}: every segment starts where the last one left the body, and no root ever jumps`, () => {
      const found: Found[] = [];
      for (const s of part) {
        const { feed, end } = play(s);
        for (const c of feed.cast.values()) found.push(...seamProblems(s.name, c.name, c.actor.seams(watched(s, end))));
        found.push(...rootProblems(s.name, feed, watched(s, end), 0, s.events));
        found.push(...reconnectProblems(s, feed, end));
      }
      expect(found.map((f) => `${f.scenario} · ${f.actor}: ${f.what}`)).toEqual([]);
    });
  }
});
