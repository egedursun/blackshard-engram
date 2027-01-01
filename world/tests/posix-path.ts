import { relative } from "node:path";

// Every path a test compares, reports or uses as a key is written with forward slashes, on every system: Windows'
// `relative` and `join` give backslashes, and an exemption written "src/ui/theme.css" never matched one there (the
// Windows CI shards). Tests take paths through these helpers and name their exemptions here, so
// tests/posix-path.test.ts can run each exemption against Windows-style paths.

export const toPosix = (p: string): string => p.replace(/\\/g, "/");

// `to` relative to `from`, with forward slashes. `rel` is the platform's `relative` (path.win32.relative in the
// unit test that checks the exemptions against Windows paths).
export const posixRelative = (from: string, to: string, rel: (a: string, b: string) => string = relative): string => toPosix(rel(from, to));

// Paths relative to world/.
export const EXEMPT = {
  // brand-ui.test.ts: BlackShard's copied design tokens may hold raw colours.
  tokens: "src/ui/theme.css",
  // theme.test.ts: the theme files own the colours; the sky and the stage set their own lights.
  themeParts: ["src/scene/theme.ts", "src/scene/theme-hobby.ts", "src/scene/theme-venues.ts"],
  sky: ["src/scene/space.ts", "src/scene/exterior.ts"],
  stage: "src/scene/stage.ts",
  // render-bounds.test.ts: the one file that computes geometry bounds itself.
  geometry: "src/scene/geometry.ts",
  // menu-scroll.test.tsx: the shared menu every dropdown goes through.
  menuContent: "src/ui/menu-content.tsx",
  // scroll-fit.test.tsx: the chat's own lists are BlackShard's.
  chat: "src/ui/chat/",
  // wording.test.ts: the Collective's words, shared with BlackShard.
  collectiveWords: "src/ui/chat/collective/words.ts",
  // assets.test.ts: the README screenshots.
  screenshots: "docs/screenshots",
} as const;

// A path under world/ (forward slashes) with its world/src/ prefix taken off, for the tests that list paths relative to src/.
export const underSrc = (p: string): string => p.replace(/^src\//, "");
