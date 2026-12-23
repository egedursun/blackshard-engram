import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKENS = join("src", "ui", "theme.css");
const HEX = /#[0-9a-fA-F]{3,8}\b/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const code = (dir: string) => files(join(root, dir)).filter((f) => /\.(tsx?|css)$/.test(f));

describe("the panel wears BlackShard's design system", () => {
  it("has no raw hex colours outside the copied tokens file", () => {
    const found = [...code("src/panel"), ...code("src/ui")]
      .filter((f) => relative(root, f) !== TOKENS)
      .flatMap((f) => (readFileSync(f, "utf8").match(HEX) ?? []).map((hex) => `${relative(root, f)}: ${hex}`));
    expect(found).toEqual([]);
  });

  it("keeps BlackShard's tokens, dark theme and brand colours in the tokens file", () => {
    const css = readFileSync(join(root, TOKENS), "utf8");
    for (const token of ["--background", "--foreground", "--card", "--primary", "--ring", "--brand-violet", "--brand-cyan", "--brand-pink", "--brand-lavender", "--radius", "--font-sans", "color-scheme: dark"]) {
      expect(css).toContain(token);
    }
    expect(css.startsWith('@import "tailwindcss";')).toBe(true);
  });

  it("builds the panel from the shared ui kit, not its own widgets", () => {
    const panel = code("src/panel").filter((f) => f.endsWith(".tsx"));
    const kit = new Set<string>();
    for (const f of panel) for (const m of readFileSync(f, "utf8").matchAll(/from "\.\.\/ui\/([\w/-]+)"/g)) kit.add(m[1]);
    for (const part of ["button", "input", "select", "search-field", "alert", "alert-dialog", "dialog", "skeleton", "load-error", "no-results", "tip", "icons", "language-select", "fields", "toggle", "copy-value", "chat/markdown", "chat/controls", "chat/code-block", "utils", "i18n"]) {
      expect(kit.has(part), part).toBe(true);
    }
    for (const f of panel) expect(readFileSync(f, "utf8"), relative(root, f)).not.toMatch(/style=\{\{[^}]*(color|background)/);
    expect(files(join(root, "src", "panel")).some((f) => f.endsWith(".css"))).toBe(false);
  });

  it("copies the BlackShard kit with its Apache 2.0 note", () => {
    const notice = readFileSync(join(root, "src", "ui", "NOTICE"), "utf8");
    expect(notice).toContain("Apache License, Version 2.0");
    expect(readFileSync(join(root, "src", "ui", "brand", "gem.svg"), "utf8").startsWith("<svg")).toBe(true);
  });
});
