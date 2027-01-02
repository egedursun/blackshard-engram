import { describe, expect, it } from "vitest";

import { PONG } from "../src/items/pong/dims";
import { pathOf, type Shot } from "../src/items/pong/path";
import { lobTo } from "../src/panel/games/aim/pong-state";
import { Timeline, followOf, rateFor, tauOf, verdictOf, type Beat } from "../src/panel/games/aim/pong-timeline";
import { PONG_TIMELINE } from "../src/panel/games/aim/rules";

// Beer pong's presentation timeline (panel/games/aim/pong-timeline.ts): throws play one after another in the server's
// order, a throw that arrives while another plays waits for it, and the owner's controls open only once every earlier
// throw has played out. The owner's complaint it answers: the engram's throw that came in after an earlier play had
// landed (but not ended) was never queued, then played in front of the owner's next ball.

type P = Beat & { by: "owner" | "engram" };

const FRAME = 16;

function made(by: "owner" | "engram", end: number, i: number, preset: number | null = null): P {
  return { i, by, t0: 0, base: 0, rate: 1, end, preset };
}

/// Runs a game's throws through the timeline on a frame clock: `arrivals` (ms, thrower, play seconds) come from the
/// server; an owner throw with no time is thrown the frame the controls open. Returns each play's start and end and
/// when the controls were open.
function run(arrivals: { at?: number; by: "owner" | "engram"; end: number }[]) {
  const tl = new Timeline<P>(0);
  const log: { i: number; by: string; start: number; end: number }[] = [];
  const opens: number[] = [];
  const thrown: { i: number; at: number; first: boolean }[] = [];
  let total = 0;
  let open = false;
  let next = 0;
  for (let now = 0; now < 120_000 && (next < arrivals.length || !tl.settled(total)); now += FRAME) {
    // The server: a scheduled throw arrives at its time; the owner's throws only when the controls are open.
    while (next < arrivals.length) {
      const a = arrivals[next];
      const due = a.at !== undefined ? now >= a.at : open;
      if (!due) break;
      total++;
      tl.arrive(total, (k, first) => {
        thrown.push({ i: k, at: now, first });
        return made(a.by, a.end, k, a.by === "owner" && first && a.at === undefined ? now : null);
      });
      next++;
      open = false;
    }
    const { ended, started } = tl.step(now);
    if (ended) log.find((l) => l.i === ended.i)!.end = now;
    if (started) log.push({ i: started.i, by: started.by, start: now, end: Infinity });
    const was = open;
    open = tl.settled(total) && next < arrivals.length && arrivals[next].by === "owner";
    if (open && !was) opens.push(now);
  }
  return { log, opens, thrown, tl };
}

describe("beer pong's presentation timeline", () => {
  it("queues a throw that arrives while another plays, after it lands, and never lets plays overlap or reorder", () => {
    // The owner's live game: the engram's two balls 4.7 s apart, the second arriving after the first had landed and
    // shown its callout but while its shrug still played; then the owner.
    const { log, opens } = run([
      { at: 0, by: "engram", end: 5.2 },
      { at: 4700, by: "engram", end: 5.2 },
      { by: "owner", end: 2.4 },
      { by: "owner", end: 2.4 },
    ]);
    expect(log.map((l) => l.i)).toEqual([0, 1, 2, 3]);
    for (let k = 1; k < log.length; k++) expect(log[k].start).toBeGreaterThanOrEqual(log[k - 1].end);
    // The engram's second ball plays in full after the first, before the owner may throw at all.
    expect(log[1].start).toBeGreaterThanOrEqual(5200);
    expect(opens[0]).toBeGreaterThanOrEqual(log[1].end);
    // The owner's ball is the one that plays the frame it is thrown (the frame after the controls open): nothing is
    // ahead of it.
    expect(log[2].start - opens[0]).toBeLessThanOrEqual(FRAME);
    expect(log[3].start - opens[1]).toBeLessThanOrEqual(FRAME);
  });

  it("opens the owner's controls exactly when the last earlier play ends, never while anything plays or waits", () => {
    const tl = new Timeline<P>(0);
    tl.arrive(1, (i) => made("engram", 3, i));
    expect(tl.settled(1)).toBe(false);
    tl.step(0);
    expect(tl.settled(1)).toBe(false);
    tl.step(2990);
    expect(tl.settled(1)).toBe(false);
    // A throw the game has made that the pane has not taken in yet keeps them shut too.
    expect(tl.settled(2)).toBe(false);
    const { ended } = tl.step(3000);
    expect(ended?.i).toBe(0);
    expect(tl.settled(1)).toBe(true);
  });

  it("lets the owner's throw fly on from its release only with nothing ahead of it", () => {
    const tl = new Timeline<P>(0);
    const firsts: boolean[] = [];
    tl.arrive(1, (i, first) => (firsts.push(first), made("engram", 3, i)));
    tl.arrive(2, (i, first) => (firsts.push(first), made("owner", 2, i)));
    expect(firsts).toEqual([true, false]);
    tl.step(0);
    const owner = new Timeline<P>(0);
    owner.arrive(1, (i, first) => made("owner", 2, i, first ? -120 : null));
    const { started } = owner.step(0);
    expect(started?.t0).toBe(-120);
    expect(tauOf(started!, 0)).toBeCloseTo(0.12);
  });

  it("catches a backlog up smoothly and settles what runs past what it keeps", () => {
    expect(rateFor(0)).toBe(1);
    expect(rateFor(1)).toBe(1);
    expect(rateFor(PONG_TIMELINE.catchUpFrom)).toBe(PONG_TIMELINE.catchUpRate);
    const tl = new Timeline<P>(0);
    tl.arrive(1, (i) => made("engram", 4, i));
    tl.step(0);
    const before = tauOf(tl.playing!, 1000);
    // A tab comes back to eight throws more: the oldest beyond `keep` are settled at once, in order.
    const { dropped } = tl.arrive(9, (i) => made(i % 2 ? "owner" : "engram", 4, i));
    expect(dropped.map((p) => p.i)).toEqual([1, 2]);
    expect(tl.queue.map((p) => p.i)).toEqual([3, 4, 5, 6, 7, 8]);
    tl.step(1000);
    // No jump where it speeds up, then twice as fast.
    expect(tauOf(tl.playing!, 1000)).toBeCloseTo(before);
    expect(tauOf(tl.playing!, 1500)).toBeCloseTo(before + 0.5 * PONG_TIMELINE.catchUpRate);
    // The last one waiting plays at its own speed.
    let now = 1000;
    while (tl.queue.length) now += FRAME, tl.step(now);
    expect(tl.playing!.rate).toBe(1);
  });

  it("plays every ball of a quick engram's balls-back turn, four arriving at once", () => {
    const tl = new Timeline<P>(0);
    const { dropped } = tl.arrive(4, (i) => made("engram", 4, i));
    expect(dropped).toEqual([]);
    const played: number[] = [];
    for (let now = 0; now < 30_000; now += FRAME) {
      const { started } = tl.step(now);
      if (started) played.push(started.i);
    }
    expect(played).toEqual([0, 1, 2, 3]);
  });

  it("calls a missed ball when it gets there and follows it to where it rests", () => {
    const shotAt = (x: number, y: number, landing: string): Shot => {
      const l = lobTo(x, y, PONG.speed.natural);
      return { thrower: "owner", pitch: l.pitch, yaw: l.yaw, speed: PONG.speed.natural, flight: l.flight, x, y, landing, cup: null, rim: null, hop: null };
    };
    for (const [x, y, landing] of [
      [0, -330, "long"],
      [420, 200, "wide"],
      [0, 620, "table"],
    ] as [number, number, string][]) {
      const path = pathOf(shotAt(x, y, landing));
      const said = verdictOf(landing, false, path);
      const touch = path.hits.find((h) => h.what === "bounce" || h.what === "floor")!;
      expect(said, landing).toBeCloseTo(touch.t, 5);
      expect(said, landing).toBeGreaterThan(path.down - 0.25);
      const follow = followOf(false, path)!;
      expect(follow.from).toBeLessThan(path.down);
      expect(follow.to).toBeGreaterThan(path.end);
      if (landing !== "table") {
        // Off the table: the floor, then the roll is followed (not cut off half a second after the floor).
        const floor = path.hits.find((h) => h.what === "floor")!;
        expect(path.end - floor.t, landing).toBeGreaterThan(0.9);
      }
    }
    expect(followOf(true, { down: 1, end: 2 })).toBeNull();
  });
});
