// `slew`: how fast the clock the screen draws with may follow a change of the server offset (ms per ms), so a new
// best sample never steps every actor at once (the catch-up rule); `unseen`: a gap between reads longer than this
// (ms) means nothing was drawn, and the drawing clock takes the new offset at once.
export const CLOCK = { window: 30_000, keep: 64, slew: 0.1, unseen: 250 };

export type Local = () => number;

export function monotonic(): number {
  return performance.timeOrigin + performance.now();
}

type Sample = { at: number; offset: number };

export class ServerClock {
  private samples: Sample[] = [];
  private best: number | null = null;

  constructor(readonly local: Local = monotonic) {}

  sample(serverTime: number, at: number = this.local()): void {
    if (!Number.isFinite(serverTime)) return;
    this.samples.push({ at, offset: serverTime - at });
    const since = at - CLOCK.window;
    while (this.samples.length > 1 && (this.samples.length > CLOCK.keep || this.samples[0].at < since)) this.samples.shift();
    this.best = this.samples.reduce((m, s) => Math.max(m, s.offset), -Infinity);
  }

  get offset(): number | null {
    return this.best;
  }

  get synced(): boolean {
    return this.best !== null;
  }

  now(): number {
    return this.local() + (this.best ?? 0);
  }

  private drawn: { offset: number; at: number } | null = null;

  // The server time to draw with: `now()`, except that a change of the offset is followed at CLOCK.slew while the
  // screen keeps drawing, so roots never step; after an unseen gap it is taken at once.
  smooth(): number {
    const local = this.local();
    const best = this.best ?? 0;
    const d = this.drawn;
    if (!d || local - d.at > CLOCK.unseen || local < d.at) this.drawn = { offset: best, at: local };
    else {
      const most = (local - d.at) * CLOCK.slew;
      this.drawn = { offset: d.offset + Math.max(-most, Math.min(most, best - d.offset)), at: local };
    }
    return local + this.drawn.offset;
  }

  reset(): void {
    this.samples = [];
    this.best = null;
    this.drawn = null;
  }
}
