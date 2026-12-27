import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { describeStep, traceHeader } from "../../src/ui/chat/tool-describe";
import { humanTool } from "../../src/presence/human";
import { toolGroup } from "../../src/presence/phrases";
import { msg, rig, settle, snapshot } from "./rig";

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "web_search", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });

const cut = (value: unknown) => JSON.stringify(value).slice(0, 300);

const memoryHits = { results: Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, kind: "memory", text: "z".repeat(200) })) };
const webHits = { results: Array.from({ length: 6 }, (_, i) => ({ title: `Sayfa ${i}`, url: `https://ornek.org/${i}`, snippet: "y".repeat(220) })) };
const shellOut = { output: "x".repeat(500), exit_code: 2 };

async function opened(records: Record<string, unknown>[], lang: "tr" | "en" = "tr", status = "done") {
  const r = await rig({ messages: [msg({ message_id: 2, text: "Tamam.", job_id: "j9", status: status as "done" })] });
  if (lang === "en") act(() => r.c.setLang("en", false));
  r.api.activity.mockResolvedValue({ total: records.length, offset: 0, next_offset: null, hidden_idle: 0, records });
  r.api.record.mockReturnValue(new Promise(() => undefined));
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  return r;
}

describe("step titles after a reload, when the list cut each result at 300 characters", () => {
  it("uses the server's summary for counts and the exit code", async () => {
    const r = await opened([
      record({ id: 1, name: "memory_search", input: '{"query":"fener"}', result: cut(memoryHits), shortened: true, summary: { count: 5, exit_code: null } }),
      record({ id: 2, name: "web_search", started_at: 2_000, input: '{"query":"fener"}', result: cut(webHits), shortened: true, summary: { count: 6, exit_code: null } }),
      record({ id: 3, name: "shell_run", started_at: 3_000, input: '{"command":"make test"}', result: cut(shellOut), shortened: true, summary: { count: null, exit_code: 2 } }),
    ]);
    expect(r.$$("[data-step-title]").map((e) => e.textContent)).toEqual(["Sohbet hafızasında aradı · 5 sonuç", "İnternette aradı · 6 sonuç", "Komut çalıştırdı · make test · çıkış 2"]);
  });

  it("never prints a count it could not read when there is no summary", () => {
    const steps = [
      { name: "memory_search", status: "done", input: '{"query":"fener"}', result: cut(memoryHits), shortened: true },
      { name: "memory_read", status: "done", input: "{}", result: cut({ records: memoryHits.results }), shortened: true },
      { name: "image_list", status: "done", input: "{}", result: cut({ images: [{ image_id: "a", ai_caption: "q".repeat(400) }] }), shortened: true },
      { name: "view_photos", status: "done", input: "{}", result: '{"photo_id":1,"ai_caption":"' + "q".repeat(280), shortened: true },
      { name: "web_search", status: "done", input: '{"query":"fener"}', result: cut(webHits), shortened: true },
    ];
    const titles = steps.map((s) => describeStep(s, "tr").title);
    expect(titles).toEqual(["Sohbet hafızasında aradı", "Kayıtlarını hatırladı", "Gönderilen görsellere göz attı", "Fotoğraflarına baktı", "İnternette aradı"]);
    expect(titles.join(" ")).not.toMatch(/\b0\b/);
    expect(describeStep(steps[1], "en").title).toBe("Recalled its records");
  });

  it("still counts a whole result exactly as before", () => {
    expect(describeStep({ name: "memory_search", status: "done", input: "{}", result: JSON.stringify(memoryHits) }, "tr").title).toBe("Sohbet hafızasında aradı · 5 sonuç");
    expect(describeStep({ name: "shell_run", status: "done", input: '{"command":"ls"}', result: JSON.stringify({ output: "", exit_code: 1 }) }, "en").title).toBe("Ran a command · ls · exit 1");
  });
});

describe("World's own tools", () => {
  const own = [
    { name: "engram_world__chat_history", status: "done", input: "{}", result: "{}" },
    { name: "engram_world__live", status: "done", input: JSON.stringify({ activities: [{ type: "sleep", minutes: 20 }] }), result: "{}" },
    { name: "evren__wake_settings", status: "done", input: JSON.stringify({ every: 2, unit: "hour" }), result: "{}" },
    { name: "engram_world__activity", status: "done", input: "{}", result: "{}" },
  ];

  it("get their own titles in Turkish, not an outside service's", async () => {
    const r = await opened(own.map((s, i) => record({ id: i + 1, started_at: 1_000 + i, ...s })));
    const titles = r.$$("[data-step-title]").map((e) => e.textContent);
    expect(titles).toEqual(["Evrendeki sohbetlerine baktı", "Evrende bir şey yapmaya başladı · Uyku", "Kendiliğinden uyanma ayarını değiştirdi", "Evrende olanlara baktı"]);
    const head = r.$("[data-trace-title]")!.textContent!;
    expect(head).toBe("Evrendeki hayatıyla ilgilendi · 4 adım");
    expect(head).not.toMatch(/servis|engram adımı|Engram world/i);
    expect(humanTool("engram_world__chat_history", "tr")).toBe("Sohbet geçmişi");
    expect(humanTool("engram_world__live", "tr")).toBe("Evrende yaşama");
    expect(["engram_world__chat_history", "engram_world__live", "engram_world__activity", "evren__wake_settings"].map(toolGroup)).toEqual(["history", "world", "world", "plans"]);
  });

  it("get their own titles in English too", async () => {
    const r = await opened(
      own.map((s, i) => record({ id: i + 1, started_at: 1_000 + i, ...s })),
      "en",
    );
    const titles = r.$$("[data-step-title]").map((e) => e.textContent);
    expect(titles).toEqual(["Read its conversations in the world", "Started something in the world · Sleep", "Changed when it wakes on its own", "Read what happened in the world"]);
    expect(r.$("[data-trace-title]")!.textContent).toBe("Looked after its life in the world · 4 steps");
    expect(humanTool("engram_world__activity", "en")).toBe("Activity record");
  });

  it("are named in the running header in both languages while an outside service still reads as one", () => {
    const running = [{ name: "engram_world__chat_history", status: "running" }];
    expect(traceHeader(running, true, "tr").title).toBe("Evrendeki sohbetlerine bakıyor");
    expect(traceHeader(running, true, "en").title).toBe("Reading its conversations in the world");
    expect(describeStep({ name: "engram_world__live", status: "running", input: '{"stop":true}', result: null }, "tr").title).toBe("Evrende yaptığını bırakıyor");
    const chores = JSON.stringify({ activities: [{ type: "dishes", robot: true }, { type: "sweep" }] });
    expect(describeStep({ name: "engram_world__live", status: "done", input: chores, result: "{}" }, "tr").title).toContain("Bulaşık (robota), Süpürme");
    expect(describeStep({ name: "engram_world__live", status: "done", input: chores, result: "{}" }, "en").title).toContain("Dishes (to a robot), Sweeping");
    const outside = traceHeader([{ name: "github__list_issues", status: "running" }], true, "tr");
    expect(outside.title).toBe("Github kullanıyor");
    expect(outside.detail).toBe("1 adım");
    expect(traceHeader([{ name: "github__list_issues", status: "done" }, { name: "engram_world__live", status: "done" }], false, "tr").detail).toBe("2 adım · 1 evren adımı · 1 servis adımı");
  });

  it("names a step you did not approve apart from one the world denied", () => {
    expect(traceHeader([{ name: "shell_run", status: "declined" }], false, "en").title).toBe("Not approved");
    expect(traceHeader([{ name: "shell_run", status: "declined" }], false, "tr").title).toBe("Onaylanmadı");
    expect(traceHeader([{ name: "reach_out", status: "denied" }], false, "en").title).toBe("Denied");
    const both = traceHeader([{ name: "reach_out", status: "denied" }, { name: "shell_run", status: "declined" }], false, "en");
    expect(both.title).toBe("Not run");
    expect(both.detail).toContain("1 denied");
    expect(both.detail).toContain("1 not approved");
  });
});
