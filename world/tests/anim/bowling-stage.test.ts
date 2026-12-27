import { describe, expect, it } from "vitest";
import { Actor } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { BOWL_HOUSE, geoOf, physEnd, planOf, rollEnd, wallOf } from "../../src/anim/kits/bowling/plan";
import { ballAt, cachedScript, segAt } from "../../src/anim/kits/bowling/script";
import { engramBall, laneShow, ownerBall, pinsAt, releaseOf, scoreAt } from "../../src/anim/kits/bowling/fx";
import { markOf } from "../../src/anim/kits/bowling/screen";
import { copiesOf, spot } from "../../src/anim/spots";
import { house } from "../../src/house";
import { ALLEY, laneZ, pinSpot } from "../../src/items/bowling/dims";
import { BALL_HOME, restY } from "../../src/items/bowling/lane";
import { BOWL_PACE, LANE } from "../../src/panel/games/bowling/rules";
import type { BoardView } from "../../src/protocol/BoardView";
import type { BowlRollStage } from "../../src/protocol/BowlRollStage";
import type { Staged } from "../../src/anim/kits/types";
import { watcherFor } from "../../src/sfx/ahead";
import { WATCH } from "../../src/sfx/rules";

const LANE_ID = copiesOf("bowling_lane")[0].id;
const S = spot(LANE_ID);
const FPS = 30;

function roll(engram: boolean, at: number, down: number[], before = Array.from({ length: 10 }, () => true)): BowlRollStage {
  const ball: number[] = [];
  for (let i = 0; i < 80; i++) ball.push(60, Math.round(i * 260));
  const left = before.map((b, k) => b && !down.includes(k));
  const pins = Array.from({ length: 40 }, (_, f) =>
    Array.from({ length: 10 }, (_, k) => {
      const [x, y] = pinSpot(k);
      const fallen = down.includes(k) ? Math.min(1, f / 12) : 0;
      return [Math.round(x * 1000), Math.round(y * 1000), Math.round(fallen * 1570), 0];
    }).flat(),
  );
  return { engram, at, routine_ms: engram ? 1200 : 0, seconds_ms: 4200, fps: FPS, pins_from_ms: 2400, hit_ms: 2400, gutter: false, before, left, ball, pins };
}

function view(last: BowlRollStage | null, next: boolean, extra: Partial<NonNullable<NonNullable<BoardView["skill"]>["bowling"]>> = {}): BoardView {
  const card = (frames: number[][]) => ({ frames, total: frames.flat().reduce((a, b) => a + b, 0) });
  return {
    game: "bowling",
    color: "black",
    cells: [],
    mine: [],
    theirs: [],
    moved: null,
    ply: 1,
    skill: {
      visits: [],
      pool: null,
      bowling: {
        from: 0,
        over: false,
        next_engram: next,
        frame: 1,
        ball: 2,
        standing: last ? last.left : Array.from({ length: 10 }, () => true),
        score: { owner: card(last && !last.engram ? [[last.before.length - last.left.filter(Boolean).length]] : []), engram: card(last && last.engram ? [[10 - last.left.filter(Boolean).length]] : []) },
        before: last ? { owner: card([]), engram: card([]) } : null,
        last,
        prev: null,
        ...extra,
      },
    },
  };
}

function staged(v: BoardView): Staged {
  return { view: v, at: null, shift: 0 };
}

describe("the bowling alley mirrors the game on the house lane", () => {
  it("is a move of the bowling lane that sits, picks a ball, bowls and watches", () => {
    const m = move("bowling_game");
    expect(m.item).toBe("bowling_lane");
    expect(m.held).toBe("bowling_ball");
    expect(m.enter).toBe(BOWL_HOUSE.enter);
    expect(m.loop).toBe(BOWL_HOUSE.demo.cycle);
    expect(m.exit).toBe(BOWL_HOUSE.exit);
  });

  it("keeps the engram's ball on the ball return and its seat, rack and lane where the layout put them", () => {
    const g = geoOf(S);
    const ret = house.obstacles.find((o) => o.name === "top donus")!;
    const cx = (ret.box[0] + ret.box[2]) / 2;
    const cz = (ret.box[1] + ret.box[3]) / 2;
    expect(S.place.x + BALL_HOME[0]).toBeCloseTo(cx, 3);
    expect(S.place.z + BALL_HOME[2]).toBeCloseTo(cz + ALLEY.ret.balls[0], 3);
    expect(BALL_HOME[1]).toBeCloseTo(restY(), 6);
    expect(g.ball[0]).toBeCloseTo(cx, 3);
    const seats = house.obstacles.find((o) => o.name === "bowling koltuklari")!;
    expect(g.seatFront.x).toBeGreaterThan(seats.box[2]);
    expect(g.seatFront.x).toBeLessThan(S.place.box[0]);
    const gantry = house.obstacles.find((o) => o.name === "skor kulesi")!;
    expect(S.place.z + ALLEY.screen.z).toBeCloseTo((gantry.box[1] + gantry.box[3]) / 2, 3);
    expect(S.place.z + laneZ(0)).toBeCloseTo(S.place.box[3], 6);
    expect(laneZ(LANE.head)).toBeCloseTo(ALLEY.lane.head, 6);
    expect(ALLEY.lane.foul - ALLEY.lane.head).toBeGreaterThan(7.5);
  });

  it("plays each ball on the house lane on the pane's clock: fast down the lane, then real time into the pins", () => {
    const r = roll(false, 50_000, [0, 1, 2, 4]);
    const p = planOf(staged(view(r, true)))!;
    const pinsFrom = r.pins_from_ms / 1000;
    expect(wallOf(pinsFrom - BOWL_PACE.slowBefore, pinsFrom)).toBeCloseTo((pinsFrom - BOWL_PACE.slowBefore) / BOWL_PACE.ball, 9);
    expect(wallOf(pinsFrom + 1, pinsFrom) - wallOf(pinsFrom, pinsFrom)).toBeCloseTo(1, 9);
    expect(rollEnd(p.last!)).toBeCloseTo(wallOf(physEnd(p.last!), pinsFrom), 9);
  });

  it("lays the pins standing before a ball, the game's pins down after it, and racks ten after a closed frame", () => {
    const r = roll(false, 50_000, [0, 1, 2, 4]);
    const p = planOf(staged(view(r, true)))!;
    const sc = cachedScript(p, geoOf(S), 10);
    const at = releaseOf(sc, p.last!);
    expect(at).toBe(50);
    const up = (now: number) => pinsAt(p, sc, now).pins.map((x) => x.opacity > 0.5 && x.tilt < 0.6);
    expect(up(at - 1)).toEqual(r.before);
    const settled = at + rollEnd(p.last!) + 0.1;
    expect(up(settled)).toEqual(r.left);
    expect(up(at + rollEnd(p.last!) + BOWL_PACE.sweep + BOWL_HOUSE.rackDrop + 0.1)).toEqual(r.left);
    const closed = planOf(staged(view(roll(false, 50_000, [0, 1, 2, 4]), true, { standing: Array.from({ length: 10 }, () => true) })))!;
    const sc2 = cachedScript(closed, geoOf(S), 10);
    expect(pinsAt(closed, sc2, at + rollEnd(closed.last!) + BOWL_PACE.sweep + BOWL_HOUSE.rackDrop + 0.1).pins.every((x) => x.opacity > 0.99 && x.tilt === 0)).toBe(true);
  });

  it("shows the score from before a ball until the ball hits, and the game's score after, with the pins it left", () => {
    const r = roll(true, 80_000, [0, 2, 5]);
    const v = view(r, false);
    const p = planOf(staged(v))!;
    const sc = cachedScript(p, geoOf(S), 10);
    const at = releaseOf(sc, p.last!);
    const pinsFrom = r.pins_from_ms / 1000;
    const before = scoreAt(p, sc, at + 0.2, pinsAt(p, sc, at + 0.2).pins);
    expect(before.score).toEqual(v.skill!.bowling!.before);
    expect(before.turn).toBe("engram");
    const after = laneShow(p, sc, at + wallOf(pinsFrom + BOWL_PACE.callAfter, pinsFrom) + 1.6);
    expect(after.score.score).toEqual(v.skill!.bowling!.score);
    expect(after.score.standing).toEqual(r.left);
    expect(markOf([10], false)).toBe("strike");
    expect(markOf([7, 3], false)).toBe("spare");
    expect(markOf([7, 1], false)).toBe("open");
    expect(markOf([7], false)).toBe("none");
  });

  it("walks the engram from its seat to the return, picks the ball, stands ready and releases it at the game's moment", () => {
    const owner = roll(false, 40_000, [0, 1]);
    const p = planOf(staged(view(owner, true)))!;
    const g = geoOf(S);
    const sc = cachedScript(p, g, 10);
    expect(segAt(sc, 39).kind).toBe("seat");
    const up = sc.segs.find((s) => s.kind === "rise")!;
    expect(up.t0).toBeCloseTo(40 + BOWL_HOUSE.react, 6);
    const ready = sc.segs.find((s) => s.kind === "ready")!;
    expect(ballAt(sc, ready.t0 + 0.1).where).toBe("held");
    const mine = roll(true, Math.round((ready.t1 + 3) * 1000), [3, 4], owner.left.map(() => true));
    const p2 = planOf(staged(view(mine, false, { prev: { engram: false, at: 40_000, routine_ms: 0, pins_from_ms: 2400, ball_frames: 80, pin_frames: 40, x_mm: 60 } })))!;
    const sc2 = cachedScript(p2, g, 10);
    const rh = releaseOf(sc2, p2.last!);
    expect(rh).toBeCloseTo(mine.at / 1000, 6);
    const approach = sc2.segs.find((s) => s.kind === "approach")!;
    expect(approach.t1).toBeCloseTo(rh, 6);
    expect(approach.t1 - approach.t0).toBeCloseTo(mine.routine_ms / 1000, 6);
    expect(ballAt(sc2, rh - 0.05).where).toBe("held");
    expect(ballAt(sc2, rh + 0.5).where).toBe("lane");
    const b = engramBall(sc2, rh + 1)!;
    expect(b.z).toBeLessThan(ALLEY.lane.foul);
    expect(ownerBall(sc2, rh + 1)).toBeNull();
    const back = sc2.segs.filter((s) => s.kind === "sit").pop()!;
    expect(back.t0).toBeGreaterThan(rh + rollEnd(p2.last!));
    expect(segAt(sc2, back.t1 + 1).kind).toBe("seat");
  });

  it("lets the owner's ball roll on the lane while the engram watches from its seat", () => {
    const owner = roll(false, 40_000, [0]);
    const p = planOf(staged(view(owner, false)))!;
    const sc = cachedScript(p, geoOf(S), 10);
    expect(segAt(sc, 41).kind).toBe("seat");
    expect(ownerBall(sc, 41)).not.toBeNull();
    expect(ownerBall(sc, 40 + rollEnd(p.last!) + 1)).toBeNull();
  });

  it("sounds the house lane's roll, pins and sweep once each per ball, however fast the house redraws", () => {
    const watch = watcherFor("bowling_game")!;
    expect(watch).not.toBeNull();
    for (const fps of [30, 60, 144]) {
      const actor = new Actor({ start: { x: S.stand.x, y: S.stand.y, heading: S.look } });
      const v = view(roll(false, 5_000, [0, 1, 2]), true);
      actor.push({ type: "animation_start", start: 0, animation: "bowling_game", item: LANE_ID, board: { view: v, at: null, shift: 0 } });
      let past: number[][][] = [];
      const heard: string[] = [];
      for (let t = 0; t < 20; t += 1 / fps) {
        const fx = actor.at(t).items.find((x) => x.id === LANE_ID);
        if (!fx) continue;
        const { read, hits } = watch(S, fx, past);
        past = [read, ...past].slice(0, 2);
        for (const h of hits) heard.push(h.sounds[0]);
      }
      const count = (id: string) => heard.filter((x) => x === id).length;
      expect(count(WATCH.bowlRoll.sounds[0]), `${fps} fps`).toBe(1);
      expect(count(WATCH.bowlPins.sounds[0]) + count(WATCH.bowlStrike.sounds[0]), `${fps} fps`).toBe(1);
      expect(count(WATCH.bowlSweep.sounds[0]), `${fps} fps`).toBeLessThanOrEqual(1);
    }
  });

  it("drives the whole loop through the actor at the lane without an error", () => {
    const actor = new Actor({ start: { x: S.stand.x, y: S.stand.y, heading: S.look } });
    const v = view(roll(false, 5_000, [0, 1, 2]), true);
    actor.push({ type: "animation_start", start: 0, animation: "bowling_game", item: LANE_ID, board: { view: v, at: null, shift: 0 } });
    for (let t = 0; t < 30; t += 0.25) {
      const f = actor.at(t);
      expect(Number.isFinite(f.x) && Number.isFinite(f.y)).toBe(true);
    }
  });
});
