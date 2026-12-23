import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skip = new Set(["node_modules", "dist", "coverage", ".vite", "target", "gen"]);
const binary = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|psd|exr|hdr|ktx2?|dds|basis|glb|gltf|bin|fbx|obj|mtl|dae|blend|3ds|usdz?|ply|stl|drc|mp3|ogg|wav|m4a|mp4|webm|mov|ttf|otf|woff2?|zip|gz)$/i;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else out.push(p);
  }
  return out;
}

describe("assets", () => {
  const all = files(root);

  it("scans the world sources", () => {
    expect(all.some((f) => f.endsWith(join("src", "main.ts")))).toBe(true);
  });

  it("contains no binary model, texture or media files", () => {
    expect(all.filter((f) => binary.test(f)).map((f) => relative(root, f))).toEqual([]);
  });

  it("contains only text files", () => {
    const withNul = all.filter((f) => readFileSync(f).includes(0)).map((f) => relative(root, f));
    expect(withNul).toEqual([]);
  });
});
