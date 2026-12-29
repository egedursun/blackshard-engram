export type Ask = (frame: () => void) => unknown;

export type Wait = (f: () => void, ms: number) => unknown;

export const REST = { frames: 30, peek: 250 };

export const BLURRED = { frameMs: 20 };

export class FrameLoop {
  private shown = true;
  private parked = false;
  private calm = 0;
  private idle = false;
  private timer: unknown = null;
  private focused = true;
  private direct = false;

  constructor(
    private readonly ask: Ask,
    private readonly tick: () => void,
    private readonly woke: () => void = () => {},
    private readonly wait: Wait = (f, ms) => setTimeout(f, ms),
    private readonly cancel: (t: unknown) => void = (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  ) {}

  get resting(): boolean {
    return this.parked;
  }

  get idling(): boolean {
    return this.idle;
  }

  get steady(): boolean {
    return this.direct;
  }

  next(still = false, due = Infinity): void {
    this.direct = false;
    if (!this.shown) {
      this.parked = true;
      return;
    }
    this.calm = still ? this.calm + 1 : 0;
    if (this.calm >= REST.frames) {
      this.idle = true;
      this.timer = this.wait(() => {
        this.timer = null;
        this.ask(this.tick);
      }, Math.max(0, Math.min(REST.peek, due)));
      return;
    }
    this.idle = false;
    if (!this.focused) {
      this.timer = this.wait(() => {
        this.timer = null;
        this.ask(this.tick);
      }, BLURRED.frameMs);
      return;
    }
    this.direct = true;
    this.ask(this.tick);
  }

  get blurred(): boolean {
    return !this.focused;
  }

  setFocused(focused: boolean): void {
    this.focused = focused;
  }

  wake(): void {
    if (!this.idle || !this.shown || this.timer === null) return;
    this.cancel(this.timer);
    this.timer = null;
    this.direct = false;
    this.woke();
    this.ask(this.tick);
  }

  setShown(visible: boolean): void {
    this.shown = visible;
    if (!visible || !this.parked) return;
    this.resume();
  }

  private resume(): void {
    if (!this.shown) return;
    this.parked = false;
    this.idle = false;
    this.calm = 0;
    this.direct = false;
    this.woke();
    this.ask(this.tick);
  }
}
