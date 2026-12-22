import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { commandCalls, onCommand } from "@/test/ipc";
import { Markdown, domainOf, sourceKey } from "./markdown";

const user = userEvent.setup({ delay: null });

beforeEach(() => setDeviceLanguage("tr"));

describe("markdown in answers", () => {
  test("only web and mail links become links; scripts and files stay plain text", () => {
    render(<Markdown text={"[site](https://goreme.gov.tr) [mail](mailto:elif@example.com) [kötü](javascript:alert(1)) [dosya](file:///etc/passwd) ![resim](https://x.org/a.png) ![yerel](file:///a.png)"} />);
    expect(screen.getByRole("link", { name: "site" })).toHaveAttribute("href", "https://goreme.gov.tr/");
    expect(screen.getByRole("link", { name: "mail" })).toHaveAttribute("href", "mailto:elif@example.com");
    expect(screen.queryByRole("link", { name: "kötü" })).not.toBeInTheDocument();
    expect(screen.getByText("kötü").tagName).toBe("SPAN");
    expect(screen.queryByRole("link", { name: "dosya" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "resim" })).toHaveAttribute("href", "https://x.org/a.png");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("yerel")).toBeInTheDocument();
  });

  test("raw HTML in an answer is not rendered", () => {
    const { container } = render(<Markdown text={'Merhaba <img src=x onerror="alert(1)"> <script>alert(1)</script> dünya'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });

  test("a clicked link opens outside the app and a failure is reported", async () => {
    onCommand("plugin:opener|open_url", () => {
      throw new Error("no browser");
    });
    render(<Markdown text="[Göreme](https://goreme.gov.tr/balon)" />);
    await user.click(screen.getByRole("link", { name: "Göreme" }));
    await waitFor(() => expect(commandCalls("plugin:opener|open_url")[0]?.args).toMatchObject({ url: "https://goreme.gov.tr/balon" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.chat.linkFailed);
  });

  test("a link to a cited source is shown as a source chip with its title", () => {
    const sources = new Map([[sourceKey("https://www.goreme.gov.tr/balon/"), "Göreme balon uçuşları"]]);
    render(<Markdown text="[Göreme'nin sayfasında](https://goreme.gov.tr/balon) ve [başka](https://example.com)" sources={sources} />);
    expect(screen.getByRole("link", { name: /Göreme'nin sayfasında/ })).toHaveAttribute("title", "Göreme balon uçuşları · goreme.gov.tr");
    expect(screen.getByRole("link", { name: "başka" })).toHaveAttribute("title", "https://example.com/");
  });

  test("code, tables, task lists, quotes and headings render", () => {
    const text = ["# Başlık", "## Alt", "### Üçüncü", "> alıntı", "", "- [x] bitti", "- [ ] bekliyor", "", "| A | B |", "|---|---|", "| 1 | 2 |", "", "```python", "print('merhaba')", "```", "", "`satır içi` **kalın** _eğik_", "", "---", "1. bir"].join("\n");
    const { container } = render(<Markdown text={text} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
    expect(container.querySelector("blockquote")).toHaveTextContent("alıntı");
    expect(screen.getByText(/print/)).toBeInTheDocument();
    expect(screen.getByText("kalın").tagName).toBe("STRONG");
    expect(container.querySelector("hr")).not.toBeNull();
  });

  test("in document mode single line breaks are kept but lists and code are left alone", () => {
    const { container } = render(<Markdown document text={"Sevgili annem,\nnasılsın?\n\n- bir\n- iki\n\n```\na\nb\n```"} />);
    expect(container.querySelectorAll("br").length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("h1, h2")).toBeNull();
  });

  test("source keys and domains ignore www, case, trailing slashes and bad input", () => {
    expect(sourceKey("https://WWW.Goreme.gov.tr/balon/?a=1")).toBe("goreme.gov.tr/balon?a=1");
    expect(sourceKey(" not a url/ ")).toBe("not a url");
    expect(domainOf("https://www.example.com/x")).toBe("example.com");
    expect(domainOf("bozuk")).toBe("bozuk");
  });

  test("on a phone a code block's copy button sits under the code, visible and full size", () => {
    render(<Markdown text={"```js\nconst x = 1;\n```"} />);
    const copy = screen.getByRole("button", { name: t.common.copy });
    expect(copy).toHaveClass("max-md:static", "max-md:h-11", "max-md:opacity-100");
    expect(copy).toHaveTextContent(t.common.copy);
    expect(copy.previousElementSibling?.tagName).toBe("PRE");
  });
});
