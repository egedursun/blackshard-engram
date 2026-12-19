import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

type Message = { id: number; lang: string; code: string };

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  posted: Message[] = [];
  terminated = false;
  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage(message: Message) {
    this.posted.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  reply(index: number, lines: unknown) {
    this.onmessage?.({ data: { id: this.posted[index].id, lines } } as MessageEvent);
  }
}

beforeEach(() => {
  vi.resetModules();
  FakeWorker.instances = [];
  vi.stubGlobal("Worker", FakeWorker);
});

const load = () => import("./index");

describe("highlight", () => {
  test("asks the worker once per code and language and caches the answer", async () => {
    const { highlight } = await load();
    const first = highlight("let a = 1", "ts");
    const w = FakeWorker.instances[0];
    expect(w.posted[0]).toMatchObject({ lang: "ts", code: "let a = 1" });
    w.reply(0, [[["let", "#fff", 0]]]);
    expect(await first).toEqual([[["let", "#fff", 0]]]);
    expect(await highlight("let a = 1", "ts")).toEqual([[["let", "#fff", 0]]]);
    expect(w.posted).toHaveLength(1);
    expect(await highlight("x", " ")).toBeNull();
  });

  test("a crashed worker answers pending requests with plain text and is not used again", async () => {
    const { highlight } = await load();
    const pending = highlight("a", "rust");
    const w = FakeWorker.instances[0];
    w.onerror?.();
    expect(await pending).toBeNull();
    expect(w.terminated).toBe(true);
    expect(await highlight("b", "rust")).toBeNull();
    expect(FakeWorker.instances).toHaveLength(1);
  });

  test("without worker support everything stays plain", async () => {
    vi.stubGlobal("Worker", class {
      constructor() {
        throw new Error("no workers");
      }
    });
    const { highlight } = await load();
    expect(await highlight("a", "ts")).toBeNull();
  });

  test("the hook re-runs for the latest code after a slow answer", async () => {
    const { useHighlight } = await load();
    const { result, rerender } = renderHook(({ code, lang }) => useHighlight(code, lang), { initialProps: { code: "a", lang: "ts" as string | null } });
    const w = FakeWorker.instances[0];
    rerender({ code: "ab", lang: "ts" });
    await act(async () => w.reply(0, [[["a", null, 0]]]));
    await waitFor(() => expect(w.posted).toHaveLength(2));
    expect(w.posted[1].code).toBe("ab");
    await act(async () => w.reply(1, [[["ab", null, 0]]]));
    expect(result.current).toEqual({ code: "ab", lines: [[["ab", null, 0]]] });
    rerender({ code: "ab", lang: null });
    expect(result.current).toBeNull();
  });
});
