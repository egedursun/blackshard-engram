import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { load, problems, render, rustTestExists, vitestTestExists, type Trace } from "./trace";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const trace = load(root);

describe("spec traceability", () => {
  it("every requirement is OK or in the open list with an owner note, and every listed test still exists", () => {
    expect(problems(trace, root)).toEqual([]);
  });

  it("docs/spec-trace.md is generated from docs/spec-trace.json", () => {
    const file = join(root, "docs", "spec-trace.md");
    if (process.env.npm_lifecycle_event === "trace") writeFileSync(file, render(trace));
    expect(readFileSync(file, "utf8")).toBe(render(trace));
  });

  it("the gate fails on an unlisted gap, a stale open entry, a vanished test and a growing open list", () => {
    const base = structuredClone(trace) as Trace;
    const ok = base.requirements.find((r) => r.status === "OK" && r.rust.length > 0)!;
    const gap = base.requirements.find((r) => r.status !== "OK")!;
    const unlisted = structuredClone(base);
    unlisted.open = unlisted.open.filter((o) => o.id !== gap.id);
    expect(problems(unlisted, root)).toContain(`${gap.id}: is ${gap.status} but not in the open list`);
    const stale = structuredClone(base);
    stale.requirements.find((r) => r.id === gap.id)!.status = "OK";
    expect(problems(stale, root).some((p) => p.startsWith(`${gap.id}: is OK now`))).toBe(true);
    const vanished = structuredClone(base);
    vanished.requirements.find((r) => r.id === ok.id)!.rust = ["server/src/tests/body.rs::a_test_that_was_never_written"];
    expect(problems(vanished, root)).toContain(`${ok.id}: Rust test no longer exists: server/src/tests/body.rs::a_test_that_was_never_written`);
    const grown = structuredClone(base);
    for (let i = 0; i < 400; i++) grown.open.push({ id: gap.id, owner: "world-gates", note: "x" });
    expect(problems(grown, root).some((p) => p.startsWith("the open list grew"))).toBe(true);
  });

  it("test names are matched as real test declarations, not as stray text", () => {
    expect(rustTestExists("#[tokio::test(flavor = \"multi_thread\")]\nasync fn alpha() {}", "alpha")).toBe(true);
    expect(rustTestExists("#[test]\n#[ignore]\nfn beta() {}", "beta")).toBe(true);
    expect(rustTestExists("fn gamma() {}\n// gamma", "gamma")).toBe(false);
    expect(vitestTestExists('it("does a thing", () => {})', "does a thing")).toBe(true);
    expect(vitestTestExists("it(`${m.id} stays clear`, () => {})", "${m.id} stays clear")).toBe(true);
    expect(vitestTestExists('it.skipIf(!has(id))("conditional", () => {})', "conditional")).toBe(true);
    expect(vitestTestExists('const s = "does a thing";', "does a thing")).toBe(false);
  });
});
