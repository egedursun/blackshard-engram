type Step = { kind: "set" | "ramp" | "target" | "cancel"; value: number; at: number };

export class FakeParam {
  value: number;
  steps: Step[] = [];
  constructor(value: number) {
    this.value = value;
  }
  setValueAtTime(value: number, at: number) {
    this.steps.push({ kind: "set", value, at });
    this.value = value;
    return this;
  }
  linearRampToValueAtTime(value: number, at: number) {
    this.steps.push({ kind: "ramp", value, at });
    return this;
  }
  setTargetAtTime(value: number, at: number) {
    this.steps.push({ kind: "target", value, at });
    this.value = value;
    return this;
  }
  cancelScheduledValues(at: number) {
    this.steps.push({ kind: "cancel", value: this.value, at });
    return this;
  }
  last(): Step | undefined {
    return this.steps[this.steps.length - 1];
  }
}

export class FakeNode {
  outs: FakeNode[] = [];
  connect(n: FakeNode) {
    this.outs.push(n);
    return n;
  }
  disconnect() {
    this.outs = [];
  }
}

export class FakeGain extends FakeNode {
  gain = new FakeParam(1);
}

export class FakeFilter extends FakeNode {
  type = "lowpass";
  frequency = new FakeParam(350);
}

export class FakePanner extends FakeNode {
  pan = new FakeParam(0);
}

export class FakeContext {
  static made: FakeContext[] = [];
  currentTime = 10;
  state: "running" | "suspended" | "interrupted" | "closed" = "suspended";
  destination = new FakeNode();
  gains: FakeGain[] = [];
  resumed = 0;
  constructor() {
    FakeContext.made.push(this);
  }
  createGain() {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createBiquadFilter() {
    return new FakeFilter();
  }
  createStereoPanner() {
    return new FakePanner();
  }
  createMediaElementSource() {
    return new FakeNode();
  }
  resume() {
    this.resumed += 1;
    this.state = "running";
    return Promise.resolve();
  }
}

export class MemoryStore {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

export function fakeHost() {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const doc = { visibilityState: "visible" as "visible" | "hidden", handlers: new Set<() => void>(), addEventListener: (_: string, fn: () => void) => doc.handlers.add(fn), removeEventListener: (_: string, fn: () => void) => doc.handlers.delete(fn) };
  const store = new MemoryStore();
  const host = {
    AudioContext: FakeContext,
    localStorage: store,
    document: doc,
    addEventListener: (type: string, fn: (e: Event) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (e: Event) => void) => listeners.get(type)?.delete(fn),
  };
  const fire = (type: string, detail?: unknown) => listeners.get(type)?.forEach((fn) => fn({ type, detail } as unknown as Event));
  const hide = (hidden: boolean) => {
    doc.visibilityState = hidden ? "hidden" : "visible";
    doc.handlers.forEach((fn) => fn());
  };
  return { host, store, fire, hide };
}
