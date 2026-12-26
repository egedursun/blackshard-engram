import * as THREE from "three";
import { describe, expect, it } from "vitest";
import animations from "../../assets/animations.json";
import { Actor } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { KITS } from "../../src/anim/kits/corridor";
import { BOARD, BOARD_ENTER, BOARD_LOOP, boardGame, cellAt, gestureOf, pointAt, tableSquare } from "../../src/anim/kits/corridor/board";
import { CHESS } from "../../src/anim/kits/corridor/chess";
import { spot } from "../../src/anim/spots";
import { palmWorld, heldLayer } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { M } from "../../src/items/kit";
import type { BoardView } from "../../src/protocol/BoardView";
import { copiesOf } from "../../src/anim/spots";

const TABLE = copiesOf("chess_table")[0].id;

const START = ["wr", "wn", "wb", "wq", "wk", "wb", "wn", "wr", "wp", "wp", "wp", "wp", "wp", "wp", "wp", "wp", ...Array(32).fill(""), "bp", "bp", "bp", "bp", "bp", "bp", "bp", "bp", "br", "bn", "bb", "bq", "bk", "bb", "bn", "br"];

function chessView(moved: BoardView["moved"]): BoardView {
  const cells = [...START];
  if (moved) {
    cells[moved.to] = cells[moved.from];
    cells[moved.from] = "";
  }
  return { game: "chess", color: "black", cells, mine: [], theirs: [], moved, ply: moved ? 2 : 1 };
}

function seated(view: BoardView, at: number | null) {
  const s = spot(TABLE);
  const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
  actor.push({ type: "animation_start", start: 0, animation: boardGame.id, item: TABLE, board: { view: chessView(null), at: null } });
  if (at !== null) actor.push({ type: "animation_start", start: at - 0.2, animation: boardGame.id, item: TABLE, board: { view, at } });
  return actor;
}

function tableAt(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

describe("the board game sitting at the chess table", () => {
  it("is the chess table's second move and keeps the timing of assets/animations.json", () => {
    const m = move("board_game");
    expect(KITS.find((k) => k.kind === "chess_table")?.moves).toContain(m);
    const a = animations.animations.find((x) => x.id === "board_game")!;
    [a.enter, a.loop, a.exit].forEach((v, i) => expect(v).toBeCloseTo([m.enter, m.loop, m.exit][i], 6));
    expect(m.enter).toBe(BOARD_ENTER);
    expect(m.loop).toBe(BOARD_LOOP);
  });

  it("puts the engram's own pieces on the near side whichever colour it plays", () => {
    expect(tableSquare(0, "white")).toEqual([0, 7]);
    expect(tableSquare(63, "white")).toEqual([7, 0]);
    expect(tableSquare(63, "black")).toEqual([0, 7]);
    expect(tableSquare(8 * 6 + 4, "black")).toEqual([3, 6]);
    expect(pointAt(1, 0)[1]).toBeGreaterThan(pointAt(24, 0)[1]);
    expect(pointAt(1, 0)[0]).toBeGreaterThan(pointAt(12, 0)[0]);
    expect(Math.abs(pointAt(6, 0)[0] - pointAt(7, 0)[0])).toBeGreaterThan(BOARD.bar);
  });

  it("makes a move gesture only for the engram's own move, with the right hand, from the piece's square to its new one", () => {
    const s = spot(TABLE);
    const view = chessView({ at: 0, from: 52, to: 36 });
    const at = BOARD_ENTER + BOARD_LOOP * 2 + 0.5;
    const local = (k: number) => at + k * BOARD.gesture;
    const cycleOf = (t: number) => Math.floor((t - BOARD_ENTER) / BOARD_LOOP);
    const tOf = (t: number) => t - BOARD_ENTER - cycleOf(t) * BOARD_LOOP;
    const g = (t: number) => gestureOf(s, { view, at }, 0, "loop", tOf(t), cycleOf(t));
    expect(g(at - 0.1)).toBeNull();
    expect(g(local(0.5))?.prop).toBe("chess_black");
    expect(g(at + BOARD.gesture + 0.1)).toBeNull();
    expect(gestureOf(s, { view: { ...view, moved: null }, at: null }, 0, "loop", 0.5, 3)).toBeNull();
    const actor = seated(view, at);
    const held = heldLayer();
    const grab = actor.at(local(CHESS.grab[0] + 0.02));
    const from = cellAt(s, tableSquare(52, "black"), CHESS.grip);
    expect(palmWorld(grab, "R").distanceTo(tableAt(from[0], from[1], from[2]))).toBeLessThan(0.12);
    const drop = actor.at(local(CHESS.drop[0] - 0.02));
    const to = cellAt(s, tableSquare(36, "black"), CHESS.grip);
    expect(palmWorld(drop, "R").distanceTo(tableAt(to[0], to[1], to[2]))).toBeLessThan(0.12);
    held.update(drop);
    expect(drop.frame.held?.some((h) => h.kind === "chess_black" && h.hand === "R")).toBe(true);
    const calm = actor.at(local(1.2));
    expect(calm.frame.held ?? []).toEqual([]);
    expect(calm.phase).toBe("loop");
  });

  it("shows the position on the table: the moved piece waits on its square, rides in the hand and lands on the new one", () => {
    const s = spot(TABLE);
    const live = buildLive(s.place);
    const view = chessView({ at: 0, from: 52, to: 36 });
    const at = BOARD_ENTER + BOARD_LOOP * 2 + 0.5;
    const actor = seated(view, at);
    const pieces = () => live.root.children.find((c) => c.name === "board.root")!.children.filter((c) => c.name === "board.piece" && c.visible);
    const fxAt = (t: number) => {
      const f = actor.at(t).items.find((x) => x.id === live.id)!;
      live.update(f);
      return f;
    };
    const before = fxAt(at + 0.05);
    expect(before.board?.view.moved?.to).toBe(36);
    expect(pieces().length).toBe(32);
    expect(pieces().every((m) => ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity === 1)).toBe(true);
    expect([M.white().opacity, M.ink().opacity]).toEqual([1, 1]);
    expect(live.parts("chess.piece").every((p) => !p.visible)).toBe(true);
    const near = (sq: number) => {
      const p = cellAt(s, tableSquare(sq, "black"), 0);
      return pieces().some((m) => Math.hypot(m.position.x - p[0], m.position.z - p[2]) < 0.01);
    };
    expect(near(52)).toBe(true);
    fxAt(at + BOARD.gesture * 0.5);
    expect(pieces().length).toBe(31);
    fxAt(at + BOARD.gesture + 0.2);
    expect(pieces().length).toBe(32);
    expect(near(36)).toBe(true);
    expect(near(52)).toBe(false);
  });

  it("lays a tavla board on the table with every checker, and puts the model's pieces back once the game is over", () => {
    const s = spot(TABLE);
    const live = buildLive(s.place);
    const side = Array(26).fill(0);
    side[24] = 2;
    side[13] = 5;
    side[8] = 3;
    side[6] = 5;
    const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
    actor.push({ type: "animation_start", start: 0, animation: boardGame.id, item: TABLE, board: { view: { game: "tavla", color: "white", cells: [], mine: side, theirs: side, moved: null, ply: 0 }, at: null } });
    actor.push({ type: "animation_stop", at: BOARD_ENTER + BOARD_LOOP, animation: boardGame.id });
    live.update(actor.at(BOARD_ENTER + 1).items.find((x) => x.id === live.id)!);
    const root = live.root.children.find((c) => c.name === "board.root")!;
    expect(root.children.filter((c) => c.name === "board.checker" && c.visible).length).toBe(30);
    const slab = root.children.find((c) => c.name === "board.slab")!;
    expect(slab.visible).toBe(true);
    slab.updateMatrixWorld(true);
    const base = new THREE.Box3().setFromObject(slab.children[0]);
    const all = new THREE.Box3().setFromObject(slab);
    for (const k of ["x", "z"] as const) {
      expect(all.min[k]).toBeGreaterThanOrEqual(base.min[k] - 0.001);
      expect(all.max[k]).toBeLessThanOrEqual(base.max[k] + 0.001);
    }
    const after = actor.at(BOARD_ENTER + BOARD_LOOP + boardGame.exit + 2).items.find((x) => x.id === live.id);
    if (after) live.update(after);
    else live.update({ move: null, phase: "idle", t: 0, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: 0, robot: false });
    expect(live.parts("chess.piece").every((p) => p.visible)).toBe(true);
    expect(root.children.filter((c) => c.name === "board.checker" && c.visible).length).toBe(0);
  });
});
