import { readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { tracked } from "./tracked";
import { MUSIC } from "../src/music/catalogue";
import { SFX_CATALOGUE } from "../src/sfx/catalogue";
import SKILL_SOUNDS from "../src/panel/games/skill3d/sounds.json";
import { EXEMPT, posixRelative, toPosix } from "./posix-path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const binary = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|psd|exr|hdr|ktx2?|dds|basis|glb|gltf|bin|fbx|obj|mtl|dae|blend|3ds|usdz?|ply|stl|drc|mp3|ogg|wav|m4a|mp4|webm|mov|ttf|otf|woff2?|zip|gz)$/i;

function files(dir: string): string[] {
  return tracked(dir).map((p) => join(dir, p));
}

const media = new Set([...MUSIC.tracks.map((t) => `assets/music/${t.id}.opus`), ...SFX_CATALOGUE.sounds.map((s) => `assets/sfx/${s.id}.opus`), ...SKILL_SOUNDS.map((s) => `public/sfx-games/${s.file}`)]);

const SCREENSHOTS = { dir: EXEMPT.screenshots, max: 400 * 1024 };

const screenshot = (rel: string): boolean => posix.dirname(rel) === SCREENSHOTS.dir && /\.jpg$/.test(rel);

describe("assets", () => {
  const all = files(root);

  it("scans the world sources", () => {
    expect(all.some((f) => toPosix(f).endsWith("/src/main.ts"))).toBe(true);
  });

  it("contains no binary model, texture or media files, apart from the README screenshots", () => {
    expect(all.map((f) => posixRelative(root, f)).filter((f) => binary.test(f) && !screenshot(f))).toEqual([]);
  });

  it("contains only text files, apart from the music and sound effects their manifests list", () => {
    const withNul = all.filter((f) => !media.has(posixRelative(root, f)) && !screenshot(posixRelative(root, f)) && readFileSync(f).includes(0)).map((f) => posixRelative(root, f));
    expect(withNul).toEqual([]);
  });

  it("keeps the only binary media in assets/music, assets/sfx and public/sfx-games, each file named in its manifest", () => {
    const opus = all.filter((f) => /\.opus$/i.test(f)).map((f) => posixRelative(root, f));
    expect(opus.filter((f) => !media.has(f))).toEqual([]);
  });

  it("keeps the README screenshots small, as JPEGs in docs/screenshots, and out of the app", () => {
    const shots = all.map((f) => posixRelative(root, f)).filter(screenshot);
    expect(shots.length).toBeGreaterThan(0);
    for (const f of shots) expect(statSync(join(root, f)).size, f).toBeLessThanOrEqual(SCREENSHOTS.max);
    const shipped = all.map((f) => posixRelative(root, f)).filter((f) => /^(src\/|index\.html$|vite\.config\.ts$|desktop\/(src|tauri\.conf\.json))/.test(f) && /\.(tsx?|html|json|rs|css)$/.test(f));
    const names = shots.map((f) => f.split("/").pop()!);
    const linked = shipped.filter((f) => {
      const text = readFileSync(join(root, f), "utf8");
      return text.includes("docs/screenshots") || names.some((n) => text.includes(`screenshots/${n}`));
    });
    expect(linked).toEqual([]);
  });
});
