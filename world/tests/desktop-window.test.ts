import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function panelWidth(css: string, viewport: number): number {
  const m = css.match(/--panel-w:\s*clamp\((\d+)px,\s*(\d+)vw,\s*(\d+)px\)/);
  if (!m) throw new Error("no panel width");
  const [min, vw, max] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return Math.min(max, Math.max(min, (vw / 100) * viewport));
}

describe("the desktop window", () => {
  const config = JSON.parse(readFileSync(join(root, "desktop", "tauri.conf.json"), "utf8"));
  const window = config.app.windows[0];
  const css = readFileSync(join(root, "src", "ui", "world.css"), "utf8");

  it("matches BlackShard's smallest window", () => {
    expect([window.minWidth, window.minHeight]).toEqual([1040, 700]);
    expect([window.width, window.height]).toEqual([1320, 860]);
  });

  it("leaves the world most of the smallest window beside the panel", () => {
    const panel = panelWidth(css, window.minWidth);
    expect(panel).toBeGreaterThanOrEqual(400);
    expect(window.minWidth - panel).toBeGreaterThanOrEqual(620);
    expect(panelWidth(css, window.width)).toBeLessThanOrEqual(540);
  });
});
