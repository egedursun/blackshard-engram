import { describe as group, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatToolBlock } from "@/lib/api";
import { describe, isAgentTool, isArtifactTool, isCollectiveTool, isDocumentTool, isWorkTool, kindLabel, tone, toolFailure, type ToolDetails } from "./tool-describe";

const TOOLS = ["web_search", "web_fetch", "doc_outline", "doc_search", "doc_read", "memory_search", "memory_list", "memory_read", "memory_store", "memory_update", "memory_delete", "speaker_set", "artifact_create", "artifact_view", "artifact_str_replace", "artifact_insert", "artifact_list", "shell_run", "file_view", "file_create", "file_str_replace", "file_insert", "file_move", "file_delete", "file_open", "computer", "task_create", "task_update", "task_list", "trigger_create", "trigger_history", "trigger_list", "trigger_delete", "agent_run", "shell_output", "shell_stop", "agent_wait", "agent_stop", "agent_message", "agent_list", "agent_status", "trigger_update", "reach_out", "reach_out_list", "proactive_update", "ask_user", "stay_silent", "image_list", "image_search", "image_view", "IndexMappingTool", "ListIndexTool", "CountTool", "ExplainTool", "search_photos", "list_photos", "view_photos", "see_own_face", "find_people", "read_person", "listen_audio", "describe_video", "describe_audio", "search_video", "search_audio", "draw", "drawing_search", "drawing_view", "compose", "song_search", "song_list", "drawing_list", "song_open", "see_own_body", "MsearchTool", "SearchIndexTool", "engram_search", "engram_inspect", "engram_card", "engram_contact", "engram_save", "engram_list", "engram_delete", "engram_block", "engram_offer_make", "engram_offer_deliver", "engram_offer_accept", "engram_offer_decline"];

const RICH_INPUT: Record<string, unknown> = {
  query: "Kapadokya",
  url: "https://goreme.gov.tr/balon",
  path: "/Users/elif/Belgeler/plan.md",
  command: "npm run build\nikinci satır",
  title: "Hediye listesi",
  action: "left_click",
  name: "Deniz",
  speaker: "Deniz",
  message: "Merhaba",
  views: ["front", "back"],
  section: "aile",
  prompt: "gün batımı",
  body: '{"index":"x"}\n{"query":{"match":{"content":"deniz"}}}',
  id: 3,
};

const RICH_RESULT = JSON.stringify({ count: 2, person: { name: "Deniz Kaya" }, exit_code: 2, artifact: { title: "Plan" }, task: { title: "Hediye" }, trigger: { name: "Sabah" }, results: [], records: [], images: [], photos: [] });

const empty: ToolDetails = { queries: [], hits: [], photos: [], web: [], page: null, found: [], recalled: [], images: [] };
const full: ToolDetails = {
  queries: ["Kapadokya", "balon"],
  hits: [{ key: "m1", kind: "memory", title: "Yaz", date: null, snippet: null, score: 1 }],
  photos: [{ id: "p", caption: null, aiCaption: null, date: null, score: null }],
  web: [{ title: "Göreme", url: "https://goreme.gov.tr", snippet: "", date: null }],
  page: { url: "https://goreme.gov.tr/balon", title: "Balon", total: 5400 },
  found: [{ name: "kira.pdf", offset: 0, snippet: "x" }],
  recalled: [{ id: "1", kind: "note", day: null, person: null, text: "x" }],
  images: [{ id: "i", name: null, caption: null, person: null, day: null, score: null }],
};

const block = (name: string, status: ChatToolBlock["status"], input: unknown = {}, result?: string): ChatToolBlock => ({ type: "tool", id: "b", name, input, status, result });

const broken = /undefined|null|NaN|\[object|function|=>/;

group("tool titles", () => {
  for (const lang of ["tr", "en"] as const) {
    test(`every known tool gets a readable title while running, when done and when failed (${lang})`, () => {
      setDeviceLanguage(lang);
      for (const name of TOOLS) {
        for (const status of ["running", "done", "error"] as const) {
          for (const [input, result, details] of [
            [{}, undefined, empty],
            [RICH_INPUT, RICH_RESULT, full],
          ] as const) {
            const { title, icon } = describe(block(name, status, input, result), details, null);
            expect(typeof title, `${name} ${status}`).toBe("string");
            expect(title.trim().length, `${name} ${status}`).toBeGreaterThan(0);
            expect(title, `${name} ${status}: ${title}`).not.toMatch(broken);
            expect(icon).toBeTruthy();
          }
        }
      }
    });
  }

  test("failed steps say they failed and finished ones carry their detail", () => {
    setDeviceLanguage("tr");
    const L = t.chat.toolCard;
    expect(describe(block("file_view", "error", { path: "/a/b/plan.md" }), empty, null).title).toBe(L.failed(L.fileRead));
    expect(describe(block("file_view", "done", { path: "/a/b/plan.md" }), empty, null).title).toBe(`${L.fileRead} · plan.md`);
    expect(describe(block("file_view", "done", { path: "C:\\Belgeler\\rapor.docx" }), empty, null).title).toBe(`${L.fileRead} · rapor.docx`);
    expect(describe(block("shell_run", "done", { command: "ls" }, '{"exit_code":1}'), empty, null).title).toBe(`${L.shellRan} · ls · ${L.exitCode(1)}`);
    expect(describe(block("shell_run", "running", { command: "x".repeat(90) }), empty, null).title).toBe(`${L.shellRunning} · ${"x".repeat(60)}…`);
    expect(describe(block("task_create", "done", { title: "Hediye" }), empty, null).title).toBe(L.taskCreated("Hediye"));
  });

  test("tools from connected services are named after the service", () => {
    setDeviceLanguage("en");
    expect(describe(block("google_calendar__list_events", "done"), empty, null).title).toBe("Google calendar · list events");
    expect(describe(block("x__y", "done"), empty, { server: "Takvim", title: "Etkinlikler", builtin: false }).title).toBe("Takvim · Etkinlikler");
    expect(describe(block("mystery", "done"), empty, null).title).toBe("mystery");
    expect(describe(block("engram_card", "done", { section: " aile " }), empty, null).title).toBe(`${t.chat.toolTitles.engram_card} · aile`);
  });

  test("tool families and tones are recognised", () => {
    expect(isAgentTool("memory_store") && isAgentTool("speaker_set") && !isAgentTool("web_search")).toBe(true);
    expect(isWorkTool("computer") && isWorkTool("shell_run") && isWorkTool("agent_run") && !isWorkTool("draw")).toBe(true);
    expect(isArtifactTool("artifact_view") && isDocumentTool("doc_read") && isDocumentTool("image_view")).toBe(true);
    expect(isCollectiveTool("engram_search") && !isCollectiveTool("engram")).toBe(true);
    const tones = new Set(["web_search", "doc_read", "memory_store", "artifact_view", "shell_run", "svc__tool"].map(tone));
    expect(tone("draw")).toBe(tone("artifact_view"));
    expect(tones.size).toBe(6);
    expect(kindLabel("nothing-known")).toBe("nothing-known");
  });
});

group("tool failures", () => {
  test("web failures are explained by what went wrong", () => {
    setDeviceLanguage("tr");
    const E = t.chat.toolCard.errors;
    expect(toolFailure("web_search", "No results for query").summary).toBe(E.noResults);
    expect(toolFailure("web_search", "all engines failed").summary).toBe(E.enginesDown);
    expect(toolFailure("web_fetch", "blocked: private network address").summary).toBe(E.privateBlocked);
    expect(toolFailure("web_fetch", "page needs JavaScript").summary).toBe(E.noText);
    expect(toolFailure("web_fetch", "").summary).toBe(E.pageFailed);
    expect(toolFailure("web_fetch", "").detail).toBeNull();
  });

  test("each tool family has its own failure text and the detail is capped", () => {
    const E = t.chat.toolCard.errors;
    const long = "x".repeat(900);
    expect(toolFailure("doc_read", long)).toEqual({ summary: E.docFailed, detail: "x".repeat(600) });
    expect(toolFailure("image_view", "x").summary).toBe(E.imageFailed);
    expect(toolFailure("memory_read", "x").summary).toBe(E.agentFailed);
    expect(toolFailure("artifact_view", "x").summary).toBe(E.artifactFailed);
    expect(toolFailure("file_view", "x").summary).toBe(E.computerFailed);
    expect(toolFailure("svc__tool", "x").summary).toBe(E.serviceFailed);
  });

  test("search errors are sorted into bad query, missing index, access, timeout and connection", () => {
    const E = t.chat.toolCard.errors;
    expect(toolFailure("SearchIndexTool", 'error: {"type":"parsing_exception","reason":"Unknown key [mach]"}')).toEqual({ summary: E.badQuery, detail: "Unknown key [mach]" });
    expect(toolFailure("SearchIndexTool", "index_not_found_exception").summary).toBe(E.indexMissing);
    expect(toolFailure("SearchIndexTool", "403 Forbidden").summary).toBe(E.accessDenied);
    expect(toolFailure("SearchIndexTool", "request timed out").summary).toBe(E.timeout);
    expect(toolFailure("SearchIndexTool", "Connection refused").summary).toBe(E.unreachable);
    expect(toolFailure("SearchIndexTool", "Error: something odd")).toEqual({ summary: E.stepFailed, detail: "something odd" });
    expect(toolFailure("SearchIndexTool", null)).toEqual({ summary: E.stepFailed, detail: null });
  });
});
