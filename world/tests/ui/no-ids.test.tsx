import { act, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ACTIVITIES, ITEMS, NEEDS, TOOLS } from "../../src/names";
import { options } from "../../src/life/words";
import { house } from "../../src/house";
import { COACH_KEY } from "../../src/panel/status";
import { rig, settle, snapshot } from "./rig";

const MACHINE = /[_.A-Z0-9]/;
const IDS = [...Object.keys(TOOLS), ...Object.keys(ACTIVITIES), ...Object.keys(ITEMS), ...Object.keys(house.rooms)].filter((id) => MACHINE.test(id));

function leaks(text: string): string[] {
  return IDS.filter((id) => text.includes(id));
}

const record = (i: number, name: string, kind: string, item: string | null) => ({ id: i, kind, name, item, actor: "agent", source: "chat", status: "done", forced: false, job_id: `job-${i}`, started_at: 1_000, ended_at: 2_000, input: "{}", result: "tamam", shortened: false });

describe("no ids anywhere in the screen", () => {
  it("names every tool in approvals, notifications and the status card for people", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ actors: [{ actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: null, title: null }] }));
    for (const [i, tool] of Object.keys(TOOLS).entries()) {
      r.push({ type: "approval", actor: "agent", job_id: `j${i}`, call_id: "c", tool, state: "waiting", item: null });
      r.push({ type: "animation_start", actor: "agent", animation: tool, item: Object.keys(ITEMS)[i % Object.keys(ITEMS).length], start: 0, first_cycle_ms: 1 });
    }
    r.push({ type: "approval", actor: "agent", job_id: "x", call_id: "c", tool: "notion__search", state: "waiting", item: null });
    expect(leaks(document.body.textContent!)).toEqual([]);
    expect(document.body.textContent).not.toContain("notion__search");
    expect(leaks(r.notified.map((n) => n.join(" ")).join(" "))).toEqual([]);
  });

  it("shows activity records with human names only, never their tool, item or job ids", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    const names = [...Object.keys(TOOLS).map((n) => [n, "tool"]), ...Object.keys(ACTIVITIES).map((n) => [n, "life"])];
    const records = names.map(([n, kind], i) => record(i + 1, n, kind, Object.keys(ITEMS)[i % Object.keys(ITEMS).length]));
    r.api.activity.mockResolvedValue({ total: records.length, offset: 0, next_offset: null, hidden_idle: 0, records });
    r.api.record.mockImplementation(async (id: number) => records[id - 1]);
    r.push(snapshot());
    act(() => r.c.toggleActivity(true));
    await waitFor(() => expect(document.querySelector("[data-record]")).not.toBeNull());
    await settle();
    expect(leaks(document.body.textContent!)).toEqual([]);
    fireEvent.click(document.querySelector("[data-record]")!.closest("button")!);
    await settle();
    expect(leaks(document.querySelector("[data-detail]")!.textContent!)).toEqual([]);
    expect(document.querySelector("[data-detail]")!.textContent).not.toContain("job-1");
  });

  it("speaks every need, artifact kind, source, status and record kind in Turkish in the activity log", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    const needs = Object.keys(NEEDS);
    const kinds = ["document", "code", "html", "svg", "slides", "sheet"];
    const sources = options("source");
    const statuses = options("status");
    const recs = [
      ...needs.map((n, i) => ({ ...record(i + 1, "eat", "life", "fridge"), input: JSON.stringify({ need: n }), source: sources[i % sources.length], status: statuses[i % statuses.length] })),
      ...kinds.map((k, i) => ({ ...record(100 + i, "artifact_create", "tool", "typewriter"), input: JSON.stringify({ title: "Plan", kind: k }), result: JSON.stringify({ artifact: { id: "a9", title: "Plan", version: 2 } }) })),
      ...options("kind").map((k, i) => ({ ...record(200 + i, "coffee", k, "coffee_machine"), source: sources[(i + 1) % sources.length] })),
    ];
    r.api.activity.mockResolvedValue({ total: recs.length, offset: 0, next_offset: null, hidden_idle: 0, records: recs });
    r.api.record.mockImplementation(async (id: number) => recs.find((x) => x.id === id));
    r.push(snapshot());
    act(() => r.c.toggleActivity(true));
    await waitFor(() => expect(document.querySelector("[data-record]")).not.toBeNull());
    await settle();
    const english = [...needs, ...kinds, ...sources, ...statuses, ...options("kind")];
    const words = (text: string) => text.split(/[^A-Za-zÇĞİÖŞÜçğıöşü_]+/).filter(Boolean);
    const leaked = (text: string) => english.filter((w) => words(text).includes(w));
    const list = document.querySelector("[data-activity] ul")!.textContent!;
    expect(leaked(list)).toEqual([]);
    expect(leaks(list)).toEqual([]);
    for (const id of [1, 100, 200]) {
      fireEvent.click(document.querySelector(`[data-record="${id}"]`)!.closest("button")!);
      await settle();
      const detail = document.querySelector("[data-detail]")!.textContent!;
      expect(leaked(detail), String(id)).toEqual([]);
      expect(leaks(detail)).toEqual([]);
      expect(detail).not.toContain("a9");
    }
    expect(document.querySelector('[data-record="100"]')!.textContent).toContain("Belge oluşturdu: “Plan”");
    expect(document.querySelector("[data-detail]")!.textContent).not.toContain("hunger");
  });
});
