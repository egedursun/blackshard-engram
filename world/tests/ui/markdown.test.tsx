import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { safeLink, type FileRef } from "../../src/ui/chat/files";
import { Markdown, splitBlocks } from "../../src/ui/chat/markdown";

const files: FileRef[] = [
  { file_id: "img1", url: "/api/files/img1", kind: "image", name: "Fener.png", mime: "image/png", size: 10 },
  { file_id: "song1", url: "/api/files/song1", kind: "audio", name: "Şarkı.mp3", mime: "audio/mpeg", size: 10 },
  { file_id: "doc1", url: "/api/files/doc1", kind: "document", name: "Fiyatlar.csv", mime: "text/csv", size: 10 },
];

const html = (text: string, with_files: FileRef[] = []) => render(<Markdown text={text} files={with_files} />).container;

describe("agent text is untrusted HTML", () => {
  it("never turns the agent's tags, attributes or entities into markup", () => {
    const box = html(`<script>alert(1)</script>\n\nmetin <img src=x onerror="alert(1)"> <a href="javascript:alert(1)">x</a>\n\n& "q" 'a'`);
    expect(box.querySelector("script, img, a, [onerror]")).toBeNull();
    expect(box.textContent).toContain("& \"q\" 'a'");
  });

  it("drops links that are not http, https, mailto or our own files", () => {
    for (const url of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>", "vbscript:x", "//evil.example/x", "/api/settings"]) {
      expect(html(`[tıkla](${url})`).querySelector("a")).toBeNull();
      expect(safeLink(url)).toBeNull();
    }
    const ok = html("[belgeler](https://example.com/a?b=1&c=2)").querySelector("a")!;
    expect(ok.getAttribute("href")).toBe("https://example.com/a?b=1&c=2");
    expect(ok.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(ok.getAttribute("target")).toBe("_blank");
  });

  it("shows images only from our own files, never from elsewhere", () => {
    expect(html("![x](https://evil.example/p.png)").querySelector("img")).toBeNull();
    const img = html('![x" onerror="alert(1)](/api/files/img1)', files).querySelector("img")!;
    expect(img.getAttribute("onerror")).toBeNull();
    expect(img.getAttribute("src")).toBe("/api/files/img1");
    expect(html("![x](/api/files/../settings)", files).querySelector("img")).toBeNull();
  });

  it("renders drawings as images, songs as players and documents as download chips", () => {
    const box = html("İşte.\n\n![Fener](/api/files/img1)\n\n**Şarkı**: [MP3](/api/files/song1)\n\n**Fiyatlar**: [CSV](/api/files/doc1)", files);
    expect(box.querySelector('img[data-file="image"]')!.getAttribute("alt")).toBe("Fener");
    const audio = box.querySelector('[data-file="audio"] audio')!;
    expect([audio.getAttribute("src"), audio.getAttribute("preload")]).toEqual([null, "none"]);
    expect(box.querySelector('[data-file="audio"] a[download]')!.getAttribute("href")).toBe("/api/files/song1");
    const doc = box.querySelector('[data-file="document"] a[download]')!;
    expect([doc.getAttribute("href"), doc.getAttribute("download")]).toEqual(["/api/files/doc1", "Fiyatlar.csv"]);
    expect(box.querySelector("[data-file-name]")!.textContent).toBe("Fiyatlar.csv");
    expect(box.querySelector("[data-drawing]")!.textContent).toContain("Fener");
    expect(box.querySelector("[data-song] button")!.getAttribute("aria-label")).toBe("Play Şarkı");
    expect(box.querySelector("p div, p figure")).toBeNull();
  });

  it("keeps the usual Markdown: emphasis, code, lists, quotes, headings and tables", () => {
    const box = html("# Başlık\n\n**kalın** ve *eğik*, `kod <b>`\n\n- bir\n- iki\n\n1. ilk\n2. ikinci\n\n> alıntı\n\n```\n<script>\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |");
    expect(box.querySelector("h3")!.textContent).toBe("Başlık");
    expect(box.querySelector("strong")!.textContent).toBe("kalın");
    expect(box.querySelector("em")!.textContent).toBe("eğik");
    expect(box.querySelector("p code")!.textContent).toBe("kod <b>");
    expect([...box.querySelectorAll("ul li")].map((l) => l.textContent)).toEqual(["bir", "iki"]);
    expect([...box.querySelectorAll("ol li")].map((l) => l.textContent)).toEqual(["ilk", "ikinci"]);
    expect(box.querySelector("blockquote")!.textContent).toContain("alıntı");
    expect(box.querySelector("pre code")!.textContent).toBe("<script>");
    expect(box.querySelector("table td")!.textContent).toBe("1");
    expect(html("snake_case_name").querySelector("em")).toBeNull();
  });

  it("keeps reference links, loose lists and list continuations whole while splitting", () => {
    expect(splitBlocks("Bkz. [kaynak][1].\n\nBaşka paragraf.\n\n[1]: https://example.com/a")).toHaveLength(1);
    const ref = html("Bkz. [kaynak][1].\n\nBaşka paragraf.\n\n[1]: https://example.com/a").querySelector("a")!;
    expect(ref.getAttribute("href")).toBe("https://example.com/a");
    expect(splitBlocks("1. bir\n\n2. iki\n\n   devamı\n\n3. üç\n\nson")).toEqual(["1. bir\n\n2. iki\n\n   devamı\n\n3. üç", "son"]);
    const box = html("1. bir\n\n2. iki\n\n   devamı\n\n3. üç");
    expect(box.querySelectorAll("ol")).toHaveLength(1);
    expect([...box.querySelectorAll("ol > li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim())).toEqual(["bir", "iki devamı", "üç"]);
    expect(splitBlocks("- a\n\n- b\n\nmetin")).toEqual(["- a\n\n- b", "metin"]);
  });

  it("highlights fenced code with its language label", () => {
    const box = html("```ts\nconst a = 1;\n```");
    expect(box.querySelector("[data-lang]")!.textContent).toBe("ts");
    expect(box.querySelector("pre code")!.textContent).toBe("const a = 1;");
  });

  it("splits the text into blocks so a growing answer re-parses only its last block, keeping fenced code whole", () => {
    expect(splitBlocks("bir\niki\n\n\nüç\n\n```\nkod\n\nyine kod\n```\n\nson")).toEqual(["bir\niki", "üç", "```\nkod\n\nyine kod\n```", "son"]);
    const box = html("```\na\n\nb\n```");
    expect(box.querySelectorAll("pre")).toHaveLength(1);
    expect(box.querySelector("pre code")!.textContent).toBe("a\n\nb");
  });
});
