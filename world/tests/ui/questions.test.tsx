import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { doingOf } from "../../src/panel/status";
import { EMPTY } from "../../src/presence/store";
import { seriousViolations } from "./axe";
import { ApiError, msg, rig, settle, snapshot, text } from "./rig";

const tea = { question: "Çay mı kahve mi?", header: "İçecek", options: [{ label: "Çay", description: null, preview: null }, { label: "Kahve", description: "Sade, şekersiz", preview: null }], multi_select: false };
const sides = { question: "Yanına ne olsun?", header: "Yanında", options: [{ label: "Simit", description: null, preview: null }, { label: "Peynir", description: null, preview: null }, { label: "Zeytin", description: null, preview: null }], multi_select: true };

const question = (over: Record<string, unknown> = {}) => ({ type: "question", question_id: "q1", job_id: "j9", call_id: "c1", conversation_id: 1, state: "waiting", questions: [tea], asked_at: 1, ...over });

async function open(messages = [msg({ message_id: 2, text: "", job_id: "j9", status: "streaming" })]) {
  const r = await rig({ messages });
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  return r;
}

const click = (el: Element | null) => act(() => fireEvent.click(el!));
const option = (r: Awaited<ReturnType<typeof open>>, label: string) => r.$(`[data-question-option="${label}"]`);

describe("a question from the engram waits in the chat like in BlackShard", () => {
  it("shows one question with its choices and sends the picked one through the world", async () => {
    const r = await open();
    expect(r.$("[data-question-bar]")).toBeNull();
    r.push(question());
    const bar = r.$("[data-question-bar]")!;
    expect(bar.getAttribute("role")).toBe("dialog");
    expect(r.$("[data-question-title]")!.textContent).toMatch(/soruyor$/);
    expect(r.$("[data-question-text]")!.textContent).toBe("Çay mı kahve mi?");
    expect(bar.textContent).toContain("Birini seç");
    expect(bar.textContent).toContain("Sade, şekersiz");
    expect(r.$('[data-question-other]')!.getAttribute("placeholder")).toBe("Kendi cevabını yaz");
    expect([...bar.querySelectorAll('[role="radio"]')].map((e) => e.getAttribute("aria-checked"))).toEqual(["false", "false"]);
    expect(r.$$("[data-question-tab]")).toHaveLength(0);
    expect(await seriousViolations()).toEqual([]);
    click(option(r, "Çay"));
    await settle();
    expect(r.api.answer).toHaveBeenCalledWith("q1", { answers: [{ choices: ["Çay"], other: null }] });
    r.push(question({ state: "answered" }));
    expect(r.$("[data-question-bar]")).toBeNull();
  });

  it("walks through several questions, many choices and a typed answer, then reviews before sending", async () => {
    const r = await open();
    r.push(question({ questions: [tea, sides] }));
    expect(r.$$("[data-question-tab]").map((t) => t.textContent)).toEqual(["1İçecek", "2Yanında"]);
    expect(r.$("[data-question-review]")!.hasAttribute("disabled")).toBe(true);
    act(() => fireEvent.change(r.$("[data-question-other]")!, { target: { value: "Ihlamur" } }));
    expect(r.$("[data-question-send]")!.textContent).toContain("İleri");
    act(() => fireEvent.submit(r.$("[data-question-bar] form")!));
    expect(r.$("[data-question-text]")!.textContent).toBe("Yanına ne olsun?");
    expect(r.$("[data-question-bar]")!.textContent).toContain("Bir ya da birkaçını seç");
    click(option(r, "Simit"));
    click(option(r, "Zeytin"));
    expect(r.$$('[role="checkbox"]').map((e) => e.getAttribute("aria-checked"))).toEqual(["true", "false", "true"]);
    act(() => fireEvent.submit(r.$("[data-question-bar] form")!));
    const summary = r.$$("[data-question-summary]").map((s) => s.textContent);
    expect(summary).toEqual(["Çay mı kahve mi?Ihlamur", "Yanına ne olsun?Simit, Zeytin"]);
    expect(r.$("[data-question-send]")!.textContent).toBe("Gönder");
    expect(await seriousViolations()).toEqual([]);
    click(r.$("[data-question-send]"));
    await settle();
    expect(r.api.answer).toHaveBeenCalledWith("q1", { answers: [{ choices: [], other: "Ihlamur" }, { choices: ["Simit", "Zeytin"], other: null }] });
  });

  it("says why an answer didn't reach BlackShard and lets the person try again", async () => {
    const r = await open();
    r.api.answer.mockRejectedValueOnce(new ApiError(404, text("question_gone", "Bu soru artık cevap beklemiyor.")));
    r.push(question());
    click(option(r, "Kahve"));
    await settle();
    expect(r.$('[data-question-bar] [role="alert"]')!.textContent).toBe("Bu soru artık cevap beklemiyor.");
    expect(option(r, "Çay")!.hasAttribute("disabled")).toBe(false);
  });

  it("says the engram waits for the person's answer, not for an approval", () => {
    const waiting = { ...EMPTY, ready: true, open: true, animation: "answer_wait" };
    expect(doingOf(waiting, "tr")).toEqual({ text: "Cevabını bekliyor", tone: "waiting", asking: true });
    expect(doingOf(waiting, "en").text).toBe("Waiting for your answer");
    expect(doingOf({ ...waiting, approval: true }, "tr").text).toBe("1 işlem iznini bekliyor");
  });

  it("shows neither thinking nor writing while the question waits for the person", async () => {
    const r = await open();
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [] });
    expect(r.$("[data-composer-status]")!.textContent).toBe("Cevap yazılıyor");
    expect(r.$('li[data-role="agent"] [role="status"]')).not.toBeNull();
    r.push(question());
    expect(r.$("[data-composer-status]")!.textContent).toBe("Cevabını bekliyor");
    expect(r.$("[data-composer-asked]")).not.toBeNull();
    expect(r.$('li[data-role="agent"] [role="status"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Düşünüyor");
    r.push(question({ state: "answered" }));
    expect(r.$("[data-composer-status]")!.textContent).toBe("Cevap yazılıyor");
  });

  it("keeps a question in its own conversation and comes back with the snapshot", async () => {
    const r = await open();
    r.push(question({ conversation_id: 2 }));
    expect(r.$("[data-question-bar]")).toBeNull();
    r.push(snapshot({ questions: [{ ...question(), type: undefined }] }));
    expect(r.$("[data-question-text]")!.textContent).toBe("Çay mı kahve mi?");
    r.push(question({ question_id: "q2", questions: [sides], asked_at: 2 }));
    expect(r.$("[data-question-title]")!.textContent).toContain("2 soru cevabını bekliyor");
  });
});

const record = (over: Record<string, unknown>) => ({ id: 4, kind: "tool", name: "ask_user", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });

async function traced(records: Record<string, unknown>[]) {
  const r = await rig({ messages: [msg({ message_id: 2, text: "Tamam.", job_id: "j9", status: "done" })] });
  r.api.activity.mockResolvedValue({ total: records.length, offset: 0, next_offset: null, hidden_idle: 0, records });
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  return r;
}

describe("an answered question stays in the chat as BlackShard's asked card", () => {
  it("shows each question with the answer, or that it went unanswered", async () => {
    const asked = { questions: [{ question: "Çay mı kahve mi?", options: [{ label: "Çay" }] }, { question: "Şekerli mi?", options: [{ label: "Evet" }] }] };
    const r = await traced([record({ input: JSON.stringify(asked), result: JSON.stringify({ answers: [{ question: "Çay mı kahve mi?", choices: ["Çay"], other: "demli", answer: "Çay, demli" }] }) })]);
    const card = r.$("[data-asked-card]")!;
    expect(r.$$("[data-asked]").map((a) => a.getAttribute("data-asked"))).toEqual(["answered", "unanswered"]);
    expect(card.textContent).toContain("Çay mı kahve mi?");
    expect(card.textContent).toContain("Cevabın: Çay, demli");
    expect(card.textContent).toContain("Cevaplanmadı");
    expect(await seriousViolations()).toEqual([]);
    const cut = await traced([record({ status: "cancelled", input: JSON.stringify(asked) })]);
    expect(cut.$$("[data-asked]").at(-1)!.textContent).toContain("Cevaplanmadı");
    const running = await traced([record({ id: 8, status: "running", ended_at: null, input: JSON.stringify(asked) })]);
    expect(running.$$("[data-asked-card]")).toHaveLength(2);
  });
});

describe("images a tool looked at show in its step", () => {
  const openStep = (r: Awaited<ReturnType<typeof traced>>, tool: string) => {
    click(r.$("[data-tool-trace] > button"));
    click(r.$(`[data-tool="${tool}"] button`));
  };

  it("lays photos out as BlackShard's grid with the pictures the hook carried", async () => {
    const lines = [
      JSON.stringify({ photo_id: "p1", taken_on: "2024-06-01", user_caption: "Rumeli Feneri gün batımında" }),
      JSON.stringify({ photo_id: "p2", taken_on: "2023-09-12", ai_caption: "A lighthouse on a rocky shore" }),
    ].join("\n");
    const r = await traced([record({ id: 5, name: "view_photos", input: JSON.stringify({ photo_ids: ["p1", "p2"] }), result: lines, images: [{ mime: "image/jpeg", width: 800, height: 600 }, { mime: "image/jpeg", width: 600, height: 800 }] })]);
    openStep(r, "view_photos");
    expect(r.$('[data-tool="view_photos"] [data-typed]')).not.toBeNull();
    expect(r.$('[data-tool="view_photos"]')!.textContent).not.toContain("photo_id");
    const figures = r.$$("[data-photo-grid] figure");
    expect(figures.map((f) => f.getAttribute("data-photo"))).toEqual(["shown", "shown"]);
    expect(r.$$("[data-photo-grid] img").map((i) => i.getAttribute("src"))).toEqual(["/api/tool-images/5/0", "/api/tool-images/5/1"]);
    expect(figures[0].textContent).toContain("Rumeli Feneri gün batımında");
    expect(figures[0].textContent).toContain("2024");
    expect(await seriousViolations()).toEqual([]);
  });

  it("keeps every raw result out of a pictured step's details and only under the raw data", async () => {
    const meta = JSON.stringify({ side: "front", width: 1024, height: 1536 }) + "\n" + JSON.stringify({ note: "body" });
    const r = await traced([record({ id: 11, name: "see_own_body", input: JSON.stringify({ side: "front" }), result: meta, images: [{ mime: "image/png", width: 1024, height: 1536 }] })]);
    openStep(r, "see_own_body");
    const step = r.$('[data-tool="see_own_body"]')!;
    expect(step.querySelector("[data-typed]")).not.toBeNull();
    expect(step.querySelector("[data-tool-images] img")!.getAttribute("src")).toBe("/api/tool-images/11/0");
    const shown = [...step.querySelectorAll("[data-typed], [data-tool-images]")].map((e) => e.textContent).join(" ");
    expect(shown).not.toContain("{");
    expect(await seriousViolations()).toEqual([]);
  });

  it("keeps the grid for a photo search even when no picture came with it", async () => {
    const result = JSON.stringify({ photos: [{ photo_id: "p1", user_caption: "Fener", taken_on: "2024-06-01", score: 0.82 }] });
    const r = await traced([record({ id: 6, name: "search_photos", input: JSON.stringify({ query: "lighthouse" }), result })]);
    openStep(r, "search_photos");
    const step = r.$('[data-tool="search_photos"]')!;
    expect(step.querySelectorAll("figure")).toHaveLength(1);
    expect(step.querySelector("figure")!.textContent).toContain("82%");
    expect(step.querySelector("figure img")).toBeNull();
  });

  it("shows what image_view and a screenshot saw as thumbnails that open large", async () => {
    const r = await traced([
      record({ id: 7, name: "image_view", input: JSON.stringify({ path: "/Users/a/fener.png" }), result: "[image]", images: [{ mime: "image/png", width: 1200, height: 800 }, { mime: "image/png", width: null, height: null }] }),
      record({ id: 9, name: "computer", started_at: 5_000, input: JSON.stringify({ action: "screenshot" }), result: "[image]", images: [{ mime: "image/png", width: 1440, height: 900 }] }),
    ]);
    openStep(r, "image_view");
    const shown = r.$$('[data-tool="image_view"] [data-tool-image] img');
    expect(shown.map((i) => i.getAttribute("src"))).toEqual(["/api/tool-images/7/0", "/api/tool-images/7/1"]);
    expect(shown[0].getAttribute("alt")).toMatch(/1\/2$/);
    click(r.$('[data-tool="computer"] button'));
    expect(r.$$('[data-tool="computer"] [data-tool-image] img').map((i) => i.getAttribute("src"))).toEqual(["/api/tool-images/9/0"]);
    expect(await seriousViolations()).toEqual([]);
    click(r.$('[data-tool="image_view"] [data-tool-image] button'));
    expect(await screen.findByRole("dialog")).not.toBeNull();
  });
});
