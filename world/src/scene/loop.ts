export type Ask = (frame: () => void) => unknown;

export class FrameLoop {
  private shown = true;
  private parked = false;

  constructor(
    private readonly ask: Ask,
    private readonly tick: () => void,
    private readonly woke: () => void = () => {},
  ) {}

  get resting(): boolean {
    return this.parked;
  }

  next(): void {
    if (this.shown) this.ask(this.tick);
    else this.parked = true;
  }

  setShown(visible: boolean): void {
    this.shown = visible;
    if (!visible || !this.parked) return;
    this.parked = false;
    this.woke();
    this.ask(this.tick);
  }
}
