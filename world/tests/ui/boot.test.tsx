import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { BOOT_FADE_MS, BOOT_MIN_MS, PANEL_READY_EVENT, panelReady, startBoot } from "../../src/boot";
import { httpApi } from "../../src/panel/client";
import { COACH_KEY } from "../../src/panel/status";
import { rig, settle, snapshot } from "./rig";

const root = join(__dirname, "..", "..");

function splash(): HTMLElement {
  const el = document.createElement("div");
  el.id = "boot";
  el.setAttribute("aria-busy", "true");
  document.body.append(el);
  return el;
}

beforeAll(async () => {
  await import("../../src/panel/activity");
  await import("../../src/panel/settings");
});

afterEach(() => {
  vi.useRealTimers();
  document.getElementById("boot")?.remove();
});

describe("the boot splash", () => {
  it("is drawn by index.html itself, before any script, with the world mark and the brand style sheet", () => {
    const html = readFileSync(join(root, "index.html"), "utf8");
    const boot = html.indexOf('<div id="boot"');
    expect(boot).toBeGreaterThan(-1);
    expect(boot).toBeLessThan(html.indexOf("<script"));
    expect(html).toContain('class="boot-mark"');
    expect(html).toContain('role="status"');
    expect(html).toContain('<body class="has-panel">');
    const css = readFileSync(join(root, "src", "ui", "boot.css"), "utf8");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(readFileSync(join(root, "src", "ui", "world.css"), "utf8")).toContain('@import "./boot.css";');
  });

  it("waits for both the first frame and the panel, stays at least the minimum time and then fades out and leaves", () => {
    vi.useFakeTimers();
    const el = splash();
    let now = 100;
    const boot = startBoot(document, { wait: ["scene", "panel"], now: () => now, lang: "tr" });
    expect(el.getAttribute("aria-label")).toBe("Engram World yükleniyor");
    boot.ready("scene");
    vi.advanceTimersByTime(5_000);
    expect(el.classList.contains("boot-out")).toBe(false);
    now = 200;
    window.dispatchEvent(new Event(PANEL_READY_EVENT));
    expect(boot.finished()).toBe(true);
    vi.advanceTimersByTime(BOOT_MIN_MS - 200 - 1);
    expect(el.classList.contains("boot-out")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(el.classList.contains("boot-out")).toBe(true);
    expect(el.getAttribute("aria-busy")).toBe("false");
    expect(el.getAttribute("aria-label")).toBe("Engram World hazır");
    expect(document.getElementById("boot")).not.toBeNull();
    vi.advanceTimersByTime(BOOT_FADE_MS);
    expect(document.getElementById("boot")).toBeNull();
  });

  it("never flashes: when everything is ready late it fades at once, and it gives up after the longest wait", () => {
    vi.useFakeTimers();
    const late = splash();
    startBoot(document, { wait: ["scene"], now: () => 5_000, lang: "en" }).ready("scene");
    vi.advanceTimersByTime(1);
    expect(late.classList.contains("boot-out")).toBe(true);
    vi.advanceTimersByTime(BOOT_FADE_MS);
    const stuck = splash();
    startBoot(document, { wait: ["scene", "panel"], now: () => 5_000, max: 8_000 });
    vi.advanceTimersByTime(2_999);
    expect(stuck.classList.contains("boot-out")).toBe(false);
    vi.advanceTimersByTime(2);
    expect(stuck.classList.contains("boot-out")).toBe(true);
  });

  it("does nothing without a splash in the page", () => {
    const boot = startBoot(document, { wait: ["scene"] });
    expect(boot.finished()).toBe(true);
    expect(() => panelReady(window)).not.toThrow();
  });
});

describe("the panel is never empty", () => {
  it("shows the branded loader while it connects and tells the splash once it has a real screen", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const ready = vi.fn();
    window.addEventListener(PANEL_READY_EVENT, ready);
    let answer: (v: boolean) => void = () => {};
    const r = await rig({ session: () => new Promise<boolean>((res) => (answer = res)) });
    const loader = r.$("[data-booting]")!;
    expect(loader).not.toBeNull();
    expect(loader.querySelector('[role="status"]')!.getAttribute("aria-label")).toBe("Evrene bağlanıyor…");
    expect(ready).not.toHaveBeenCalled();
    await act(async () => answer(false));
    await settle();
    await waitFor(() => expect(r.$("[data-login]")).not.toBeNull());
    expect(r.$("[data-booting]")).toBeNull();
    expect(ready).toHaveBeenCalled();
    window.removeEventListener(PANEL_READY_EVENT, ready);
  });

  it("keeps the loader while the first-run check is still out instead of a blank panel", async () => {
    localStorage.setItem(COACH_KEY, "1");
    let found: (v: null) => void = () => {};
    let answer: (v: boolean) => void = () => {};
    const r = await rig({ connections: [], session: () => new Promise<boolean>((res) => (answer = res)) });
    r.api.setup.mockImplementation(() => new Promise((res) => (found = res)));
    await act(async () => answer(false));
    await settle();
    expect(r.$("[data-booting]")).not.toBeNull();
    await act(async () => found(null));
    await settle();
    expect(r.$("[data-booting]")).toBeNull();
    expect(document.body.textContent).not.toBe("");
  });

  it("shows a skeleton in place of the messages while the chats come back after sign in", async () => {
    localStorage.setItem(COACH_KEY, "1");
    let list: (v: unknown) => void = () => {};
    let answer: (v: boolean) => void = () => {};
    const r = await rig({ session: () => new Promise<boolean>((res) => (answer = res)) });
    r.api.conversations.mockImplementation(() => new Promise((res) => (list = res)));
    const ready = vi.fn();
    window.addEventListener(PANEL_READY_EVENT, ready);
    await act(async () => answer(true));
    await settle();
    expect(r.$("[data-booting]")).toBeNull();
    expect(r.$("[data-loading-messages]")).not.toBeNull();
    expect(ready).not.toHaveBeenCalled();
    r.push(snapshot());
    await settle();
    expect(ready).toHaveBeenCalled();
    window.removeEventListener(PANEL_READY_EVENT, ready);
    expect(r.$("[data-fresh]")).toBeNull();
    await act(async () => list({ conversations: [], total: 0, offset: 0, next_offset: null }));
    await settle();
    expect(r.$("[data-loading-messages]")).toBeNull();
    expect(r.$("[data-fresh]")).not.toBeNull();
  });
});

describe("the session check", () => {
  it("asks a status endpoint that answers 200 for nobody signed in, so nothing is logged as a failed request", async () => {
    const seen: string[] = [];
    const api = httpApi(async (input) => {
      seen.push(String(input));
      return new Response(JSON.stringify({ signed_in: String(input).endsWith("/api/session") && seen.length > 1 }), { status: 200, headers: { "content-type": "application/json" } });
    });
    expect(await api.session()).toBe(false);
    expect(await api.session()).toBe(true);
    expect(seen).toEqual(["/api/session", "/api/session"]);
  });
});
