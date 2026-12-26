import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { boardGame, BOARD_ENTER, BOARD_LOOP } from "../../src/anim/kits/corridor/board";
import { copiesOf, spot } from "../../src/anim/spots";
import type { BoardView } from "../../src/protocol/BoardView";
import { sweep } from "./harness";

const TABLE = copiesOf("chess_table")[0].id;

function problems(view: BoardView): string[] {
  const s = spot(TABLE);
  const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
  const at = BOARD_ENTER + 0.5;
  actor.push({ type: "animation_start", start: 0, animation: boardGame.id, item: TABLE, board: { view, at } });
  actor.push({ type: "animation_stop", at: BOARD_ENTER + BOARD_LOOP, animation: boardGame.id });
  const r = sweep(boardGame, { actor, item: TABLE, spot: s, end: BOARD_ENTER + BOARD_LOOP, stop: null, cut: false });
  return [
    ...r.reach.map((x) => `reach ${x.side} ${x.e.toFixed(3)} at ${x.t.toFixed(2)}`),
    ...r.hits.map((h) => `hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`),
    ...r.jumps.map((j) => `jump ${j.joint} ${j.d.toFixed(3)} at ${j.t.toFixed(2)}`),
    ...r.limits.map((x) => `limit ${x.what} at ${x.t.toFixed(2)}`),
  ];
}

describe("the board game move gesture reaches every square and point from the stool", () => {
  for (const color of ["white", "black"]) {
    it(`moves a piece corner to corner, across the middle and along the edges playing ${color}`, () => {
      const out: string[] = [];
      for (const [from, to] of [[0, 63], [63, 0], [7, 56], [56, 7], [0, 7], [56, 63], [27, 36], [8, 0], [55, 63]]) {
        const found = problems({ game: "chess", color, cells: Array(64).fill(""), mine: [], theirs: [], moved: { at: 1, from, to }, ply: 1 });
        if (found.length) out.push(`${from}->${to}: ${found.slice(0, 2).join(", ")}`);
      }
      expect(out).toEqual([]);
    });
  }

  it("moves checkers between the far and near rows, off the bar and off the board in tavla", () => {
    const side = Array(26).fill(0);
    side[24] = 2;
    side[13] = 5;
    side[8] = 3;
    side[6] = 5;
    side[25] = 1;
    side[1] = 2;
    const out: string[] = [];
    for (const [from, to] of [[24, 13], [13, 1], [25, 22], [1, 0], [24, 18], [6, 0]]) {
      const found = problems({ game: "tavla", color: "white", cells: [], mine: side, theirs: side, moved: { at: 1, from, to }, ply: 1 });
      if (found.length) out.push(`${from}->${to}: ${found.slice(0, 2).join(", ")}`);
    }
    expect(out).toEqual([]);
  });
});
