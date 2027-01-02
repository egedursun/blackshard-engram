import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { expandLayout } from "../src/house";
import config, { ANIMATION_KEYS, ANIMATIONS_FILE, CHUNK_MAX, highlightProblems, LAYOUT_FILE, shippedAnimations, LAZY, shippedLayout, shippedThemes, STARTUP_JS_MAX, startupFiles, startupProblems } from "../vite.config";
import { hasProp } from "../src/fx/props";
import { expandAnimations, type ShippedTable } from "../src/anim/animations";
import { SNACKS, kindOf } from "../src/items/snacks";
import { THEME } from "../src/ui/chat/highlight/protocol";

const ROOT = join(__dirname, "..");

describe("the screen's code is split so no chunk is too big", () => {
  it("warns above 500 kB, splits vendors and the scene, and loads the artifacts library and the tasks dialog lazily", () => {
    const build = (config as unknown as { build: { chunkSizeWarningLimit: number; rolldownOptions: { output: { strictExecutionOrder?: boolean; codeSplitting: { groups: { name: string; test: RegExp; maxSize?: number }[] } } } } }).build;
    expect(build.chunkSizeWarningLimit).toBeLessThanOrEqual(500);
    expect(CHUNK_MAX).toBeLessThanOrEqual(500 * 1024);
    expect(build.rolldownOptions.output.strictExecutionOrder).toBe(true);
    const groups = build.rolldownOptions.output.codeSplitting.groups;
    expect(groups.map((g) => g.name)).toEqual(expect.arrayContaining(["three", "react", "markdown", "ui", "scene"]));
    expect(groups.find((g) => g.name === "three")!.maxSize).toBe(CHUNK_MAX);
    const words = groups.find((g) => g.name === "words")!;
    for (const f of ["panel/strings.ts", "panel/field-words.ts", "ui/chat/tool-words.ts"]) expect(words.test.test(`/w/src/${f}`), f).toBe(true);
    expect(words.test.test("/w/src/ui/chat/collective/words.ts")).toBe(false);
    const buttons = readFileSync(join(ROOT, "src/panel/made-buttons.tsx"), "utf8");
    expect(buttons).toMatch(/lazy\(\(\) => import\("\.\/tasks"\)/);
    expect(buttons).toContain("<BlockSkeleton");
    expect(buttons).not.toMatch(/from "\.\.\/ui\/chat\/artifacts\/(artifact-panel|artifact-library|made-view)"/);
    const conversation = readFileSync(join(ROOT, "src/panel/conversation.tsx"), "utf8");
    expect(conversation).toMatch(/lazy\(\(\) => import\("\.\.\/ui\/chat\/artifacts\/artifact-panel"\)/);
    expect(conversation).not.toMatch(/from "\.\/tasks"|from "\.\.\/ui\/chat\/artifacts\/(artifact-panel|artifact-library|made-view)"/);
    for (const f of ["artifact-panel", "artifact-library", "made-view"]) expect(LAZY.some((r) => r.test(`/w/src/ui/chat/artifacts/${f}.tsx`)), f).toBe(true);
  });

  it("fails the build when the JavaScript loaded at startup grows past its budget, lazy chunks aside", () => {
    const chunk = (fileName: string, bytes: number, imports: string[], extra: Partial<{ isEntry: boolean; moduleIds: string[] }> = {}) => ({ type: "chunk", fileName, code: "x".repeat(bytes), imports, isEntry: false, moduleIds: [], ...extra });
    const bundle = {
      "index.js": chunk("index.js", 10, ["three.js"], { isEntry: true, moduleIds: ["/w/src/main.ts"] }),
      "three.js": chunk("three.js", 100, []),
      "panel.js": chunk("panel.js", 50, ["react.js"], { moduleIds: ["/w/src/panel/index.tsx"] }),
      "react.js": chunk("react.js", 40, []),
      "library.js": chunk("library.js", 900, ["react.js"]),
      "world.css": { type: "asset" },
    };
    expect(startupFiles(bundle).map((c) => c.fileName).sort()).toEqual(["index.js", "panel.js", "react.js", "three.js"]);
    expect(startupProblems(bundle, 200, 120)).toEqual([]);
    expect(startupProblems(bundle, 199, 120)).toEqual(["the screen loads 200 bytes of JavaScript at startup, above 199"]);
    expect(startupProblems(bundle, 1000, 99)).toEqual(["three.js is 100 bytes, above 99"]);
    expect(STARTUP_JS_MAX).toBeLessThanOrEqual(3 * 1024 * 1024);
    const plugins = (config as unknown as { plugins: { name: string }[] }).plugins.flat();
    expect(plugins.map((p) => p.name)).toContain("engram-world-startup-budget");
    expect(readFileSync(join(ROOT, "src/scene/stage.ts"), "utf8")).toMatch(/renderer\.debug\.checkShaderErrors = import\.meta\.env\.DEV;/);
  });

  it("ships only the one code colour theme and the JavaScript regex engine the chat highlighter uses", () => {
    const chunk = (fileName: string, moduleIds: string[]) => ({ type: "chunk", fileName, code: "", imports: [], isEntry: false, moduleIds });
    const shipped = {
      "theme.js": chunk("theme.js", [`/w/node_modules/@shikijs/themes/dist/${THEME}.mjs`]),
      "ts.js": chunk("ts.js", ["/w/node_modules/@shikijs/langs/dist/typescript.mjs"]),
    };
    expect(highlightProblems(shipped)).toEqual([]);
    expect(shippedThemes(shipped)).toEqual([THEME]);
    const bloated = { ...shipped, "nord.js": chunk("nord.js", ["/w/node_modules/@shikijs/themes/dist/nord.mjs"]), "wasm.js": chunk("wasm.js", ["/w/node_modules/@shikijs/engine-oniguruma/dist/wasm-inlined.mjs"]) };
    expect(highlightProblems(bloated)).toEqual([`2 code colour themes ship (${[THEME, "nord"].sort().join(", ")}); the chat highlighter uses one`, "wasm.js ships the Oniguruma regex engine; code colouring uses the JavaScript engine"]);
    const plugins = (config as unknown as { plugins: { name: string }[] }).plugins.flat();
    expect(plugins.map((p) => p.name)).toContain("engram-world-highlight-budget");
    const worker = readFileSync(join(ROOT, "src/ui/chat/highlight/worker.ts"), "utf8");
    expect(worker).not.toMatch(/from "shiki"/);
    expect(worker).toContain(`from "shiki/themes/${THEME}.mjs"`);
  });

  it("loads the baked fit curves with the moves, outside the startup JavaScript", () => {
    expect(LAZY.some((r) => r.test("/w/src/anim/kits/fit-bake.json"))).toBe(true);
    expect(LAZY.some((r) => r.test("/w/src/scene/theme-hobby.ts"))).toBe(true);
    expect(LAZY.some((r) => r.test("/w/src/scene/theme-venues.ts"))).toBe(true);
    expect(readFileSync(join(ROOT, "src/anim/bake.ts"), "utf8")).not.toMatch(/fit-bake\.json/);
    expect(readFileSync(join(ROOT, "src/anim/kits/index.ts"), "utf8")).toMatch(/useBake\(fitBake as Table\);/);
  });

  it("loads the markdown renderer after the screen starts, outside the startup JavaScript", () => {
    expect(LAZY.some((r) => r.test("/w/src/ui/chat/markdown-blocks.tsx"))).toBe(true);
    expect(LAZY.some((r) => r.test("/w/node_modules/react-markdown/lib/index.js"))).toBe(true);
    expect(LAZY.some((r) => r.test("/w/src/ui/chat/markdown.tsx"))).toBe(false);
    const light = readFileSync(join(ROOT, "src/ui/chat/markdown.tsx"), "utf8");
    expect(light).not.toMatch(/from "react-markdown"|from "remark-gfm"|from "\.\/markdown-blocks"/);
    expect(light).toContain('import("./markdown-blocks")');
  });

  it("loads BlackShard's copied step card after the screen starts, outside the startup JavaScript", () => {
    expect(LAZY.some((r) => r.test("/w/src/ui/chat/trace/tool-card.tsx"))).toBe(true);
    expect(LAZY.some((r) => r.test("/w/src/ui/chat/trace.tsx"))).toBe(false);
    const light = readFileSync(join(ROOT, "src/ui/chat/trace.tsx"), "utf8");
    expect(light).not.toMatch(/from "\.\/trace\//);
    expect(light).toContain('import("./trace/tool-card")');
  });

  it("loads the meal, drink and snack models with the moves, outside the startup JavaScript, and primes them once the moves are in", () => {
    const lazyPacks = ["meals", "beverages", "snacks", "bar", "books", "chores", "command", "corridor", "darts-pool", "gamepad", "library", "meeting", "music", "private", "review", "robots", "tennis", "workshop", "archery", "makine"];
    for (const f of lazyPacks) {
      expect(LAZY.some((r) => r.test(`/w/src/fx/props/${f}.ts`)), f).toBe(true);
      expect(readFileSync(join(ROOT, `src/fx/props/${f}.ts`), "utf8"), f).toMatch(/\naddProps\(PROPS\);\n$/);
    }
    expect(readFileSync(join(ROOT, "src/fx/props/index.ts"), "utf8")).not.toMatch(new RegExp(`from "\\./(${lazyPacks.join("|")})"`));
    const groups = (config as unknown as { build: { rolldownOptions: { output: { codeSplitting: { groups: { name: string; test: RegExp; includeDependenciesRecursively?: boolean }[] } } } } }).build.rolldownOptions.output.codeSplitting.groups;
    const dishes = groups.find((g) => g.name === "dishes")!;
    expect(dishes.includeDependenciesRecursively).toBe(false);
    expect(dishes.test.test("/w/src/fx/props/meals.ts")).toBe(true);
    for (const f of ["floor", "kitchen", "linen"]) expect(dishes.test.test(`/w/src/fx/props/chores/${f}.ts`), f).toBe(true);
    for (const kind of ["meal.hamburger", "meal.hamburger.piece", "bev.vessel.teacup", "bev.teapot", ...SNACKS.map((x) => kindOf(x))]) expect(hasProp(kind), kind).toBe(true);
    expect(readFileSync(join(ROOT, "src/main.ts"), "utf8")).toMatch(/\.then\(\(\) => moves\.catch\(\(\) => null\)\)\s+\.then\(\(\) => lateItems\)\s+\.then\(\(\) => assemble\(later\(\), add, pause\)\)/);
  });

  it("loads the greenhouse glass shell after the house is built, outside the startup JavaScript", () => {
    const scene = (config as unknown as { build: { rolldownOptions: { output: { codeSplitting: { groups: { name: string; test: RegExp }[] } } } } }).build.rolldownOptions.output.codeSplitting.groups.find((g) => g.name === "scene")!;
    expect(scene.test.test("/w/src/scene/greenhouse.ts")).toBe(false);
    expect(LAZY.some((r) => r.test("/w/src/scene/greenhouse.ts"))).toBe(true);
    const building = readFileSync(join(ROOT, "src/scene/building.ts"), "utf8");
    expect(building).toMatch(/import\("\.\/greenhouse"\)/);
    expect(building).not.toMatch(/from "\.\/greenhouse"/);
  });
});

describe("the shipped timing table", () => {
  it("keeps exactly the fields the screen's Animation type reads, for every move, and no screen code reads the others from it", () => {
    const path = join(__dirname, "..", "assets", "animations.json");
    expect(ANIMATIONS_FILE.test(path)).toBe(true);
    const full = JSON.parse(readFileSync(path, "utf8")) as { animations: Record<string, unknown>[] };
    const rows = JSON.parse(shippedAnimations(readFileSync(path, "utf8"))) as ShippedTable;
    expect(rows.keys).toEqual([...ANIMATION_KEYS]);
    const shipped = { animations: expandAnimations(rows) as unknown as Record<string, unknown>[] };
    expect(shipped.animations.map((a) => a.id)).toEqual(full.animations.map((a) => a.id));
    shipped.animations.forEach((a, k) => {
      for (const key of Object.keys(a)) expect(ANIMATION_KEYS as readonly string[], `${a.id} ships ${key}`).toContain(key);
      for (const key of ANIMATION_KEYS) expect(a[key], `${a.id} ${key}`).toEqual(full.animations[k][key]);
    });
    const typed = readFileSync(join(__dirname, "..", "src", "anim", "animations.ts"), "utf8").match(/export type Animation = \{([\s\S]*?)\n\};/)![1];
    expect([...typed.matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]).sort()).toEqual([...ANIMATION_KEYS].sort());
    const casts = readdirSync(join(__dirname, "..", "src"), { recursive: true })
      .map(String)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /animations?\b[^;\n]*\bas \{/.test(readFileSync(join(__dirname, "..", "src", f), "utf8")));
    expect(casts, "a screen module reads an untyped field from the timing table").toEqual([]);
  });
});

describe("the shipped house layout", () => {
  it("leaves out only the layout note, the items' Turkish labels and the poses that repeat a stand or a look, ships the obstacles as rows, and the screen reads back every box and point", () => {
    const path = join(__dirname, "..", "layout", "ev-yerlesimi.json");
    expect(LAYOUT_FILE.test(path)).toBe(true);
    const full = JSON.parse(readFileSync(path, "utf8"));
    const shipped = JSON.parse(shippedLayout(readFileSync(path, "utf8")));
    expect(shipped.note).toBeUndefined();
    expect(shipped.items.every((i: { name?: string }) => i.name === undefined)).toBe(true);
    expect(shipped.items.filter((i: { pose?: number[] }) => i.pose === undefined).length, "a pose the same as its stand is left out").toBeGreaterThan(100);
    expect(shipped.obstacles.every((o: unknown) => Array.isArray(o) && o.length === 5 && typeof o[0] === "string"), "every obstacle ships as [name, x0, y0, x1, y1]").toBe(true);
    delete full.note;
    for (const i of full.items) delete i.name;
    expect(expandLayout(shipped)).toEqual(full);
    const reads = readdirSync(join(__dirname, "..", "src"), { recursive: true })
      .map(String)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /\.house\.name\b|house\.raw\.note\b|raw\.note\b/.test(readFileSync(join(__dirname, "..", "src", f), "utf8")));
    expect(reads).toEqual([]);
  });
});

