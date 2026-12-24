export const CLOCK = { window: 30_000, keep: 64 };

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

  reset(): void {
    this.samples = [];
    this.best = null;
  }
}
