import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { posixRelative } from "../posix-path";

const SRC = join(__dirname, "..", "..", "src");
const CLAMP = /(^|\s)([\w-]+:)*line-clamp-\d+(\s|$)/;
const VERTICAL_PADDING = /(^|\s)([\w-]+:)*(p|py|pt|pb)-\S+/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const fights = (classes: string) => CLAMP.test(classes) && VERTICAL_PADDING.test(classes);

function classLists(source: string): string[] {
  return [...source.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
}

describe("line-clamped text", () => {
  it("tells a clamped element with vertical padding apart from a clean one", () => {
    expect(fights("mt-2 line-clamp-2 rounded-xl px-3 py-2 text-[13px]")).toBe(true);
    expect(fights("max-md:line-clamp-3 p-2")).toBe(true);
    expect(fights("line-clamp-2 text-[13px] leading-5")).toBe(false);
    expect(fights("line-clamp-2 border-l-2 pl-2")).toBe(false);
    expect(fights("mt-2 block rounded-xl px-3 py-2")).toBe(false);
  });

  it("never sits on an element with vertical padding, where the next line would show inside the padding", () => {
    const found = files(SRC).flatMap((f) => classLists(readFileSync(f, "utf8")).filter(fights).map((c) => `${posixRelative(SRC, f)}: ${c}`));
    expect(found).toEqual([]);
  });
});
