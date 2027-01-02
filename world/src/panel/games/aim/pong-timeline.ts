import type { Path } from "../../../items/pong/path";
import { PONG_BEATS as B, PONG_TIMELINE as TL } from "./rules";

// Beer pong's presentation timeline: the game's throws, as the server scored them, played one after another in the
// server's order, each to its end (the flight, the follow of a missed ball to where it rests, the callout, the drink or
// the cup going, a re-rack, overtime's racks). A throw that arrives while another plays waits its turn; the owner's
// controls unlock only once nothing is playing or waiting (`settled`), so the owner never throws over an older throw
// still on screen and the owner's own ball is always the one playing the moment it is released. A backlog (a reconnect,
// a tab coming back) catches up faster, and past `keep` waiting the oldest are settled at once.

/// A play's clock: seconds into it are `base` plus the time since `t0` (ms, the pane's clock) at `rate`.
export type Beat = { i: number; t0: number; base: number; rate: number; end: number; preset: number | null };

export function tauOf(b: Pick<Beat, "t0" | "base" | "rate">, now: number): number {
  return b.base + ((now - b.t0) / 1000) * b.rate;
}

/// Changes a play's speed from `now` on without a jump in its clock.
export function retime(b: Beat, now: number, rate: number): void {
  if (b.rate === rate) return;
  b.base = tauOf(b, now);
  b.t0 = now;
  b.rate = rate;
}

/// How fast a play runs with `behind` throws waiting after it.
export function rateFor(behind: number): number {
  return behind >= TL.catchUpFrom ? TL.catchUpRate : 1;
}

export class Timeline<P extends Beat> {
  /// The throws taken into the timeline (waiting, playing or played).
  taken: number;
  queue: P[] = [];
  playing: P | null = null;

  constructor(total: number) {
    this.taken = total;
  }

  reset(total: number): void {
    this.taken = total;
    this.queue = [];
    this.playing = null;
  }

  /// The game now has `total` throws: each one not yet taken is made (`first` when nothing plays or waits ahead of it,
  /// so the owner's own throw may play on from its release) and waits its turn. Returns the new plays, and the oldest
  /// waiting ones settled at once when the backlog ran past `keep`.
  arrive(total: number, make: (i: number, first: boolean) => P): { fresh: P[]; dropped: P[] } {
    const fresh: P[] = [];
    for (let i = this.taken; i < total; i++) fresh.push(make(i, !this.playing && this.queue.length === 0 && fresh.length === 0));
    this.taken = Math.max(this.taken, total);
    this.queue.push(...fresh);
    const dropped: P[] = [];
    while (this.queue.length > TL.keep) dropped.push(this.queue.shift()!);
    return { fresh, dropped };
  }

  /// A play put in by the pane itself (the replay of the last throw), waiting after the rest.
  add(p: P): void {
    this.queue.push(p);
  }

  /// At `now`: the play that has run to its end, if any, and the one that starts in its place.
  step(now: number): { ended: P | null; started: P | null } {
    let ended: P | null = null;
    if (this.playing && tauOf(this.playing, now) >= this.playing.end) {
      ended = this.playing;
      this.playing = null;
    }
    let started: P | null = null;
    if (!this.playing && this.queue.length) {
      started = this.queue.shift()!;
      started.t0 = started.preset ?? now;
      started.base = 0;
      started.rate = 1;
      this.playing = started;
    }
    if (this.playing && this.playing.preset === null) retime(this.playing, now, rateFor(this.queue.length));
    return { ended, started };
  }

  /// Every play, the one playing first, taken off the timeline (the owner's skip).
  flush(): P[] {
    const all = [...(this.playing ? [this.playing] : []), ...this.queue];
    this.playing = null;
    this.queue = [];
    return all;
  }

  /// Nothing playing or waiting, and every one of the game's `total` throws taken: the owner may throw.
  settled(total: number): boolean {
    return !this.playing && this.queue.length === 0 && this.taken >= total;
  }
}

/// When a throw's result is plain, seconds from its release, for the callout: the splash of a ball that went in; the
/// rim a rim-out came off; the table a table ball came down on; the floor (or the table past the rack) a long or wide
/// ball reached; never before the ball gets there.
export function verdictOf(landing: string, hit: boolean, path: Pick<Path, "splash" | "down" | "end" | "hits">): number {
  const fallback = Math.min(path.end, path.down + 0.6);
  if (hit) return path.splash ?? fallback;
  const after = path.hits.filter((h) => h.what !== "release" && h.t >= path.down - 0.25);
  const first = (kinds: string[]) => after.find((h) => kinds.includes(h.what))?.t ?? null;
  if (landing === "out") return first(["rim"]) ?? first(["bounce", "floor"]) ?? fallback;
  return first(["bounce", "floor"]) ?? first(["rim"]) ?? fallback;
}

/// The stretch of a missed ball's way the camera follows, seconds from its release: from just before it reaches the
/// rim plane to a moment after it comes to rest. A ball that went in needs no follow: the play's own view frames it.
export function followOf(hit: boolean, path: Pick<Path, "down" | "end">): { from: number; to: number } | null {
  if (hit) return null;
  return { from: Math.max(0, path.down - B.followLead), to: path.end + B.followHold };
}
