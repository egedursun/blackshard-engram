import { beforeEach, describe, expect, test, vi } from "vitest";

import { BRAIN_META } from "./catalog";

const size = BRAIN_META.nv * 6 + BRAIN_META.nf * 6 + BRAIN_META.nv * 2 + BRAIN_META.ncat * BRAIN_META.nv;

class FakeWorker {
  static mode: "ok" | "error" | "bad" = "ok";
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  postMessage() {
    queueMicrotask(() => {
      if (FakeWorker.mode === "error") this.onerror?.({ message: "" } as ErrorEvent);
      else if (FakeWorker.mode === "bad") this.onmessageerror?.();
      else this.onmessage?.({ data: { V: new Float32Array(3), N: new Float32Array(3), cortex: { P: 1 }, deep: { P: 2 } } } as MessageEvent);
    });
  }
  terminate() {
    this.terminated = true;
  }
}

beforeEach(() => {
  vi.resetModules();
  FakeWorker.mode = "ok";
  vi.stubGlobal("Worker", FakeWorker);
});

describe("loadBrain", () => {
  test("fetches the mesh once, generates in a worker and slices the shared buffers", async () => {
    const fetchMock = vi.fn(async () => new Response(new ArrayBuffer(size)));
    vi.stubGlobal("fetch", fetchMock);
    const { loadBrain } = await import("./data");
    const [a, b] = await Promise.all([loadBrain(), loadBrain()]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.mesh.F).toHaveLength(BRAIN_META.nf * 3);
    expect(a.mesh.SD).toHaveLength(BRAIN_META.ncat);
    expect(a.cortex).toEqual({ P: 1 });
  });

  test.each(["error", "bad"] as const)("a worker %s fails the load and the next call tries again", async (mode) => {
    FakeWorker.mode = mode;
    const fetchMock = vi.fn(async () => new Response(new ArrayBuffer(size)));
    vi.stubGlobal("fetch", fetchMock);
    const { loadBrain } = await import("./data");
    await expect(loadBrain()).rejects.toThrow("brain worker");
    FakeWorker.mode = "ok";
    await expect(loadBrain()).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("a missing file reports its status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    const { loadBrain } = await import("./data");
    await expect(loadBrain()).rejects.toThrow("brain 404");
  });
});
