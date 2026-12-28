import { describe, expect, it } from "vitest";

import { check, ledger } from "../scripts/chat-copies.mjs";

describe("World's chat is a checked copy of BlackShard's chat", () => {
  it("matches every copy to its BlackShard file and every port to the BlackShard files it was last reviewed against", () => {
    expect(check()).toEqual([]);
  });

  it("lists every allowed adaptation and every module World stands in with, once, with a reason", () => {
    const book = ledger();
    expect(new Set(book.adapters.map((a) => a.id)).size).toBe(book.adapters.length);
    for (const a of book.adapters) expect(a.reason.length, a.id).toBeGreaterThan(20);
    expect(Object.keys(book.modules).length).toBeGreaterThan(0);
    for (const [from, m] of Object.entries(book.modules)) expect(m.reason.length, from).toBeGreaterThan(20);
  });

  it("fails a copy that differs from BlackShard in anything the adapters do not cover, and says where", () => {
    const book = ledger();
    const copy = book.copies.find((c) => c.world.endsWith("highlight/index.ts"))!;
    const swapped = { ...book, copies: book.copies.map((c) => (c === copy ? { ...c, blackshard: "src/lib/highlight/worker.ts" } : c)) };
    const problems = check(swapped);
    expect(problems.some((p) => p.includes(`${copy.world} is no longer a copy`) && p.includes("First difference at line"))).toBe(true);
  });

  it("fails a port once either side changes after its last review", () => {
    const book = ledger();
    const media = book.ports.find((p) => p.world.endsWith("ui/chat/media.tsx"))!;
    const stale = { ...book, ports: book.ports.map((p) => (p === media ? { ...p, pin: { blackshard: "0", world: "0" } } : p)) };
    const problems = check(stale);
    expect(problems.some((p) => p.startsWith("BlackShard's src/components/chat/chat-media.tsx"))).toBe(true);
    expect(problems.some((p) => p.startsWith(`World's port ${media.world} changed`))).toBe(true);
  });

  it("names what is BlackShard-only by design, with the BlackShard file each part still lives in and why", () => {
    const book = ledger();
    expect(book.blackshardOnly.length).toBeGreaterThan(0);
    for (const only of book.blackshardOnly) expect(only.reason, only.blackshard).toMatch(/^BlackShard-only by design: /);
    const gone = { ...book, blackshardOnly: [{ ...book.blackshardOnly[0], parts: ["NoSuchPart"] }] };
    expect(check(gone)).toContain(`BlackShard-only part NoSuchPart is no longer in ${book.blackshardOnly[0].blackshard}`);
  });

  it("fails a chat file that is in no list", () => {
    const book = ledger();
    const problems = check({ ...book, worldOnly: book.worldOnly.slice(1) });
    expect(problems).toContain(`${book.worldOnly[0].world} is not in world/chat-copies.json: list it as a copy of a BlackShard file, a reviewed port, or World-only`);
  });
});
