import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, waitFor } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COACH_KEY } from "../../src/panel/status";
import { attachControls, type Controls } from "../../src/scene/camera";
import { ROOM_MARGIN, fadeOf, roomBelow } from "../../src/ui/scroll-fit";
import { seriousViolations } from "./axe";
import { rig, snapshot } from "./rig";
import { EXEMPT, posixRelative, underSrc } from "../posix-path";

// jsdom has no layout, so the test gives every ScrollFit list a place on screen and a content height: its top edge sits
// at TOP, each row is ROW pixels tall, and what it shows is its content cut at the max-height it set for itself.
const TOP = 150;
const ROW = 30;
const SHORT = 420;
const H = 3_600_000;

const needs = ["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"].map((need) => ({ need, value: 60, tr: "İyiyim", en: "I'm fine" }));
const agent = { actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: null, title: null };

function backlog(now: number, n: number) {
  return Array.from({ length: n }, (_, i) => ({ chore: `chore_${String(i).padStart(2, "0")}`, since: now - (11 * H - i * 60_000), stages: [now - 11 * H, now - 5 * H, now + 9 * H], done: i === 2 ? 8 : 0 }));
}

function robots(n: number) {
  return { robots: Array.from({ length: n }, (_, i) => ({ index: i, dock: `dock-${i}`, ready_at: Date.now() + H, legs: [] })), frozen_at: null, quiet: false };
}

function rows(el: HTMLElement): number {
  return el.querySelectorAll("li, [data-scroll-sticky], [data-chores-none]").length;
}

let restore: (() => void)[] = [];

function fakeLayout() {
  const proto = window.HTMLElement.prototype;
  const rect = vi.spyOn(proto, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const top = this.hasAttribute("data-scroll-fit") ? TOP : 0;
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  const size = (name: "scrollHeight" | "clientHeight") => {
    const before = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, {
      configurable: true,
      get(this: HTMLElement) {
        if (!this.hasAttribute("data-scroll-fit")) return 0;
        const full = rows(this) * ROW;
        if (name === "scrollHeight") return full;
        const cap = parseFloat(this.style.maxHeight);
        return Number.isFinite(cap) ? Math.min(full, cap) : full;
      },
    });
    return () => (before ? Object.defineProperty(proto, name, before) : delete (proto as unknown as Record<string, unknown>)[name]);
  };
  restore = [() => rect.mockRestore(), size("scrollHeight"), size("clientHeight")];
}

function setHeight(h: number) {
  Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: h });
}

async function openChores(lang: "tr" | "en" = "en", chores = 30, mops = 6) {
  localStorage.setItem(COACH_KEY, "1");
  const r = await rig();
  act(() => r.c.setLang(lang));
  r.push(snapshot({ actors: [agent], needs: { open: true, at: 0, needs }, chores: { chores: backlog(Date.now(), chores) }, mops: robots(mops) }));
  const box = () => document.querySelector("[data-status-card] [data-chores]") as HTMLElement;
  await waitFor(() => expect(box()).not.toBeNull());
  fireEvent.mouseEnter(box());
  const list = box().querySelector<HTMLElement>("[data-chores-scroll]")!;
  expect(list).not.toBeNull();
  return { r, box, list };
}

describe("the chores popover fits a short window and scrolls", () => {
  beforeEach(() => {
    setHeight(SHORT);
    fakeLayout();
  });
  afterEach(() => {
    for (const undo of restore.splice(0)) undo();
    setHeight(768);
  });

  it("caps itself to the room under the badge, keeps every row, and scrolls with fades and sticky section headers", async () => {
    const { box, list } = await openChores();
    const cap = parseFloat(list.style.maxHeight);
    expect(cap).toBe(SHORT - TOP - ROOM_MARGIN - 6);
    expect(TOP + cap + 6).toBeLessThanOrEqual(SHORT - ROOM_MARGIN);
    expect(box().querySelectorAll("[data-chores-due] [data-chore-row]")).toHaveLength(30);
    expect(box().querySelectorAll("[data-mops] [data-mop-row]")).toHaveLength(6);
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    for (const name of ["overflow-y-auto", "overscroll-contain", "scrollbar-thin", "scroll-fade"]) expect(list.classList.contains(name)).toBe(true);
    expect(list.getAttribute("data-fade")).toBe("bottom");
    expect(list.tabIndex).toBe(0);

    const heads = [...list.querySelectorAll<HTMLElement>("[data-scroll-sticky]")];
    expect(heads.map((h) => h.closest("section")!.getAttribute("data-chores-section"))).toEqual(["due", "mops"]);
    for (const h of heads) {
      expect(h.classList.contains("sticky")).toBe(true);
      expect(h.classList.contains("top-0")).toBe(true);
      expect(h.classList.contains("bg-popover")).toBe(true);
    }

    list.scrollTop = 200;
    fireEvent.scroll(list);
    expect(list.getAttribute("data-fade")).toBe("both");
    list.scrollTop = list.scrollHeight - list.clientHeight;
    fireEvent.scroll(list);
    expect(list.getAttribute("data-fade")).toBe("top");

    // Measured mid-slide, the list re-measures once its entrance animation ends.
    list.getBoundingClientRect = () => ({ top: TOP + 12 }) as DOMRect;
    act(() => {
      window.dispatchEvent(new Event("animationend"));
    });
    expect(parseFloat(list.style.maxHeight)).toBe(SHORT - TOP - 12 - ROOM_MARGIN - 6);
    delete (list as unknown as Record<string, unknown>).getBoundingClientRect;

    act(() => {
      setHeight(700);
      window.dispatchEvent(new Event("resize"));
    });
    expect(parseFloat(list.style.maxHeight)).toBe(700 - TOP - ROOM_MARGIN - 6);
    expect(await seriousViolations(box())).toEqual([]);
  });

  it("shows coming-up chores under their own sticky header and stays open while the keyboard moves into the list", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    const now = Date.now();
    r.push(snapshot({ actors: [agent], chores: { chores: [...backlog(now, 20), { chore: "dust", since: now + 5 * H, stages: [now + 5 * H, now + 29 * H, now + 53 * H] }] }, mops: robots(6) }));
    const box = () => document.querySelector("[data-status-card] [data-chores]") as HTMLElement;
    await waitFor(() => expect(box()).not.toBeNull());
    const button = box().querySelector("button")!;
    act(() => button.focus());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const list = box().querySelector<HTMLElement>("[data-chores-scroll]")!;
    expect([...list.querySelectorAll("[data-scroll-sticky]")].map((h) => h.closest("section")!.getAttribute("data-chores-section"))).toEqual(["due", "upcoming", "mops"]);
    act(() => list.focus());
    expect(document.activeElement).toBe(list);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(list, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("never cuts a row's text off: every label and status wraps, and a mop robot's status sits whole under its name", async () => {
    const { box } = await openChores("tr");
    const pop = box().querySelector<HTMLElement>("[data-chores-scroll]")!;
    const CUT = /^(?:truncate|text-ellipsis|text-clip|whitespace-nowrap|text-nowrap|line-clamp-\d+|overflow-hidden|overflow-x-hidden)$/;
    for (const el of [pop, ...pop.querySelectorAll<HTMLElement>("*")]) {
      expect([...el.classList].filter((c) => CUT.test(c)), el.outerHTML.slice(0, 120)).toEqual([]);
      expect(el.textContent ?? "").not.toMatch(/…|\.\.\.$/);
    }
    const rows = [...pop.querySelectorAll<HTMLElement>("[data-mop-row]")];
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.querySelector("[data-mop-name]")!.textContent).toMatch(/^Paspas robotu \d$/);
      expect(row.querySelector("[data-mop-status]")!.textContent).toBe("yuvasında şarj oluyor");
      expect(row.querySelector("[data-mop-status]")!.className).toContain("[overflow-wrap:anywhere]");
    }
    const source = readFileSync(join(__dirname, "..", "..", "src", "ui", "chores.tsx"), "utf8");
    expect(source).not.toMatch(/\b(?:truncate|text-ellipsis|whitespace-nowrap|text-nowrap|line-clamp-\d)\b/);
  });

  it("does not scroll or take a tab stop when everything fits", async () => {
    const { list } = await openChores("tr", 2, 0);
    expect(list.getAttribute("data-fade")).toBe("none");
    expect(list.hasAttribute("tabindex")).toBe(false);
  });

  it("caps the open needs list on the status card the same way", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ actors: [agent], needs: { open: true, at: 0, needs } }));
    await waitFor(() => expect(document.querySelector("[data-needs]")).not.toBeNull());
    fireEvent.click(document.querySelector("[data-needs] button")!);
    const list = document.querySelector<HTMLElement>("[data-needs-scroll]")!;
    expect(parseFloat(list.style.maxHeight)).toBe(SHORT - TOP - ROOM_MARGIN - 12);
    expect(list.querySelectorAll("[data-need-row]")).toHaveLength(7);
  });
});

describe("wheel events over a floating list stay away from the world camera", () => {
  beforeEach(() => {
    setHeight(SHORT);
    fakeLayout();
  });
  afterEach(() => {
    for (const undo of restore.splice(0)) undo();
    setHeight(768);
  });

  it("the canvas never sees a wheel turned over the chores list, while a wheel on the canvas still zooms", async () => {
    const canvas = document.createElement("canvas");
    canvas.id = "world";
    document.body.appendChild(canvas);
    const controls: Controls = { view: { target: new THREE.Vector3(), width: 20 }, follow: false, dispose: () => {} };
    attachControls(canvas, controls, { max: () => 100, aspect: () => 1.5, clamp: () => {} }, () => {});
    const onCanvas = vi.fn();
    canvas.addEventListener("wheel", onCanvas);
    const onWindow = vi.fn();
    window.addEventListener("wheel", onWindow);
    try {
      const { list } = await openChores();
      const row = list.querySelector<HTMLElement>("[data-mop-row]")!;
      for (const target of [list, row]) {
        const e = new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true });
        target.dispatchEvent(e);
        expect(e.defaultPrevented).toBe(false);
      }
      expect(onCanvas).not.toHaveBeenCalled();
      expect(onWindow).not.toHaveBeenCalled();
      expect(controls.view.width).toBe(20);

      // The list is hit-testable: the nearest pointer-events rule above it lets the pointer land on it, so the browser
      // aims a wheel there at the list and never at the canvas painted underneath.
      let el: HTMLElement | null = list;
      let rule: string | null = null;
      while (el && !rule) {
        rule = [...el.classList].find((c) => c === "pointer-events-auto" || c === "pointer-events-none") ?? null;
        el = el.parentElement;
      }
      expect(rule).toBe("pointer-events-auto");

      canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }));
      expect(onCanvas).toHaveBeenCalledTimes(1);
      expect(controls.view.width).toBeGreaterThan(20);
    } finally {
      window.removeEventListener("wheel", onWindow);
      controls.dispose();
    }
  });
});

describe("ScrollFit rules", () => {
  it("measures the room left under its top edge and never goes below a few rows", () => {
    setHeight(500);
    const el = document.createElement("div");
    el.getBoundingClientRect = () => ({ top: 200 }) as DOMRect;
    expect(roomBelow(el)).toBe(500 - 200 - ROOM_MARGIN);
    el.getBoundingClientRect = () => ({ top: 480 }) as DOMRect;
    expect(roomBelow(el)).toBe(96);
    setHeight(768);
  });

  it("fades only the edges that have more to scroll", () => {
    expect(fadeOf({ scrollTop: 0, clientHeight: 100, scrollHeight: 100 })).toBe("none");
    expect(fadeOf({ scrollTop: 0, clientHeight: 100, scrollHeight: 300 })).toBe("bottom");
    expect(fadeOf({ scrollTop: 50, clientHeight: 100, scrollHeight: 300 })).toBe("both");
    expect(fadeOf({ scrollTop: 200, clientHeight: 100, scrollHeight: 300 })).toBe("top");
  });

  it("every capped floating list in World goes through ScrollFit instead of a hand-rolled overflow box", () => {
    const SRC = join(__dirname, "..", "..", "src");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? files(full) : /\.tsx$/.test(name) ? [full] : [];
      });
    const adopted = ["ui/chores.tsx", "ui/status-card.tsx", "panel/info.tsx", "panel/live-work.tsx", "panel/games/history.tsx"];
    for (const f of adopted) {
      const text = readFileSync(join(SRC, f), "utf8");
      expect(text, f).toContain("<ScrollFit");
      expect(text, f).not.toMatch(/<div [^>]*className="[^"]*\bmax-h-\[(?:420px|min\(260px,30vh\))\][^"]*overflow-(?:y-)?auto/);
    }
    const hand = files(SRC)
      .filter((f) => !posixRelative(SRC, f).startsWith(underSrc(EXEMPT.chat)))
      .filter((f) => /className="[^"]*\babsolute top-full\b[^"]*"/.test(readFileSync(f, "utf8")))
      .map((f) => posixRelative(SRC, f))
      .filter((f) => !readFileSync(join(SRC, f), "utf8").includes("<ScrollFit"));
    expect(hand).toEqual([]);
  });
});
