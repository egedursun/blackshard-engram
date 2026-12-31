import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import config, { LAZY, STARTUP_ROOTS } from "../vite.config";
import { BACKDROP, BACKDROP_TONES, backdropTone, glints, midStars, nebulaField, panOf, seasonWeights, wrap, type SkyLight } from "../src/sky/backdrop";
import { ISO, SCREEN_RIGHT, SCREEN_UP } from "../src/scene/camera";
import { BRAND, GEM, NEBULA_SEASONS } from "../src/scene/theme";

const ROOT = join(__dirname, "..");
const only = (s: keyof typeof NEBULA_SEASONS) => ({ winter: 0, spring: 0, summer: 0, autumn: 0, [s]: 1 });
const at = (daylight: number, dusk: number, season: keyof typeof NEBULA_SEASONS = "winter", turn = 0): SkyLight => ({ mix: only(season), daylight, dusk, turn });
const brand = new Set<string>([...Object.values(BRAND), ...Object.values(GEM)]);

describe("the space backdrop around the station", () => {
  it("lays crisp square mid-distance stars in brand tones on one repeating tile, the same every time", () => {
    const stars = midStars();
    expect(midStars()).toEqual(stars);
    expect(stars).toHaveLength(BACKDROP.midStars);
    for (const s of stars) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThan(BACKDROP.tile);
      expect(s.y).toBeLessThan(BACKDROP.tile);
      expect([1, 2]).toContain(s.size);
      expect(s.alpha).toBeLessThanOrEqual(0.8);
      expect(brand.has(s.color)).toBe(true);
    }
  });

  it("twinkles a handful of blocky four-point glints, each on its own slow period", () => {
    const g = glints();
    expect(g.length).toBeLessThanOrEqual(16);
    expect(new Set(g.map((x) => x.period.toFixed(3))).size).toBe(g.length);
    for (const x of g) {
      expect(x.period).toBeGreaterThanOrEqual(BACKDROP.twinkle[0]);
      expect(x.period).toBeLessThanOrEqual(BACKDROP.twinkle[1]);
      expect(x.size % 2).toBe(1);
      expect(brand.has(x.color)).toBe(true);
    }
  });

  it("paints the nebula as a soft diagonal band in violet, cyan and pink, small enough to build in a few milliseconds", () => {
    const f = nebulaField();
    expect(f.w * f.h).toBeLessThanOrEqual(256 * 160);
    const mean = (a: Float32Array, onBand: boolean) => {
      let s = 0;
      let n = 0;
      for (let i = 0; i < f.w; i++) {
        const centre = 0.78 - 0.62 * (i / f.w);
        const v = onBand ? centre : centre > 0.5 ? centre - 0.5 : centre + 0.5;
        s += a[Math.min(f.h - 1, Math.floor(v * f.h)) * f.w + i];
        n++;
      }
      return s / n;
    };
    for (const key of ["violet", "cyan", "pink"] as const) {
      const a = f[key];
      expect(Math.min(...a)).toBeGreaterThanOrEqual(0);
      expect(mean(a, true)).toBeGreaterThan(mean(a, false) * 4);
    }
    expect([BACKDROP_TONES.violet, BACKDROP_TONES.cyan, BACKDROP_TONES.pink]).toEqual([BRAND.violet, BRAND.cyan, BRAND.pink]);
  });

  it("follows the time of day and the season with a quiet tone shift", () => {
    const night = backdropTone(at(0, 0));
    const noon = backdropTone(at(1, 0));
    const dusk = backdropTone(at(0.5, 1));
    expect(night.nebula).toBeGreaterThan(noon.nebula);
    expect(night.stars).toBeGreaterThan(noon.stars);
    expect(noon.dusk).toBe(0);
    expect(night.dusk).toBe(0);
    expect(dusk.dusk).toBeGreaterThan(0);
    expect(dusk.dusk).toBeLessThanOrEqual(BACKDROP.dusk);
    const winter = backdropTone(at(0, 0, "winter"));
    const autumn = backdropTone(at(0, 0, "autumn"));
    expect(winter.cyan).toBeGreaterThan(autumn.cyan);
    expect(autumn.pink).toBeGreaterThan(winter.pink);
    for (const t of [winter, autumn, noon]) for (const k of ["violet", "cyan", "pink"] as const) expect(t[k]).toBeLessThanOrEqual(1);
    expect(seasonWeights(only("spring"))).toEqual(NEBULA_SEASONS.spring);
    const a = backdropTone(at(1, 0, "winter", 0));
    const b = backdropTone(at(1, 0, "winter", Math.PI));
    expect(Math.hypot(a.lightX - b.lightX, a.lightY - b.lightY)).toBeGreaterThan(20);
  });

  it("shifts its layers with the camera pan, not its distance, and wraps the star tile", () => {
    const centre = { x: 26, y: 0, z: 24 };
    expect(panOf(centre, centre)).toEqual({ x: 0, y: 0 });
    const far = { x: centre.x + ISO.x * 60, y: centre.y + ISO.y * 60, z: centre.z + ISO.z * 60 };
    const p = panOf(far, centre);
    expect(Math.abs(p.x)).toBeLessThan(1e-9);
    expect(Math.abs(p.y)).toBeLessThan(1e-9);
    const right = panOf({ x: centre.x + SCREEN_RIGHT.x * 3, y: centre.y + SCREEN_RIGHT.y * 3, z: centre.z + SCREEN_RIGHT.z * 3 }, centre);
    expect(right.x).toBeCloseTo(3, 9);
    expect(right.y).toBeCloseTo(0, 9);
    const up = panOf({ x: centre.x + SCREEN_UP.x * 2, y: centre.y + SCREEN_UP.y * 2, z: centre.z + SCREEN_UP.z * 2 }, centre);
    expect(up.y).toBeCloseTo(2, 9);
    const P = BACKDROP.parallax;
    expect(P.nebula).toBeLessThan(P.planets);
    expect(P.planets).toBeLessThan(P.stars);
    expect(P.stars).toBeLessThan(P.glints);
    for (const v of [-1025, -1, 0, 511.5, 512, 4000]) {
      expect(wrap(v, BACKDROP.tile)).toBeGreaterThanOrEqual(0);
      expect(wrap(v, BACKDROP.tile)).toBeLessThan(BACKDROP.tile);
    }
  });

  it("keeps events rare and calm: a shooting star every few minutes and a ship now and then", () => {
    const M = BACKDROP.meteor;
    const S = BACKDROP.ship;
    expect(M.every[0]).toBeGreaterThanOrEqual(90);
    expect(M.ms).toBeLessThanOrEqual(1500);
    expect(S.every[0]).toBeGreaterThan(M.every[1]);
    expect(S.ms).toBeGreaterThanOrEqual(45000);
  });

  it("loads after the screen starts, outside the startup JavaScript, and draws no curved outline", () => {
    const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
    expect(main).toMatch(/import\("\.\/sky\/backdrop"\)/);
    expect(main).not.toMatch(/from "\.\/sky\/backdrop"/);
    const groups = (config as unknown as { build: { rolldownOptions: { output: { codeSplitting: { groups: { name: string; test: RegExp | ((id: string) => boolean) }[] } } } } }).build.rolldownOptions.output.codeSplitting.groups;
    const file = join(ROOT, "src/sky/backdrop.ts");
    // A group's test is a pattern or, like the ui group's, a function of the module id (rolldown takes both).
    for (const g of groups) expect(typeof g.test === "function" ? g.test(file) : g.test.test(file), g.name).toBe(false);
    for (const r of [...STARTUP_ROOTS, ...LAZY]) expect(r.test(file)).toBe(false);
    const src = readFileSync(file, "utf8");
    expect(src).not.toMatch(/\.(arc|arcTo|ellipse|quadraticCurveTo|bezierCurveTo)\(/);
    expect(src).not.toMatch(/fetch\(|new Image|\.(png|jpe?g|webp)\b/);
  });

  it("styles its layers without raw colours and keeps them behind the house canvas", () => {
    const css = readFileSync(join(ROOT, "src/ui/world.css"), "utf8");
    const block = css.slice(css.indexOf("#backdrop {"), css.indexOf("#world:focus {"));
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/);
    expect(block).toMatch(/pointer-events: none/);
    expect(block).toMatch(/body\.has-panel #backdrop/);
    expect(block).not.toMatch(/z-index/);
  });
});
