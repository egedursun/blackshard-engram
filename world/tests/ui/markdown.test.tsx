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
    expect(box.querySelector('[data-file="audio"] audio')!.getAttribute("src")).toBe("/api/files/song1");
    const doc = box.querySelector('a[data-file="document"]')!;
    expect([doc.getAttribute("href"), doc.getAttribute("download")]).toEqual(["/api/files/doc1", "Fiyatlar.csv"]);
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

  it("splits the text into blocks so a growing answer re-parses only its last block, keeping fenced code whole", () => {
    expect(splitBlocks("bir\niki\n\n\nüç\n\n```\nkod\n\nyine kod\n```\n\nson")).toEqual(["bir\niki", "üç", "```\nkod\n\nyine kod\n```", "son"]);
    const box = html("```\na\n\nb\n```");
    expect(box.querySelectorAll("pre")).toHaveLength(1);
    expect(box.querySelector("pre code")!.textContent).toBe("a\n\nb");
  });
});
