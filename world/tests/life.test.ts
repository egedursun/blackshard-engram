import { describe, expect, it } from "vitest";
import type { ActivityPage, PersonSettings } from "../src/protocol";
import { blank, clock, oneLine, pageLabel, prevOffset, pretty, queryOf, searchOf, span, took } from "../src/life/format";
import { band, lifePatch } from "../src/life/settings";
import { label, options, pickLang, say } from "../src/life/words";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function serverList(name: string): string[] {
  const rust = (f: string) => readFileSync(join(__dirname, "../server/src", f), "utf8");
  const consts = Object.fromEntries(
    ["rules.rs", "rules/chores.rs"].flatMap((f) => [...rust(f).matchAll(/pub const ([A-Z_]+): &str = "([^"]+)";/g)].map((m) => [m[1], m[2]])),
  );
  const body = new RegExp(`pub const ${name}: [^=]+= \\[([\\s\\S]*?)\\];`).exec(rust("activity.rs"))![1];
  return [...body.matchAll(/"([^"]+)"|\b([A-Z][A-Z_]+)\b/g)].map((m) => m[1] ?? consts[m[2]]);
}

const page = (offset: number, n: number, total: number, next: number | null): ActivityPage => ({
  total,
  offset,
  next_offset: next,
  hidden_idle: 0,
  records: Array.from({ length: n }, (_, i) => ({
    id: offset + i,
    kind: "tool",
    name: "web_search",
    item: "hacker_station",
    actor: "agent",
    source: "chat",
    status: "done",
    forced: false,
    job_id: null,
    started_at: 0,
    ended_at: 1000,
    input: "{}",
    result: null,
    shortened: false,
  })),
});

describe("activity log filters", () => {
  it("send only what is set, twenty a page", () => {
    expect(queryOf(blank())).toEqual({ offset: 0, limit: 20 });
    const q = queryOf({ ...blank(), query: "  ışık ", kind: "life", actor: "robot", source: "helper", status: "cut", forced: "true", sort: "oldest", offset: 40 });
    expect(q).toEqual({ offset: 40, limit: 20, query: "ışık", kind: "life", actor: "robot", source: "helper", status: "cut", forced: true, sort: "oldest" });
    expect(searchOf(q)).toBe("?offset=40&limit=20&query=%C4%B1%C5%9F%C4%B1k&kind=life&source=helper&forced=true&actor=robot&status=cut&sort=oldest");
    expect(searchOf({ names: ["web_search", "doc_read"] })).toBe("?names=web_search%2Cdoc_read");
  });

  it("ask for relevance only with a query", () => {
    expect(queryOf({ ...blank(), sort: "relevance" }).sort).toBeUndefined();
    expect(queryOf({ ...blank(), sort: "relevance", query: "uyku" }).sort).toBe("relevance");
  });

  it("show the engine's pastimes with their button", () => {
    const q = queryOf({ ...blank(), idle: true, kind: "tool", source: "chat", forced: "true" });
    expect([q.kind, q.source, q.forced]).toEqual(["leisure", "self", false]);
  });

  it("send times as ISO 8601", () => {
    const q = queryOf({ ...blank(), from: "2026-12-23T10:00", to: "bad" });
    expect(q.from).toMatch(/^2026-12-23T\d\d:00:00\.000Z$/);
    expect(q.to).toBeUndefined();
  });

  it("page through the records", () => {
    expect(pageLabel(page(0, 20, 45, 20))).toBe("1–20 / 45");
    expect(pageLabel(page(40, 5, 45, null))).toBe("41–45 / 45");
    expect(pageLabel(page(0, 0, 0, null))).toBe("0 / 0");
    expect(prevOffset(page(0, 20, 45, 20))).toBeNull();
    expect(prevOffset(page(40, 5, 45, null))).toBe(20);
  });
});

describe("activity log text", () => {
  it("spells durations in both languages", () => {
    expect(span(45_000, "tr")).toBe("45 sn");
    expect(span(125_000, "en")).toBe("2 min 5 s");
    expect(span(2 * 3_600_000, "tr")).toBe("2 sa");
    expect(span(7 * 24 * 3_600_000, "en")).toBe("7 d");
    expect(took(0, null, "tr")).toBe("sürüyor");
    expect(took(0, 60_000, "en")).toBe("1 min");
  });

  it("shows clock times, whole inputs and short previews", () => {
    expect(clock(Date.UTC(2026, 11, 23, 2, 30, 5), "en", "UTC")).toContain("02:30:05");
    expect(pretty('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(pretty("düz metin")).toBe("düz metin");
    expect(oneLine("a\n  b", 10)).toBe("a b");
    expect(oneLine("x".repeat(20), 10)).toBe(`${"x".repeat(9)}…`);
  });

  it("has every filter choice in Turkish and English", () => {
    for (const group of ["kind", "actor", "source", "status", "sort", "need"] as const) {
      for (const key of options(group)) {
        expect(label(group, key, "tr")).not.toBe(key);
        expect(label(group, key, "en")).not.toBe(key);
      }
    }
    expect(options("status")).toEqual(serverList("STATUSES"));
    expect(options("source")).toEqual(serverList("SOURCES"));
    expect(say("removeAsk", "tr")).toContain("BlackShard'daki hafızayı etkilemez");
    expect(pickLang("?lang=en", "tr-TR")).toBe("en");
    expect(pickLang("", "en-US")).toBe("en");
    expect(pickLang("", "tr-TR")).toBe("tr");
  });
});

describe("life settings", () => {
  const settings: PersonSettings = {
    show_app_chats: false,
    walk_mode: "walk",
    walk_speed: 2,
    copies: 4,
    needs: [
      { need: "hunger", minutes: 120, value: 80 },
      { need: "thirst", minutes: 60, value: 20 },
    ],
    needs_open: true,
    forced_below: 10,
    leisure: true,
    leisure_gap_min: 1,
    leisure_gap_max: 3,
    life_limits: { minutes_min: 10, minutes_max: 10080, forced_below_max: 24, gap_min: 1, gap_max: 60 },
    wake: { enabled: true, every: 5, unit: "minute", quiet_from: 22, quiet_to: 9 },
    summary_every: 5,
    context_tokens: 1000000,
    continuity_limits: {
      summary_every_min: 1,
      summary_every_max: 50,
      context_tokens_min: 200000,
      context_tokens_max: 1000000,
      wake_every_max: 999,
      hour_max: 23,
      compaction_percent: 80,
      compact_percent: 35,
      summary_idle_minutes: 15,
      wake_recent_days: 7,
    },
    gender: "female",
    body: null,
    shown_body: "female",
  };

  it("patch only what changed", () => {
    expect(lifePatch(settings, { hunger: 120, thirst: 60 }, 10, true, 1, 3)).toEqual({});
    expect(lifePatch(settings, { hunger: 30, thirst: 60 }, 0, false, 5, 9)).toEqual({
      need_minutes: [{ need: "hunger", minutes: 30 }],
      forced_below: 0,
      leisure: false,
      leisure_gap_min: 5,
      leisure_gap_max: 9,
    });
  });

  it("colours low values", () => {
    expect([band(80), band(40), band(10)]).toEqual(["ok", "mid", "low"]);
  });
});
