import { arcadePlan } from "../anim/kits/gameroom/arcade";
import { at as ballOnTable, tableOf } from "../anim/kits/gameroom/billiards";
import { throwTimes } from "../anim/kits/gameroom/darts";
import { foosGame, kicksOf } from "../anim/kits/gameroom/foosball";
import { PINBALL, ballPlan } from "../anim/kits/gameroom/pinball";
import { scriptOf } from "../anim/kits/gameroom/pool";
import { ballAt as tennisBall, hitsOf, tennisGame } from "../anim/kits/gameroom/tennis";
import { GO_MOVES, goTimes } from "../anim/kits/gameroom/go";
import { NEVER_MOVE, neverHits } from "../anim/kits/bar/never";
import { PONG_MOVE, pongHits } from "../anim/kits/terrace/pong";
import type { FxState, Spot } from "../anim/kits/types";
import { GAME_SOUNDS } from "./rules";

export type Hit = { t: number; sounds: string[]; layer: string[]; gain: number; rate?: number; dur?: number; span?: number };

type Board = Pick<FxState, "board" | "started">;

type Timing = (s: Spot, move: string, cycle: number, fx?: Board) => Hit[];

const G = GAME_SOUNDS;

const POOL_MOVES = ["pool", "pool.duel", "pool.robot"];

const hit = (t: number, c: { sounds: string[]; layer: string[]; gain: number }): Hit => ({ t, sounds: c.sounds, layer: c.layer, gain: c.gain });

function darts(s: Spot, move: string, cycle: number): Hit[] {
  if (move !== "darts") return [];
  return [0, 1, 2].map((k) => hit(throwTimes(s, cycle, k).land, G.dart));
}

function tennis(s: Spot, move: string, cycle: number): Hit[] {
  const game = tennisGame(move);
  if (!game) return [];
  const hits = hitsOf(s, cycle, game);
  const out = hits.map((h) => hit(h.t, G.paddle));
  const near = (t: number) => hits.some((h) => Math.abs(h.t - t) < G.tennis.clear);
  const from = hits[0]?.t ?? 0;
  const to = hits.length ? hits[hits.length - 1].t + G.tennis.tail : 0;
  let a = tennisBall(s, from, cycle, game).p[1];
  let b = tennisBall(s, from + G.tennis.step, cycle, game).p[1];
  for (let t = from + 2 * G.tennis.step; t <= to; t += G.tennis.step) {
    const c = tennisBall(s, t, cycle, game).p[1];
    const mid = t - G.tennis.step;
    if (b < a && b <= c && !near(mid)) out.push(hit(mid, G.bounce));
    a = b;
    b = c;
  }
  return out;
}

function foosball(_s: Spot, move: string, cycle: number): Hit[] {
  const game = foosGame(move);
  return game ? kicksOf(game, cycle).map((k) => hit(k.t, G.kick)) : [];
}

function pinball(s: Spot, _move: string, _cycle: number): Hit[] {
  const out: Hit[] = [];
  for (let round = 0; round < PINBALL.balls.length; round++) {
    const b = ballPlan(s.place.w, s.place.d, round);
    const base = round * PINBALL.loop;
    for (const [, start] of b.flips) out.push(hit(base + start, G.flipper));
    for (const [t] of b.hits) out.push(hit(base + t, G.bumper));
  }
  return out;
}

function pool(s: Spot, move: string, _cycle: number): Hit[] {
  if (!POOL_MOVES.includes(move)) return [];
  const sc = scriptOf(tableOf(s.place.w, s.place.d), move === "pool" ? "alone" : "duel");
  const out: Hit[] = [];
  sc.strikes.forEach((strike, k) => {
    out.push(hit(strike, G.strike));
    const track = sc.tracks[k];
    for (let i = 1; i < track.start.length; i++) {
      if (sc.outs[k][i]) continue;
      for (let t = 0; t <= G.pool.span; t += G.pool.step) {
        const p = ballOnTable(track, i, t);
        if (Math.hypot(p.x - track.start[i][0], p.z - track.start[i][1]) > G.pool.moved) {
          out.push(hit(strike + t, G.clack));
          break;
        }
      }
    }
  });
  return out;
}

function go(_s: Spot, move: string, cycle: number, fx?: Board): Hit[] {
  return goTimes(move, cycle, fx?.board ?? null, fx?.started).map((t) => hit(t, G.stone));
}

function never(_s: Spot, move: string, cycle: number, fx?: Board): Hit[] {
  if (move !== NEVER_MOVE) return [];
  return neverHits(fx?.board ?? null, fx?.started, cycle).map((h) => hit(h.t, G.never[h.cue]));
}

function pong(_s: Spot, move: string, cycle: number, fx?: Board): Hit[] {
  if (move !== PONG_MOVE.id) return [];
  return pongHits(fx?.board ?? null, fx?.started, cycle).map((h) => hit(h.t, G.pong[h.cue]));
}

function arcade(_s: Spot, _move: string, cycle: number): Hit[] {
  return arcadePlan(cycle).buttons.map(([t]) => hit(t, G.button));
}

const BY_ITEM: Record<string, Timing> = {
  dartboard: darts,
  ping_pong_table: tennis,
  foosball_table: foosball,
  pinball_machine: pinball,
  pool_table: pool,
  arcade_cabinet: arcade,
  go_table: go,
  bar_counter: never,
  beer_pong_table: pong,
};

export function timedItems(): string[] {
  return Object.keys(BY_ITEM);
}

export function timedFor(item: string, move: string): boolean {
  if (item === "dartboard") return move === "darts";
  if (item === "pool_table") return POOL_MOVES.includes(move);
  if (item === "go_table") return (Object.values(GO_MOVES) as string[]).includes(move);
  if (item === "bar_counter") return move === NEVER_MOVE;
  if (item === "beer_pong_table") return move === PONG_MOVE.id;
  return item in BY_ITEM;
}

const cache = new Map<string, Hit[]>();

export function hitsFor(s: Spot, move: string, cycle: number, fx?: Board): Hit[] {
  const timing = BY_ITEM[s.kind];
  if (!timing) return [];
  const shots = fx?.board?.view.never;
  const pong = fx?.board?.view.skill?.pong;
  const key = `${s.id}|${move}|${cycle}|${fx?.board?.view.cells.length ?? 0}|${fx?.board?.at ?? ""}|${fx?.started ?? ""}|${shots ? `${shots.engram.join(",")}/${shots.owner.join(",")}/${fx?.board?.shift ?? 0}` : ""}|${pong ? `${pong.game}/${pong.first}/${pong.throws.length}/${fx?.board?.shift ?? 0}` : ""}`;
  let found = cache.get(key);
  if (!found) {
    found = timing(s, move, cycle, fx).sort((a, b) => a.t - b.t);
    if (cache.size > G.cache) cache.clear();
    cache.set(key, found);
  }
  return found;
}
