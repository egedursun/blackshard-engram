import { readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { tracked } from "./tracked";
import { MUSIC } from "../src/music/catalogue";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const binary = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|psd|exr|hdr|ktx2?|dds|basis|glb|gltf|bin|fbx|obj|mtl|dae|blend|3ds|usdz?|ply|stl|drc|mp3|ogg|wav|m4a|mp4|webm|mov|ttf|otf|woff2?|zip|gz)$/i;

function files(dir: string): string[] {
  return tracked(dir).map((p) => join(dir, p));
}

const music = new Set(MUSIC.tracks.map((t) => join("assets", "music", `${t.id}.opus`)));

const SCREENSHOTS = { dir: join("docs", "screenshots"), max: 400 * 1024 };

const screenshot = (rel: string): boolean => dirname(rel) === SCREENSHOTS.dir && /\.jpg$/.test(rel);

describe("assets", () => {
  const all = files(root);

  it("scans the world sources", () => {
    expect(all.some((f) => f.endsWith(join("src", "main.ts")))).toBe(true);
  });

  it("contains no binary model, texture or media files, apart from the README screenshots", () => {
    expect(all.map((f) => relative(root, f)).filter((f) => binary.test(f) && !screenshot(f))).toEqual([]);
  });

  it("contains only text files, apart from the music the manifest lists", () => {
    const withNul = all.filter((f) => !music.has(relative(root, f)) && !screenshot(relative(root, f)) && readFileSync(f).includes(0)).map((f) => relative(root, f));
    expect(withNul).toEqual([]);
  });

  it("keeps the only binary media in assets/music, each file named in the music manifest", () => {
    const opus = all.filter((f) => /\.opus$/i.test(f)).map((f) => relative(root, f));
    expect(opus.filter((f) => !music.has(f))).toEqual([]);
  });

  it("keeps the README screenshots small, as JPEGs in docs/screenshots, and out of the app", () => {
    const shots = all.map((f) => relative(root, f)).filter(screenshot);
    expect(shots.length).toBeGreaterThan(0);
    for (const f of shots) expect(statSync(join(root, f)).size, f).toBeLessThanOrEqual(SCREENSHOTS.max);
    const shipped = all.map((f) => relative(root, f)).filter((f) => /^(src[\\/]|index\.html$|vite\.config\.ts$|desktop[\\/](src|tauri\.conf\.json))/.test(f) && /\.(tsx?|html|json|rs|css)$/.test(f));
    const names = shots.map((f) => f.split(/[\\/]/).pop()!);
    const linked = shipped.filter((f) => {
      const text = readFileSync(join(root, f), "utf8");
      return text.includes("docs/screenshots") || names.some((n) => text.includes(`screenshots/${n}`));
    });
    expect(linked).toEqual([]);
  });
});
