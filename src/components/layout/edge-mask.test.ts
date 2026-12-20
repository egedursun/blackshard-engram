import { describe, expect, test } from "vitest";

import { edgeMask } from "./page";

describe("scroll edge fade", () => {
  test("fades only the edges with more content beyond them", () => {
    expect(edgeMask(false, false)).toBe("linear-gradient(to bottom, black 0, black 100%)");
    expect(edgeMask(true, false)).toContain("transparent 0, black 24px");
    expect(edgeMask(false, true)).toContain("black calc(100% - 24px), transparent 100%");
    expect(edgeMask(true, true)).toMatch(/transparent 0.*transparent 100%/);
  });
});
