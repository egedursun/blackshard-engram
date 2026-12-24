import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SPLIT_KEY } from "../../src/panel/activity";
import { keysOf, matchShortcut } from "../../src/panel/shortcuts";
import { COACH_KEY } from "../../src/panel/status";
import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot } from "./rig";

const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) => fireEvent.keyDown(target, { key, ...init });

const records = [
  { id: 1, kind: "tool", name: "web_search", item: "hacker_station", actor: "agent", source: "chat", status: "done", forced: false, job_id: "j", started_at: 1_000, ended_at: 2_000, input: '{"query":"bir"}', result: "tamam", shortened: false },
  { id: 2, kind: "life", name: "eat", item: "synthesizer_food", actor: "agent", source: "self", status: "done", forced: false, job_id: null, started_at: 3_000, ended_at: 4_000, input: "{}", result: null, shortened: false },
];

async function activity() {
  localStorage.setItem(COACH_KEY, "1");
  const r = await rig();
  r.api.activity.mockResolvedValue({ total: 2, offset: 0, next_offset: null, hidden_idle: 0, records });
  r.api.record.mockImplementation(async (id: number) => records.find((x) => x.id === id));
  r.push(snapshot());
  press("L", { ctrlKey: true, shiftKey: true });
  await waitFor(() => expect(document.querySelector("[data-activity]")).not.toBeNull());
  await settle();
  return { r, win: document.querySelector("[data-activity]") as HTMLElement };
}

describe("keyboard shortcuts", () => {
  it("matches each shortcut and ignores the bare keys while typing", () => {
    const input = document.createElement("textarea");
    expect(matchShortcut({ key: "O", metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, target: document.body }, false)).toBe("newChat");
    expect(matchShortcut({ key: "k", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, target: document.body }, true)).toBe("search");
    expect(matchShortcut({ key: ",", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, target: input }, true)).toBe("settings");
    expect(matchShortcut({ key: "/", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: document.body }, true)).toBe("focus");
    expect(matchShortcut({ key: "/", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: input }, true)).toBeNull();
    expect(matchShortcut({ key: "?", metaKey: false, ctrlKey: false, shiftKey: true, altKey: false, target: input }, true)).toBeNull();
    expect(keysOf("newChat", true)).toEqual(["⌘", "⇧", "O"]);
    expect(keysOf("settings", false)).toEqual(["Ctrl", ","]);
  });

  it("starts a new chat, focuses the composer, opens settings and the activity log, and stops the answer", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ messages: [msg({ message_id: 1, text: "selam" })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 1, stopping: false }, queued: [] } }));
    press("/");
    expect(document.activeElement).toBe(r.$("[data-composer] textarea"));
    press(".", { ctrlKey: true });
    expect(r.sent.at(-1)).toEqual({ type: "stop", conversation_id: 1 });
    await act(async () => {
      press("O", { ctrlKey: true, shiftKey: true });
    });
    await settle();
    expect(r.c.state.selected).toBeNull();
    expect(r.$("[data-fresh]")).not.toBeNull();
    press(",", { ctrlKey: true });
    expect(r.c.ui.settingsOpen).toBe(true);
    act(() => r.c.closeSettings());
    press("L", { ctrlKey: true, shiftKey: true });
    expect(r.c.ui.activityOpen).toBe(true);
  });

  it("shows the shortcuts sheet with '?' and from the header button, with the keys in tooltips", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot());
    press("?", { shiftKey: true });
    const sheet = await screen.findByRole("dialog");
    expect(sheet.querySelector("[data-shortcuts]")!.textContent).toContain("Yeni sohbet");
    expect(sheet.textContent).toContain("Etkinlik kaydını aç ya da kapat");
    expect(await seriousViolations(sheet)).toEqual([]);
    fireEvent.keyDown(sheet, { key: "Escape" });
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(r.$('[data-action="shortcuts"]')!);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});

describe("the activity window by keyboard", () => {
  it("moves with the arrow keys, opens the detail with Enter and steps back with Escape", async () => {
    const { r, win } = await activity();
    const list = win.querySelector("ul[aria-label]") as HTMLElement;
    const first = win.querySelector('[data-record="1"]')!.closest("button")!;
    first.focus();
    press("ArrowDown", {}, first);
    await settle();
    expect(r.api.record).toHaveBeenLastCalledWith(1);
    press("ArrowDown", {}, list);
    await settle();
    expect(r.api.record).toHaveBeenLastCalledWith(2);
    expect(win.querySelector("[data-detail]")!.getAttribute("data-detail")).toBe("2");
    press("Enter", {}, list);
    expect(document.activeElement).toBe(win.querySelector("[data-detail-region]"));
    press("Escape", {}, document.activeElement!);
    expect(document.querySelector("[data-activity]")).not.toBeNull();
    expect(win.contains(document.activeElement)).toBe(true);
    press("Escape");
    expect(document.querySelector("[data-activity]")).toBeNull();
  });

  it("resizes the list with the keyboard and remembers the width", async () => {
    const { win } = await activity();
    const bar = within(win).getByRole("separator", { name: "Liste genişliği" });
    const before = Number(bar.getAttribute("aria-valuenow"));
    press("ArrowRight", {}, bar);
    expect(Number(bar.getAttribute("aria-valuenow"))).toBe(before + 16);
    expect(localStorage.getItem(SPLIT_KEY)).toBe(String(before + 16));
    press("End", {}, bar);
    expect(bar.getAttribute("aria-valuenow")).toBe("640");
  });

  it("filters by what the agent did and by item, never covers the chat panel and has no serious violations", async () => {
    const { r, win } = await activity();
    expect(win.closest("#panel")).toBeNull();
    expect(win.querySelector('[data-record="1"] [data-title]')!.textContent).toBe("Web'de aradı: “bir”");
    fireEvent.click(within(win).getByRole("button", { name: /Filtreler/ }));
    fireEvent.change(within(win).getByRole("combobox", { name: "Ne yaptı" }), { target: { value: "web_search" } });
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith(expect.objectContaining({ names: ["web_search"] }));
    fireEvent.change(within(win).getByRole("combobox", { name: "Eşya" }), { target: { value: "hacker_station" } });
    await settle();
    expect(r.api.activity).toHaveBeenLastCalledWith(expect.objectContaining({ names: ["web_search"], items: ["hacker_station"] }));
    expect([...within(win).getByRole("combobox", { name: "Ne yaptı" }).querySelectorAll("option")].map((o) => o.textContent)).not.toContain("web_search");
    expect(await seriousViolations(win)).toEqual([]);
  });

  it("narrows the time with quick presets and BlackShard's date picker, and clears them", async () => {
    const { r, win } = await activity();
    fireEvent.click(within(win).getByRole("button", { name: /Filtreler/ }));
    const presets = within(win).getByRole("group", { name: "Zaman aralığı" });
    expect([...presets.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Son 1 saat", "Bugün", "Dün", "Son 7 gün"]);
    fireEvent.click(within(presets).getByRole("button", { name: "Dün" }));
    await settle();
    const q = r.api.activity.mock.calls.at(-1)![0];
    expect(q.from).toBeTruthy();
    expect(q.to).toBeTruthy();
    expect(new Date(q.to).getTime() - new Date(q.from).getTime()).toBeLessThan(86_400_000);
    expect(within(presets).getByRole("button", { name: "Dün" }).getAttribute("aria-pressed")).toBe("true");
    expect(win.querySelector('input[type="datetime-local"]')).toBeNull();
    fireEvent.click(within(win).getByRole("button", { name: /^Bitiş:/ }));
    const picker = await screen.findByRole("dialog", { name: "Bitiş" });
    expect(within(picker).getByRole("grid").querySelectorAll('[role="row"]').length).toBeGreaterThan(3);
    fireEvent.click(within(presets).getByRole("button", { name: "Dün" }));
    await settle();
    const cleared = r.api.activity.mock.calls.at(-1)![0];
    expect(cleared.from).toBeUndefined();
    expect(cleared.to).toBeUndefined();
  });
});
