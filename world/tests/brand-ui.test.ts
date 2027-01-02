import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { ledger } from "../scripts/chat-copies.mjs";
import { EXEMPT, posixRelative } from "./posix-path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKENS = EXEMPT.tokens;
const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const RAW_COLOUR = /\b(rgba?|hsla?)\(\s*\d/g;
const UI_FOLDERS = ["src/panel", "src/life", "src/settings"];
const UI_FILES = ["src/hud.ts", "src/main.ts"];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const code = (dir: string) => files(join(root, dir)).filter((f) => /\.(tsx?|css)$/.test(f));
const screens = () => [...UI_FOLDERS.flatMap(code), ...UI_FILES.map((f) => join(root, f)).filter(existsSync)];
// Paths relative to world/ with forward slashes, as the chat-copies ledger and TOKENS name them, on every system.
const rel = (f: string) => posixRelative(root, f);
const find = (list: string[], pattern: RegExp) => list.flatMap((f) => (readFileSync(f, "utf8").match(pattern) ?? []).map((m) => `${rel(f)}: ${m}`));

describe("the screen wears BlackShard's design system", () => {
  it("has no raw colours outside the copied tokens file and BlackShard's own copied chat files", () => {
    const scanned = [...screens(), ...code("src/ui").filter((f) => rel(f) !== TOKENS)];
    // A chat file World copies byte for byte from BlackShard (world/chat-copies.json, held by the chat copy check) wears
    // BlackShard's design system by being BlackShard's file, so every colour it carries must be one its BlackShard file has.
    const copied = new Map(ledger().copies.map((c) => [c.world.replace(/^world\//, ""), c.blackshard]));
    expect(find(scanned.filter((f) => !copied.has(rel(f))), HEX)).toEqual([]);
    for (const f of scanned.filter((f) => copied.has(rel(f)))) {
      const theirs = readFileSync(join(root, "..", copied.get(rel(f))!), "utf8");
      for (const m of readFileSync(f, "utf8").match(HEX) ?? []) expect(theirs, `${rel(f)}: ${m}`).toContain(m);
    }
    expect(find([...screens(), join(root, "src", "ui", "world.css")], RAW_COLOUR)).toEqual([]);
  });

  it("keeps BlackShard's tokens, dark theme and brand colours in the tokens file", () => {
    const css = readFileSync(join(root, TOKENS), "utf8");
    for (const token of ["--background", "--foreground", "--card", "--primary", "--ring", "--brand-violet", "--brand-cyan", "--brand-pink", "--brand-lavender", "--radius", "--font-sans", "color-scheme: dark"]) {
      expect(css).toContain(token);
    }
    expect(css.startsWith('@import "tailwindcss";')).toBe(true);
  });

  it("styles every button, field and window only inside the kit", () => {
    expect(find(screens(), /<(button|input|select|textarea)\b/g)).toEqual([]);
    expect(find(screens(), /createElement\(|innerHTML|\.style\.(?!width)|classList\./g)).toEqual([]);
    expect(find(screens(), /style=\{\{[^}]*(colou?r|background|border|shadow)/g)).toEqual([]);
    expect(UI_FOLDERS.flatMap((d) => files(join(root, d))).filter((f) => f.endsWith(".css"))).toEqual([]);
    expect(files(join(root, "src", "life")).map((f) => posixRelative(join(root, "src", "life"), f)).sort()).toEqual(["api.ts", "format.ts", "settings.ts", "words.ts"]);
  });

  it("builds the panel from the shared ui kit", () => {
    const kit = new Set<string>();
    for (const f of code("src/panel")) for (const m of readFileSync(f, "utf8").matchAll(/from "\.\.\/ui\/([\w/-]+)"/g)) kit.add(m[1]);
    for (const part of ["button", "input", "password-input", "picker", "search-field", "alert", "alert-dialog", "badge", "settings-shell", "master-detail", "skeleton", "load-error", "no-results", "tip", "toggle", "fields", "header-button", "icons", "language-select", "copy-value", "show-more", "chat/composer", "chat/session-list", "chat/markdown", "chat/controls", "chat/code", "utils", "i18n"]) {
      expect(kit.has(part), part).toBe(true);
    }
  });

  it("loads one stylesheet and no page of its own beside the panel", () => {
    const html = readFileSync(join(root, "index.html"), "utf8");
    expect(html).not.toMatch(/<style|style="/);
    expect([...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1])).toEqual(["/src/main.ts"]);
    expect([...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/src/ui/world.css"]);
    expect([...html.matchAll(/<link[^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/favicon.svg", "/src/ui/world.css"]);
    expect(html).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />');
    const icon = readFileSync(join(root, "public", "favicon.svg"), "utf8");
    expect(icon.startsWith("<svg")).toBe(true);
    for (const c of ["#22d3ee", "#f472b6", "#8b6cff"]) expect(icon.toLowerCase()).toContain(c);
  });

  it("copies the BlackShard kit with its Apache 2.0 note", () => {
    const notice = readFileSync(join(root, "src", "ui", "NOTICE"), "utf8");
    expect(notice).toContain("Apache License, Version 2.0");
    expect(readFileSync(join(root, "src", "ui", "brand", "gem.svg"), "utf8").startsWith("<svg")).toBe(true);
  });
});
