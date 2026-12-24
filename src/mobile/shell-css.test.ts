import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const css = readFileSync(path.join(process.cwd(), "src/index.css"), "utf8");

function rule(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return "";
  const body = css.slice(at + selector.length + 2);
  return body.slice(0, body.indexOf("}"));
}

describe("the phone shell holds still", () => {
  test("the page itself never scrolls, stretches or pans", () => {
    expect(css).toContain(':root[data-platform="phone"],\n:root[data-platform="phone"] body {');
    const page = rule(':root[data-platform="phone"] body');
    expect(page).toContain("overflow: hidden;");
    expect(page).toContain("overscroll-behavior: none;");
  });

  test("the app root is the one outer scroller, for the pairing screens, and clips sideways overflow", () => {
    const root = rule(':root[data-platform="phone"] #root');
    expect(root).toContain("overflow-x: clip;");
    expect(root).toContain("overflow-y: auto;");
    expect(root).toContain("overscroll-behavior: none;");
    expect(root).toContain("touch-action: pan-y pinch-zoom;");
  });

  test("no scroller stretches at either end or hands its pull to the page", () => {
    expect(rule(':root[data-platform="phone"] body *')).toContain("overscroll-behavior: contain none;");
  });

  test("a scroller holds its own positioned children, so a hidden input can't stretch the shell", () => {
    expect(rule(':root[data-platform="phone"] :is(.overflow-y-auto, .overflow-y-scroll, .overflow-auto, .overflow-scroll):not(.absolute, .fixed, .sticky)')).toContain("position: relative;");
  });

  test("only the intended sideways scrollers take sideways pans", () => {
    expect(rule(':root[data-platform="phone"] :is(.overflow-x-auto, .overflow-x-scroll, .overflow-auto, .overflow-scroll)')).toContain("touch-action: pan-x pan-y pinch-zoom;");
    expect(rule(':root[data-platform="phone"] .overflow-y-auto:not(.overflow-x-auto, .overflow-auto)')).toContain("touch-action: pan-y pinch-zoom;");
  });
});
