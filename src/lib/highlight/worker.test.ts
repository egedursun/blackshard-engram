import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import { highlightProblems, shippedThemes } from "./budget";
import { THEME, type HighlightReply, type HighlightRequest } from "./protocol";

type Scope = { postMessage: (reply: HighlightReply) => void; onmessage?: (event: MessageEvent<HighlightRequest>) => Promise<void> };

async function worker() {
  const replies: HighlightReply[] = [];
  const scope: Scope = { postMessage: (reply) => replies.push(reply) };
  vi.stubGlobal("self", scope);
  vi.resetModules();
  await import("./worker");
  return async (id: number, lang: string, code: string) => {
    await scope.onmessage!({ data: { id, lang, code } } as MessageEvent<HighlightRequest>);
    return replies.find((r) => r.id === id)!;
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("the chat code highlighter", () => {
  test("colours code by its language name or alias in the one theme it ships, and leaves unknown languages plain", async () => {
    const ask = await worker();
    const ts = await ask(1, "ts", "const answer: number = 42;");
    expect(new Set(ts.lines!.flat().map((t) => t[1])).size).toBeGreaterThan(2);
    expect(ts.lines!.flat().map((t) => t[0]).join("")).toBe("const answer: number = 42;");
    expect((await ask(2, "JS", "let a = 1")).lines!.flat().some((t) => t[1] !== null)).toBe(true);
    expect((await ask(3, "klingon", "qapla'")).lines).toBeNull();
  });

  test("the desktop and phone builds fail when another colour theme or the Oniguruma engine would ship", () => {
    const chunk = (fileName: string, moduleIds: string[]) => ({ type: "chunk", fileName, code: "", imports: [], moduleIds });
    const shipped = { "worker.js": chunk("worker.js", [`/b/node_modules/@shikijs/themes/dist/${THEME}.mjs`, "/b/node_modules/@shikijs/engine-javascript/dist/index.mjs"]) };
    expect(highlightProblems(shipped)).toEqual([]);
    expect(shippedThemes(shipped)).toEqual([THEME]);
    const bloated = { ...shipped, "nord.js": chunk("nord.js", ["/b/node_modules/@shikijs/themes/dist/nord.mjs"]), "wasm.js": chunk("wasm.js", ["/b/node_modules/@shikijs/engine-oniguruma/dist/wasm-inlined.mjs"]) };
    expect(highlightProblems(bloated)).toEqual([`2 code colour themes ship (${[THEME, "nord"].sort().join(", ")}); the chat highlighter uses one`, "wasm.js ships the Oniguruma regex engine; code colouring uses the JavaScript engine"]);
    const root = path.join(__dirname, "../../..");
    expect(readFileSync(path.join(root, "vite.config.ts"), "utf8")).toMatch(/name: "blackshard-highlight-budget"[\s\S]*phoneApp\(\{ emit: false \}\), highlightBudget\(\)\]/);
    expect(readFileSync(path.join(root, "vite.mobile.config.ts"), "utf8")).toContain("phoneApp({ emit: true }), highlightBudget()]");
    const source = readFileSync(path.join(__dirname, "worker.ts"), "utf8");
    expect(source).not.toMatch(/from "shiki"/);
    expect(source).toContain(`from "shiki/themes/${THEME}.mjs"`);
  });
});
