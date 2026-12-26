import { STROKE } from "./rules";

export type Sample = { t: number; x: number; y: number };

export type StrokeResult = { power: number; steer: number; jerk: number; over: number; speed: number; keys: boolean };

export type StrokeState = { phase: "idle" | "aim" | "back" | "forward"; draw: number; speeds: number[] };

export function powerOfSpeed(pxPerS: number): number {
  return Math.max(0, Math.min(1, pxPerS / STROKE.fullSpeed));
}

export class StrokeMeter {
  private origin: Sample | null = null;
  private samples: Sample[] = [];
  private peakDraw = 0;
  private forwardFrom = -1;
  state: StrokeState = { phase: "idle", draw: 0, speeds: [] };

  start(s: Sample): void {
    this.origin = s;
    this.samples = [s];
    this.peakDraw = 0;
    this.forwardFrom = -1;
    this.state = { phase: "aim", draw: 0, speeds: [] };
  }

  get active(): boolean {
    return this.origin !== null;
  }

  move(s: Sample): StrokeResult | null {
    const o = this.origin;
    if (!o) return null;
    const dy = s.y - o.y;
    const dx = s.x - o.x;
    if (this.state.phase === "aim") {
      if (Math.hypot(dx, dy) < STROKE.lock) return null;
      if (Math.abs(dx) > Math.abs(dy) || dy < 0) {
        this.cancel();
        return null;
      }
      this.state.phase = "back";
    }
    const prev = this.samples[this.samples.length - 1];
    this.samples.push(s);
    const dt = Math.max(1, s.t - prev.t);
    const v = (prev.y - s.y) / (dt / 1000);
    this.state.speeds = [...this.state.speeds.slice(-(STROKE.trace - 1)), Math.max(0, v)];
    const draw = Math.max(0, Math.min(STROKE.maxDraw, dy / STROKE.pxPerM));
    this.state.draw = draw;
    this.peakDraw = Math.max(this.peakDraw, draw);
    if (this.state.phase === "back" && v > 0 && draw < this.peakDraw - 0.01) {
      this.state.phase = "forward";
      this.forwardFrom = this.samples.length - 2;
    }
    if (this.state.phase === "forward" && dy <= 0) return this.finish(s);
    return null;
  }

  private finish(end: Sample): StrokeResult {
    const push = this.samples.slice(Math.max(0, this.forwardFrom));
    const recent = push.filter((p) => end.t - p.t <= STROKE.window);
    const first = recent[0] ?? push[0];
    const span = Math.max(1, end.t - first.t);
    const speed = Math.max(0, (first.y - end.y) / (span / 1000));
    const speeds: number[] = [];
    for (let i = 1; i < push.length; i++) {
      const dt = Math.max(1, push[i].t - push[i - 1].t);
      speeds.push((push[i - 1].y - push[i].y) / (dt / 1000));
    }
    const peak = Math.max(1, ...speeds);
    const mean = speeds.reduce((a, b) => a + b, 0) / Math.max(1, speeds.length);
    const sd = Math.sqrt(speeds.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, speeds.length));
    const decel = Math.max(0, 1 - speed / peak);
    const jerk = Math.min(1, decel * 1.2 + (sd / Math.max(1, mean)) * 0.25);
    const power = powerOfSpeed(speed);
    const tooFast = Math.max(0, (power - STROKE.overFrom) / (1 - STROKE.overFrom));
    const short = Math.max(0, power - this.peakDraw / STROKE.maxDraw - STROKE.shortBack);
    const over = Math.min(1, tooFast + short);
    const top = push[0] ?? end;
    const drift = Math.atan2(end.x - top.x, Math.max(1, top.y - end.y)) * (180 / Math.PI);
    const steer = drift * STROKE.steerPerDeg;
    this.cancel();
    return { power: Math.max(0.02, power), steer, jerk, over, speed, keys: false };
  }

  cancel(): void {
    this.origin = null;
    this.samples = [];
    this.state = { phase: "idle", draw: 0, speeds: this.state.speeds };
  }
}

export function keyStroke(draw: number): StrokeResult {
  const power = Math.max(0.02, Math.min(1, draw / STROKE.maxDraw));
  return { power, steer: 0, jerk: 0, over: 0, speed: 0, keys: true };
}
