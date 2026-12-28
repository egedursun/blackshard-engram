import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Markdown as BlackshardMarkdown } from "@/components/chat/markdown";
import { opened, failNext } from "./blackshard-api";
import { setOpener } from "../../src/ui/chat/blackshard/api";
import { Markdown as WorldMarkdown } from "../../src/ui/chat/markdown";
import { CiteProvider } from "../../src/ui/chat/sources";
import { shape, sideBySide } from "./side";

export const MESSAGES: Record<string, string> = {
  paragraphs: "Merhaba! Bugün **çok** iyi geçti, _gerçekten_.\n\nİkinci paragraf `kod` içeriyor.",
  headings: "# Başlık\nmetin\n## İkinci\n### Üçüncü\n#### Dördüncü\nson",
  lists: "- bir\n- iki\n  - iç içe\n- üç\n\n1. ilk\n2. ikinci",
  tasks: "- [x] bitti\n- [ ] bekliyor",
  quote: "> alıntı satırı\n> devamı",
  code: "```ts\nconst a = 1;\n```\n\n```\nplain\n```",
  table: "| Ad | Puan |\n|---|---|\n| Ayşe | 9 |\n| Ali | 7 |",
  rule: "üst\n\n---\n\nalt",
  links: "Şuna bak: [BlackShard](https://example.com/a) ve https://example.org/b",
  image: "![deniz](https://example.com/deniz.png)",
  unsafe: "[tıkla](javascript:alert(1)) ve [yerel](/api/settings)",
  references: "Bkz. [kaynak][1].\n\nBaşka paragraf.\n\n[1]: https://example.com/a",
  loose: "1. bir\n\n2. iki\n\n   devamı\n\n3. üç\n\nson",
  citations: "Fener 1856'da yapıldı ([kaynak](https://example.com/fener)). Bir de [başka](https://other.example/x).",
};

const SOURCES: ReadonlyMap<string, string> = new Map([["example.com/fener", "Fenerler tarihi"]]);

function root(world: HTMLElement): Element {
  return world.matches("[data-markdown]") ? world.firstElementChild! : world;
}

afterEach(() => {
  opened.length = 0;
  setOpener(null);
});

describe("a message renders the same in World's chat as in BlackShard's", () => {
  for (const [name, text] of Object.entries(MESSAGES)) {
    it(name, async () => {
      const sides = sideBySide(
        <BlackshardMarkdown text={text} sources={SOURCES} />,
        <CiteProvider value={SOURCES}>
          <WorldMarkdown text={text} />
        </CiteProvider>,
      );
      await act(async () => {});
      expect(shape(root(sides.world)).join("\n")).toBe(shape(sides.blackshard).join("\n"));
    });
  }

  it("keeps line breaks the same way when asked to", async () => {
    const text = "bir\niki\n- liste";
    const sides = sideBySide(<BlackshardMarkdown text={text} breaks className="text-[14.5px] leading-[1.65] text-foreground" />, <WorldMarkdown text={text} breaks className="text-[14.5px] leading-[1.65] text-foreground" />);
    await act(async () => {});
    expect(shape(root(sides.world)).join("\n")).toBe(shape(sides.blackshard).join("\n"));
  });

  it("opens a link the same way, and says so the same way when it could not", async () => {
    const worldOpened: string[] = [];
    let worldOk = true;
    setOpener(async (url) => (worldOpened.push(url), worldOk));
    const text = "Bak: [harita](https://example.com/harita)";
    const sides = sideBySide(<BlackshardMarkdown text={text} />, <WorldMarkdown text={text} />);
    await act(async () => {});
    for (const [side, link] of [
      ["blackshard", within(sides.blackshard).getByRole("link", { name: "harita" })],
      ["world", within(sides.world).getByRole("link", { name: "harita" })],
    ] as const) {
      const click = new MouseEvent("click", { bubbles: true, cancelable: true });
      await act(async () => {
        link.dispatchEvent(click);
      });
      expect(click.defaultPrevented, side).toBe(true);
    }
    expect(opened).toEqual(["https://example.com/harita"]);
    expect(worldOpened).toEqual(["https://example.com/harita"]);
    failNext();
    worldOk = false;
    await act(async () => fireEvent.click(within(sides.blackshard).getByRole("link", { name: "harita" })));
    await act(async () => fireEvent.click(within(sides.world).getByRole("link", { name: "harita" })));
    expect(within(sides.blackshard.parentElement!).getByRole("alert")).toBeTruthy();
    expect(within(sides.world.parentElement!).getByRole("alert")).toBeTruthy();
  });
});
