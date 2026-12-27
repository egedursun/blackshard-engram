import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ActivityPage, ActivityRecord } from "../../src/protocol";
import { shownInput } from "../../src/panel/activity";
import { ApiError, rig, settle, snapshot, text } from "./rig";

const rec = (id: number, over: Partial<ActivityRecord> = {}): ActivityRecord => ({
  id,
  kind: "tool",
  name: "web_search",
  item: "hacker_station",
  actor: "agent",
  source: "chat",
  status: "done",
  forced: false,
  job_id: "job-1",
  started_at: Date.UTC(2026, 11, 23, 9, 0, id),
  ended_at: Date.UTC(2026, 11, 23, 9, 0, id + 4),
  input: '{"query":"deniz feneri"}',
  result: "Bulunan **üç** kaynak.",
  shortened: false,
  ...over,
});

const pageOf = (records: ActivityRecord[], total = records.length, offset = 0, hidden = 0): ActivityPage => ({ total, offset, next_offset: offset + records.length < total ? offset + records.length : null, hidden_idle: hidden, records });

async function opened(page: ActivityPage = pageOf([rec(1), rec(2, { kind: "life", name: "eat", item: "synthesizer_food", source: "self", forced: true })], 45, 0, 3)) {
  const r = await rig();
  r.api.activity.mockResolvedValue(page);
  r.push(snapshot());
  fireEvent.click(screen.getByRole("button", { name: "Etkinlik kaydı" }));
  await waitFor(() => expect(document.querySelector("[data-activity]")).not.toBeNull());
  await settle();
  const win = document.querySelector("[data-activity]") as HTMLElement;
  return { r, win };
}

describe("the activity log window", () => {
  it("opens from the panel header as a window over the world, outside the chat panel", async () => {
    const { r, win } = await opened();
    expect(win).not.toBeNull();
    expect(win.closest("#panel")).toBeNull();
    expect(win.className).toContain("w-[calc(100%-var(--panel-w)-32px)]");
    expect(win.getAttribute("aria-modal")).toBe("false");
    expect(r.$("[data-composer]")).not.toBeNull();
    expect(within(win).getByRole("heading", { name: "Etkinlik kaydı" })).toBeTruthy();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 0, limit: 20 });
    expect([...win.querySelectorAll("[data-record]")].map((e) => e.getAttribute("data-record"))).toEqual(["1", "2"]);
    expect(win.textContent).toContain("1–2 / 45");
    const first = win.querySelector('[data-record="1"]')!;
    expect([first.querySelector("[data-title]")!.textContent, first.querySelector("[data-item]")!.textContent, first.querySelector("[data-tool-id]")]).toEqual(["Web'de aradı: “deniz feneri”", "Hacker istasyonu", null]);
    const life = win.querySelector('[data-record="2"]')!;
    expect([life.querySelector("[data-title]")!.textContent, life.querySelector("[data-item]")!.textContent, life.querySelector("[data-tool-id]")]).toEqual(["Yemek yedi", "Yemek sentezleyici", null]);
    expect(win.textContent).toContain("45 kayıt");
    expect(win.querySelector("[data-idle]")!.textContent).toContain("3 gizli");
    fireEvent.click(screen.getByRole("button", { name: "Etkinlik kaydı" }));
    expect(document.querySelector("[data-activity]")).toBeNull();
  });

  it("filters, sorts, searches, shows pastimes and pages like BlackShard's lists", async () => {
    const { r, win } = await opened();
    fireEvent.click(within(win).getByRole("button", { name: /Filtreler/ }));
    fireEvent.change(within(win).getByRole("combobox", { name: "Tür" }), { target: { value: "life" } });
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 0, limit: 20, kind: "life" });
    fireEvent.change(within(win).getByRole("combobox", { name: "Sıra" }), { target: { value: "longest" } });
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 0, limit: 20, kind: "life", sort: "longest" });
    fireEvent.change(within(win).getByRole("searchbox"), { target: { value: "uyku" } });
    await act(() => new Promise((res) => setTimeout(res, 300)));
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 0, limit: 20, query: "uyku", kind: "life", sort: "longest" });
    fireEvent.click(within(win).getByRole("button", { name: "2" }));
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 20, limit: 20, query: "uyku", kind: "life", sort: "longest" });
    fireEvent.click(within(win).getByRole("button", { name: /Filtreleri temizle/ }));
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 0, limit: 20 });
    fireEvent.click(within(win).getByRole("switch", { name: "Kendiliğinden oyalanmalar" }));
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 0, limit: 20, kind: "leisure", source: "self", forced: false });
  });

  it("shows the whole input and result of a record in BlackShard's code and markdown styles", async () => {
    const { r, win } = await opened();
    r.api.record.mockResolvedValueOnce(rec(1, { input: '{"query":"deniz feneri","limit":5}' }));
    fireEvent.click(win.querySelector('[data-record="1"]')!);
    await settle();
    const detail = win.querySelector('[data-detail="1"]') as HTMLElement;
    expect(r.api.record).toHaveBeenCalledWith(1);
    expect(within(detail).getByRole("heading", { name: "Web'de aradı: “deniz feneri”" })).toBeTruthy();
    expect(detail.querySelector("[data-tool-id]")).toBeNull();
    expect(detail.textContent).not.toContain("web_search");
    expect(detail.textContent).not.toContain("job-1");
    expect(detail.querySelector("[data-readable] [data-fields]")!.textContent).toBe("Aramadeniz feneriSınır5");
    expect(detail.querySelector("pre")).toBeNull();
    fireEvent.click(within(detail).getByRole("button", { name: /Ham veri/ }));
    expect(detail.querySelector("pre code")!.textContent).toContain('"query": "deniz feneri"');
    expect(detail.querySelector("strong")!.textContent).toBe("üç");
    expect(detail.textContent).toContain("Hacker istasyonu");
    expect(detail.textContent).not.toContain("hacker_station");
    expect(detail.textContent).toContain("Sohbet");
  });

  it("colours the raw input and result like BlackShard's code view, folds long values and keeps plain text plain", async () => {
    const { r, win } = await opened();
    const long = "kaynak ".repeat(60).trim();
    r.api.record.mockResolvedValueOnce(rec(1, { input: '{"query":"deniz feneri","limit":5,"exact":false,"since":null}', result: JSON.stringify({ hits: { total: 1 }, text: long }) }));
    fireEvent.click(win.querySelector('[data-record="1"]')!);
    await settle();
    const detail = win.querySelector('[data-detail="1"]') as HTMLElement;
    expect(detail.querySelector("[data-json-block]")).toBeNull();
    fireEvent.click(within(detail).getByRole("button", { name: /Ham veri/ }));
    const raw = detail.querySelector("[data-json-block]") as HTMLElement;
    const [input, result] = [...raw.querySelectorAll<HTMLElement>("[data-json]")];
    const of = (root: Element, cls: string) => [...root.querySelectorAll(`span.${cls}`)].map((n) => n.textContent);
    expect(of(input, "text-code-key")).toEqual(['"query"', '"limit"', '"exact"', '"since"']);
    expect(of(input, "text-code-string")).toEqual(['"deniz feneri"']);
    expect(of(input, "text-code-number")).toEqual(["5"]);
    expect(of(input, "text-code-boolean")).toEqual(["false"]);
    expect(of(input, "text-code-null")).toEqual(["null"]);
    expect(of(result, "text-code-number")).toEqual(["1"]);
    expect(result.querySelector('[data-json-long="closed"]')!.textContent).not.toContain(long);
    fireEvent.click(within(result).getByRole("button", { name: /karakter daha göster/ }));
    expect(result.querySelector('[data-json-long="open"]')!.textContent).toContain(long);
    expect(within(raw).getByRole("button", { name: "Kopyala" })).toBeTruthy();
    r.api.record.mockResolvedValueOnce(rec(2, { kind: "tool", input: '{"query":"uyku"}', result: "Bulunan **üç** kaynak." }));
    fireEvent.click(win.querySelector('[data-record="2"]')!);
    await settle();
    const second = win.querySelector('[data-detail="2"]') as HTMLElement;
    fireEvent.click(within(second).getByRole("button", { name: /Ham veri/ }));
    expect(second.querySelector("[data-json-block] [data-json-plain]")!.textContent).toBe("Bulunan **üç** kaynak.");
    expect(second.querySelector("[data-json-block] [data-json-plain] span")).toBeNull();
  });

  it("groups the list under one heading per day, sums it up until a record is picked, and tells each record as a sentence", async () => {
    const day = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const recs = [
      rec(1, { started_at: day(23, 10), ended_at: day(23, 10) + 4000 }),
      rec(2, { kind: "life", name: "shower", item: "shower", status: "running", started_at: day(23, 9), ended_at: null, input: '{"type":"shower"}', result: null }),
      rec(3, { name: "find_people", item: "hologram", actor: "robot", status: "denied", started_at: day(22, 21), ended_at: day(22, 21) + 2000, input: '{"query":"Ayşe"}' }),
    ];
    const { win } = await opened(pageOf(recs));
    const days = [...win.querySelectorAll("[data-day]")];
    expect(days.map((d) => d.querySelectorAll("[data-record]").length)).toEqual([2, 1]);
    expect(days[0].querySelector("[data-day-header]")!.textContent).toContain("2 kayıt");
    expect(win.querySelector('[data-record="2"] [data-title]')!.textContent).toBe("Duş alıyor");
    expect(win.querySelector('[data-record="2"] [data-status-chip="running"]')).not.toBeNull();
    expect(win.querySelector('[data-record="3"] [data-title]')!.textContent).toBe("Bir robot kişilerde aradı: “Ayşe”");
    expect(win.querySelector('[data-record="3"] [data-status-chip="denied"]')!.textContent).toBe("Reddedildi");
    expect(win.querySelector('[data-record="1"] [data-status-chip]')).toBeNull();
    expect(win.querySelector('[data-record="1"]')!.textContent).toContain("Komuta");
    const overview = win.querySelector("[data-overview]")!;
    expect(overview.textContent).toContain("Bu listede");
    expect(overview.textContent).toContain("1 hata ya da ret");
  });

  it("shows the input without index names and with nested queries read out as words", () => {
    expect(JSON.parse(shownInput('{"index":"deniz-text","_source":["a"],"query":{"bool":{"must":[{"match":{"content":"Kapadokya balon"}}]}},"size":5}')!)).toEqual({ query: "Kapadokya balon", size: 5 });
    expect(shownInput("düz metin")).toBe("düz metin");
  });

  it("says when there is nothing yet, and clears the log after asking", async () => {
    const { r, win } = await opened(pageOf([]));
    expect(win.querySelector("[data-empty]")!.textContent).toContain("Henüz kayıt yok");
    fireEvent.keyDown(within(win).getByRole("button", { name: "Diğer işlemler" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Kaydı sil/ }));
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("BlackShard'daki hafızayı etkilemez");
    r.api.clearActivity.mockResolvedValueOnce({ deleted: 12 });
    fireEvent.click(within(ask).getByRole("button", { name: "Kaydı sil" }));
    await settle();
    expect(r.api.clearActivity).toHaveBeenCalled();
    expect(document.querySelector("[data-toast]")!.textContent).toContain("12 kayıt silindi");
  });

  it("keeps the clear dialog open with the reason when clearing the log fails", async () => {
    const { r, win } = await opened(pageOf([]));
    fireEvent.keyDown(within(win).getByRole("button", { name: "Diğer işlemler" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Kaydı sil/ }));
    const ask = await screen.findByRole("alertdialog");
    r.api.clearActivity.mockRejectedValueOnce(new ApiError(500, text("storage", "Kayıt yazılamadı.")));
    fireEvent.click(within(ask).getByRole("button", { name: "Kaydı sil" }));
    await settle();
    expect(screen.getByRole("alertdialog")).toBe(ask);
    expect(within(ask).getByRole("alert").textContent).toBe("Kayıt yazılamadı.");
    expect(document.querySelector("[data-toast]")).toBeNull();
    r.api.clearActivity.mockResolvedValueOnce({ deleted: 3 });
    fireEvent.click(within(ask).getByRole("button", { name: "Kaydı sil" }));
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.querySelector("[data-toast]")!.textContent).toContain("3 kayıt silindi");
  });

  it("offers Clear in the list when the filters match nothing, and keeps the overview in the detail pane", async () => {
    const { r, win } = await opened();
    r.api.activity.mockResolvedValue(pageOf([]));
    fireEvent.click(within(win).getByRole("button", { name: /Filtreler/ }));
    fireEvent.change(within(win).getByRole("combobox", { name: "Tür" }), { target: { value: "life" } });
    await settle();
    const empty = win.querySelector("[data-list-empty]") as HTMLElement;
    expect(empty.textContent).toContain("Bu filtrelerle kayıt yok");
    expect(win.querySelector("[data-overview]")).not.toBeNull();
    expect(win.querySelectorAll("[data-empty]")).toHaveLength(1);
    r.api.activity.mockResolvedValue(pageOf([rec(1)]));
    fireEvent.click(within(empty).getByRole("button", { name: /Filtreleri temizle/ }));
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith({ offset: 0, limit: 20 });
    expect(win.querySelector("[data-list-empty]")).toBeNull();
  });

  it("marks what a robot did with the robot room's people icon in brand pink, never a raw amber", async () => {
    const { win } = await opened(pageOf([rec(1, { actor: "robot" })]));
    const mark = win.querySelector('[data-record="1"]')!.closest("li")!.querySelector("[data-robot-mark]")!;
    expect(mark.className).toContain("text-brand-pink");
    expect(win.innerHTML).not.toMatch(/amber-/);
  });

  it("shows a chore handed to a robot as one robot row naming the robot, the engram who asked, the item and room, and counts it as robot work", async () => {
    const handed = rec(7, { kind: "chore", name: "dishes", item: "kitchen_sink", actor: "robot", source: "chat", status: "done", input: '{"type":"dishes","robot":true,"bay":2}', result: '{"status":"done","affects":"none","robot":true,"bay":2}' });
    const own = rec(8, { kind: "chore", name: "sweep", item: "cleaning_closet", actor: "agent", source: "chat", status: "done", input: '{"type":"sweep"}', result: '{"status":"done","affects":"none"}' });
    const helper = rec(9, { actor: "robot", source: "helper", robot_title: "Kaynak robotu" });
    const { r, win } = await opened(pageOf([handed, own, helper]));
    expect(win.querySelector('[data-record="7"] [data-title]')!.textContent).toBe("Bulaşığı robota verdi · “Robot 3” yıkadı");
    expect(win.querySelector('[data-record="7"]')!.closest("li")!.querySelector("[data-robot-mark]")).not.toBeNull();
    expect(win.querySelector('[data-record="9"] [data-title]')!.textContent).toBe("“Kaynak robotu” web'de aradı: “deniz feneri”");
    const stats = win.querySelector("[data-overview-stats]")!.textContent!;
    expect(stats).toContain("Ev işi1");
    expect(stats).toContain("Robot işi2");
    expect(stats).toContain("Araç kullanımı0");
    r.api.record.mockResolvedValueOnce(handed);
    fireEvent.click(win.querySelector('[data-record="7"]')!);
    await settle();
    const detail = win.querySelector('[data-detail="7"]') as HTMLElement;
    expect(within(detail).getByRole("heading", { name: "Bulaşığı robota verdi · “Robot 3” yıkadı" })).toBeTruthy();
    expect(detail.querySelector("[data-robot-badge]")).not.toBeNull();
    const facts = detail.querySelector("[data-facts]")!.textContent!;
    expect(facts).toContain("Robot 3");
    expect(facts).toContain("Engram istedi · Sohbet");
    expect(facts).toContain("Evye");
    expect(facts).toContain("Salon");
  });

  it("closes with Escape and keeps every life setting in the one settings dialog", async () => {
    const { r } = await opened();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector("[data-activity]")).toBeNull();
    expect(document.querySelector(".ew-dock, .ew-window, [data-open]")).toBeNull();
    act(() => r.c.openSettings("life"));
    await settle();
    expect(screen.getByRole("dialog").querySelector("[data-settings]")).not.toBeNull();
  });
});

describe("the activity log when the server can't be read", () => {
  it("says why in plain sight and what to do, for the list and for a record, with a retry", async () => {
    const r = await rig();
    r.api.activity.mockRejectedValue(new TypeError("fetch failed"));
    r.push(snapshot());
    fireEvent.click(screen.getByRole("button", { name: "Etkinlik kaydı" }));
    await waitFor(() => expect(document.querySelector("[data-activity] [role=alert]")).not.toBeNull());
    const alert = () => document.querySelector("[data-activity] [role=alert]") as HTMLElement;
    expect(alert().textContent).toContain("Kayıt yüklenemedi");
    expect(alert().textContent).toContain("Uygulamanın açık olduğuna bak, sonra yeniden dene.");
    expect(alert().querySelector("details")).toBeNull();
    r.api.activity.mockResolvedValue(pageOf([rec(1)]));
    r.api.record.mockRejectedValue(new TypeError("fetch failed"));
    await act(async () => fireEvent.click(within(alert()).getByRole("button")));
    await settle();
    await act(async () => fireEvent.click(document.querySelector('[data-record="1"]')!.closest("button")!));
    await settle();
    expect(alert().textContent).toContain("Kayıt açılamadı");
    expect(alert().textContent).toContain("Evren sunucusuna ulaşılamadı.");
    expect(alert().querySelector("details")).toBeNull();
  });
});
