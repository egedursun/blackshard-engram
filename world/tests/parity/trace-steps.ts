import type { ChatToolBlock } from "@/lib/api";

export const json = (v: unknown) => JSON.stringify(v);

export const STEPS: ChatToolBlock[] = [
  { type: "tool", id: "1", name: "web_search", status: "done", input: { query: "Kapadokya balon turu saatleri" }, result: json({ results: [{ title: "Balon turları", url: "https://example.com/balon", snippet: "Turlar gün doğumunda başlar.", date: "2026-05-01" }, { title: "Göreme", url: "https://example.org/goreme", snippet: "Vadiler" }] }) },
  { type: "tool", id: "2", name: "web_fetch", status: "done", input: { url: "https://example.com/balon" }, result: json({ url: "https://example.com/balon", title: "Balon turları", total_chars: 18234 }) },
  { type: "tool", id: "3", name: "SearchIndexTool", status: "done", input: { index: "answers", body: json({ query: { match: { text: "Kapadokya" } } }) }, result: json({ hits: { hits: [{ _id: "a1", _index: "answers", _score: 3.2, _source: { kind: "answer", title: "Kapadokya gezisi", text: "Balona bindik", date: "2019-06-02" }, highlight: { text: ["<em>Kapadokya</em>'da balona bindik"] } }] } }) },
  { type: "tool", id: "4", name: "shell_run", status: "done", input: { command: "ls -la ~/Belgeler" }, result: json({ output: "toplam 8\nnotlar.txt", exit_code: 0 }) },
  { type: "tool", id: "5", name: "file_create", status: "done", input: { path: "/tmp/plan.md", file_text: "# Plan\n- balon" }, result: json({ path: "/tmp/plan.md" }) },
  { type: "tool", id: "6", name: "doc_search", status: "error", input: { query: "bilet" }, result: "Error: document index is not ready" },
  { type: "tool", id: "7", name: "artifact_create", status: "done", input: { title: "Gezi planı", kind: "document" }, result: json({ artifact: { id: "x", title: "Gezi planı", version: 1 } }) },
  { type: "tool", id: "8", name: "notion__search", status: "done", input: { query: "gezi" }, result: json({ ok: true }) },
  { type: "tool", id: "9", name: "stay_silent", status: "done", input: {}, result: json({ ok: true }) },
];
