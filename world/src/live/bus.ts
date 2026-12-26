import type { ScreenMessage, ServerEnvelope } from "../protocol";
import type { Dial, SocketState, Wire } from "../panel/client";
import { ServerClock } from "./clock";
import { LIVE } from "./state";

export type BusState = SocketState | "idle";

export type Batch = readonly ServerEnvelope[];

export type Frame = (run: () => void) => void;

export type BusDeps = { dial: Dial; frame?: Frame; clock?: ServerClock };

type Panel = { onEnvelope: (e: ServerEnvelope) => void; onState: (s: SocketState) => void };

export function frameOf(doc: Document | null, wait: number = LIVE.flush): Frame {
  return (run) => {
    const w = doc?.defaultView;
    if (!doc || !w || doc.hidden || typeof w.requestAnimationFrame !== "function") {
      setTimeout(run, 0);
      return;
    }
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      clearTimeout(late);
      w.cancelAnimationFrame?.(frame);
      run();
    };
    const frame = w.requestAnimationFrame(once);
    const late = setTimeout(once, wait);
  };
}

export class Bus {
  readonly clock: ServerClock;
  state: BusState = "idle";
  seq = 0;
  gaps = 0;
  private wire: Wire | null = null;
  private panel: Panel | null = null;
  private readonly batches = new Set<(batch: Batch) => void>();
  private readonly states = new Set<(s: BusState) => void>();
  private queue: ServerEnvelope[] = [];
  private scheduled = false;
  private asked = false;
  private visible = true;
  private told: boolean | null = null;
  private readonly frame: Frame;

  constructor(private readonly deps: BusDeps) {
    this.clock = deps.clock ?? new ServerClock();
    this.frame = deps.frame ?? frameOf(typeof document === "undefined" ? null : document);
  }

  readonly dial: Dial = (onEnvelope, onState) => {
    this.panel = { onEnvelope, onState };
    this.open();
    return { send: (m) => this.send(m), close: () => this.close(), retry: () => this.wire?.retry?.() };
  };

  open(): void {
    if (this.wire) return;
    this.wire = this.deps.dial(
      (env) => this.receive(env),
      (s) => this.socketState(s),
    );
  }

  close(): void {
    const w = this.wire;
    this.wire = null;
    w?.close();
    this.queue.length = 0;
    this.seq = 0;
    this.asked = false;
    this.told = null;
    this.setState("idle");
  }

  on(listener: (batch: Batch) => void): () => void {
    this.batches.add(listener);
    return () => this.batches.delete(listener);
  }

  onState(listener: (s: BusState) => void): () => void {
    this.states.add(listener);
    return () => this.states.delete(listener);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.tellVisibility();
  }

  send(m: ScreenMessage): boolean {
    if (m.type === "visibility") {
      this.tellVisibility();
      return true;
    }
    if (m.type === "snapshot") {
      this.askSnapshot();
      return true;
    }
    return this.wire?.send(m) ?? false;
  }

  receive(env: ServerEnvelope): void {
    this.clock.sample(env.server_time);
    if (env.event.type === "snapshot") {
      this.seq = env.seq;
      this.asked = false;
    } else {
      if (this.seq > 0 && env.seq > this.seq + 1) {
        this.gaps++;
        this.askSnapshot();
      }
      if (env.seq > this.seq) this.seq = env.seq;
    }
    this.queue.push(env);
    if (this.scheduled) return;
    this.scheduled = true;
    this.frame(() => this.flush());
  }

  flush(): void {
    this.scheduled = false;
    const batch = this.queue.splice(0);
    if (!batch.length) return;
    for (const l of [...this.batches]) l(batch);
    const p = this.panel;
    if (p) for (const env of batch) p.onEnvelope(env);
  }

  private askSnapshot(): void {
    if (this.asked || this.state !== "open") return;
    this.asked = true;
    this.wire?.send({ type: "snapshot" });
  }

  private tellVisibility(): void {
    if (this.state !== "open" || this.told === this.visible) return;
    this.told = this.visible;
    this.wire?.send({ type: "visibility", visible: this.visible });
  }

  private socketState(s: SocketState): void {
    if (s !== "open") {
      this.told = null;
      this.asked = false;
      this.seq = 0;
    }
    this.setState(s);
    if (s === "open") this.tellVisibility();
    this.panel?.onState(s);
  }

  private setState(s: BusState): void {
    this.state = s;
    for (const l of [...this.states]) l(s);
  }
}
