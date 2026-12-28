import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import * as kits from "../src/anim/kits";
import { EK_B, EXTRA_IDS } from "../src/anim/ekb";
import { LOAD, groupOf, hasMove, loadMoves, movesReady, useMoves, whenMoves, type MoveTable } from "../src/anim/moves";
import config, { LAZY, startupProblems } from "../vite.config";

const ROOT = join(__dirname, "..");

type Slot = { table: MoveTable | null; loading: Promise<MoveTable> | null; waiting: (() => void)[] };
const slot = (globalThis as unknown as { __engramMoves: Slot }).__engramMoves;

function unload(): void {
  slot.table = null;
  slot.loading = null;
  slot.waiting = [];
}

afterEach(() => {
  slot.loading = null;
  slot.waiting = [];
  useMoves(kits);
});

describe("the animation code loads after the scene starts", () => {
  it("names every move's group the same before and after the moves load", () => {
    const ids = [...new Set([...kits.MOVES.map((m) => m.id), ...EK_B.map((l) => l.id), ...EXTRA_IDS.map((l) => l.id)])];
    const after = ids.map((id) => groupOf(id));
    unload();
    expect(movesReady()).toBe(false);
    expect(hasMove("think")).toBe(false);
    const before = ids.map((id) => groupOf(id));
    const shown = (g: string | null) => (g === "tool" || g === "activity" || g === "idle_time" || g === "chore" || g === "general" ? g : null);
    expect(before.map(shown)).toEqual(after.map(shown));
  });

  it("holds live work until the moves arrive, in order, then runs it at once", () => {
    unload();
    const ran: number[] = [];
    whenMoves(() => ran.push(1));
    whenMoves(() => ran.push(2));
    expect(ran).toEqual([]);
    useMoves(kits);
    expect(ran).toEqual([1, 2]);
    whenMoves(() => ran.push(3));
    expect(ran).toEqual([1, 2, 3]);
  });

  it("loads once for every caller and retries a failed load", async () => {
    unload();
    let tries = 0;
    const load = async () => {
      tries++;
      if (tries < 3) throw new Error("offline");
      return kits;
    };
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    const [a, b] = await Promise.all([loadMoves(load, wait), loadMoves(load, wait)]);
    expect(a).toBe(kits);
    expect(b).toBe(kits);
    expect(tries).toBe(3);
    expect(waits).toEqual([LOAD.retry, LOAD.retry * 2]);
    expect(movesReady()).toBe(true);
  });

  it("starts loading the moves first and lets the live state wait for them, so the agent never shows a wrong pose", () => {
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    expect(main).toMatch(/const moves = loadMoves\(\(\) => Promise\.all\(\[import\("\.\/anim\/kits"\), loadLateItems\(\)\.catch\(\(\) => \[\]\)\]\)\.then\(\(\[kits\]\) => kits\)\);\nconst panelled/);
    expect(main).toMatch(/bus\.on\(\(batch\) =>\s+whenMoves\(\(\) => \{\s+live\.apply\(batch\);/);
    expect(main).toMatch(/bus\.onState\(\(s\) =>\s+whenMoves\(\(\) => \{\s+live\.connection\(s\);/);
    for (const f of ["src/anim/actor.ts", "src/anim/feed.ts", "src/live/state.ts", "src/live/view.ts", "src/fx/live.ts", "src/anim/scenes.ts", "src/anim/scripts.ts"])
      expect(readFileSync(join(ROOT, f), "utf8"), f).not.toMatch(/from "[./]*(anim\/)?kits(\/(?!kit"|types")[^"]*)?"/);
  });

  it("fails the build when a move kit is loaded at startup and keeps the kits in their own chunks", () => {
    const chunk = (fileName: string, imports: string[], moduleIds: string[], isEntry = false) => ({ type: "chunk", fileName, code: "x", imports, isEntry, moduleIds });
    const bundle = {
      "index.js": chunk("index.js", ["scene.js"], ["/w/src/main.ts"], true),
      "scene.js": chunk("scene.js", [], ["/w/src/anim/actor.ts", "/w/src/anim/kits/kit.ts", "/w/src/anim/kits/types.ts"]),
      "moves.js": chunk("moves.js", ["scene.js"], ["/w/src/anim/kits/index.ts", "/w/src/anim/kits/private/cryo.ts"]),
    };
    expect(startupProblems(bundle)).toEqual([]);
    const eager = { ...bundle, "index.js": chunk("index.js", ["scene.js", "moves.js"], ["/w/src/main.ts"], true) };
    expect(startupProblems(eager)).toEqual(["moves.js loads /w/src/anim/kits/index.ts at startup, which must load later", "moves.js loads /w/src/anim/kits/private/cryo.ts at startup, which must load later"]);
    expect(LAZY.some((r) => r.test("/w/src/anim/kits/kit.ts"))).toBe(false);
    const groups = (config as unknown as { build: { rolldownOptions: { output: { codeSplitting: { groups: { name: string; includeDependenciesRecursively?: boolean }[] } } } } }).build.rolldownOptions.output.codeSplitting.groups;
    expect(groups.find((g) => g.name === "moves")?.includeDependenciesRecursively).toBe(false);
  });
});
