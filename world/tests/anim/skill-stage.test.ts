import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { DARTS, DART_TIMES, stuckPose } from "../../src/anim/kits/gameroom/darts";
import { DARTS_GAME, boardSpot, gameDarts, planOf, throwsOf } from "../../src/anim/kits/gameroom/darts-game";
import { POOL, tableFor } from "../../src/anim/kits/gameroom/pool";
import { POOL_GAME, ballsNow, contactsBetween, poolPlan, slotOf } from "../../src/anim/kits/gameroom/pool-game";
import { watcherFor } from "../../src/sfx/ahead";
import { WATCH } from "../../src/sfx/rules";
import type { ItemFx } from "../../src/anim/actor";
import { copiesOf, spot } from "../../src/anim/spots";
import { GAMEROOM_GEAR } from "../../src/items/gameroom-gear";
import { buildLive } from "../../src/fx/live";
import type { BoardView } from "../../src/protocol/BoardView";

const BOARD = copiesOf("dartboard")[0].id;
const TABLE = copiesOf("pool_table")[0].id;

function dartsView(): BoardView {
  const dart = (x_mm: number, y_mm: number, at: number) => ({ x_mm, y_mm, at });
  return {
    game: "darts",
    color: "black",
    cells: [],
    mine: [],
    theirs: [],
    moved: null,
    ply: 6,
    skill: {
      visits: [
        { engram: false, from: 0, darts: [dart(30, 140, 1000), dart(-40, 90, 2000), dart(0, 0, 3000)] },
        { engram: true, from: 3000, darts: [dart(0, 103, 4000), dart(16, 101, 4100), dart(-16, 101, 4200)] },
      ],
      pool: null,
    },
  };
}

function poolView(): BoardView {
  const frames = Array.from({ length: 12 }, (_, i) => [0, 560 + i * 40, 560, 1, 1680, 560]);
  return {
    game: "pool",
    color: "black",
    cells: [],
    mine: [],
    theirs: [],
    moved: null,
    ply: 1,
    skill: {
      visits: [],
      pool: { width_mm: 2240, height_mm: 1120, balls: [[0, 1000, 560], [1, 1680, 560]], shot: { engram: true, at: 8000, angle_cdeg: 0, fps: 30, frames, hits: [{ t_ms: 0, hit: "cue", speed_mms: 1500 }, { t_ms: 250, hit: "ball", speed_mms: 1200 }] } },
    },
  };
}

function standing(at: string, animation: string, view: BoardView) {
  const s = spot(at);
  const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
  actor.push({ type: "animation_start", start: 0, animation, item: at, board: { view, at: null, shift: 0 } });
  return { s, actor };
}

describe("darts against the owner at the game room's dartboard", () => {
  it("is a move of the dartboard that reuses the darts pastime's timing", () => {
    const m = move(DARTS_GAME.id);
    expect(m.item).toBe("dartboard");
    expect(m.enter).toBe(move("darts").enter);
    expect(m.exit).toBe(move("darts").exit);
  });

  it("puts each engine dart on the model board at its regulation ring", () => {
    const D = GAMEROOM_GEAR.dart;
    const t20 = boardSpot({ x_mm: 0, y_mm: 103, at: 0 });
    expect(t20[0]).toBeCloseTo(0, 6);
    expect(t20[1] / D.board).toBeGreaterThan(0.58);
    expect(t20[1] / D.board).toBeLessThan(0.63);
    const miss = boardSpot({ x_mm: 300, y_mm: 0, at: 0 });
    expect(Math.hypot(miss[0], miss[1])).toBeLessThanOrEqual(D.surround);
  });

  it("walks to the board, pulls the owner's darts, then throws its own three at the game's landing points with the right hand", () => {
    const { s, actor } = standing(BOARD, DARTS_GAME.id, dartsView());
    const plan = planOf({ view: dartsView(), at: null, shift: 0 })!;
    const th = throwsOf(plan)!;
    expect(th.start).toBe(3);
    expect(th.ready).toBeCloseTo(3 + DART_TIMES.set - DART_TIMES.look, 6);
    expect(th.times[0]).toBeCloseTo(th.ready, 6);
    expect(th.times[1] - th.times[0]).toBeCloseTo(DARTS.throw, 6);
    const fx = (t: number) => actor.at(t).items.find((x) => x.id === BOARD)!;
    const before = gameDarts(s, fx(3.2));
    expect(before.every((d) => d.shown)).toBe(true);
    expect(before.map((d) => d.spot)).toEqual(plan.visits[0].darts.map((d) => d.spot));
    const pulled = gameDarts(s, fx(th.ready - 0.5));
    expect(pulled.every((d) => !d.shown)).toBe(true);
    const aim = actor.at(th.times[0] + (DARTS.marks[1] + DARTS.marks[2]) / 2).frame;
    expect(aim.held.some((h) => h.kind === "dart.0" && h.hand === "R")).toBe(true);
    const done = gameDarts(s, fx(th.times[2] + DARTS.throw + 1));
    expect(done.every((d) => d.shown)).toBe(true);
    done.forEach((d, k) => expect(d.spot).toEqual(boardSpot(dartsView().skill!.visits[1].darts[k])));
    const p = stuckPose(s, done[0].spot);
    expect(p.at[1]).toBeGreaterThan(1);
  });

  it("only watches the board while the owner throws", () => {
    const view = dartsView();
    view.skill!.visits.push({ engram: false, from: 4200, darts: [{ x_mm: 0, y_mm: 0, at: 30000 }] });
    const { s, actor } = standing(BOARD, DARTS_GAME.id, view);
    const late = actor.at(40);
    expect(late.frame.held.filter((h) => h.hand === "R")).toEqual([]);
    const board = gameDarts(s, late.items.find((x) => x.id === BOARD)!);
    expect(board.filter((d) => d.shown).length).toBe(1);
  });
});

describe("pool against the owner at the game room's table", () => {
  it("is a move of the pool table", () => {
    expect(move(POOL_GAME.id).item).toBe("pool_table");
  });

  it("strikes the engram's shot from behind the cue ball with its eyes on the cue line, and the balls follow the server's frames", () => {
    const { s, actor } = standing(TABLE, POOL_GAME.id, poolView());
    const tb = tableFor(s);
    const plan = poolPlan({ view: poolView(), at: null, shift: 0 }, tb)!;
    const cue = plan.shot!.frames[0][0];
    const slot = slotOf(tb, plan)!;
    expect(slot.walk).toBeGreaterThan(0);
    const walking = actor.at(8 + slot.walk / 2).frame;
    expect(walking.held.some((h) => h.kind === "pool_cue")).toBe(true);
    const sight = actor.at(8 + slot.walk + (POOL.slotMarks[3] + POOL.slotMarks[4]) / 2 - POOL.slotMarks[1]).frame;
    const ball = tb.w(cue.x, tb.L.ballY, cue.z);
    expect(sight.look).toBeDefined();
    expect(Math.hypot(sight.look!.p[0] - ball[0], sight.look!.p[2] - ball[2])).toBeLessThan(0.05);
    expect(sight.face ?? 0).toBe(0);
    const d = tb.dir(plan.shot!.d2[0], plan.shot!.d2[1]);
    expect((sight.x - ball[0]) * d.x + (sight.y - ball[2]) * d.z).toBeLessThan(0);
    const strike = slot.strike;
    expect(strike).toBeCloseTo(8 + slot.walk + POOL.strike - POOL.slotMarks[1], 6);
    expect(ballsNow(plan, strike - 0.1, tb)).toEqual(plan.shot!.frames[0]);
    expect(ballsNow(plan, strike + 2 / 30 + 0.001, tb)).toEqual(plan.shot!.frames[2]);
    expect(ballsNow(plan, strike + 10, tb)).toEqual(plan.balls);
  });

  it("keeps the rack triangle off the table, under it, for the whole game, and shows the server's balls", () => {
    const { s, actor } = standing(TABLE, POOL_GAME.id, poolView());
    const live = buildLive(s.place);
    const rack = live.parts("pool.rack");
    expect(rack.length).toBe(3);
    const before = rack.map((o) => o.position.y);
    const tb = tableFor(s);
    const plan = poolPlan({ view: poolView(), at: null, shift: 0 }, tb)!;
    const slot = slotOf(tb, plan)!;
    for (const t of [POOL.enter + 0.5, slot.strike + 10]) {
      live.update(actor.at(t).items.find((x) => x.id === TABLE)!);
      expect(rack.every((o) => o.position.y < 0.05)).toBe(true);
    }
    const ball = live.part("pool.ball.cue")!;
    const end = plan.balls.find((b) => b.id === 0)!;
    expect(ball.position.x).toBeCloseTo(end.x, 6);
    expect(ball.position.z).toBeCloseTo(end.z, 6);
    live.update({ move: null, phase: "idle", t: 0, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: 0, robot: false });
    expect(rack.map((o) => o.position.y)).toEqual(before);
  });

  it("sounds each contact of the server's shot once, however fast the house redraws, and stays quiet while the balls rest", () => {
    const s = spot(TABLE);
    const tb = tableFor(s);
    const board = { view: poolView(), at: null, shift: 0 };
    const plan = poolPlan(board, tb)!;
    const strike = slotOf(tb, plan)!.strike;
    expect(contactsBetween(plan, strike - 1, strike + 1, tb).map((c) => c.hit)).toEqual(["cue", "ball"]);
    const watch = watcherFor(POOL_GAME.id)!;
    const run = (fps: number, from: number, to: number) => {
      let past: number[][][] = [];
      const heard: string[][] = [];
      for (let t = from; t <= to; t += 1 / fps) {
        const fx = { board, started: 0, phase: "enter", t, cycle: 0 } as unknown as ItemFx;
        const { read, hits } = watch(s, fx, past);
        past = [read, ...past].slice(0, 2);
        for (const h of hits) heard.push(h.sounds);
      }
      return heard;
    };
    for (const fps of [24, 60, 144]) {
      const heard = run(fps, strike - 0.5, strike + 3);
      expect(heard, `${fps} fps`).toEqual([WATCH.cue.sounds, WATCH.clack.sounds]);
    }
    expect(run(60, strike + 1, strike + 6)).toEqual([]);
  });

  it("waits and watches the cue ball while the owner shoots", () => {
    const view = poolView();
    view.skill!.pool!.shot!.engram = false;
    const { s, actor } = standing(TABLE, POOL_GAME.id, view);
    const f = actor.at(POOL.enter + 2).frame;
    expect(f.held.every((h) => h.kind === "pool_cue")).toBe(true);
    const tb = tableFor(s);
    const plan = poolPlan({ view, at: null, shift: 0 }, tb)!;
    expect(ballsNow(plan, 8.01, tb)).toEqual(plan.shot!.frames[0]);
  });
});
