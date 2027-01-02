import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { GamePane, GameView, GoView } from "../../src/protocol";
import { renders } from "./react-hook";
import { named, rig, settle, snapshot } from "./rig";

const N = 19;
const MOVES = ["D4", "Q16", "Q4", "D16", "C14", "R10", "K4", "K16", "F3", "O17", "R6", "C10", "P3", "F17", "J10", "L10", "Q14", "E14", "M3", "H16", "C6", "R14", "G4", "N16", "D10", "Q8", "E3", "P15", "L4", "G16", "C8", "R8", "H3", "M17", "O4", "E17", "K10", "J14", "F10", "N10"];
const at = (name: string) => (Number(name.slice(1)) - 1) * N + "ABCDEFGHJKLMNOPQRST".indexOf(name[0]);

function midGame(): GameView {
  const cells: string[] = Array(N * N).fill("");
  const history = MOVES.map((m, i) => {
    cells[at(m)] = i % 2 ? "w" : "b";
    return { by: i % 2 ? ("engram" as const) : ("owner" as const), text: m, at: at(m), taken: [] };
  });
  const go: GoView = { size: N, cells, last: at(MOVES[MOVES.length - 1]), ko: null, legal: cells.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0), captures: [0, 0], passes: 0, komi: 7.5, moves: MOVES, scoring: null, count: null, history };
  return { game_id: 1, kind: "go", status: "playing", owner_color: "black", started_by: "owner", turn: "owner", thinking: false, stalled: false, draw: null, declined: null, can_offer_draw: false, level: null, level_from: null, pause: null, outcome: null, score: { owner: 0, engram: 0, draws: 0 }, chess: null, dama: null, tavla: null, go, darts: null, archery: null, bowling: null, pool: null, never: null, pong: null, options: { size: N }, created_at: 1 };
}

async function count(run: () => void | Promise<void>) {
  renders.count = 0;
  renders.by.clear();
  renders.on = true;
  await run();
  await act(async () => await Promise.resolve());
  renders.on = false;
  return { count: renders.count, by: [...renders.by].sort((a, b) => b[1] - a[1]) };
}

describe("a 19×19 Go game stays still while the camera moves", () => {
  it("renders no panel component for camera drags, wheel zooms and the world's motion ticks", async () => {
    const pane: GamePane = { game: midGame(), offer: null };
    const games = { pane: vi.fn(async () => pane), start: vi.fn(), move: vi.fn(), act: vi.fn(), answer: vi.fn(), discard: vi.fn() };
    const r = await rig({ deps: { games: games as unknown as GameApi, lang: "en" } });
    r.push(snapshot(named("Deniz")));
    await settle();
    await vi.waitFor(() => expect(document.querySelector("[data-go-board]")).not.toBeNull(), { timeout: 10_000 });
    expect(document.querySelectorAll("[data-go-point]").length).toBe(N * N);
    const canvas = document.createElement("canvas");
    canvas.id = "world";
    document.body.append(canvas);
    try {
      const camera = await count(() => {
        for (let i = 0; i < 60; i++) {
          fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 100, clientY: 100 });
          fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 100 + i, clientY: 100 + i / 2 });
          fireEvent.pointerUp(canvas, { pointerId: 1 });
          fireEvent.wheel(canvas, { deltaY: 40 });
        }
      });
      expect(camera.count, JSON.stringify(camera.by)).toBe(0);
      const ticks = await count(() => {
        r.push({ type: "actor_move", actor: "agent", path: [{ x: 0, y: 0 }, { x: 1, y: 1 }], start: 0, speed: 1 });
        r.push({ type: "animation_start", actor: "agent", animation: "coffee", item: "coffee_machine", start: 0, first_cycle_ms: 1 });
      });
      expect(ticks.by.map(([n]) => n), JSON.stringify(ticks.by)).not.toEqual(expect.arrayContaining(["GoBoardView"]));
      expect(ticks.by.map(([n]) => n)).not.toEqual(expect.arrayContaining(["GoBoard"]));
      const next = midGame();
      next.go!.cells[at("Q10")] = "b";
      next.go!.history = [...next.go!.history, { by: "owner", text: "Q10", at: at("Q10"), taken: [] }];
      const moved = await count(() => r.push({ type: "game", game: next, offer: null }));
      expect(moved.by.map(([n]) => n), "a real move still redraws the board").toEqual(expect.arrayContaining(["GoBoardView"]));
    } finally {
      canvas.remove();
    }
  });
});
