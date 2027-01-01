import { posix, win32 } from "node:path";
import { describe, expect, it } from "vitest";
import { FACET_HOME, ROUND_ALLOW } from "../src/items/blocky-rules";
import { EXEMPT, posixRelative, toPosix, underSrc } from "./posix-path";

// Each exemption the path tests hold, run against the paths Windows gives: `relative` and `join` with backslashes
// (the Windows CI shards once listed theme.css's own colours and facet.ts's own cylinders as offences).
const WORLD = "D:\\a\\blackshard-engram\\blackshard-engram\\world";
const SRC = win32.join(WORLD, "src");
const onWindows = (p: string) => win32.join(WORLD, ...p.split("/"));
const fromWorld = (p: string) => posixRelative(WORLD, onWindows(p), win32.relative);
const fromSrc = (p: string) => posixRelative(SRC, onWindows(p), win32.relative);

describe("test paths are the same on every system", () => {
  it("turns backslashes into forward slashes and leaves forward slashes alone", () => {
    expect(toPosix("src\\ui\\theme.css")).toBe("src/ui/theme.css");
    expect(toPosix("src/ui\\chat/words.ts")).toBe("src/ui/chat/words.ts");
    expect(toPosix("src/ui/theme.css")).toBe("src/ui/theme.css");
    expect(posixRelative("/r/world", "/r/world/src/main.ts", posix.relative)).toBe("src/main.ts");
  });

  it("matches every exempt file from a Windows path relative to world/", () => {
    for (const p of [EXEMPT.tokens, ...EXEMPT.themeParts, ...EXEMPT.sky, EXEMPT.stage, EXEMPT.geometry, EXEMPT.collectiveWords, FACET_HOME, ...ROUND_ALLOW.map((a) => a.file)]) {
      expect(win32.relative(WORLD, onWindows(p))).toContain("\\");
      expect(fromWorld(p)).toBe(p);
    }
  });

  it("matches the exemptions the tests list relative to src/", () => {
    expect(fromSrc(EXEMPT.menuContent)).toBe(underSrc(EXEMPT.menuContent));
    expect(fromSrc("src/ui/chat/collective/words.ts").startsWith(underSrc(EXEMPT.chat))).toBe(true);
    expect(fromSrc("src/ui/chores.tsx").startsWith(underSrc(EXEMPT.chat))).toBe(false);
  });

  it("finds a README screenshot from a Windows path", () => {
    expect(posix.dirname(fromWorld(`${EXEMPT.screenshots}/house.jpg`))).toBe(EXEMPT.screenshots);
  });

  it("keys a hitch group by the same test file on every system", () => {
    expect(posixRelative(win32.join(WORLD, "tests"), win32.join(WORLD, "tests", "anim", "snaps.1.test.ts"), win32.relative)).toBe("anim/snaps.1.test.ts");
  });
});
