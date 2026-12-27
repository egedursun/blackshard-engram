import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LangContext } from "../../src/ui/i18n";
import { foldAt, JsonBlock, JsonText, jsonPart, lexJson, LONG_VALUE, TOKEN_CLASS, VALUE_PREVIEW } from "../../src/ui/json-view";
import { seriousViolations } from "./axe";

const tokenText = (root: ParentNode, cls: string) => [...root.querySelectorAll(`span.${cls}`)].map((s) => s.textContent);

describe("the raw data highlighter", () => {
  it("colours keys, strings, numbers, booleans and null each with its own theme token class", () => {
    const { container } = render(<JsonText text={'{"name":"deniz feneri","limit":5,"ratio":-1.5e3,"open":true,"shut":false,"note":null,"tags":["a",2]}'} />);
    const box = container.querySelector("[data-json]")!;
    expect(box).not.toBeNull();
    expect(tokenText(box, TOKEN_CLASS.key)).toEqual(['"name"', '"limit"', '"ratio"', '"open"', '"shut"', '"note"', '"tags"']);
    expect(tokenText(box, TOKEN_CLASS.string)).toEqual(['"deniz feneri"', '"a"']);
    expect(tokenText(box, TOKEN_CLASS.number)).toEqual(["5", "-1500", "2"]);
    expect(tokenText(box, TOKEN_CLASS.boolean)).toEqual(["true", "false"]);
    expect(tokenText(box, TOKEN_CLASS.null)).toEqual(["null"]);
    expect(new Set(Object.values(TOKEN_CLASS)).size).toBe(5);
    expect(box.textContent).toBe(JSON.stringify(JSON.parse(box.textContent!), null, 2));
  });

  it("reads every token class from the theme tokens file, never a raw colour", () => {
    const css = readFileSync(join(__dirname, "..", "..", "src", "ui", "theme.css"), "utf8");
    for (const cls of Object.values(TOKEN_CLASS)) {
      const name = cls.replace(/^text-/, "");
      expect(css, name).toMatch(new RegExp(`--${name}: #[0-9a-f]{6};`));
      expect(css, name).toContain(`--color-${name}: var(--${name});`);
    }
  });

  it("keeps escaped quotes and colons inside strings as one string, and a key only before a colon", () => {
    expect(lexJson('{"a\\"b": "c: d", "e": "f"}').filter((t) => t.kind !== "plain")).toEqual([
      { kind: "key", text: '"a\\"b"' },
      { kind: "string", text: '"c: d"' },
      { kind: "key", text: '"e"' },
      { kind: "string", text: '"f"' },
    ]);
    expect(lexJson(JSON.stringify({ a: [1, 2] }, null, 2)).map((t) => t.text).join("")).toBe(JSON.stringify({ a: [1, 2] }, null, 2));
  });

  it("folds a long value behind a toggle and copies it whole", async () => {
    const long = "uzun ".repeat(120).trim();
    const { container } = render(
      <LangContext.Provider value="tr">
        <JsonBlock parts={[JSON.stringify({ query: "kısa", text: long })]} />
      </LangContext.Provider>,
    );
    expect(long.length + 2).toBeGreaterThan(LONG_VALUE);
    const folded = container.querySelector("[data-json-long]") as HTMLElement;
    expect(folded.getAttribute("data-json-long")).toBe("closed");
    expect(folded.className).toContain(TOKEN_CLASS.string);
    const toggle = within(folded).getByRole("button");
    const cut = foldAt(`"${long}"`);
    expect(cut).toBeLessThanOrEqual(VALUE_PREVIEW);
    expect(`"${long}"`[cut]).toBe(" ");
    expect(foldAt("x".repeat(500))).toBe(VALUE_PREVIEW);
    const hidden = (long.length + 2 - cut).toLocaleString("tr-TR");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-label")).toBe(`${hidden} karakter daha göster`);
    expect(toggle.textContent).toBe(`+${hidden} karakter`);
    expect(folded.textContent).not.toContain(long);
    expect(container.querySelector(`span.${TOKEN_CLASS.string}:not([data-json-long])`)!.textContent).toBe('"kısa"');
    fireEvent.click(toggle);
    expect(folded.getAttribute("data-json-long")).toBe("open");
    expect(folded.textContent).toContain(long);
    expect(toggle.textContent).toBe("Daralt");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(folded.textContent).not.toContain(long);
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await act(async () => fireEvent.click(within(container).getByRole("button", { name: "Kopyala" })));
    expect(writeText).toHaveBeenCalledWith(JSON.stringify({ query: "kısa", text: long }, null, 2));
    expect(await seriousViolations(container)).toEqual([]);
  });

  it("shows text that is not JSON as it is, plain and uncoloured, beside JSON parts", () => {
    expect(jsonPart("Bulunan **üç** kaynak. 3 true null")).toEqual({ code: "Bulunan **üç** kaynak. 3 true null", tokens: null });
    expect(jsonPart("{bozuk")).toEqual({ code: "{bozuk", tokens: null });
    const { container } = render(<JsonBlock parts={['{"query":"deniz"}', null, "", "{bozuk: 1", "Bulunan 3 kaynak, true."]} />);
    const block = container.querySelector("[data-json-block]")!;
    const plain = [...block.querySelectorAll("[data-json-plain]")].map((n) => n.textContent);
    expect(plain).toEqual(["{bozuk: 1", "Bulunan 3 kaynak, true."]);
    for (const cls of Object.values(TOKEN_CLASS)) for (const n of block.querySelectorAll("[data-json-plain]")) expect(n.querySelector(`.${cls}`)).toBeNull();
    expect(block.querySelectorAll("[data-json]")).toHaveLength(1);
    expect(block.querySelector("pre code")!.textContent).toBe('{\n  "query": "deniz"\n}\n\n{bozuk: 1\n\nBulunan 3 kaynak, true.');
    expect(block.querySelector("pre")!.className).toContain("font-mono");
    expect(block.querySelector("pre")!.className).toContain("whitespace-pre-wrap");
    expect(block.querySelector("button[aria-label]")).not.toBeNull();
  });

  it("scrolls sideways instead of wrapping when asked, and renders nothing for empty parts", () => {
    const { container, rerender } = render(<JsonBlock parts={['{"a":1}']} wrap={false} />);
    expect(container.querySelector("pre")!.className).toContain("whitespace-pre");
    expect(container.querySelector("pre")!.className).toContain("overflow-x-auto");
    expect(container.querySelector("pre")!.className).not.toContain("whitespace-pre-wrap");
    rerender(<JsonBlock parts={[null, " "]} />);
    expect(container.querySelector("[data-json-block]")).toBeNull();
  });
});
