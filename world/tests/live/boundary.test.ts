import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { BOUNDARY } from "../../src/anim/boundary";
import { IN_PLACE } from "../../src/anim/ekb";
import { hasMove, MOVES } from "../../src/anim/kits";
import { spot } from "../../src/anim/spots";
import { house } from "../../src/house";
import { station } from "../../src/station/layout";
import { data, hitchProblems, play, reconnectProblems, rootProblems, samples, seamProblems, watched, type Found } from "./boundary";
import { rule } from "../rules";
import { Motion } from "../../src/live/hitch";
import { knownHitch } from "../anim/hitches";

const SLOW = 600_000;

describe("the segment boundary gate over the server's own streams for every life kind and variant", () => {
  it("covers every life kind the server has and a move of every activity it played", () => {
    expect(data.scenarios.length).toBeGreaterThan(400);
    expect(data.moves.length).toBeGreaterThan(100);
    expect(data.moves.filter((m) => !hasMove(m) && m !== "idle")).toEqual([]);
  });

  const all = data.scenarios;
  const chunks = Math.ceil(all.length / BOUNDARY.chunk);
  for (let k = 0; k < chunks; k++) {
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

// The screen's half of the rule, for every move in the registry (new moves are covered without a list): a move
// sent for a spot the body is not at (as a server that breaks the rule would) is walked or faded to, never snapped.
describe("every move in the registry, sent for a spot the body is not at, starts without a root jump or a hitch", () => {
  // House and station items both (the café's tables, every venue's pieces), so venue moves are swept too.
  const items: { id: string; item: string }[] = [...house.items, ...station.items];
  const placed = MOVES.filter((m) => m.item !== null && m.item !== IN_PLACE && items.some((i) => i.item === m.item));
  const STEP = rule("ROOT_FRAME_MM") / 1000;
  const FPS = rule("FRAME_HZ");
  it("has placed moves to sweep", () => {
    expect(placed.length).toBeGreaterThan(100);
  });
  for (let k = 0; k * BOUNDARY.chunk < placed.length; k++) {
    const part = placed.slice(k * BOUNDARY.chunk, (k + 1) * BOUNDARY.chunk);
    it(`moves ${k * BOUNDARY.chunk + 1}–${k * BOUNDARY.chunk + part.length}`, () => {
      const found: string[] = [];
      for (const m of part) {
        const item = items.find((i) => i.item === m.item)!.id;
        const s = spot(item);
        for (const off of [0.2, 1.5, 6]) {
          const actor = new Actor({ robot: m.group === "robot", start: { x: s.stand.x + off, y: s.stand.y, heading: 0 } });
          actor.push({ type: "animation_start", start: 0.5, animation: "think", item: null });
          actor.push({ type: "animation_start", start: 1, animation: m.id, item });
          let prev: { x: number; y: number; o: number; i: number } | null = null;
          // The bridge walk or fade into the move and its first seconds through the hitch detector too.
          const motion = new Motion();
          const hitched = new Set<string>();
          for (const i of samples([1], 0.6, 1 + BOUNDARY.dense)) {
            const f = actor.at(i / FPS);
            if (prev && i !== prev.i + 1) motion.reset();
            for (const h of motion.push(i / FPS, { x: f.x, y: f.y, heading: f.heading, opacity: f.opacity, rootY: f.rootY, skeleton: f.skeleton, planted: !!f.frame.planted || f.phase === "walking" }, actor.trail(i / FPS)))
              if (!hitched.has(h.kind) && !knownHitch(`${m.id} from ${off} m: hitch ${h.kind} ${h.part}`)) {
                hitched.add(h.kind);
                found.push(`${m.id} from ${off} m: hitch ${h.kind} ${h.part} ${h.value.toFixed(1)} over ${h.limit.toFixed(1)} at ${(i / FPS).toFixed(2)} s (${f.phase})`);
              }
            if (prev && f.opacity > 0.99 && prev.o > 0.99 && Math.hypot(f.x - prev.x, f.y - prev.y) > STEP + 1e-6) {
              found.push(`${m.id} from ${off} m: root jumps ${Math.hypot(f.x - prev.x, f.y - prev.y).toFixed(2)} m at ${(i / FPS).toFixed(2)} s`);
              break;
            }
            prev = { x: f.x, y: f.y, o: f.opacity, i };
          }
        }
      }
      expect(found).toEqual([]);
    }, SLOW);
  }
});
