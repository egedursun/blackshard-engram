import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { LangContext, type Lang } from "../../src/ui/i18n";
import { describeStep, isAgentTool, isArtifactTool, isDocumentTool, isServiceTool, isWebTool, isWorkTool, toolFailure, traceHeader, type TraceStepLike } from "../../src/ui/chat/tool-describe";
import { agentHits, fetched, host, imageHits, inputQueries, parseJson, passages, readableUrl, searchHits, sourcesOf, webHits, withoutMisnamed } from "../../src/ui/chat/tool-results";
import { hasTypedDetails, ToolDetails } from "../../src/ui/chat/tool-views";
import { FIELD_KEYS, TOOL_WORDS } from "../../src/ui/chat/tool-words";
import { seriousViolations } from "./axe";

const j = (v: unknown) => JSON.stringify(v);

const step = (name: string, input: unknown, result: unknown, status = "done"): TraceStepLike => ({
  name,
  status,
  input: typeof input === "string" ? input : j(input),
  result: result === null ? null : typeof result === "string" ? result : j(result),
});

const webSearch = step(
  "web_search",
  { query: "fener tarihi" },
  {
    results: [
      { title: "Fenerin tarihi", url: "https://www.example.org/fener", snippet: "Eski bir fener.", date: "2024-05-01T10:00:00Z" },
      { title: "Kopya", url: "https://www.example.org/fener", snippet: "aynı" },
      { title: "Kötü", url: "javascript:alert(1)", snippet: "x" },
      { title: "Dosya", url: "/api/files/abc", snippet: "x" },
      { title: "", url: "https://deniz.example.com/a%20b", snippet: "" },
    ],
  },
);

const webFetch = step("web_fetch", { url: "https://news.example.net/story" }, { url: "https://news.example.net/story", title: "Haber", total_chars: 12345 });

const shell = step("shell_run", { command: "ls -la\necho bitti" }, { output: "a.txt\nb.txt", exit_code: 0, cwd: "/work/proje", sandboxed: true, note: "Çalışma alanında kaldı." });

const diff = step("file_str_replace", { path: "/work/proje/src/app.ts", old_str: "const a = 1;", new_str: "const a = 2;" }, { path: "/work/proje/src/app.ts", changed_lines: "4-4" });

const memory = step(
  "SearchIndexTool",
  { index: "memory", body: { query: { match: { content: "deniz" } } } },
  {
    hits: {
      hits: [
        { _id: "m1", _score: 7.25, _source: { kind: "memory", title: "Deniz kenarı", event_date: "2019-07-14", content: "Uzun bir yaz günü." }, highlight: { content: ["Bir yaz günü <em>deniz</em> kenarında."] } },
        { _id: "a1", _score: 3, _source: { kind: "anecdote", teller_name: "Ayşe", content: "Anlattığı hikâye." } },
        { _id: "m1", _score: 7.25, _source: { kind: "memory" } },
      ],
    },
  },
);

const recall = step("memory_search", { query: "tatil" }, { results: [{ id: "r1", kind: "summary", day: "2024-03-02", with: "Ali", passages: ["İlk  parça", "ikinci parça"] }, { kind: "note" }] });

const docSearch = step("doc_search", { query: "bütçe" }, { results: [{ name: "rapor.pdf", offset: 1500, passages: ["Bütçe kalemleri", "toplam"] }] });

const images = step("image_search", { query: "kedi" }, { images: [{ image_id: "i1", name: "kedi.png", ai_caption: "Pencerede kedi", sent_by: "Zeynep", sent_on: "2024-01-05", score: 0.87 }, { image_id: "i1" }] });

const failed = step("web_fetch", { url: "http://192.168.1.4" }, "Error: blocked private network address 192.168.1.4", "error");

function wrap(children: ReactNode, lang: Lang = "tr") {
  return render(<LangContext.Provider value={lang}>{children}</LangContext.Provider>);
}

describe("tool-results parsers", () => {
  it("parses JSON loosely and tolerates non-JSON", () => {
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson("[1,2]")).toEqual([1, 2]);
    expect(parseJson('prefix {"a":2}')).toEqual({ a: 2 });
    expect(parseJson("düz metin")).toBeNull();
    expect(parseJson(null)).toBeNull();
    expect(parseJson("{bozuk")).toBeNull();
  });

  it("collects queries from inputs, match clauses and NDJSON bodies", () => {
    expect(inputQueries("web_search", j({ query: " fener " }))).toEqual(["fener"]);
    expect(inputQueries("SearchIndexTool", memory.input)).toEqual(["deniz"]);
    const body = [j({ index: "m" }), j({ query: { match_phrase: { content: "yaz" } } }), j({ query: { term: { kind: "memory" } } })].join("\n");
    expect(inputQueries("MsearchTool", j({ body }))).toEqual(["yaz", "memory"]);
    expect(inputQueries("x", "not json")).toEqual([]);
  });

  it("reads memory search hits with highlight, kind, date and score, deduplicated", () => {
    const hits = searchHits(memory.name, memory.input, memory.result);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ key: "m1", kind: "memory", title: "Deniz kenarı", date: "2019-07-14", snippet: "Bir yaz günü <em>deniz</em> kenarında.", score: 7.25 });
    expect(hits[1]).toMatchObject({ kind: "anecdote", title: null, teller: "Ayşe" });
    expect(searchHits("web_search", "{}", memory.result)).toEqual([]);
    expect(searchHits("MsearchTool", "{}", j({ responses: [{ hits: { hits: [{ _id: "x", _source: { kind: "person", name: "Can" } }] } }] }))[0]).toMatchObject({ title: "Can", kind: "person" });
    expect(searchHits("SearchIndexTool", "{}", "oops")).toEqual([]);
  });

  it("keeps only unique http(s) web hits", () => {
    const hits = webHits(webSearch.name, webSearch.input, webSearch.result);
    expect(hits.map((h) => h.url)).toEqual(["https://www.example.org/fener", "https://deniz.example.com/a%20b"]);
    expect(hits[0]).toMatchObject({ title: "Fenerin tarihi", snippet: "Eski bir fener.", date: "2024-05-01T10:00:00Z" });
    expect(webHits("web_fetch", "{}", webSearch.result)).toEqual([]);
  });

  it("reads a fetched page from the result or the input", () => {
    expect(fetched(webFetch.name, webFetch.input, webFetch.result)).toEqual({ url: "https://news.example.net/story", title: "Haber", total: 12345 });
    expect(fetched("web_fetch", j({ url: "https://a.example/x" }), "plain text")).toEqual({ url: "https://a.example/x", title: null, total: null });
    expect(fetched("web_fetch", j({ url: "file:///etc/passwd" }), null)).toBeNull();
    expect(fetched("web_search", webFetch.input, webFetch.result)).toBeNull();
  });

  it("reads document passages in the current and legacy shapes", () => {
    expect(passages(docSearch.name, docSearch.input, docSearch.result)).toEqual([{ name: "rapor.pdf", offset: 1500, snippet: "Bütçe kalemleri … toplam" }]);
    expect(passages("doc_search", "{}", j({ passages: [{ name: "a", offset: 3, snippet: "eski" }] }))).toEqual([{ name: "a", offset: 3, snippet: "eski" }]);
    expect(passages("doc_read", "{}", docSearch.result)).toEqual([]);
  });

  it("reads conversation memory recalls and saves", () => {
    expect(agentHits(recall.name, recall.input, recall.result)).toEqual([{ id: "r1", kind: "summary", day: "2024-03-02", person: "Ali", text: "İlk parça … ikinci parça" }]);
    expect(agentHits("memory_list", "{}", j({ records: [{ id: 2, kind: "contact", name: "Ece" }] }))).toEqual([{ id: "2", kind: "contact", day: null, person: "Ece", text: "Ece" }]);
    expect(agentHits("memory_store", j({ content: "Kahve sever" }), j({ saved: { id: 9, kind: "note" } }))).toEqual([{ id: "9", kind: "note", day: null, person: null, text: "Kahve sever" }]);
    expect(agentHits("memory_store", "{}", "ok")).toEqual([]);
    expect(agentHits("web_search", "{}", recall.result)).toEqual([]);
  });

  it("reads image hits from lists and line-delimited views", () => {
    expect(imageHits(images.name, images.input, images.result)).toEqual([{ id: "i1", name: "kedi.png", caption: "Pencerede kedi", person: "Zeynep", day: "2024-01-05", score: 0.87 }]);
    expect(imageHits("image_view", "{}", `${j({ image_id: "v1", name: "a.png" })}\nnot json\n${j({ image_id: "v1" })}`)).toHaveLength(1);
    expect(imageHits("doc_search", "{}", images.result)).toEqual([]);
  });

  it("formats hosts and readable urls", () => {
    expect(host("https://www.example.org/a")).toBe("example.org");
    expect(host("not a url")).toBe("not a url");
    expect(readableUrl("https://a.example/%C3%A7ay")).toBe("https://a.example/çay");
    expect(readableUrl("https://a.example/%E0%A4%A")).toBe("https://a.example/%E0%A4%A");
  });

  it("collects unique web sources from finished searches and fetches in order", () => {
    const sources = sourcesOf([
      webSearch,
      step("web_search", "{}", j({ results: [{ title: "Koşuyor", url: "https://running.example" }] }), "running"),
      webFetch,
      step("web_fetch", j({ url: "https://www.example.org/fener" }), j({ url: "https://www.example.org/fener", title: "Tekrar" })),
      failed,
      shell,
    ]);
    expect(sources).toEqual([
      { url: "https://www.example.org/fener", title: "Fenerin tarihi", host: "example.org", snippet: "Eski bir fener.", date: "2024-05-01T10:00:00Z" },
      { url: "https://deniz.example.com/a%20b", title: "deniz.example.com", host: "deniz.example.com", snippet: null, date: null },
      { url: "https://news.example.net/story", title: "Haber", host: "news.example.net", snippet: null, date: null },
    ]);
  });

  it("drops misnamed calls that were retried successfully", () => {
    const steps = [step("mcp__tools__web_search", "{}", "unknown tool", "error"), step("web_search", "{}", "{}"), step("doc_read", "{}", "unknown tool", "error")];
    expect(withoutMisnamed(steps).map((s) => s.name)).toEqual(["web_search", "doc_read"]);
  });
});

describe("tool words", () => {
  it("has every field label and matching sections in both languages", () => {
    for (const key of ["output", "exit_code", "cwd", "stdout", "stderr", "status", "error", "count", "total", "offset", "length", "sandboxed", "note", "lines", "changed_lines", "added_lines", "path", "url", "query", "title", "text", "command", "background", "timeout", "id", "kind", "language", "version", "content", "name", "results", "passages", "snippet", "date", "score", "page", "limit", "from", "to", "action", "coordinate"]) {
      expect(FIELD_KEYS).toContain(key);
      expect(TOOL_WORDS.tr.fields[key]).toBeTruthy();
      expect(TOOL_WORDS.en.fields[key]).toBeTruthy();
    }
    expect(Object.keys(TOOL_WORDS.tr.live).sort()).toEqual(Object.keys(TOOL_WORDS.en.live).sort());
    expect(Object.keys(TOOL_WORDS.tr.actions).sort()).toEqual(Object.keys(TOOL_WORDS.en.actions).sort());
    expect(TOOL_WORDS.en.toolCard.results(1)).toBe("1 result");
    expect(TOOL_WORDS.en.toolCard.results(2)).toBe("2 results");
    expect(TOOL_WORDS.tr.toolCard.results(2)).toBe("2 sonuç");
    expect(TOOL_WORDS.tr.live.agent_wait).toBe("Robotlarını bekliyor");
    expect(TOOL_WORDS.en.live.agent_wait).toBe("Waiting for its robots");
  });
});

describe("describeStep", () => {
  const title = (s: TraceStepLike, lang: Lang) => describeStep(s, lang).title;

  it("titles running and finished steps in Turkish", () => {
    expect(title({ ...webSearch, status: "running", result: null }, "tr")).toBe("İnternette arıyor");
    expect(title(webSearch, "tr")).toBe("İnternette aradı · 2 sonuç");
    expect(title(webFetch, "tr")).toBe("Sayfayı okudu · Haber");
    expect(title({ ...webFetch, status: "running", result: null }, "tr")).toBe("Bir sayfayı okuyor · news.example.net");
    expect(title(shell, "tr")).toBe("Komut çalıştırdı · ls -la");
    expect(title(step("shell_run", { command: "false" }, { exit_code: 2 }), "tr")).toBe("Komut çalıştırdı · false · çıkış 2");
    expect(title(diff, "tr")).toBe("Dosyayı düzeltti · app.ts");
    expect(title(memory, "tr")).toBe("Hafızasında aradı · 2 sonuç");
    expect(title(recall, "tr")).toBe("Sohbet hafızasında aradı · 1 sonuç");
    expect(title(docSearch, "tr")).toBe("Belgede aradı · 1 bölüm");
    expect(title(step("agent_wait", {}, {}, "running"), "tr")).toBe("Robotlarını bekliyor");
    expect(title(step("agent_run", { tasks: [1, 2, 3] }, {}), "tr")).toBe("3 robotla paralel çalıştı");
    expect(title(step("computer", { action: "left_click" }, {}), "tr")).toBe("Ekranı kullandı · tıklıyor");
    expect(title(failed, "tr")).toBe("Sayfayı okudu · başarısız");
  });

  it("titles running and finished steps in English", () => {
    expect(title({ ...webSearch, status: "running", result: null }, "en")).toBe("Searching the web");
    expect(title(webSearch, "en")).toBe("Searched the web · 2 results");
    expect(title(step("web_search", {}, { results: [{ url: "https://a.example" }] }), "en")).toBe("Searched the web · 1 result");
    expect(title({ ...shell, status: "running", result: null }, "en")).toBe("Running a command · ls -la");
    expect(title(step("agent_run", { tasks: [1] }, {}, "running"), "en")).toBe("Working with 1 robot");
    expect(title(step("agent_wait", {}, {}), "en")).toBe("Got the robots' reports");
    expect(title(step("artifact_create", { title: "Plan" }, {}), "en")).toBe("Wrote “Plan”");
    expect(title(step("notion__search_pages", {}, {}), "en")).toBe("Notion · search pages");
    expect(title(step("engram_search", {}, {}), "en")).toBe("Search engrams");
    expect(title(step("dna_traits", {}, {}), "en")).toBe("DNA traits");
    expect(title(step("totally_unknown_tool", {}, {}), "en")).toBe("Totally unknown tool");
  });

  it("gives tone and icon by category and turns failures red", () => {
    expect(describeStep(webSearch, "tr").tone).toContain("brand-cyan");
    expect(describeStep(failed, "tr").tone).toContain("destructive");
    expect(describeStep(shell, "tr").icon).toBeTruthy();
  });

  it("names categories", () => {
    expect(isWebTool("web_fetch")).toBe(true);
    expect(isDocumentTool("doc_read") && isDocumentTool("image_view")).toBe(true);
    expect(isAgentTool("memory_search") && isAgentTool("life_save") && !isAgentTool("agent_run")).toBe(true);
    expect(isArtifactTool("artifact_view")).toBe(true);
    expect(isWorkTool("agent_run") && isWorkTool("computer") && isWorkTool("shell_run")).toBe(true);
    expect(isServiceTool("notion__search") && !isServiceTool("web_search")).toBe(true);
  });

  it("explains failures in plain words", () => {
    expect(toolFailure("web_fetch", failed.result, "tr").summary).toBe("Yerel ve özel ağ adresleri güvenlik nedeniyle açılmaz.");
    expect(toolFailure("web_search", "no results", "en").summary).toBe("The search found nothing, so the research continued with different words.");
    expect(toolFailure("SearchIndexTool", '{"error":{"reason":"bad field"},"status":400}', "en")).toEqual({ summary: TOOL_WORDS.en.errors.badQuery, detail: "bad field" });
    expect(toolFailure("SearchIndexTool", "connection refused", "tr").summary).toBe("Hafıza servisine ulaşılamadı.");
    expect(toolFailure("notion__x", "boom", "en").summary).toBe(TOOL_WORDS.en.errors.serviceFailed);
    expect(toolFailure("shell_run", "", "tr", "denied")).toEqual({ summary: TOOL_WORDS.tr.errors.denied, detail: null });
  });
});

describe("traceHeader", () => {
  it("titles the running step from the live words", () => {
    expect(traceHeader([webSearch, { ...shell, status: "running" }], true, "tr").title).toBe("Komut çalıştırıyor");
    expect(traceHeader([{ name: "notion__search", status: "running" }], true, "en").title).toBe("Using Notion");
    expect(traceHeader([{ name: "mystery", status: "running" }], true, "en").title).toBe("Researching");
    expect(traceHeader([webSearch], true, "en").title).toBe("Trying to remember");
  });

  it("titles a finished single-category trace", () => {
    expect(traceHeader([webSearch, webFetch], false, "tr").title).toBe("İnternette araştırdı");
    expect(traceHeader([shell, diff], false, "en").title).toBe("Worked");
    expect(traceHeader([memory], false, "tr").title).toBe("Hafızasında araştırdı");
    expect(traceHeader([recall], false, "en").title).toBe("Recalled its conversations");
    expect(traceHeader([docSearch], false, "en").title).toBe("Examined the document");
    expect(traceHeader([webSearch, shell], false, "en").title).toBe("Researched");
  });

  it("summarises steps, categories, errors and denials", () => {
    expect(traceHeader([webSearch, failed, shell, memory], false, "tr").detail).toBe("4 adım · 1 arama · 1 işlem adımı · 2 internet adımı · 1 hata");
    expect(traceHeader([webSearch], false, "en").detail).toBe("1 step");
    expect(traceHeader([webSearch, { ...failed, status: "denied" }, step("notion__q", {}, {})], false, "en").detail).toBe("3 steps · 2 web steps · 1 service step · 1 denied");
    expect(traceHeader([{ ...webSearch, status: "denied" }], false, "tr")).toEqual({ title: "Reddedildi", detail: "1 adım" });
    expect(traceHeader([{ ...webSearch, status: "denied" }, { ...webSearch, status: "cancelled" }], false, "tr").title).toBe("Çalışmadı");
  });
});

describe("ToolDetails views", () => {
  it("renders web results as real links that open in a new tab", () => {
    wrap(<ToolDetails step={webSearch} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe("https://www.example.org/fener");
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(links[0].getAttribute("title")).toBe("https://www.example.org/fener");
    expect(links[0].textContent).toContain("Fenerin tarihi");
    expect(links[0].textContent).toContain("example.org");
    expect(links[0].textContent).toContain("2024-05-01");
    expect(links[1].getAttribute("title")).toBe("https://deniz.example.com/a b");
    expect(screen.getByText("fener tarihi")).toBeTruthy();
    expect(document.querySelector(".truncate")).toBeNull();
  });

  it("renders a fetched page card with its size", () => {
    wrap(<ToolDetails step={webFetch} />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("https://news.example.net/story");
    expect(within(link).getByText("Haber")).toBeTruthy();
    expect(within(link).getByText("12.345 karakter")).toBeTruthy();
  });

  it("renders a shell step with Turkish labels only", () => {
    wrap(<ToolDetails step={shell} />);
    const box = document.querySelector("[data-tool-details]")!;
    expect(screen.getByText("Komut")).toBeTruthy();
    expect(screen.getByText("Çıktı")).toBeTruthy();
    expect(box.textContent).toContain("a.txt");
    expect(box.textContent).toContain("ls -la");
    const meta = box.querySelector("[data-meta]")!;
    expect(meta.textContent).toContain("Çıkış kodu: 0");
    expect(meta.textContent).toContain("Klasör: /work/proje");
    expect(meta.textContent).toContain("Çalışma klasörüyle sınırlı");
    expect(box.textContent).toContain("Çalışma alanında kaldı.");
    expect(box.textContent).not.toMatch(/\b(Command|Output|exit|Folder|No output|Kept)\b/);
    expect(hasTypedDetails(shell)).toBe(true);
  });

  it("says when a command printed nothing", () => {
    wrap(<ToolDetails step={step("shell_run", { command: "true" }, { output: "", exit_code: 0 })} />);
    expect(screen.getByText("Çıktı yok")).toBeTruthy();
  });

  it("renders a file diff with path, removed and added boxes", () => {
    wrap(<ToolDetails step={diff} />);
    const box = document.querySelector("[data-work=diff]")!;
    expect(box.querySelector("[data-meta]")!.textContent).toBe("Dosya: /work/proje/src/app.ts · Satırlar 4-4");
    expect(screen.getByText("Çıkan")).toBeTruthy();
    expect(screen.getByText("Giren")).toBeTruthy();
    expect(screen.getByText("const a = 1;")).toBeTruthy();
    expect(screen.getByText("const a = 2;")).toBeTruthy();
  });

  it("renders computer actions in words", () => {
    wrap(<ToolDetails step={step("computer", { action: "left_click", coordinate: [10, 20] }, {})} />);
    expect(document.querySelector("[data-meta]")!.textContent).toBe("Eylem: tıklıyor · Konum: 10, 20");
  });

  it("renders memory hits with kind, date, score and highlight", () => {
    wrap(<ToolDetails step={memory} />);
    const list = document.querySelector("[data-hits]")!;
    const items = list.querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(within(items[0] as HTMLElement).getByText("Anı")).toBeTruthy();
    expect(within(items[0] as HTMLElement).getByText("14 Temmuz 2019")).toBeTruthy();
    expect(within(items[0] as HTMLElement).getByText("7.3")).toBeTruthy();
    expect(within(items[0] as HTMLElement).getByText("Deniz kenarı")).toBeTruthy();
    expect(list.querySelector("mark")!.textContent).toBe("deniz");
    expect(within(items[1] as HTMLElement).getByText("Anekdot")).toBeTruthy();
    expect(within(items[1] as HTMLElement).getByText("Ayşe anlatıyor")).toBeTruthy();
    expect(list.textContent).not.toContain("<em>");
  });

  it("renders conversation memory recalls and images", () => {
    wrap(
      <>
        <ToolDetails step={recall} />
        <ToolDetails step={images} />
      </>,
    );
    expect(screen.getByText("Sohbet özeti")).toBeTruthy();
    expect(screen.getByText("Ali")).toBeTruthy();
    expect(screen.getByText("İlk parça … ikinci parça")).toBeTruthy();
    expect(screen.getByText("kedi.png")).toBeTruthy();
    expect(screen.getByText("87%")).toBeTruthy();
    expect(screen.getByText(/Zeynep gönderdi/)).toBeTruthy();
  });

  it("renders document passages with their character position", () => {
    wrap(<ToolDetails step={docSearch} />);
    expect(screen.getByText("rapor.pdf")).toBeTruthy();
    expect(screen.getByText("1.500. karakterden")).toBeTruthy();
    expect(screen.getByText("Bütçe kalemleri … toplam")).toBeTruthy();
  });

  it("shows English passage positions as Character N", () => {
    wrap(<ToolDetails step={docSearch} />, "en");
    expect(screen.getByText("From character 1,500")).toBeTruthy();
  });

  it("folds technical failure detail away", () => {
    wrap(<ToolDetails step={failed} />);
    const box = document.querySelector("[data-failure]")!;
    expect(within(box as HTMLElement).getByText("Yerel ve özel ağ adresleri güvenlik nedeniyle açılmaz.")).toBeTruthy();
    const details = box.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")!.textContent).toBe("Teknik ayrıntı");
    expect(details.querySelector("pre")!.textContent).toContain("blocked private network");
    expect(hasTypedDetails(failed)).toBe(true);
  });

  it("caps long lists behind a show-all button", () => {
    const many = step("web_search", {}, { results: Array.from({ length: 14 }, (_, i) => ({ title: `Sonuç ${i}`, url: `https://s${i}.example` })) });
    wrap(<ToolDetails step={many} />);
    expect(screen.getAllByRole("link")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Tümünü göster (14)" }));
    expect(screen.getAllByRole("link")).toHaveLength(14);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("leaves unknown or running tools to the generic view", () => {
    expect(hasTypedDetails(step("dna_traits", { query: undefined }, { ok: true }))).toBe(false);
    expect(hasTypedDetails({ ...webSearch, status: "running" })).toBe(false);
    expect(hasTypedDetails(webSearch)).toBe(true);
  });

  it("has no serious accessibility violations", async () => {
    wrap(
      <main>
        {[webSearch, webFetch, shell, diff, memory, recall, docSearch, images, failed, step("computer", { action: "type", text: "merhaba" }, {})].map((s, i) => (
          <section key={i} aria-label={describeStep(s, "tr").title}>
            <ToolDetails step={s} />
          </section>
        ))}
      </main>,
    );
    expect(await seriousViolations()).toEqual([]);
  });
});
