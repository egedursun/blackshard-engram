import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { buildProp } from "../../src/fx/props";
import { heldMatrix } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { BAR } from "../../src/items/bar";
import { move } from "../../src/anim/kits";
import { NEVER, NEVER_MOVE, drinking, neverHits, ownerGlass, shotsOf } from "../../src/anim/kits/bar/never";
import type { Staged } from "../../src/anim/kits/types";
import { hitsFor, timedFor } from "../../src/sfx/games";
import { GAME_SOUNDS } from "../../src/sfx/rules";
import { spot } from "../../src/anim/spots";
import { runFor, stageOf } from "./harness";

function staged(engram: number[], owner: number[], shift = 0): Staged {
  return { view: { game: "never_have_i_ever", color: "black", cells: [], mine: [], theirs: [], moved: null, ply: 0, never: { engram, owner } }, at: null, shift };
}

describe("Never have I ever at the bar counter", () => {
  it("reads each side's shots on the move's own clock, from the server's times and the play's start", () => {
    const s = shotsOf(staged([10_000], [12_500], 100), 105);
    expect(s.engram[0]).toBeCloseTo(5);
    expect(s.owner[0]).toBeCloseTo(7.5);
    expect(shotsOf(null, 0)).toEqual({ engram: [], owner: [] });
    expect(shotsOf({ ...staged([], []), view: { ...staged([], []).view, game: "never:2,20:5", never: undefined } }, 0)).toEqual({ engram: [2, 20], owner: [5] });
  });

  it("plays a shot for its whole span from the answer, and turns an owner's glass over after its drink is gone", () => {
    const shots = { engram: [4], owner: [6] };
    const end = NEVER.drink[NEVER.drink.length - 1];
    expect(drinking(shots, 3.9)).toBeNull();
    expect(drinking(shots, 4.2)).toEqual({ i: 0, t: expect.closeTo(0.2) });
    expect(drinking(shots, 4 + end + 0.01)).toBeNull();
    expect(ownerGlass(shots, 0, 5.9)).toEqual({ level: 1, turn: 0 });
    const half = ownerGlass(shots, 0, 6 + NEVER.flip[1] / 2);
    expect(half.level).toBeCloseTo(0.5);
    expect(half.turn).toBe(0);
    expect(ownerGlass(shots, 0, 6 + NEVER.flip[2])).toEqual({ level: 0, turn: 1 });
    expect(ownerGlass(shots, 1, 100)).toEqual({ level: 1, turn: 0 });
  });

  it("empties the engram's glass on its own drink and fills it from the bottle first, and turns the owner's glasses over in order", () => {
    const m = move(NEVER_MOVE);
    const run = runFor(m, "bar_counter_1", { body: "male" });
    const kinds = (t: number) => run.actor.at(t).frame.held.map((h) => h.kind);
    const at = (t: number) => run.actor.at(t).frame.held;
    expect(kinds(3)).toContain("bar.glass.shot");
    expect(kinds(3).filter((k) => k.startsWith("bar.row.drink.liqueur")).length).toBe(6);
    // The first shot (4.5 s in): poured, then in the hand at the lips, then down empty.
    expect(kinds(4.5 + 1.5).some((k) => k.startsWith("bev.stream."))).toBe(true);
    expect(at(4.5 + 3.7).some((h) => h.hand === "R" && h.kind === "bar.drink.liqueur")).toBe(true);
    expect(at(4.5 + NEVER.drink[10] + 0.2).some((h) => h.hand === null && h.kind === "bar.glass.shot")).toBe(true);
    // The owner's first shot (6 s) has turned its glass over by 7.4 s; five stay full.
    const row = at(7.4).filter((h) => h.kind.startsWith("bar.row."));
    expect(row.filter((h) => h.kind === "bar.row.glass.shot")).toHaveLength(1);
    expect(row.filter((h) => h.kind === "bar.row.drink.liqueur")).toHaveLength(5);
    expect(Math.abs(row.find((h) => h.kind === "bar.row.glass.shot")!.rot![0])).toBeCloseTo(Math.PI);
    expect(stageOf(NEVER_MOVE)?.view.never?.engram).toEqual([4500, 16500]);
  });

  it("sounds the pour, the bottle, the gulp, the empty glass and each owner's glass landing, in the loop they fall in", () => {
    const board = staged([4000], [5000]);
    const hits = neverHits(board, 0, 0);
    expect(hits.map((h) => h.cue)).toEqual(["pour", "flip", "bottle", "gulp", "set"]);
    for (const h of hits) expect(h.t).toBeGreaterThanOrEqual(0);
    expect(neverHits(board, 0, 1)).toEqual([]);
    expect(timedFor("bar_counter", NEVER_MOVE)).toBe(true);
    expect(timedFor("bar_counter", "bar.vodka")).toBe(false);
    const sounds = hitsFor(spot("bar_counter_1"), NEVER_MOVE, 0, { board, started: 0 }).map((h) => h.sounds[0]);
    expect(sounds).toEqual([GAME_SOUNDS.never.pour.sounds[0], "glass-set", "glass-set", "sip", "glass-set"]);
    expect(["pour-glass", "glass-set", "sip"].every((id) => sounds.includes(id))).toBe(true);
  });

  it("sets the owner's glasses, the engram's glass and the bottle clear of every prop on the counter by at least 4 cm, for 1 to 18 shots, standing and turning over", () => {
    const s = spot("bar_counter_1");
    const live = buildLive(s.place);
    live.root.updateMatrixWorld(true);
    const top = BAR.counterH;
    // What stands on the counter top: the coasters, the trays and mats, the bartender's things, the napkins.
    const props: { name: string; box: THREE.Box3 }[] = [];
    live.root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const box = new THREE.Box3().setFromObject(o);
      if (box.min.y > top - 0.01 && box.min.y < top + 0.02 && box.max.y > top + 0.002) props.push({ name: o.name, box });
    });
    expect(props.filter((p) => p.name === "bar.coaster")).toHaveLength(BAR.dress.coasters.length);
    const m = move(NEVER_MOVE);
    const problems = new Set<string>();
    const gap = 0.04;
    for (let n = 1; n <= 18; n++) {
      const owner = Array.from({ length: n }, (_, i) => 3000 + i * 1500);
      const a = new Actor({ start: m.startAt!(s) });
      a.push({ type: "animation_start", start: 0, animation: m.id, item: s.id, board: { ...staged([], owner), at: null } });
      // Every glass standing (after the last shot) and the last one at the top of its turn.
      for (const t of [3 + (n - 1) * 1.5 + NEVER.flip[1] + (NEVER.flip[2] - NEVER.flip[1]) / 2, 3 + n * 1.5 + NEVER.flip[2]]) {
        const f = a.at(t);
        for (const h of f.frame.held.filter((x) => x.opacity > 0.05 && !x.kind.startsWith("bev.stream."))) {
          const o = buildProp(h.kind);
          o.matrixAutoUpdate = false;
          o.matrix.copy(heldMatrix(f, h));
          o.updateMatrixWorld(true);
          const b = new THREE.Box3().setFromObject(o);
          for (const p of props) {
            const apart = Math.max(p.box.min.x - b.max.x, b.min.x - p.box.max.x, p.box.min.z - b.max.z, b.min.z - p.box.max.z);
            if (apart < gap) problems.add(`${n} shots: ${h.kind} at ${b.getCenter(new THREE.Vector3()).toArray().map((v) => v.toFixed(3))} within ${gap} m of ${p.name}`);
          }
        }
      }
    }
    expect([...problems]).toEqual([]);
  });
});
