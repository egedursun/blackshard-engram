import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ACCENT, BRAND, RENDER, BRAND_MIX, CUES, DERIVED, GEM, ITEM, MARK, NEUTRAL, ROOM_ACCENT, STRUCTURE, brandValue, mixHex } from "../src/scene/theme";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tokens = new Set<string>([...Object.values(BRAND), ...Object.values(GEM), NEUTRAL.white]);
const derived = new Set<string>(Object.values(DERIVED));
const onBrand = (hex: string) => tokens.has(hex) || derived.has(hex);

const ITEM_ACCENTS = ["glow", "glowSoft", "amber", "coral", "rose", "violet", "lime", "sky", "red", "green", "yellow", "screen"] as const;
const STRUCTURE_GLOWS = ["strip", "hullLight", "doorStrip", "platformGlow"] as const;

describe("BlackShard brand palette", () => {
  it("matches the BlackShard app's brand tokens", () => {
    const css = join(root, "..", "src", "index.css");
    if (!existsSync(css)) return;
    const src = readFileSync(css, "utf8");
    const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(src)?.[1]?.toLowerCase();
    expect(token("brand-violet")).toBe(BRAND.violet);
    expect(token("brand-cyan")).toBe(BRAND.cyan);
    expect(token("brand-pink")).toBe(BRAND.pink);
    expect(token("brand-lavender")).toBe(BRAND.lavender);
    expect(token("success")).toBe(BRAND.success);
    expect(token("warning")).toBe(BRAND.warning);
    expect(token("destructive")).toBe(BRAND.destructive);
    expect(token("background")).toBe(BRAND.background);
  });

  it("wears the same primary gradient and deep tokens as the BlackShard app", () => {
    const css = join(root, "..", "src", "index.css");
    if (!existsSync(css)) return;
    const value = (src: string, name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(src)?.[1]?.trim().toLowerCase();
    const theirs = readFileSync(css, "utf8");
    const ours = readFileSync(join(root, "src", "ui", "theme.css"), "utf8");
    for (const name of ["primary", "primary-foreground", "primary-from", "primary-to", "primary-hover-from", "primary-hover-to", "color-primary-from", "color-primary-to", "color-primary-hover-from", "color-primary-hover-to", "brand-violet-deep", "color-brand-violet-deep", "brand-cyan-deep", "color-brand-cyan-deep", "brand-pink-deep", "color-brand-pink-deep", "success-deep", "color-success-deep", "warning-deep", "color-warning-deep", "destructive-deep", "color-destructive-deep"]) {
      expect(value(ours, name), name).toBeDefined();
      expect(value(ours, name), name).toBe(value(theirs, name));
    }
  });

  it("matches the gem mark's colours and outline", () => {
    const svg = join(root, "..", "design", "logo", "gem.svg");
    if (!existsSync(svg)) return;
    const src = readFileSync(svg, "utf8").toLowerCase();
    for (const hex of Object.values(GEM)) expect(src, hex).toContain(hex);
    for (const f of MARK.facets) expect(src).toContain(`points="${f.points[0]},${f.points[1]} ${f.points[2]},${f.points[3]} ${f.points[4]},${f.points[5]}"`);
  });

  it("derives every mixed colour from two brand tokens", () => {
    for (const [name, [a, b, t]] of Object.entries(BRAND_MIX)) {
      expect(t, name).toBeGreaterThanOrEqual(0);
      expect(t, name).toBeLessThanOrEqual(1);
      expect(DERIVED[name as keyof typeof DERIVED], name).toBe(mixHex(brandValue(a), brandValue(b), t));
    }
  });

  it("takes every accent, room line, cue, glow and mark colour from the brand", () => {
    const stray: string[] = [];
    const check = (label: string, hex: string) => {
      if (!onBrand(hex)) stray.push(`${label} ${hex}`);
    };
    for (const [k, v] of Object.entries(ACCENT)) check(`ACCENT.${k}`, v);
    for (const [k, v] of Object.entries(ROOM_ACCENT)) check(`ROOM_ACCENT.${k}`, v);
    for (const [k, v] of Object.entries(CUES)) check(`CUES.${k}`, v);
    for (const k of STRUCTURE_GLOWS) check(`STRUCTURE.${k}`, STRUCTURE[k]);
    for (const k of ITEM_ACCENTS) check(`ITEM.${k}`, ITEM[k]);
    MARK.facets.forEach((f, i) => check(`MARK.${i}`, f.color));
    RENDER.backdrop.forEach((c, i) => check(`RENDER.backdrop.${i}`, c));
    expect(stray).toEqual([]);
  });

  it("keeps the rooms' accent lines distinguishable", () => {
    const rooms = Object.entries(ROOM_ACCENT).filter(([k]) => k !== "koridor");
    expect(new Set(rooms.map(([, v]) => v)).size).toBeGreaterThanOrEqual(10);
  });
});
