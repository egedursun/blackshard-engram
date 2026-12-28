import type { Clock } from "../../src/music/director";

export class FakeMedia {
  static made: FakeMedia[] = [];
  src = "";
  preload = "";
  volume = 1;
  paused = true;
  ended = false;
  refuse = false;
  plays = 0;
  private handlers = new Map<string, Set<() => void>>();
  constructor() {
    FakeMedia.made.push(this);
  }
  play(): Promise<void> {
    this.plays += 1;
    if (this.refuse) return Promise.reject(new Error("NotAllowedError"));
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  removeAttribute(name: string): void {
    if (name === "src") this.src = "";
  }
  addEventListener(type: string, fn: () => void): void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void): void {
    this.handlers.get(type)?.delete(fn);
  }
  finish(): void {
    this.ended = true;
    this.paused = true;
    for (const fn of this.handlers.get("ended") ?? []) fn();
  }
  readyState = 0;
  duration = Number.NaN;
  fire(type: string): void {
    for (const fn of [...(this.handlers.get(type) ?? [])]) fn();
  }
  listening(type: string): number {
    return this.handlers.get(type)?.size ?? 0;
  }
  error: { code: number } | null = null;
  currentTime = 0;
  loads = 0;
  load(): void {
    this.loads += 1;
    this.error = null;
    this.currentTime = 0;
  }
  emit(type: string): void {
    for (const fn of [...(this.handlers.get(type) ?? [])]) fn();
  }
  cloneNode(): FakeMedia {
    const next = new FakeMedia();
    next.src = this.src;
    next.preload = this.preload;
    next.readyState = this.readyState;
    next.duration = this.duration;
    return next;
  }
  drop(code = 2): void {
    this.error = { code };
    this.paused = true;
    this.emit("error");
  }
}

export function makeMedia(): HTMLAudioElement {
  return new FakeMedia() as unknown as HTMLAudioElement;
}

export class FakeClock implements Clock {
  now = 0;
  private timers: { at: number; every: number | null; run: () => void; id: number }[] = [];
  private next = 1;
  every(run: () => void, ms: number): () => void {
    const id = this.next++;
    this.timers.push({ at: this.now + ms, every: ms, run, id });
    return () => this.drop(id);
  }
  after(run: () => void, ms: number): () => void {
    const id = this.next++;
    this.timers.push({ at: this.now + ms, every: null, run, id });
    return () => this.drop(id);
  }
  private drop(id: number): void {
    this.timers = this.timers.filter((t) => t.id !== id);
  }
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      const due = this.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.now = due.at;
      if (due.every === null) this.drop(due.id);
      else due.at += due.every;
      due.run();
    }
    this.now = end;
  }
  pending(): number {
    return this.timers.length;
  }
}

export async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}
