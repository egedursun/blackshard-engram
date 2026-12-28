import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { httpApi } from "../../src/panel/client";
import { SIDE_PANEL_CLASS } from "../../src/ui/side-panel";
import { msg, rig, settle, snapshot, text, type Rig } from "./rig";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const NEEDS = {
  needs: [
    { need: "hunger", minutes: 480, value: 72 },
    { need: "energy", minutes: 960, value: 8.4 },
  ],
  needs_open: true,
  forced_below: 10,
  leisure: true,
  leisure_gap_min: 1,
  leisure_gap_max: 3,
  life_limits: { minutes_min: 10, minutes_max: 10080, forced_below_max: 24, gap_min: 1, gap_max: 60 },
};

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function sendDraft(r: Rig, value: string) {
  act(() => {
    r.c.setDraft(value);
    r.c.send(false);
  });
}

function names(el: Element): string[] {
  return [...el.querySelectorAll("button, [role=button], [role=menuitem]")].map((b) => `${b.getAttribute("aria-label") ?? ""} ${b.textContent ?? ""} ${b.getAttribute("data-action") ?? ""}`.trim());
}

const EDITING = /düzenle|yeniden (oluştur|yaz|üret)|edit|regenerat|rewrite/i;

afterEach(() => {
  delete (document as { hidden?: boolean }).hidden;
  vi.unstubAllGlobals();
});

describe("the screen around the panel (spec 9.1, 15, 16.4)", () => {
  it("keeps the chat panel docked on the right with the world filling the rest and no way to close it", async () => {
    const r = await rig({ messages: [msg({ message_id: 5, role: "person", text: "selam" })] });
    r.push(snapshot());
    const panel = r.$("#panel")!;
    expect(panel.tagName).toBe("ASIDE");
    expect(panel.parentElement).toBe(document.body);
    expect(panel.className).toBe(SIDE_PANEL_CLASS);
    for (const c of ["fixed", "inset-y-0", "right-0", "w-[var(--panel-w)]"]) expect(panel.classList.contains(c)).toBe(true);
    expect(document.body.classList.contains("has-panel")).toBe(true);
    const css = readFileSync(join(root, "src", "ui", "world.css"), "utf8");
    expect(css).toMatch(/body\.has-panel #world \{\s*width: calc\(100% - var\(--panel-w\)\);\s*\}/);
    expect(css).toMatch(/#world \{\s*position: fixed;\s*inset: 0 auto 0 0;/);
    expect(names(panel).filter((n) => /kapat|close|gizle|hide|collapse|daralt/i.test(n))).toEqual([]);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(r.$('[data-action="settings"]')!);
    await settle();
    expect((await screen.findByRole("dialog")).closest("#panel")).toBeNull();
    act(() => r.c.closeSettings());
    await settle();
    expect(r.c.ui.settingsOpen).toBe(false);
    expect(r.$("#panel")).toBe(panel);
    expect(panel.isConnected).toBe(true);
    expect(r.$("[data-composer]")).not.toBeNull();
  });

  it("tells the server when the screen is hidden and when it is shown again", async () => {
    const r = await rig();
    r.push(snapshot());
    const before = r.sent.length;
    setHidden(true);
    expect(r.sent.slice(before)).toEqual([{ type: "visibility", visible: false }]);
    setHidden(false);
    expect(r.sent.slice(before)).toEqual([
      { type: "visibility", visible: false },
      { type: "visibility", visible: true },
    ]);
  });

  it("shows every need value as a number out of 100 on the needs tab", async () => {
    const r = await rig({ settings: NEEDS });
    r.push(snapshot());
    act(() => r.c.openSettings("needs"));
    await settle();
    const dialog = await screen.findByRole("dialog");
    const meters = within(dialog).getAllByRole("meter");
    expect(meters.map((m) => m.getAttribute("aria-valuenow"))).toEqual(["72", "8"]);
    expect(meters.map((m) => [m.getAttribute("aria-valuemin"), m.getAttribute("aria-valuemax")])).toEqual([
      ["0", "100"],
      ["0", "100"],
    ]);
    const shown = [...dialog.querySelectorAll("[data-need-row]")].map((e) => e.textContent?.match(/(\d+)\s*\/\s*100/)?.[1]);
    expect(shown).toEqual(["72", "8"]);
    expect([...dialog.querySelectorAll("[data-need-meter]")].map((e) => e.getAttribute("data-need-meter"))).toEqual(["ok", "low"]);
  });

  it("asks for notification permission once, on the first message sent", async () => {
    const ask = vi.fn();
    const r = await rig({ deps: { askPermission: ask } });
    r.push(snapshot());
    expect(ask).not.toHaveBeenCalled();
    sendDraft(r, "ilk");
    expect(ask).toHaveBeenCalledTimes(1);
    sendDraft(r, "ikinci");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(r.sent.filter((m) => (m as { type: string }).type === "send")).toHaveLength(2);
  });

  it("asks the browser's Notification API for permission when it has not been decided yet", async () => {
    const requestPermission = vi.fn(async () => "granted");
    const N = Object.assign(vi.fn(), { permission: "default", requestPermission });
    vi.stubGlobal("Notification", N);
    (window as unknown as { Notification: unknown }).Notification = N;
    const r = await rig({ deps: { askPermission: undefined } });
    r.push(snapshot());
    sendDraft(r, "selam");
    expect(requestPermission).toHaveBeenCalledTimes(1);
    sendDraft(r, "yine");
    expect(requestPermission).toHaveBeenCalledTimes(1);
    N.permission = "granted";
    const again = await rig({ deps: { askPermission: undefined } });
    again.push(snapshot());
    sendDraft(again, "selam");
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("never edits a sent message in place and offers Regenerate only on the newest finished answer; edit again only copies the text into the composer", async () => {
    const r = await rig({
      messages: [
        msg({ message_id: 5, seq: 1, role: "person", text: "selam" }),
        msg({ message_id: 6, seq: 2, role: "agent", text: "merhaba" }),
        msg({ message_id: 7, seq: 3, role: "agent", status: "error", error: { error: text("chat_model_error", "Model bir hata verdi."), detail: "x", retry: true, next_try_at: null } }),
      ],
    });
    r.push(snapshot());
    const rows = [5, 6, 7].map((id) => document.querySelector(`li[data-id="${id}"]`) as HTMLElement);
    expect(rows.every(Boolean)).toBe(true);
    for (const row of rows) {
      expect(names(row).filter((n) => EDITING.test(n) && !/^yeniden düzenle$/i.test(n))).toEqual([]);
      expect(row.querySelector("textarea, input, [contenteditable=true]")).toBeNull();
    }
    expect(names(rows[0]).some((n) => /yeniden dene/i.test(n))).toBe(false);
    expect(names(rows[1]).some((n) => /yeniden dene/i.test(n))).toBe(false);
    expect(names(rows[2]).some((n) => /yeniden dene/i.test(n))).toBe(true);
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Yeniden düzenle" }));
    await settle();
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).value).toBe("selam");
    expect(rows[0].textContent).toContain("selam");
    expect(r.c.message(5)!.text).toBe("selam");
    expect(r.c.message(5)!.status).toBe("done");
    const api = httpApi(undefined, "");
    expect(Object.keys(api).filter((k) => /message/i.test(k))).toEqual(["messages"]);
    expect(Object.keys(api).filter((k) => EDITING.test(k))).toEqual(["editConnection"]);
  });
});
