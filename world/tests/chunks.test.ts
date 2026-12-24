import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import config, { CHUNK_MAX } from "../vite.config";

const ROOT = join(__dirname, "..");

describe("the screen's code is split so no chunk is too big", () => {
  it("warns above 500 kB, splits vendors and the scene, and loads the library and tasks dialogs lazily", () => {
    const build = (config as unknown as { build: { chunkSizeWarningLimit: number; rolldownOptions: { output: { strictExecutionOrder?: boolean; codeSplitting: { groups: { name: string; maxSize?: number }[] } } } } }).build;
    expect(build.chunkSizeWarningLimit).toBeLessThanOrEqual(500);
    expect(CHUNK_MAX).toBeLessThanOrEqual(500 * 1024);
    expect(build.rolldownOptions.output.strictExecutionOrder).toBe(true);
    const groups = build.rolldownOptions.output.codeSplitting.groups;
    expect(groups.map((g) => g.name)).toEqual(expect.arrayContaining(["three", "react", "markdown", "ui", "scene"]));
    expect(groups.find((g) => g.name === "three")!.maxSize).toBe(CHUNK_MAX);
    const buttons = readFileSync(join(ROOT, "src/panel/made-buttons.tsx"), "utf8");
    expect(buttons).toMatch(/lazy\(\(\) => import\("\.\/library"\)/);
    expect(buttons).toMatch(/lazy\(\(\) => import\("\.\/tasks"\)/);
    expect(buttons).toContain("<BlockSkeleton");
    expect(readFileSync(join(ROOT, "src/panel/conversation.tsx"), "utf8")).not.toMatch(/from "\.\/library"|from "\.\/tasks"/);
  });
});
