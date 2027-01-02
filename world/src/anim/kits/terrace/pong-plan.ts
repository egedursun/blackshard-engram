import type { PongStage } from "../../../protocol/PongStage";
import { PONG, rimY, type RackCup, type Side } from "../../../items/pong/dims";
import { pathOf, type Path, type Shot } from "../../../items/pong/path";
import type { Staged } from "../types";

// Beer pong at the terrace table (the server's pong_game: minigames/pong/view.rs `stage`): the game's last throws, each
// as the engine played it, turned into the table's timeline on the actor's clock. The throws play one after another in
// the server's order, never two at once, as the owner's pane plays them: each waits until the one before it is over
// (its ball at rest, a sunk cup off the table, a re-rack done, the thrower's reaction over; the engram's drink goes
// on as the owner throws, and the engram's own next throw waits for it). The engram's own
// throws are played by its body (it picks its ball out of its rinse cup, then the arc shot); the owner has no body, so
// the owner's ball rises out of its rinse cup and is thrown from the owner's end when the owner threw it, or once the
// table is free. Every cup the owner sinks is drunk by the engram as soon as it is free; every cup the engram sinks is taken
// off the owner's end. A side down to three cups is re-racked once its last hit cup is gone, and overtime sets three
// fresh cups a side.

export const PONG_PLAY = {
  enter: 2.2,
  exit: 1.8,
  loop: 24,
  // The engram's throw, from the step to its rinse cup: the pick (a step to the cup and a reach down, the ball pinched
  // out of the water at `pinch`, a shake of the wrist, back into the stance with the ball held up at the chest), then
  // the shot's marks (raised to the aim with the elbow up, a sighting bob, the cock and the flick that lets it go at
  // the release, the follow-through held at the cups, back to rest), seconds.
  pick: 1.5,
  pinch: 0.64,
  shot: [0, 0.5, 0.92, 1.14, 1.48, 2.2],
  // After its ball has come down, the engram's reaction: a fist pump on a hit, a slump and a shake of the head on a
  // miss, seconds; a cup the owner sinks on its side makes it wince for `react` before it steps in to drink.
  cheer: 1.5,
  miss: 1.3,
  // The owner's ball: it rises out of the owner's rinse cup to the owner's release point before the throw.
  rise: 0.5,
  lead: 0.15,
  // A cup the engram drinks, from the ball's splash: the wince, then the drink's marks (step in and reach, grip, lift,
  // to the lips, the chug, down, onto the stack of empties, the hand back, step back), seconds.
  react: 1.0,
  drink: [0, 0.9, 1.15, 1.95, 2.25, 3.65, 4.15, 5.0, 5.45, 6.1],
  // A cup the owner loses: it wobbles from the splash, then lifts, tips toward the owner's end and is taken away.
  wobble: 0.55,
  away: 0.85,
  // A re-rack: the cups left glide into the small triangle; overtime's fresh cups rise into place.
  glide: 0.8,
  fresh: 0.6,
  // After a ball has settled, it is back in its side's rinse cup this much later.
  back: 0.6,
  // A cup or ball taken into the hand stays on the table until the held one has faded in over it (anim FADE.span).
  handover: 0.12,
  // The demo (`?anim=pong_game`): one throw each way every cycle, the owner's sinking a cup the engram drinks.
  demo: { owner: 2.0, engram: 11.5 },
};

const P = PONG_PLAY;

export type PlanShot = Shot & { index: number; at: number; rerack: boolean; then: string; left: RackCup[] };

export type Plan = { game: number; over: boolean; next: boolean; before: Record<Side, RackCup[]>; shots: PlanShot[]; demo: boolean; drunk: number };

const cupOf = (c: number[] | null | undefined): RackCup | null => (c ? [c[0], c[1], c[2]] : null);

const plans = new WeakMap<object, Plan>();

export function planOf(board: Staged | null | undefined): Plan | null {
  const stage: PongStage | undefined = board?.view.skill?.pong;
  if (!board || !stage) return null;
  const hit = plans.get(stage);
  if (hit) return hit;
  const sec = (ms: number) => ms / 1000 + (board.shift ?? 0);
  const shots = stage.throws.map(
    (t): PlanShot => ({
      thrower: t.engram ? "engram" : "owner",
      pitch: t.pitch_mrad / 1000,
      yaw: t.yaw_mrad / 1000,
      speed: t.speed_mms / 1000,
      flight: t.flight_ms / 1000,
      x: t.x_mm,
      y: t.y_mm,
      landing: t.landing,
      cup: cupOf(t.cup),
      rim: cupOf(t.rim),
      hop: t.hop ? [t.hop[0], t.hop[1]] : null,
      index: t.index,
      at: sec(t.at),
      rerack: t.rerack,
      then: t.then,
      left: t.left.map((c) => [c[0], c[1], c[2]] as RackCup),
    }),
  );
  const plan: Plan = {
    game: stage.game,
    over: stage.over,
    next: stage.next_engram,
    before: { owner: stage.owner_before.map((c) => [c[0], c[1], c[2]] as RackCup), engram: stage.engram_before.map((c) => [c[0], c[1], c[2]] as RackCup) },
    shots,
    demo: false,
    drunk: stage.drunk_before,
  };
  plans.set(stage, plan);
  return plan;
}

// ---- the engine's launch, for the demo -----------------------------------------------------------------------------

/// The launch that brings a ball from `thrower`'s hand down on (x, y) of the other side's rim plane at `speed` (the
/// engine's physics::solve, high solution), and its time to the rim plane.
export function solveShot(x: number, y: number, speed = PONG.speed.natural): { pitch: number; yaw: number; speed: number; flight: number } {
  const L = PONG.table.length;
  const along = L + PONG.release.back - y / 1000;
  const across = x / 1000;
  const d = Math.hypot(along, across);
  const yaw = Math.atan2(across, along);
  const dy = rimY() - PONG.release.height;
  const g = PONG.gravity;
  const a = (g * d * d) / (2 * speed * speed);
  const disc = d * d - 4 * a * (a + dy);
  const pitch = disc < 0 ? (Math.PI / 2 + Math.atan(dy / d)) / 2 : Math.atan((d + Math.sqrt(disc)) / (2 * a));
  const vh = speed * Math.cos(pitch);
  const vz = speed * Math.sin(pitch);
  const flight = (vz + Math.sqrt(vz * vz + 2 * g * -dy)) / g;
  void vh;
  return { pitch, yaw, speed, flight };
}

function cupAt(cups: RackCup[], n: number): RackCup {
  return cups.find((c) => c[0] === n) ?? cups[0];
}

function demoShot(thrower: Side, at: number, index: number, into: RackCup, left: RackCup[], rerack: boolean): PlanShot {
  const s = solveShot(into[1], into[2]);
  return { thrower, ...s, x: into[1], y: into[2], landing: "cup", cup: into, rim: null, hop: null, index, at, rerack, then: "next", left };
}

const demos = new Map<string, Plan>();

/// The demo: each cycle the owner sinks one of the engram's cups (the engram drinks it) and the engram sinks one of the
/// owner's (taken off), down to three cups a side, which are re-racked into the small triangle as in a game; then the
/// racks start full again.
export function demoPlan(started: number, cycle: number): Plan {
  const key = `${started}|${cycle}`;
  const hit = demos.get(key);
  if (hit) return hit;
  const ls = started + P.enter;
  const order = [5, 2, 8, 1, 9, 4, 10];
  const k = cycle % order.length;
  const full = PONG.rack;
  const gone = order.slice(0, k);
  const before = full.filter((c) => !gone.includes(c[0]));
  const n = order[k];
  const t0 = ls + cycle * P.loop;
  const rerack = before.length - 1 === PONG.small.length;
  const rest = rerack ? PONG.small : before.filter((c) => c[0] !== n);
  const shots = [demoShot("owner", t0 + P.demo.owner, cycle * 2, cupAt(before, n), rest, rerack), demoShot("engram", t0 + P.demo.engram, cycle * 2 + 1, cupAt(before, n), rest, rerack)];
  const plan: Plan = { game: 1, over: false, next: false, before: { owner: before, engram: before }, shots, demo: true, drunk: k };
  demos.set(key, plan);
  if (demos.size > 64) demos.delete(demos.keys().next().value!);
  return plan;
}

// ---- the timeline --------------------------------------------------------------------------------------------------

/// The engram's throw: from `t0` (the pick) to its release and its follow-through settled at `settled`; its ball's
/// fate is plain at `verdict` (a hit or a miss), and it reacts until `t1`.
export type Throwing = { kind: "throw"; t0: number; pick: boolean; release: number; settled: number; verdict: number; hit: boolean; t1: number; shot: PlanShot; path: Path };
export type Drinking = { kind: "drink"; t0: number; t1: number; cup: RackCup; shot: PlanShot; stack: number };

export type Ball = { side: Side; start: number; rise: number; path: Path; shot: PlanShot; gone: number; back: number };

/// What happens to one cup: hit by a ball at `hit`; an owner's cup is taken away from `away`, an engram's is picked up
/// at `lift` and set on the stack at `stacked`.
export type CupFate = { side: Side; cup: RackCup; hit: number; away: number; lift: number; stacked: number; stack: number };

/// A rack's change: at `t` its cups `from` glide (re-rack) or rise fresh (overtime) into `to`.
export type RackChange = { side: Side; t: number; from: RackCup[]; to: RackCup[]; fresh: boolean };

export type Script = { segs: (Throwing | Drinking)[]; balls: Ball[]; fates: CupFate[]; changes: RackChange[]; end: number };

function drinkMark(i: number): number {
  return P.drink[i];
}

export function scriptOf(plan: Plan, ls: number): Script {
  const segs: (Throwing | Drinking)[] = [];
  const balls: Ball[] = [];
  const fates: CupFate[] = [];
  const changes: RackChange[] = [];
  // When the table is free for the next throw (the last one over), and the engram's body for its next throw or drink.
  let free = ls;
  let body = ls;
  let stack = plan.drunk;
  // The rack each side had as the last throw against it left it, and when its last change is done.
  const racks: Record<Side, RackCup[]> = { owner: plan.before.owner, engram: plan.before.engram };
  const settled: Record<Side, number> = { owner: ls, engram: ls };
  for (const s of plan.shots) {
    const defender: Side = s.thrower === "owner" ? "engram" : "owner";
    // The ball meets the defender's cups as they stand at this throw.
    const path = pathOf(s, racks[defender]);
    let release: number;
    let over: number;
    if (s.thrower === "engram") {
      const t0 = Math.max(s.at, free, body);
      release = t0 + P.pick + P.shot[3];
      const settled = release + P.shot[5] - P.shot[3];
      const hit = path.splash !== null && !!path.into;
      const verdict = release + (path.splash ?? path.down + 0.1);
      const t1 = Math.max(settled, verdict + (hit ? P.cheer : P.miss));
      segs.push({ kind: "throw", t0, pick: true, release, settled, verdict, hit, t1, shot: s, path });
      body = t1;
      over = t1;
    } else {
      release = Math.max(s.at, free) + P.lead + P.rise;
      over = release;
    }
    const ball: Ball = { side: s.thrower, start: release, rise: s.thrower === "owner" ? release - P.rise : release, path, shot: s, gone: release + path.end, back: release + path.end + P.back };
    balls.push(ball);
    let done = release + path.end;
    if (path.splash !== null && path.into) {
      const hit = release + path.splash;
      if (defender === "engram") {
        const t0 = Math.max(hit + P.react, body);
        const t1 = t0 + drinkMark(P.drink.length - 1);
        segs.push({ kind: "drink", t0, t1, cup: path.into, shot: s, stack });
        fates.push({ side: defender, cup: path.into, hit, away: Infinity, lift: t0 + drinkMark(2), stacked: t0 + drinkMark(7), stack });
        stack++;
        // The engram drinks as the game goes on: the table is free once it has the cup off it; its own next throw
        // waits for its body.
        body = t1;
        done = t0 + drinkMark(2);
        ball.gone = done;
        ball.back = done + P.back;
      } else {
        const away = hit + P.wobble;
        fates.push({ side: defender, cup: path.into, hit, away, lift: Infinity, stacked: Infinity, stack: -1 });
        done = away + P.away;
        ball.gone = away + P.away * 0.4;
        ball.back = done + P.back;
      }
    }
    const from = racks[defender].filter((c) => !path.into || c[0] !== path.into[0]);
    // The next throw waits for this one's ball to be back and what followed it to be over.
    over = Math.max(over, ball.back, done);
    if (s.then === "overtime") {
      const t = Math.max(done, settled.owner, settled.engram) + 0.2;
      for (const side of ["owner", "engram"] as Side[]) {
        changes.push({ side, t, from: [], to: s.left, fresh: true });
        racks[side] = s.left;
        settled[side] = t + P.fresh;
      }
      free = Math.max(over, t + P.fresh);
      continue;
    }
    if (s.rerack) {
      const t = Math.max(done, settled[defender]) + 0.1;
      changes.push({ side: defender, t, from, to: s.left, fresh: false });
      settled[defender] = t + P.glide;
      over = Math.max(over, t + P.glide);
    }
    racks[defender] = s.left;
    free = over;
  }
  return { segs, balls, fates, changes, end: Math.max(free, body, ...balls.map((b) => b.back)) };
}

const scripts = new WeakMap<Plan, Map<number, Script>>();

export function cachedScript(plan: Plan, ls: number): Script {
  let m = scripts.get(plan);
  if (!m) {
    m = new Map();
    scripts.set(plan, m);
  }
  const key = Math.round(ls * 1000);
  let s = m.get(key);
  if (!s) {
    s = scriptOf(plan, ls);
    m.set(key, s);
    if (m.size > 8) m.delete(m.keys().next().value!);
  }
  return s;
}

/// The engram's body segment at `now`, if it is throwing or drinking.
export function segAt(sc: Script, now: number): Throwing | Drinking | null {
  for (const s of sc.segs) if (now >= s.t0 && now < s.t1) return s;
  return null;
}

/// The last ball of `side` that has started rising or flying by `now`.
export function ballOf(sc: Script, side: Side, now: number): Ball | null {
  let out: Ball | null = null;
  for (const b of sc.balls) if (b.side === side && now >= b.rise) out = b;
  return out;
}

/// The cups drunk and stacked by `now`.
export function stackedBy(sc: Script, now: number): number {
  return sc.fates.filter((f) => f.side === "engram" && now >= f.stacked).length;
}

/// Each cup of `side`'s rack as it stands at `now`, with what is happening to it: its rack place (mm, mid-glide when
/// re-racking), how far it has risen out (0..1, a fresh overtime cup), its wobble and its going (0 on the table .. 1
/// gone), and whether the engram has it in hand.
export type CupNow = { n: number; x: number; y: number; rise: number; wobble: number; going: number; held: boolean };

function wobbleAt(u: number): number {
  if (u < 0 || u > P.wobble + P.away) return 0;
  return Math.exp(-u * 5) * Math.sin(u * 38);
}

function assign(from: RackCup[], to: RackCup[]): Map<number, RackCup> {
  // Each place in the new rack takes the old cup nearest it (so the cups glide the least).
  const out = new Map<number, RackCup>();
  const free = [...from];
  for (const c of to) {
    let best = 0;
    let d = Infinity;
    free.forEach((f, i) => {
      const k = Math.hypot(f[1] - c[1], f[2] - c[2]);
      if (k < d) {
        d = k;
        best = i;
      }
    });
    const f = free.splice(best, 1)[0];
    if (f) out.set(c[0], f);
  }
  return out;
}

export function cupsAt(plan: Plan, sc: Script, side: Side, now: number): CupNow[] {
  let rack: RackCup[] = plan.before[side];
  let glide: { change: RackChange; map: Map<number, RackCup> } | null = null;
  for (const ch of sc.changes) {
    if (ch.side !== side || now < ch.t) continue;
    rack = ch.to;
    glide = now < ch.t + (ch.fresh ? P.fresh : P.glide) ? { change: ch, map: assign(ch.from, ch.to) } : null;
  }
  const fates = sc.fates.filter((f) => f.side === side);
  const changedAt = sc.changes.filter((c) => c.side === side && now >= c.t).map((c) => c.t);
  const since = changedAt.length ? Math.max(...changedAt) : -Infinity;
  const out: CupNow[] = [];
  for (const c of rack) {
    // A fate hit before the rack last changed belonged to an earlier cup under the same label.
    const fate = fates.find((f) => f.cup[0] === c[0] && f.hit >= since);
    let x = c[1];
    let y = c[2];
    let rise = 1;
    if (glide) {
      const k = (now - glide.change.t) / (glide.change.fresh ? P.fresh : P.glide);
      const e = k * k * (3 - 2 * k);
      if (glide.change.fresh) rise = e;
      else {
        const f = glide.map.get(c[0]);
        if (f) {
          x = f[1] + (c[1] - f[1]) * e;
          y = f[2] + (c[2] - f[2]) * e;
        }
      }
    }
    if (fate && now >= fate.hit) {
      const going = side === "owner" ? Math.max(0, Math.min(1, (now - fate.away) / P.away)) : 0;
      const held = side === "engram" && now >= fate.lift + P.handover;
      if (going >= 1 || held) continue;
      out.push({ n: c[0], x, y, rise, wobble: now >= fate.lift ? 0 : wobbleAt(now - fate.hit), going, held: false });
      continue;
    }
    out.push({ n: c[0], x, y, rise, wobble: 0, going: 0, held: false });
  }
  return out;
}
