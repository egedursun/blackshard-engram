import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { posixRelative } from "./posix-path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");
const css = read("src", "ui", "theme.css");
const icons = read("src", "ui", "icons.tsx");
const navBadge = read("src", "ui", "nav-badge.tsx");
const conversation = read("src", "panel", "conversation.tsx");
const SCREENS = ["src/ui", "src/panel", "src/life", "src/settings"];
const AA_TEXT = 4.5;
const WHITE = [1, 1, 1];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

function token(name: string): string {
  const hex = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(css)?.[1];
  if (!hex) throw new Error(`--${name} is not a hex token in src/ui/theme.css`);
  return hex.toLowerCase();
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);

function hue(hex: string): number {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
}

const DEEP = { "brand-violet-deep": "brand-violet", "brand-cyan-deep": "brand-cyan", "brand-pink-deep": "brand-pink", "success-deep": "success", "warning-deep": "warning", "destructive-deep": "destructive" } as const;
const tones = [...icons.matchAll(/\["var\(--([\w-]+)\)", "var\(--([\w-]+)\)"\]/g)].map((m) => [m[1], m[2]] as const);
const sheen = Number(/from-white\/(\d+) to-transparent/.exec(icons)?.[1] ?? NaN) / 100;

describe("white text on colour", () => {
  it("every deep token keeps its brand hue and carries white text at AA", () => {
    for (const [deep, base] of Object.entries(DEEP)) {
      expect(Math.abs(hue(token(deep)) - hue(token(base))), deep).toBeLessThan(3);
      expect(contrast(WHITE, channels(token(deep))), deep).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("the avatar palette names only deep tokens and has every brand pairing", () => {
    expect(tones).toHaveLength(5);
    for (const [a, b] of tones) {
      expect(Object.keys(DEEP)).toContain(a);
      expect(Object.keys(DEEP)).toContain(b);
    }
    expect(sheen).toBeGreaterThan(0);
    expect(sheen).toBeLessThanOrEqual(0.1);
  });

  it.each(tones.map(([a, b]) => [`${a} → ${b}`, a, b]))("the avatar initial clears AA at every point of %s, even under the sheen", (_, a, b) => {
    const from = channels(token(a));
    const to = channels(token(b));
    for (let i = 0; i <= 100; i++) {
      const stop = mix(from, to, i / 100);
      expect(contrast(WHITE, stop), `${i}%`).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrast(WHITE, mix(stop, WHITE, sheen)), `${i}% under the sheen`).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("keeps the avatar palette and the unread badge identical to BlackShard's", () => {
    const theirIcons = join(root, "..", "src", "components", "icons.tsx");
    const theirBadge = join(root, "..", "src", "components", "ui", "nav-badge.tsx");
    if (!existsSync(theirIcons) || !existsSync(theirBadge)) return;
    const palette = (src: string) => /const TONES[\s\S]*?\];/.exec(src)?.[0];
    expect(palette(icons)).toBeDefined();
    expect(palette(icons)).toBe(palette(readFileSync(theirIcons, "utf8")));
    expect(navBadge.replace('from "./utils"', 'from "@/lib/utils"')).toBe(readFileSync(theirBadge, "utf8"));
  });

  it("shows unread conversations with BlackShard's unread badge", () => {
    expect(conversation).toContain("<NavBadge count={unread} />");
    expect(conversation).not.toMatch(/bg-brand-pink(?=[\s"])/);
    expect(navBadge).toContain("bg-destructive-deep");
  });

  it("solid destructive buttons, if any, sit on the deep red and darken on hover", () => {
    const segments = SCREENS.flatMap((d) => files(join(root, d)))
      .filter((f) => /\.tsx?$/.test(f))
      .flatMap((f) => [...readFileSync(f, "utf8").matchAll(/"[^"]*"/g)].map((m) => m[0]));
    const buttons = segments.filter((s) => /(^|[\s"])bg-destructive-deep(?=[\s"])/.test(s) && /(^|[\s"])text-white(?=[\s"])/.test(s) && s.includes("hover:"));
    const deep = channels(token("destructive-deep"));
    for (const s of buttons) {
      const hover = /hover:bg-destructive-deep\/(\d+)/.exec(s);
      expect(hover, s).not.toBeNull();
      const alpha = Number(hover![1]) / 100;
      for (const surface of [token("background"), token("card"), token("popover")]) expect(contrast(WHITE, mix(channels(surface), deep, alpha)), s).toBeGreaterThanOrEqual(contrast(WHITE, deep));
    }
    expect(contrast(WHITE, deep)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(read("src", "ui", "button.tsx")).toContain('"bg-destructive/12 text-destructive ring-1 ring-inset ring-destructive/30 hover:bg-destructive/20"');
  });

  it("no badge, chip, pill or button puts white text on a raw brand or status colour", () => {
    const raw = /(^|[\s"'`])(bg|from|to)-(brand-violet|brand-cyan|brand-pink|brand-lavender|success|warning|destructive)(?=[\s"'`])/;
    const offenders = SCREENS.flatMap((d) => files(join(root, d)))
      .filter((f) => /\.tsx?$/.test(f))
      .flatMap((f) =>
        [...readFileSync(f, "utf8").matchAll(/"[^"]*"/g)]
          .map((m) => m[0])
          .filter((s) => /(^|[\s"])text-white(?=[\s"])/.test(s) && raw.test(s))
          .map((s) => `${posixRelative(root, f)}: ${s.slice(0, 80)}`),
      );
    expect(offenders).toEqual([]);
  });
});
