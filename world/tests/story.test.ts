import { describe, expect, it } from "vitest";

import { ITEMS, TOOLS } from "../src/names";
import { argOf, byDay, dayLabel, effectOf, placeOf, roomOf, storyOf } from "../src/panel/story";

const tool = (name: string, input: unknown, actor = "agent") => ({ kind: "tool", name, input: typeof input === "string" ? input : JSON.stringify(input), actor });
const life = (kind: "life" | "leisure", name: string, input: unknown = { type: name }) => ({ kind, name, input: JSON.stringify(input), actor: "agent" });

describe("an activity record told as a sentence", () => {
  it("says what the agent did with the most meaningful part of the input, in Turkish and English", () => {
    const memory = tool("SearchIndexTool", { index: "deniz-text", query: { bool: { must: [{ match: { content: "Kapadokya balon" } }] } } });
    expect(storyOf(memory, "tr")).toBe("Hafızada aradı: “Kapadokya balon”");
    expect(storyOf(memory, "en")).toBe("Searched memory for “Kapadokya balon”");
    expect(storyOf(tool("find_people", { query: "Ayşe" }), "en")).toBe("Looked up “Ayşe” in People");
    expect(storyOf(tool("find_people", { query: "Ayşe" }), "tr")).toBe("Kişilerde aradı: “Ayşe”");
    expect(storyOf(tool("web_fetch", { url: "https://example.com/balon?x=1" }), "en")).toBe("Read a web page: example.com");
    expect(storyOf(tool("file_create", { path: "/Users/deniz/notes/plan.md", content: "x" }), "tr")).toBe("Dosya oluşturdu: plan.md");
    expect(storyOf(tool("artifact_create", { kind: "slides", title: "Gezi" }), "tr")).toBe("Sunum oluşturdu: “Gezi”");
    expect(storyOf(tool("artifact_create.whiteboard", { kind: "code", title: "Plan" }), "en")).toBe("Created a code: “Plan”");
    expect(storyOf(tool("agent_run", { tasks: [{ title: "a" }, { title: "b" }, { title: "c" }] }), "en")).toBe("Sent out 3 robots");
    expect(storyOf(tool("agent_run", { tasks: [{ title: "Kaynak bul" }] }), "tr")).toBe("Bir robot gönderdi: “Kaynak bul”");
  });

  it("falls back to a plain sentence without an argument, and never shows an id", () => {
    expect(storyOf(tool("web_search", {}), "tr")).toBe("Web'de arama yaptı");
    expect(storyOf(tool("notion__search", { query: "x" }), "en")).toBe("Used an outside service: Notion");
    expect(storyOf(tool("brand_new_tool", { a: 1 }), "tr")).toBe("Bir araç kullandı");
    for (const id of Object.keys(TOOLS)) {
      const line = storyOf(tool(id, {}), "en");
      if (/[_.A-Z0-9]/.test(id)) expect(line, id).not.toContain(id);
      expect(line, id).not.toContain("{");
    }
  });

  it("names the snack or fruit that was eaten in the kitchen, and keeps the old line without one", () => {
    const delight = { ...life("leisure", "snack", { type: "snack", snack: "turkish_delight" }), status: "done" };
    expect(storyOf(delight, "tr")).toBe("Mutfakta lokum yedi");
    expect(storyOf(delight, "en")).toBe("Ate Turkish delight in the kitchen");
    const apple = { ...life("leisure", "fruit", { type: "fruit", fruit: "apple" }), status: "running" };
    expect(storyOf(apple, "tr")).toBe("Mutfakta elma yiyor");
    expect(storyOf(apple, "en")).toBe("Eating an apple in the kitchen");
    expect(storyOf({ ...life("leisure", "snack"), status: "done" }, "en")).toBe("Had a snack from the fridge");
    expect(storyOf({ ...life("leisure", "fruit", { type: "fruit", fruit: "potato_chips" }), status: "done" }, "en")).toBe("Ate some fruit");
  });

  it("names the book of a reading with the point it reached, in its own language", () => {
    const book = { title: "Suç ve Ceza", title_en: "Crime and Punishment", author: "Fyodor Dostoyevski", genre: "klasikler" };
    const done = { ...life("leisure", "read", { type: "read", book }), status: "done", result: JSON.stringify({ status: "done", affects: "none", book: { ...book, from: 20, point: 40 } }) };
    expect(storyOf(done, "tr")).toBe("Kitap okudu: “Suç ve Ceza” · %40");
    expect(storyOf(done, "en")).toBe("Read a book: “Crime and Punishment” · 40%");
    const running = { ...life("leisure", "read", { type: "read", book: { title: "Benim Romanım" } }), status: "running", result: null };
    expect(storyOf(running, "tr")).toBe("Kitap okuyor: “Benim Romanım”");
    expect(storyOf(running, "en")).toBe("Reading a book: “Benim Romanım”");
    expect(storyOf(life("leisure", "read"), "tr")).toBe("Kitap okudu");
  });

  it("puts a robot as the subject", () => {
    expect(storyOf(tool("web_search", { query: "balon" }, "robot"), "en")).toBe("A robot searched the web for “balon”");
    expect(storyOf(tool("web_search", { query: "balon" }, "robot"), "tr")).toBe("Bir robot web'de aradı: “balon”");
    expect(storyOf(tool("dna_overview", {}, "robot"), "tr")).toBe("Bir robot DNA özetine baktı");
  });

  it("tells needs and pastimes as things it did", () => {
    expect(storyOf(life("life", "shower"), "en")).toBe("Took a shower");
    expect(storyOf(life("life", "shower"), "tr")).toBe("Duş aldı");
    expect(storyOf(life("life", "exercise", { type: "exercise", exercise: "jump_rope" }), "tr")).toBe("İp atladı");
    expect(storyOf(life("life", "exercise.treadmill"), "en")).toBe("Ran on the treadmill");
    expect(storyOf(life("leisure", "coffee"), "en")).toBe("Made a coffee");
    expect(storyOf(life("leisure", "coffee"), "tr")).toBe("Kahve yaptı");
  });

  it("reads the need a life record met and how much it gained", () => {
    expect(effectOf({ kind: "life", result: '{"status":"done","affects":"hygiene","gained":40.5}' })).toEqual({ need: { tr: "Temizlik", en: "Hygiene" }, gained: 40.5, none: false });
    expect(effectOf({ kind: "leisure", result: '{"status":"done","affects":"none"}' })).toEqual({ need: null, gained: null, none: true });
    expect(effectOf({ kind: "tool", result: '{"affects":"hygiene"}' })).toBeNull();
  });

  it("picks the argument by the listed keys and shortens long text", () => {
    expect(argOf('{"query":"' + "a".repeat(200) + '"}', ["query"])!.length).toBeLessThanOrEqual(64);
    expect(argOf('{"index":"x","limit":5}', ["query"])).toBeNull();
    expect(argOf("not json at all", ["query"])).toBe("not json at all");
  });
});

describe("where and when", () => {
  it("names the room of every item in the house", () => {
    expect(placeOf("hacker_station", "tr")).toBe("Hacker istasyonu · Komuta");
    expect(placeOf("coffee_machine", "en")).toBe("Coffee machine · Living room");
    expect(placeOf("phone", "en")).toBe("Phone");
    expect(placeOf(null, "en")).toBe("");
    const placed = Object.keys(ITEMS).filter((k) => !["in_place", "phone"].includes(k));
    expect(placed.filter((k) => !roomOf(k))).toEqual([]);
  });

  it("groups records by the day they started, keeping their order", () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const days = byDay([{ id: 1, started_at: at(24, 9) }, { id: 2, started_at: at(24, 1) }, { id: 3, started_at: at(23, 22) }, { id: 4, started_at: at(20, 10) }]);
    expect(days.map((d) => d.items.map((r) => r.id))).toEqual([[1, 2], [3], [4]]);
    const now = at(24, 12);
    expect(dayLabel(at(24, 9), now, "tr")).toBe("Bugün");
    expect(dayLabel(at(23, 22), now, "en")).toBe("Yesterday");
    expect(dayLabel(at(20, 10), now, "en")).toBe("Sunday 20 December");
    expect(dayLabel(new Date(2025, 4, 2).getTime(), now, "tr")).toBe("2 Mayıs 2025");
  });
});
