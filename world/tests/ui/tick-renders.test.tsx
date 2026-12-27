import { act } from "react";
import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changed } from "../../src/panel/controls-api";

import { BUDGETS } from "../../src/perf-budgets";
import { COACH_KEY } from "../../src/panel/status";
import { renders } from "./react-hook";
import { msg, rig, settle, snapshot, named } from "./rig";

const needs = (v: number) => [
  { need: "hunger", value: v, tr: "Pek aç değilim", en: "I'm not very hungry" },
  { need: "thirst", value: 60, tr: "Biraz su içebilirim", en: "I could drink some water" },
  { need: "sleep", value: 15, tr: "Uykum var", en: "I'm sleepy" },
  { need: "hygiene", value: 80, tr: "Tertemizim", en: "I'm spotless" },
  { need: "oral", value: 55, tr: "Ağzım fena değil", en: "My mouth is all right" },
  { need: "toilet", value: 90, tr: "Tuvaletim yok", en: "I don't need the toilet" },
  { need: "movement", value: 40, tr: "Biraz hareketsiz kaldım", en: "I've been still a little long" },
];

const agent = { actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: null, title: null };

async function count(r: Awaited<ReturnType<typeof rig>>, events: Record<string, unknown>[]) {
  renders.count = 0;
  renders.by.clear();
  renders.on = true;
  for (const e of events) r.push(e);
  await act(async () => await Promise.resolve());
  renders.on = false;
  return { count: renders.count, by: [...renders.by].sort((a, b) => b[1] - a[1]).slice(0, 15) };
}

describe("a socket tick re-renders only the part of the panel it changes", () => {
  it("redraws one need meter for a needs tick, nothing for an equal one, and leaves the needs alone when only the doing line changes", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const history = Array.from({ length: 40 }, (_, i) => msg({ message_id: i + 1, seq: i + 1, role: i % 2 ? "agent" : "person", job_id: i % 2 ? `job-${i}` : null, text: `m${i + 1} cevap`, created_at: 1_000 + i }));
    const r = await rig({ messages: history });
    r.push(snapshot({ ...named("Lumen"), actors: [agent], needs: { open: true, at: 0, needs: needs(70) } }));
    await act(async () => await Promise.resolve());
    const tick = await count(r, [{ type: "needs", open: true, at: 1, needs: needs(69) }]);
    expect(tick.count, JSON.stringify(tick.by)).toBeGreaterThan(0);
    expect(tick.count, JSON.stringify(tick.by)).toBeLessThanOrEqual(BUDGETS.needsTickRenders);
    expect(tick.by.find(([n]) => n === "NeedIcon")?.[1]).toBe(1);
    expect((await count(r, [{ type: "needs", open: true, at: 2, needs: needs(69) }])).count).toBe(0);
    for (const e of [
      { type: "animation_start", actor: "agent", animation: "coffee", item: "coffee_machine", start: 0, first_cycle_ms: 1 },
      { type: "activity_state", activity_id: 9, activity: "coffee", variant: null, leisure: true, animation: "coffee", status: "started", item: null, stops: [], forced: false, engine: false, source: "chat", started_at: 1, ends_at: 2, gained: null, at: 2 },
    ]) {
      const doing = await count(r, [e]);
      expect(doing.count, JSON.stringify(doing.by)).toBeLessThanOrEqual(BUDGETS.doingTickRenders);
      expect(doing.by.map(([n]) => n)).not.toContain("NeedIcon");
    }
    expect((await count(r, [{ type: "actor_move", actor: "agent", path: [{ x: 0, y: 0 }, { x: 1, y: 1 }], start: 0, speed: 1 }])).count).toBe(0);
    expect(document.querySelectorAll("li[data-id]")).toHaveLength(40);
  });
});

describe("a running robot's clock ticks only its own line", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("re-renders the time lines each second and leaves the background panel, its rows and dialogs alone", async () => {
    const now = Date.now();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => (String(input).includes("/api/background/wait") ? new Promise<Response>(() => {}) : new Response("{}", { status: 404, headers: { "content-type": "application/json" } }))),
    );
    const robot = { job_id: "w-robot", title: "Kaynak araştırması", index: 0, status: "running", started_at: now - 30_000, ended_at: null, report: null, run_id: "run-1", prompt: "Kaynak bul", steps: 2, tool: "web_search", background: true };
    const job = { id: "job-1", command: "npm test", cwd: "/tmp", status: "running", exit_code: null, started_at: now - 20_000, ended_at: null, output: "", seen_at: now };
    const r = await rig({ messages: [msg({ message_id: 2, text: "Çalışıyorum.", job_id: "j9" })] });
    (r.api as unknown as { background: () => Promise<unknown> }).background = vi.fn(async () => ({ robots: [robot], jobs: [job] }));
    r.push(snapshot());
    await act(() => r.c.select(1));
    act(() => changed("background"));
    await act(async () => await new Promise((x) => setTimeout(x, 450)));
    await settle();
    const toggle = r.$("[data-background]")!.querySelector("button")!;
    if (toggle.getAttribute("aria-expanded") !== "true") act(() => fireEvent.click(toggle));
    const line = () => r.$('[data-background-robot="running"]')!.textContent;
    const before = line();
    renders.count = 0;
    renders.by.clear();
    renders.on = true;
    await act(async () => await new Promise((x) => setTimeout(x, 2100)));
    renders.on = false;
    const by = [...renders.by].sort((a, b) => b[1] - a[1]);
    expect(line()).not.toBe(before);
    expect(by.map(([n]) => n)).toEqual(expect.arrayContaining(["RobotTime", "JobTime"]));
    expect(by.map(([n]) => n)).not.toContain("BackgroundPanel");
    expect(renders.count, JSON.stringify(by)).toBeLessThanOrEqual(BUDGETS.clockTickRenders);
  });
});
