import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const css = readFileSync(path.join(process.cwd(), "src/index.css"), "utf8");
const button = readFileSync(path.join(process.cwd(), "src/components/ui/button.tsx"), "utf8");
const sources = import.meta.glob(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

function token(name: string): string {
  const hex = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(css)?.[1];
  if (!hex) throw new Error(`--${name} is not a hex token in src/index.css`);
  return hex.toLowerCase();
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function oklab(hex: string): [number, number, number] {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function fromOklab([L, A, B]: [number, number, number]): string {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, toGamma(c))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

function mix(a: string, b: string, t: number): string {
  const p = oklab(a);
  const q = oklab(b);
  return fromOklab([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
}

function hue(hex: string): number {
  const [, a, b] = oklab(hex);
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
}

const worstAlong = (text: string, from: string, to: string) => Math.min(...Array.from({ length: 101 }, (_, i) => contrast(text, mix(from, to, i / 100))));

const text = token("primary-foreground");
const rest = { from: token("primary-from"), to: token("primary-to") };
const hover = { from: token("primary-hover-from"), to: token("primary-hover-to") };

describe("the primary brand gradient behind white text", () => {
  test("measures contrast the WCAG way, and the old gradient fell short of AA", () => {
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#8b6cff")).toBeCloseTo(3.69, 2);
    expect(contrast("#ffffff", mix("#8b6cff", "#22d3ee", 0.5))).toBeLessThan(AA_TEXT);
  });

  test.each([
    ["rest", rest],
    ["hover", hover],
  ])("the button text clears AA on both stops and everywhere between them at %s", (_, stops) => {
    expect(contrast(text, stops.from)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrast(text, stops.to)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(worstAlong(text, stops.from, stops.to)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  test("hover darkens both stops instead of brightening them", () => {
    expect(luminance(hover.from)).toBeLessThan(luminance(rest.from));
    expect(luminance(hover.to)).toBeLessThan(luminance(rest.to));
    expect(contrast(text, hover.from)).toBeGreaterThan(contrast(text, rest.from));
    expect(contrast(text, hover.to)).toBeGreaterThan(contrast(text, rest.to));
  });

  test("keeps the brand reading violet to blue", () => {
    const violet = hue(token("brand-violet"));
    const cyan = hue(token("brand-cyan"));
    for (const stop of [rest.from, hover.from]) expect(Math.abs(hue(stop) - violet)).toBeLessThan(6);
    for (const stop of [rest.to, hover.to]) {
      expect(hue(stop)).toBeLessThan(violet);
      expect(hue(stop)).toBeGreaterThan(cyan);
    }
    expect(css).toContain("--primary: var(--primary-from);");
  });

  test("brand fills at rest stay visible on the dark surfaces they sit on", () => {
    for (const surface of [token("background"), token("card"), token("popover")]) {
      expect(contrast(rest.from, surface)).toBeGreaterThanOrEqual(AA_NON_TEXT);
      expect(contrast(rest.to, surface)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    }
  });

  test("the primary button wears the tokens and darkens on hover and press", () => {
    const look = /default:\s*"([^"]+)"/.exec(button)?.[1] ?? "";
    for (const part of ["bg-gradient-to-br", "from-primary-from", "to-primary-to", "text-primary-foreground", "hover:from-primary-hover-from", "hover:to-primary-hover-to", "active:from-primary-hover-from", "active:to-primary-hover-to"]) expect(look).toContain(part);
    expect(look).not.toMatch(/brightness/);
  });

  test("no light text sits on raw brand violet, and no brand surface brightens on hover", () => {
    const raw = /(^|[\s"'`])(bg|from)-brand-violet(?=[\s"'`])/;
    const light = /(^|[\s"'`])text-(white|background|primary-foreground)(?=[\s"'`])/;
    const offenders = Object.entries(sources).flatMap(([file, src]) =>
      src.split("\n").flatMap((line, i) => {
        const where = `${file.replace("/src/", "")}:${i + 1}`;
        if (raw.test(line) && light.test(line)) return [`${where} light text on raw brand violet`];
        if (/(from|bg)-primary-from/.test(line) && /hover:brightness-1\d\d/.test(line)) return [`${where} brightens a brand surface on hover`];
        return [];
      }),
    );
    expect(offenders).toEqual([]);
  });
});
