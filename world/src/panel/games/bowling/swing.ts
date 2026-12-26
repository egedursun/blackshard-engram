import { SWING } from "./rules";

export type SwingSample = { t: number; x: number; y: number };

export type SwingResult = { power: number; steer: number; spin: number; timing: number; keys: boolean };

export class SwingMeter {
  private start = 0;
  private samples: SwingSample[] = [];
  private low = 0;
  active = false;

  begin(s: SwingSample): void {
    this.start = s.t;
    this.samples = [s];
    this.low = s.y;
    this.active = true;
  }

  progress(now: number): number {
    return Math.max(0, Math.min(1, (now - this.start) / 1000 / SWING.approachS));
  }

  move(s: SwingSample): void {
    if (!this.active) return;
    this.samples.push(s);
    this.low = Math.max(this.low, s.y);
  }

  release(s: SwingSample, left = false): SwingResult | null {
    if (!this.active) return null;
    this.samples.push(s);
    this.active = false;
    const lowAt = this.samples.findIndex((p) => p.y === this.low);
    const fwd = this.samples.slice(Math.max(0, lowAt));
    if (fwd.length < 2) return null;
    const a = fwd[0];
    const span = Math.max(1, s.t - a.t);
    const speed = (a.y - s.y) / (span / 1000);
    if (speed <= 0) return null;
    const drift = Math.atan2(s.x - a.x, Math.max(1, a.y - s.y)) * (180 / Math.PI);
    const tail = fwd.filter((p) => s.t - p.t <= SWING.curlWindow);
    const t0 = tail[0] ?? a;
    const dt = Math.max(1, s.t - t0.t);
    const lateral = (s.x - t0.x) / (dt / 1000);
    const curl = -lateral / Math.max(200, speed);
    const spin = Math.max(-1, Math.min(1, curl * SWING.curlGain * (left ? -1 : 1)));
    const timing = s.t - (this.start + SWING.approachS * SWING.releaseAt * 1000);
    return { power: Math.max(0, Math.min(1, speed / SWING.pxPerS)), steer: -drift * SWING.steerGain * (left ? -1 : 1), spin, timing, keys: false };
  }

  cancel(): void {
    this.active = false;
    this.samples = [];
  }
}

export function keySwing(start: number, now: number, power: number, spin: number): SwingResult {
  return { power, steer: 0, spin, timing: now - (start + SWING.approachS * SWING.releaseAt * 1000), keys: true };
}
