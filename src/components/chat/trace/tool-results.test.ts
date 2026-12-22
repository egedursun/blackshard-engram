import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatToolBlock } from "@/lib/api";
import { agentHits, fetched, host, imageHits, inputQueries, parseJson, passages, photoHits, readableUrl, searchHits, webHits, withoutMisnamed } from "./tool-results";

const tool = (name: string, result: unknown, input: unknown = {}): ChatToolBlock => ({ type: "tool", id: "t1", name, input, status: "done", result: typeof result === "string" ? result : JSON.stringify(result) });

beforeEach(() => setDeviceLanguage("tr"));

describe("tool results", () => {
  test("parseJson reads the first JSON object and ignores text before it or broken output", () => {
    expect(parseJson('Sonuç: {"a":1}')).toEqual({ a: 1 });
    expect(parseJson("sonuç yok")).toBeNull();
    expect(parseJson('{"a":')).toBeNull();
    expect(parseJson(undefined)).toBeNull();
  });

  test("search queries are collected from plain, nested and multi-search inputs without repeats", () => {
    const body = [JSON.stringify({ index: "x" }), JSON.stringify({ query: { match: { content: "babamın dükkânı" } } }), "bozuk satır", JSON.stringify({ query: { bool: { should: [{ match_phrase: { title: "yeşil kapı" } }, { term: { kind: "memory" } }] } } })].join("\n");
    expect(inputQueries(tool("search", "", { body }))).toEqual(["babamın dükkânı", "yeşil kapı", "memory"]);
    expect(inputQueries(tool("search", "", { query: " deniz ", record_key: "m:12", again: { query: "deniz" } }))).toEqual(["deniz", "m:12"]);
    expect(inputQueries(tool("search", "", null))).toEqual([]);
  });

  test("search hits come from every response, keep highlights, name people and anecdotes, and drop repeats", () => {
    const hits = searchHits({
      responses: [
        { hits: { hits: [{ _id: "m1", _score: 3.2, _source: { kind: "memory", title: "Yaz tatili", event_date: "1999-07", content: "Ayvalık'ta   bir yaz." }, highlight: { content: ["<em>Ayvalık</em>'ta bir yaz"] } }, { _id: "p1", _source: { kind: "person", name: "Deniz Kaya" } }] } },
        { hits: { hits: [{ _id: "m1", _source: { kind: "memory" } }, { _source: { kind: "anecdote", teller_name: "Ayşe", content: "x".repeat(400) } }] } },
        "bozuk",
      ],
    });
    expect(hits.map((h) => h.key)).toEqual(["m1", "p1", "1:1"]);
    expect(hits[0]).toMatchObject({ title: "Yaz tatili", date: "1999-07", snippet: "<em>Ayvalık</em>'ta bir yaz", score: 3.2 });
    expect(hits[1].title).toBe("Deniz Kaya");
    expect(hits[2].title).toBe(t.people.anecdote.caption("Ayşe"));
    expect(hits[2].snippet).toHaveLength(220);
    expect(searchHits({ hits: { hits: [{ _id: 7, _source: { kind: "photo", user_caption: "Sahil", taken_on: "2020-01-02" } }] } })[0]).toMatchObject({ key: "7", title: "Sahil", date: "2020-01-02" });
    expect(searchHits(null)).toEqual([]);
  });

  test("photo hits read both the JSON list and the line-by-line view format", () => {
    expect(photoHits(tool("search_photos", { photos: [{ photo_id: 1, user_caption: "Deniz", score: 0.9 }, { photo_id: 1 }, { nope: true }] }))).toEqual([{ id: "1", caption: "Deniz", aiCaption: null, date: null, score: 0.9 }]);
    expect(photoHits(tool("view_photo", ['{"photo_id":"a","ai_caption":"Gün batımı"}', "metin", "{bozuk", '{"photo_id":"b","taken_on":"2021-05-01"}'].join("\n"))).map((p) => p.id)).toEqual(["a", "b"]);
  });

  test("web hits keep only http and https links, once each", () => {
    const block = tool("web_search", { results: [{ title: "Göreme", url: "https://www.goreme.gov.tr/balon", snippet: "Uçuşlar" }, { title: "Tekrar", url: "https://www.goreme.gov.tr/balon" }, { title: "Kötü", url: "javascript:alert(1)" }, { title: "Dosya", url: "file:///etc/passwd" }, { url: "" }] });
    expect(webHits(block)).toEqual([{ title: "Göreme", url: "https://www.goreme.gov.tr/balon", snippet: "Uçuşlar", date: null }]);
    expect(webHits(tool("web_fetch", {}))).toEqual([]);
  });

  test("a fetched page falls back to the asked URL and refuses unsafe ones", () => {
    expect(fetched(tool("web_fetch", { title: "Balon", total_chars: 5400 }, { url: "https://goreme.gov.tr/balon" }))).toEqual({ url: "https://goreme.gov.tr/balon", title: "Balon", total: 5400 });
    expect(fetched(tool("web_fetch", { url: "data:text/html,<script>" }))).toBeNull();
    expect(fetched(tool("web_search", {}))).toBeNull();
  });

  test("document passages read the current and the older result shapes", () => {
    expect(passages(tool("doc_search", { results: [{ name: "kira.pdf", offset: "120", passages: ["ilk  parça", " ", "ikinci"] }] }))).toEqual([{ name: "kira.pdf", offset: 120, snippet: "ilk parça … ikinci" }]);
    expect(passages(tool("doc_search", { passages: [{ name: "eski.txt", snippet: "eski biçim" }] }))).toEqual([{ name: "eski.txt", offset: 0, snippet: "eski biçim" }]);
    expect(passages(tool("web_search", {}))).toEqual([]);
  });

  test("agent memory hits cover saves, updates, searches and lists", () => {
    expect(agentHits(tool("memory_store", { saved: { id: 4, day: "2026-12-01", with: "Deniz" } }, { content: "Hediye fikri" }))).toEqual([{ id: "4", kind: "note", day: "2026-12-01", person: "Deniz", text: "Hediye fikri" }]);
    expect(agentHits(tool("memory_update", { updated: { id: "u", kind: "summary", text: "Güncel" } }))[0]).toMatchObject({ id: "u", kind: "summary", text: "Güncel" });
    expect(agentHits(tool("memory_store", { saved: {} }))).toEqual([]);
    expect(agentHits(tool("memory_search", { results: [{ id: 1, kind: "summary", passages: ["a", "b"] }, { kind: "x" }] }))).toEqual([{ id: "1", kind: "summary", day: null, person: null, text: "a … b" }]);
    expect(agentHits(tool("memory_list", { records: [{ id: 2, kind: "contact", name: "Mert" }] }))[0]).toMatchObject({ person: "Mert", text: "Mert" });
    expect(agentHits(tool("web_search", {}))).toEqual([]);
  });

  test("image hits read lists and the view format, once each", () => {
    expect(imageHits(tool("image_search", { images: [{ image_id: 9, name: "kedi.png", shown_by: "Deniz", shown_on: "2026-11-01", score: 1 }, { image_id: 9 }] }))).toEqual([{ id: "9", name: "kedi.png", caption: null, person: "Deniz", day: "2026-11-01", score: 1 }]);
    expect(imageHits(tool("image_view", '{"image_id":"k","sent_by":"Mert","sent_on":"2026-10-10"}\nmetin')).map((i) => i.person)).toEqual(["Mert"]);
    expect(imageHits(tool("search_photos", {}))).toEqual([]);
  });

  test("hosts and readable URLs survive malformed input", () => {
    expect(host("https://www.goreme.gov.tr/balon")).toBe("goreme.gov.tr");
    expect(host("not a url")).toBe("not a url");
    expect(readableUrl("https://tr.wikipedia.org/wiki/Kapadokya%C4%B1")).toBe("https://tr.wikipedia.org/wiki/Kapadokyaı");
    expect(readableUrl("https://x.org/%E0%A4%A")).toBe("https://x.org/%E0%A4%A");
  });

  test("a call under a wrong tool name that the model put right at once is left out, any other failure stays", () => {
    const wrong = { ...tool("find_people", "<tool_use_error>Error: No such tool available: find_people</tool_use_error>"), id: "a", status: "error" as const };
    const right = { ...tool("mcp__memory__find_people", { count: 0 }), id: "b" };
    expect(withoutMisnamed([wrong, right]).map((b) => b.id)).toEqual(["b"]);
    const prefixed = { ...wrong, name: "mcp__memory__memory_store", result: "No such tool available: mcp__memory__memory_store" };
    expect(withoutMisnamed([prefixed, { ...right, name: "mcp__tools__memory_store" }]).map((b) => b.id)).toEqual(["b"]);
    expect(withoutMisnamed([wrong]).map((b) => b.id)).toEqual(["a"]);
    const real = { ...wrong, result: "permission denied" };
    expect(withoutMisnamed([real, right]).map((b) => b.id)).toEqual(["a", "b"]);
    expect(withoutMisnamed([right, wrong]).map((b) => b.id)).toEqual(["b", "a"]);
  });
});
