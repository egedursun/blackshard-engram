import { PACK } from "./rules";

export type PackState = { ready: boolean; percent: number | null };

export type Ask = () => Promise<unknown>;

export type After = (run: () => void, ms: number) => void;

export function packState(body: unknown): PackState {
  const b = body as { ready?: unknown; percent?: unknown } | null;
  if (b && b.ready === false && typeof b.percent === "number") return { ready: false, percent: b.percent };
  return { ready: true, percent: null };
}

export async function askServer(): Promise<unknown> {
  const answer = await fetch(PACK.route, { cache: "no-store" });
  if (!answer.ok) return null;
  return answer.json().catch(() => null);
}

export class MusicPack {
  private state: PackState = { ready: false, percent: null };
  private fns = new Set<() => void>();
  private started = false;

  constructor(
    private readonly ask: Ask = askServer,
    private readonly after: After = (run, ms) => void setTimeout(run, ms),
  ) {}

  view(): PackState {
    return this.state;
  }

  ready(): boolean {
    return this.state.ready;
  }

  subscribe(fn: () => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.poll();
  }

  private async poll(): Promise<void> {
    const next = await this.ask().then(packState, () => null);
    if (next && (next.ready !== this.state.ready || next.percent !== this.state.percent)) {
      this.state = next;
      for (const fn of [...this.fns]) fn();
    }
    if (!this.state.ready) this.after(() => void this.poll(), PACK.pollMs);
  }
}

let shared: MusicPack | null = null;

export function musicPack(): MusicPack {
  shared ??= new MusicPack();
  shared.start();
  return shared;
}
