import { describe, expect, it } from "vitest";

import { PONG, rackLocal, rimY, type RackCup, type Side } from "../src/items/pong/dims";
import { RIM_TOP, ballAt, insideCup, nearestOnCup, pathOf, type Path, type Shot } from "../src/items/pong/path";
import { lobTo } from "../src/panel/games/aim/pong-state";

// The ball's way against the engine's result, over hundreds of throws as the engine makes them (its landing rules,
// minigames/pong.rs `land`, ported here with a seeded draw): every frame of every path is checked against every
// standing cup's drawn section, the table and the floor; a sunk ball ends inside the cup the engine named, a miss in
// none; a rim-out touches that rim; the ball never jumps between frames; and up to the rim plane it flies the engine's
// own arc, so it comes down where the engine scored it.

const CLEAN = PONG.clean * 1000;
const RIM_MM = PONG.cup.rim * 1000;
const BALL_MM = PONG.ball * 1000;
const T = PONG.table;
const R = PONG.ball;

function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

function normal(rnd: () => number): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd()))) * Math.cos(2 * Math.PI * rnd());
}

/// The engine's `land`: where a ball coming down at (x, y) ends.
function land(x: number, y: number, rack: RackCup[], rnd: () => number): Pick<Shot, "landing" | "cup" | "rim" | "hop"> {
  if (Math.abs(x) > T.width * 500 + BALL_MM) return { landing: "wide", cup: null, rim: null, hop: null };
  if (y < -BALL_MM) return { landing: "long", cup: null, rim: null, hop: null };
  let near: RackCup | null = null;
  let r = Infinity;
  for (const c of rack) {
    const d = Math.hypot(x - c[1], y - c[2]);
    if (d < r) [near, r] = [c, d];
  }
  if (!near) return { landing: "table", cup: null, rim: null, hop: null };
  if (r <= CLEAN) return { landing: "cup", cup: near, rim: null, hop: null };
  const outer = RIM_MM + BALL_MM;
  if (r > outer) return { landing: "table", cup: null, rim: null, hop: null };
  const edge = Math.min(1, Math.max(0, (outer - r) / (outer - CLEAN)));
  if (rnd() < PONG.rimIn.at * edge ** PONG.rimIn.curve) return { landing: "rim", cup: near, rim: near, hop: null };
  const ox = (x - near[1]) / r;
  const oy = (y - near[2]) / r;
  const a = Math.max(-0.55, Math.min(0.55, normal(rnd) * 0.55 * 0.6));
  const dx = ox * Math.cos(a) - oy * Math.sin(a);
  const dy = ox * Math.sin(a) + oy * Math.cos(a);
  const far = 55 + rnd() * 130;
  const hop: [number, number] = [x + dx * far, y + dy * far - 35];
  const next = rack.find((c) => c[0] !== near![0] && Math.hypot(hop[0] - c[1], hop[1] - c[2]) <= CLEAN) ?? null;
  return next ? { landing: "next", cup: next, rim: near, hop } : { landing: "out", cup: null, rim: near, hop };
}

/// A throw as the engine makes it: aimed at (ax, ay), the launch moved by the hand, scored where it comes down.
function throwAt(thrower: Side, ax: number, ay: number, rack: RackCup[], rnd: () => number, spread = 1): Shot {
  const speed = PONG.speed.natural * (1 + normal(rnd) * 0.018 * spread);
  const l = lobTo(ax, ay, PONG.speed.natural);
  const pitch = l.pitch + normal(rnd) * 0.033 * spread;
  const yaw = l.yaw + normal(rnd) * 0.0245 * spread;
  const vh = speed * Math.cos(pitch);
  const vz = speed * Math.sin(pitch);
  const drop = PONG.release.height - rimY();
  const t = (vz + Math.sqrt(vz * vz + 2 * PONG.gravity * drop)) / PONG.gravity;
  const x = vh * Math.sin(yaw) * t * 1000;
  const y = (T.length + PONG.release.back - vh * Math.cos(yaw) * t) * 1000;
  return { thrower, pitch, yaw, speed, flight: t, x, y, ...land(x, y, rack, rnd) };
}

type Problem = string;

function check(shot: Shot, rack: RackCup[], path: Path): Problem[] {
  const out: Problem[] = [];
  const defender: Side = shot.thrower === "owner" ? "engram" : "owner";
  const cups = rack.map((c) => {
    const [x, z] = rackLocal(defender, c[1], c[2]);
    return { n: c[0], x, z };
  });
  const dt = 1 / 240;
  let prev = ballAt(path, 0);
  let worstCup = 0;
  let worstTable = 0;
  for (let t = dt; t <= path.end + 0.5; t += dt) {
    const p = ballAt(path, t);
    const step = Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    if (step > 9 * dt) out.push(`jump ${step.toFixed(3)} m at ${t.toFixed(3)}`);
    prev = p;
    for (const c of cups) {
      const pr = Math.hypot(p[0] - c.x, p[2] - c.z);
      if (pr > 0.08) continue;
      const d = nearestOnCup(pr, p[1] - T.height).d;
      worstCup = Math.max(worstCup, R - d);
    }
    const bx = Math.max(-T.width / 2, Math.min(T.width / 2, p[0]));
    const by = Math.max(T.height - T.top, Math.min(T.height, p[1]));
    const bz = Math.max(-T.length / 2, Math.min(T.length / 2, p[2]));
    worstTable = Math.max(worstTable, R - Math.hypot(p[0] - bx, p[1] - by, p[2] - bz), R - p[1]);
  }
  if (worstCup > 0.0015) out.push(`into a cup's wall by ${(worstCup * 1000).toFixed(1)} mm`);
  if (worstTable > 0.0015) out.push(`into the table or floor by ${(worstTable * 1000).toFixed(1)} mm`);
  const end = ballAt(path, path.end + 0.5);
  const into = shot.landing === "cup" || shot.landing === "rim" || shot.landing === "next" ? shot.cup : null;
  if (into) {
    const c = cups.find((k) => k.n === into[0])!;
    if (!insideCup(end, c.x, c.z)) out.push(`a ${shot.landing} that does not end in cup ${into[0]}`);
    if (path.splash === null) out.push("a hit with no splash");
  } else {
    const inCup = cups.find((c) => insideCup(end, c.x, c.z));
    if (inCup) out.push(`a ${shot.landing} that ends in cup ${inCup.n}`);
    if (path.splash !== null) out.push("a miss with a splash");
    if (end[1] > T.height + R + 0.01 && end[1] > R + 0.01) out.push(`a miss left in the air at ${end.map((v) => v.toFixed(2))}`);
  }
  // Off the rim: the engine's rim (in off the rim, it may first meet the rim of the cup beside it).
  if ((shot.landing === "out" || shot.landing === "next") && !path.hits.some((h) => h.what === "rim" && h.cup === shot.rim![0])) out.push(`no touch on rim ${shot.rim![0]}`);
  if (shot.landing === "rim" && !path.hits.some((h) => h.what === "rim")) out.push("a rim shot that touches no rim");
  // Until the simulation takes over, the engine's arc: and the arc crosses the rim plane at the engine's point.
  const live = path.live;
  const a = ballAt(path, live * 0.5);
  const v0 = path.flight.v;
  const f = path.flight.from;
  const tt = live * 0.5;
  const want = [f[0] + v0[0] * tt, f[1] + v0[1] * tt - 0.5 * PONG.gravity * tt * tt, f[2] + v0[2] * tt];
  if (Math.hypot(a[0] - want[0], a[1] - want[1], a[2] - want[2]) > 1e-6) out.push("off the engine's arc");
  const down = [f[0] + v0[0] * shot.flight, f[2] + v0[2] * shot.flight];
  const [ex, ez] = rackLocal(defender, shot.x, shot.y);
  if (Math.hypot(down[0] - ex, down[1] - ez) > 0.002) out.push("the arc misses the engine's point");
  return out;
}

const FULL = PONG.rack;

function racks(rnd: () => number): RackCup[][] {
  const out: RackCup[][] = [FULL, PONG.small];
  for (let k = 0; k < 6; k++) out.push(FULL.filter(() => rnd() > 0.45));
  return out.filter((r) => r.length > 0);
}

describe("the beer pong ball's way", () => {
  it("never passes through a cup, a rim, the table or the floor, and always agrees with the engine's result", () => {
    const rnd = seeded(7);
    const problems: string[] = [];
    const seen = new Map<string, number>();
    let n = 0;
    for (const rack of racks(rnd)) {
      for (const thrower of ["owner", "engram"] as Side[]) {
        for (let k = 0; k < 40; k++) {
          const target = rack[Math.floor(rnd() * rack.length)];
          const s = throwAt(thrower, target[1], target[2], rack, rnd, k % 4 === 0 ? 3 : 1);
          seen.set(s.landing, (seen.get(s.landing) ?? 0) + 1);
          const path = pathOf(s, rack);
          if (process.env.PONG_DEBUG === String(n)) {
            console.log(JSON.stringify(s), JSON.stringify(rack));
            for (let t = path.end - 1.5; t < path.end + 0.5; t += 0.05) console.log(t.toFixed(2), ballAt(path, t).map((v) => v.toFixed(3)).join(" "));
            console.log(JSON.stringify(path.hits));
          }
          for (const p of check(s, rack, path)) problems.push(`#${n} ${thrower} ${s.landing} at ${s.x.toFixed(0)},${s.y.toFixed(0)}: ${p}`);
          n++;
        }
      }
    }
    expect(problems.length, problems.slice(0, 40).join("\n")).toBe(0);
    for (const l of ["cup", "rim", "out", "table"]) expect(seen.get(l) ?? 0, `${l} throws`).toBeGreaterThan(5);
  });

  it("drops a sunk ball into the beer, where it floats, and lets a miss come to rest on the table or the floor", () => {
    const c5 = FULL.find((c) => c[0] === 5)!;
    const l = lobTo(c5[1], c5[2], PONG.speed.natural);
    const sunk = pathOf({ thrower: "owner", pitch: l.pitch, yaw: l.yaw, speed: PONG.speed.natural, flight: l.flight, x: c5[1], y: c5[2], landing: "cup", cup: c5, rim: null, hop: null }, FULL);
    expect(sunk.splash).not.toBeNull();
    const rest = ballAt(sunk, sunk.end + 2);
    const [cx, cz] = rackLocal("engram", c5[1], c5[2]);
    expect(Math.hypot(rest[0] - cx, rest[2] - cz)).toBeLessThan(0.02);
    expect(rest[1] - T.height).toBeGreaterThan(0.09);
    expect(rest[1] - T.height).toBeLessThan(RIM_TOP);
    const long = lobTo(0, -300, PONG.speed.natural);
    const over = pathOf({ thrower: "owner", pitch: long.pitch, yaw: long.yaw, speed: PONG.speed.natural, flight: long.flight, x: 0, y: -300, landing: "long", cup: null, rim: null, hop: null }, FULL);
    expect(over.hits.some((h) => h.what === "floor")).toBe(true);
    expect(ballAt(over, over.end + 5)[1]).toBeLessThan(R + 0.002);
  });
});
