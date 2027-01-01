import { describe, expect, it } from "vitest";

import { onBlackshardSide } from "../vite.config";

// The parity tests run BlackShard's own components (../src), whose packages resolve from World's node_modules.
describe("a module is on BlackShard's side on every system", () => {
  it("matches Windows paths whichever way their slashes lean, and only BlackShard's src", () => {
    const src = "D:\\a\\repo\\repo\\src\\";
    expect(onBlackshardSide("D:/a/repo/repo/src/i18n/index.tsx", src)).toBe(true);
    expect(onBlackshardSide("D:\\a\\repo\\repo\\src\\i18n\\index.tsx", src)).toBe(true);
    expect(onBlackshardSide("D:/a/repo/repo/world/src/main.ts", src)).toBe(false);
    expect(onBlackshardSide("D:/a/repo/repo/srcx/a.ts", src)).toBe(false);
  });

  it("matches POSIX paths", () => {
    expect(onBlackshardSide("/home/runner/work/r/r/src/i18n/index.tsx", "/home/runner/work/r/r/src/")).toBe(true);
    expect(onBlackshardSide("/home/runner/work/r/r/world/src/main.ts", "/home/runner/work/r/r/src/")).toBe(false);
  });
});
