import { afterEach, describe, expect, it, vi } from "vitest";

import type { HighlightReply, HighlightRequest } from "../src/ui/chat/highlight/protocol";

type Scope = { postMessage: (reply: HighlightReply) => void; onmessage?: (event: MessageEvent<HighlightRequest>) => Promise<void> };

async function worker() {
  const replies: HighlightReply[] = [];
  const scope: Scope = { postMessage: (reply) => replies.push(reply) };
  vi.stubGlobal("self", scope);
  vi.resetModules();
  await import("../src/ui/chat/highlight/worker");
  const ask = async (id: number, lang: string, code: string) => {
    await scope.onmessage!({ data: { id, lang, code } } as MessageEvent<HighlightRequest>);
    return replies.find((r) => r.id === id)!;
  };
  return ask;
}

afterEach(() => vi.unstubAllGlobals());

describe("the chat code highlighter", () => {
  it("colours code by its language name or alias in the one theme it ships, and leaves unknown languages plain", async () => {
    const ask = await worker();
    const ts = await ask(1, "ts", "const answer: number = 42;");
    const colours = ts.lines!.flat().map((t) => t[1]);
    expect(new Set(colours).size).toBeGreaterThan(2);
    expect(ts.lines!.flat().map((t) => t[0]).join("")).toBe("const answer: number = 42;");
    const js = await ask(2, "JS", "let a = 1");
    expect(js.lines!.flat().some((t) => t[1] !== null)).toBe(true);
    expect((await ask(3, "klingon", "qapla'")).lines).toBeNull();
    expect((await ask(4, "", "plain")).lines).toBeNull();
  });
});
