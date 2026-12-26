import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { tracked } from "./tracked";
import { MUSIC } from "../src/music/catalogue";
import { SFX_CATALOGUE } from "../src/sfx/catalogue";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const binary = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|psd|exr|hdr|ktx2?|dds|basis|glb|gltf|bin|fbx|obj|mtl|dae|blend|3ds|usdz?|ply|stl|drc|mp3|ogg|wav|m4a|mp4|webm|mov|ttf|otf|woff2?|zip|gz)$/i;

function files(dir: string): string[] {
  return tracked(dir).map((p) => join(dir, p));
}

const media = new Set([...MUSIC.tracks.map((t) => join("assets", "music", `${t.id}.opus`)), ...SFX_CATALOGUE.sounds.map((s) => join("assets", "sfx", `${s.id}.opus`))]);

describe("assets", () => {
  const all = files(root);

  it("scans the world sources", () => {
    expect(all.some((f) => f.endsWith(join("src", "main.ts")))).toBe(true);
  });

  it("contains no binary model, texture or media files", () => {
    expect(all.filter((f) => binary.test(f)).map((f) => relative(root, f))).toEqual([]);
  });

  it("contains only text files, apart from the music and sound effects their manifests list", () => {
    const withNul = all.filter((f) => !media.has(relative(root, f)) && readFileSync(f).includes(0)).map((f) => relative(root, f));
    expect(withNul).toEqual([]);
  });

  it("keeps the only binary media in assets/music and assets/sfx, each file named in its manifest", () => {
    const opus = all.filter((f) => /\.opus$/i.test(f)).map((f) => relative(root, f));
    expect(opus.filter((f) => !media.has(f))).toEqual([]);
  });
});
