import { describe, expect, it } from "vitest";
import { escapeHtml, render, safeLink } from "../src/panel/markdown";
import type { FileView } from "../src/protocol";

const files: FileView[] = [
  { file_id: "img1", url: "/api/files/img1", kind: "image", name: "Fener.png", mime: "image/png", size: 10 },
  { file_id: "song1", url: "/api/files/song1", kind: "audio", name: "Şarkı.mp3", mime: "audio/mpeg", size: 10 },
  { file_id: "doc1", url: "/api/files/doc1", kind: "document", name: "Fiyatlar.csv", mime: "text/csv", size: 10 },
];

describe("agent text is untrusted HTML", () => {
  it("escapes every tag, attribute and entity the agent writes", () => {
    const html = render(`<script>alert(1)</script> <img src=x onerror="alert(1)"> <a href="javascript:alert(1)">x</a> & "q" 'a'`);
    expect(html).not.toMatch(/<script|<img|<a |<[^>]*onerror=/i);
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&amp;");
    expect(html).toContain("&quot;q&quot;");
  });

  it("drops links that are not http, https, mailto or our own files", () => {
    for (const url of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>", "vbscript:x", "//evil.example/x", "/api/settings"]) {
      expect(render(`[tıkla](${url})`)).not.toContain("<a");
      expect(safeLink(url)).toBeNull();
    }
    const ok = render("[belgeler](https://example.com/a?b=1&c=2)");
    expect(ok).toContain('href="https://example.com/a?b=1&amp;c=2"');
    expect(render('[x](https://example.com/"onmouseover="alert(1))')).not.toContain("<a");
    expect(ok).toContain('rel="noopener noreferrer nofollow"');
  });

  it("shows images only from our own files, never from elsewhere", () => {
    expect(render("![x](https://evil.example/p.png)")).not.toContain("<img");
    expect(render('![x" onerror="alert(1)](/api/files/img1)', files)).toContain('alt="x&quot; onerror=&quot;alert(1)"');
    expect(render("![x](/api/files/../settings)", files)).not.toContain("<img");
  });

  it("renders drawings as images, songs as players and documents as download buttons", () => {
    const html = render("İşte.\n\n![Fener](/api/files/img1)\n\n**Şarkı**: [MP3](/api/files/song1)\n\n**Fiyatlar**: [CSV](/api/files/doc1)", files);
    expect(html).toContain('<img class="md-image" src="/api/files/img1" alt="Fener"');
    expect(html).toContain('<audio controls preload="none" src="/api/files/song1">');
    expect(html).toContain('<a class="md-file" href="/api/files/doc1" download="Fiyatlar.csv">');
  });

  it("keeps the usual Markdown: emphasis, code, lists, quotes and headings", () => {
    const html = render("# Başlık\n\n**kalın** ve *eğik*, `kod <b>`\n\n- bir\n- iki\n\n1. ilk\n2. ikinci\n\n> alıntı\n\n```\n<script>\n```");
    expect(html).toContain("<h3>Başlık</h3>");
    expect(html).toContain("<strong>kalın</strong>");
    expect(html).toContain("<em>eğik</em>");
    expect(html).toContain("<code>kod &lt;b&gt;</code>");
    expect(html).toContain("<ul><li>bir</li><li>iki</li></ul>");
    expect(html).toContain("<ol><li>ilk</li><li>ikinci</li></ol>");
    expect(html).toContain("<blockquote><p>alıntı</p></blockquote>");
    expect(html).toContain("<pre><code>&lt;script&gt;</code></pre>");
    expect(render("snake_case_name")).not.toContain("<em>");
  });

  it("escapes the five dangerous characters and backticks", () => {
    expect(escapeHtml(`<>&"'\``)).toBe("&lt;&gt;&amp;&quot;&#39;&#96;");
  });
});
