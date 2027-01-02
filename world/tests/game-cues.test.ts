import { describe, expect, it } from "vitest";

import { cuesFor, GAME_CUE_SOUNDS } from "../src/panel/games/cues";
import type { ChessFrame, GameView, HopView, NeverRound, TavlaView } from "../src/protocol";

function view(over: Partial<GameView>): GameView {
  return {
    game_id: 1,
    kind: "chess",
    status: "playing",
    owner_color: "white",
    started_by: "owner",
    turn: "owner",
    thinking: false,
    stalled: false,
    draw: null,
    declined: null,
    can_offer_draw: true,
    level: null,
    level_from: null,
    pause: null,
    outcome: null,
    score: { owner: 0, engram: 0, draws: 0 },
    chess: null,
    dama: null,
    tavla: null,
    go: null,
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
    never: null,
    pong: null,
    options: {},
    created_at: 1,
    ...over,
  };
}

const frame = (over: Partial<ChessFrame>): ChessFrame => ({ by: "engram", san: "e5", piece: "p", from: 52, to: 36, taken: null, captured: null, rook: null, promo: null, check: null, cells: [], ...over });

function chess(history: ChessFrame[]): GameView {
  return view({ chess: { cells: [], check: null, last: null, moves: [], legal: [], taken_by_owner: [], taken_by_engram: [], start: [], history } });
}

function tavla(over: Partial<TavlaView>): GameView {
  const side = Array(26).fill(0);
  return view({
    kind: "tavla",
    tavla: { owner: side, engram: side, dice: null, left: [], opening: null, hops: [], pending: [], last: null, pips: [0, 0], off: [0, 0], can_roll: false, can_confirm: false, chains: [], start: { owner: side, engram: side }, history: [], ...over },
  });
}

describe("board game sound cues", () => {
  it("names a cue for every moment and maps each to a sound", () => {
    expect(Object.keys(GAME_CUE_SOUNDS).sort()).toEqual(["capture", "check", "checker", "clink", "dice", "draw", "drawn", "hit", "loss", "move", "off", "stone", "stones", "win"]);
    expect(GAME_CUE_SOUNDS.clink).toBe("ice-glass");
    expect(GAME_CUE_SOUNDS.move).toBe("chess-piece");
    expect(GAME_CUE_SOUNDS.stone).toBe("go-stone");
    expect(GAME_CUE_SOUNDS.stones).toBe("checker-off");
  });

  it("plays a move, a capture with check, a draw offer and each ending", () => {
    expect(cuesFor(chess([]), chess([frame({})]))).toEqual(["move"]);
    expect(cuesFor(chess([]), chess([frame({ captured: "n", check: 4 })]))).toEqual(["capture", "check"]);
    expect(cuesFor(chess([]), { ...chess([]), draw: { by: "engram", ply: 4 } })).toEqual(["draw"]);
    expect(cuesFor(chess([]), { ...chess([]), outcome: { winner: "owner", end: "checkmate", points: 1 } })).toEqual(["win"]);
    expect(cuesFor(chess([]), { ...chess([]), outcome: { winner: "engram", end: "resign", points: 1 } })).toEqual(["loss"]);
    expect(cuesFor(chess([]), { ...chess([]), outcome: { winner: null, end: "agreed", points: 0 } })).toEqual(["drawn"]);
    expect(cuesFor(chess([frame({})]), chess([frame({})]))).toEqual([]);
    expect(cuesFor(null, chess([frame({})]))).toEqual([]);
  });

  it("rolls the dice, sets a checker, hits and bears off in backgammon", () => {
    const hop = (over: Partial<HopView>): HopView => ({ from: 24, to: 18, die: 6, hit: false, ...over });
    expect(cuesFor(tavla({}), tavla({ dice: [6, 3] }))).toEqual(["dice"]);
    expect(cuesFor(tavla({ dice: [6, 3] }), tavla({ dice: [6, 3], pending: [hop({})] }))).toEqual(["checker"]);
    expect(cuesFor(tavla({ dice: [6, 3] }), tavla({ dice: [6, 3], pending: [hop({ hit: true })] }))).toEqual(["hit"]);
    expect(cuesFor(tavla({ dice: [6, 3] }), tavla({ dice: [6, 3], pending: [hop({ from: 3, to: 0 })] }))).toEqual(["off"]);
    const engram = { by: "engram" as const, dice: [6, 3], hops: [hop({}), hop({ from: 13, to: 10, die: 3, hit: true })], text: "", after: { owner: [], engram: [] } };
    expect(cuesFor(tavla({}), tavla({ history: [engram] }))).toEqual(["hit"]);
  });

  it("clinks once a Never have I ever round turns face up, whoever answers last", () => {
    const never = (rounds: NeverRound[]): GameView => view({ kind: "never_have_i_ever", never: { rounds, owner_shots: 0, engram_shots: 0, writer: "owner", can_say: false, can_answer: true, enough: null } });
    const round = (owner: boolean | null, engram: boolean | null): NeverRound => ({ by: "owner", text: "Ben hiç uçmadım.", owner, engram });
    expect(cuesFor(never([]), never([round(null, null)]))).toEqual([]);
    expect(cuesFor(never([round(null, null)]), never([round(true, null)]))).toEqual([]);
    expect(cuesFor(never([round(true, null)]), never([round(true, false)]))).toEqual(["clink"]);
    expect(cuesFor(never([round(null, true)]), never([round(false, true)]))).toEqual(["clink"]);
    expect(cuesFor(never([round(false, true)]), never([round(false, true), round(null, null)]))).toEqual([]);
  });
});
