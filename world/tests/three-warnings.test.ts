import { afterEach, describe, expect, it, vi } from "vitest";

import { builtAll } from "./models";
import { zGeometry } from "../src/fx/marks";

describe("building the house", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("never asks three to unindex a geometry that is already non-indexed", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const built = builtAll();
    zGeometry(0.02);
    expect(built.some((b) => b.p.kind === "plasma_core")).toBe(true);
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("toNonIndexed"))).toEqual([]);
  });
});
