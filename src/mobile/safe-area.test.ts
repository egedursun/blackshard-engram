import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const css = readFileSync(path.join(process.cwd(), "src/index.css"), "utf8");
const main = readFileSync(path.join(process.cwd(), "src/mobile/main.tsx"), "utf8");
const sources = import.meta.glob(["/src/**/*.tsx", "!/src/**/*.test.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function block(after: string, has: string): string {
  const blocks = css.split(after).slice(1).map((b) => b.slice(0, b.indexOf("}")));
  return blocks.find((b) => b.includes(has)) ?? "";
}

function using(token: string): string[] {
  return Object.entries(sources)
    .filter(([, text]) => text.includes(token))
    .map(([file]) => file.replace("/src/", ""))
    .sort();
}

describe("safe areas on a phone", () => {
  test("the insets are what iOS reports, nothing guessed and nothing measured", () => {
    const root = block(":root {", "--safe-top");
    expect(root).toContain("--safe-top: env(safe-area-inset-top, 0px)");
    expect(root).toContain("--safe-bottom: env(safe-area-inset-bottom, 0px)");
    expect(root).toContain("--safe-fade: 0px");
    expect(root).toContain("--safe-head: calc(var(--safe-top) + var(--safe-fade))");
    expect(main).not.toMatch(/safe-?area/i);
    expect(css).not.toMatch(/height: 100(d)?vh/);
  });

  test("only an installed iPhone app keeps a fade gap under the status bar", () => {
    expect(css).toMatch(/@media \(display-mode: standalone\) \{\s*@supports \(-webkit-touch-callout: none\) \{\s*:root \{\s*--safe-fade: 24px;/);
  });

  test("every top bar starts below the inset plus the fade; bottoms use only the reported inset", () => {
    expect(using("var(--safe-top)")).toEqual([]);
    expect(using("var(--safe-head)")).toEqual(expect.arrayContaining(["brain/brain-dialog.tsx", "components/lightbox-shell.tsx", "components/media-player.tsx", "components/ui/dialog.tsx", "mobile/phone.tsx", "mobile/scanner.tsx", "shell/phone-nav.tsx"]));
    for (const [file, text] of Object.entries(sources)) {
      for (const match of text.matchAll(/(?:pb|bottom)-\[[^\]]*safe-bottom[^\]]*\]/g)) expect(match[0], file).toMatch(/^(?:pb|bottom)-\[(?:var\(--safe-bottom\)|max\(var\(--safe-bottom\),[\d.]+rem\)|calc\(var\(--safe-bottom,0px\)\+[\d.]+rem\))\]$/);
    }
  });
});
