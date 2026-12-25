import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { load, problems, refit, render, rustTestExists, vitestTestExists, type Trace } from "./trace";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const trace = load(root);
if (process.env.npm_lifecycle_event === "trace" && refit(trace, root) > 0) writeFileSync(join(root, "docs", "spec-trace.json"), JSON.stringify(trace, null, 1) + "\n");

describe("spec traceability", () => {
  it("every requirement is OK or in the open list with an owner note, and every listed test still exists", () => {
    expect(problems(trace, root)).toEqual([]);
  });

  it("docs/spec-trace.md is generated from docs/spec-trace.json", () => {
    const file = join(root, "docs", "spec-trace.md");
    if (process.env.npm_lifecycle_event === "trace") writeFileSync(file, render(trace));
    expect(readFileSync(file, "utf8")).toBe(render(trace));
  });

  it("the gate fails on an unlisted gap, a stale open entry, a vanished test, a stale citation and a growing open list", () => {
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
    const decided = structuredClone(base);
    decided.requirements.find((r) => r.id === gap.id)!.decision = " ";
    expect(problems(decided, root)).toContain(`${gap.id}: an owner decision needs its text`);
    const moved = structuredClone(base);
    const cited = moved.requirements.find((r) => r.id === ok.id)!;
    cited.impl[0] = { ...cited.impl[0], has: "a snippet that no source line holds" };
    expect(problems(moved, root)).toContain(`${ok.id}: ${cited.impl[0].at} no longer holds "a snippet that no source line holds"`);
    const grown = structuredClone(base);
    for (let i = 0; i < 400; i++) grown.open.push({ id: gap.id, owner: "world-gates", note: "x" });
    expect(problems(grown, root).some((p) => p.startsWith("the open list grew"))).toBe(true);
  });

  it("moves a citation whose snippet only moved within its file, and leaves a vanished one to fail", () => {
    const copy = structuredClone(trace) as Trace;
    refit(copy, root);
    const r = copy.requirements.find((x) => x.status === "OK" && x.impl.length > 0 && x.impl[0].has.length > 12)!;
    const [path, line] = [r.impl[0].at.replace(/:\d+$/, ""), Number(r.impl[0].at.split(":").pop())];
    const lines = readFileSync(join(root, path), "utf8").split("\n");
    const away = lines.findIndex((l, i) => i + 1 !== line && !l.includes(r.impl[0].has)) + 1;
    r.impl[0] = { at: `${path}:${away}`, has: r.impl[0].has };
    const gone = copy.requirements.find((x) => x !== r && x.impl.length > 0)!;
    gone.impl[0] = { ...gone.impl[0], has: "a snippet that no source line holds" };
    expect(refit(copy, root)).toBe(1);
    expect(lines[Number(r.impl[0].at.split(":").pop()) - 1]).toContain(r.impl[0].has);
    expect(problems(copy, root).filter((p) => p.startsWith(`${r.id}:`))).toEqual([]);
    expect(problems(copy, root).some((p) => p.startsWith(`${gone.id}:`) && p.includes("no longer holds"))).toBe(true);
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
