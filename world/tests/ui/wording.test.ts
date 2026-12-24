import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|html)$/.test(name) ? [p] : [];
  });
}

describe("World speaks of its agent, not of BlackShard's digital twin", () => {
  it("never says digital twin or digital clone in the screen's strings, in either language", () => {
    const found = [...files(join(root, "src")), join(root, "index.html")].flatMap((f) =>
      (readFileSync(f, "utf8").match(/dijital ikiz\w*|(?<![\p{L}])ikiz\w*|digital (twin|clone)s?|\b(the|your) clone\b/giu) ?? []).map((m) => `${relative(root, f)}: ${m}`),
    );
    expect(found).toEqual([]);
  });
});
