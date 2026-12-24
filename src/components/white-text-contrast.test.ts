import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { buttonVariants } from "@/components/ui/button";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const css = read("src/index.css");
const icons = read("src/components/icons.tsx");
const navBadge = read("src/components/ui/nav-badge.tsx");
const accountMenu = read("src/components/profile/account-menu.tsx");
const phone = read("src/mobile/phone.tsx");
const alertDialog = read("src/components/ui/alert-dialog.tsx");
const sources = import.meta.glob(["/src/**/*.tsx", "!/src/**/*.test.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const AA_TEXT = 4.5;
const WHITE = [1, 1, 1];

function token(name: string): string {
  const hex = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(css)?.[1];
  if (!hex) throw new Error(`--${name} is not a hex token in src/index.css`);
  return hex.toLowerCase();
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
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

function oklchToRgb(L: number, C: number, h: number): number[] {
  const A = C * Math.cos((h * Math.PI) / 180);
  const B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const linear = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return linear.map((c) => Math.min(1, Math.max(0, toGamma(c))));
}

const DEEP = { "brand-violet-deep": "brand-violet", "brand-cyan-deep": "brand-cyan", "brand-pink-deep": "brand-pink", "success-deep": "success", "warning-deep": "warning", "destructive-deep": "destructive" } as const;
const tones = [...icons.matchAll(/\["var\(--([\w-]+)\)", "var\(--([\w-]+)\)"\]/g)].map((m) => [m[1], m[2]] as const);
const sheen = Number(/from-white\/(\d+) to-transparent/.exec(icons)?.[1] ?? NaN) / 100;

describe("white text on colour", () => {
  test("every deep token keeps its brand hue and carries white text at AA", () => {
    for (const [deep, base] of Object.entries(DEEP)) {
      expect(Math.abs(hue(token(deep)) - hue(token(base))), deep).toBeLessThan(3);
      expect(contrast(WHITE, channels(token(deep))), deep).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  test("the avatar palette names only deep tokens and has every brand pairing", () => {
    expect(tones).toHaveLength(5);
    for (const [a, b] of tones) {
      expect(Object.keys(DEEP)).toContain(a);
      expect(Object.keys(DEEP)).toContain(b);
    }
    expect(icons).not.toMatch(/#[0-9a-fA-F]{6}/);
    expect(sheen).toBeGreaterThan(0);
    expect(sheen).toBeLessThanOrEqual(0.1);
  });

  test.each(tones.map(([a, b]) => [`${a} → ${b}`, a, b]))("the avatar initial clears AA at every point of %s, even under the sheen", (_, a, b) => {
    const from = channels(token(a));
    const to = channels(token(b));
    for (let i = 0; i <= 100; i++) {
      const stop = mix(from, to, i / 100);
      expect(contrast(WHITE, stop), `${i}%`).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrast(WHITE, mix(stop, WHITE, sheen)), `${i}% under the sheen`).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  test("the unread and unseen badges sit on deep tokens", () => {
    expect(navBadge).toContain("bg-destructive-deep");
    expect(navBadge).toContain("text-white");
    expect(accountMenu).toContain("bg-brand-pink-deep");
  });

  test("the phone's account avatar clears AA for every hue", () => {
    const stops = [...phone.matchAll(/oklch\(([\d.]+) ([\d.]+) \$\{/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(stops).toHaveLength(2);
    for (const [L, C] of stops) for (let h = 0; h < 360; h++) expect(contrast(WHITE, oklchToRgb(L, C, h)), `oklch(${L} ${C} ${h})`).toBeGreaterThanOrEqual(AA_TEXT);
  });

  test("solid destructive buttons sit on the deep red and darken on hover", () => {
    const segments = Object.values(sources).flatMap((src) => [...src.matchAll(/"[^"]*"/g)].map((m) => m[0]));
    const buttons = segments.filter((s) => /(^|[\s"])bg-destructive-deep(?=[\s"])/.test(s) && /(^|[\s"])text-white(?=[\s"])/.test(s) && s.includes("hover:"));
    expect(buttons, "one variant carries the solid destructive look and no button paints its own").toHaveLength(1);
    expect(buttonVariants({ variant: "destructive-solid" })).toContain(buttons[0].slice(1, -1));
    expect(alertDialog).toContain('tone === "destructive" ? "destructive-solid"');
    const confirms = Object.entries(sources).flatMap(([file, src]) =>
      [...src.matchAll(/<AlertDialogAction\b(?!\s+tone="default")|<ConfirmAction\b|variant="destructive-solid"/g)].map((m) => ({ file, body: src.slice(m.index, src.indexOf(m[0].startsWith("<AlertDialogAction") ? "</AlertDialogAction>" : ">", m.index)) })),
    );
    expect(confirms.length).toBeGreaterThanOrEqual(10);
    const repainted = confirms.filter((c) => /className=\{?["'`](?:[^"'`]*\s)?(bg|from|to|text)-(?!\[)/.test(c.body)).map((c) => `${c.file.replace("/src/", "")}: ${c.body.slice(0, 80)}`);
    expect(repainted, "a destructive confirm keeps the destructive-solid colours").toEqual([]);
    const deep = channels(token("destructive-deep"));
    for (const s of buttons) {
      const hover = /hover:bg-destructive-deep\/(\d+)/.exec(s);
      expect(hover, s).not.toBeNull();
      const alpha = Number(hover![1]) / 100;
      for (const surface of [token("background"), token("card"), token("popover")]) expect(contrast(WHITE, mix(channels(surface), deep, alpha)), s).toBeGreaterThanOrEqual(contrast(WHITE, deep));
    }
    expect(contrast(WHITE, deep)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  test("no badge, chip, pill or button puts white text on a raw brand or status colour", () => {
    const raw = /(^|[\s"'`])(bg|from|to)-(brand-violet|brand-cyan|brand-pink|brand-lavender|success|warning|destructive)(?=[\s"'`])/;
    const offenders = Object.entries(sources).flatMap(([file, src]) =>
      [...src.matchAll(/"[^"]*"/g)]
        .map((m) => m[0])
        .filter((s) => /(^|[\s"])text-white(?=[\s"])/.test(s) && raw.test(s))
        .map((s) => `${file.replace("/src/", "")}: ${s.slice(0, 80)}`),
    );
    expect(offenders).toEqual([]);
  });
});
