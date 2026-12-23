import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ACTIVITIES, ITEMS, TOOLS } from "../../src/names";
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
    await settle();
    expect(leaks(document.body.textContent!)).toEqual([]);
    fireEvent.click(document.querySelector("[data-record]")!.closest("button")!);
    await settle();
    expect(leaks(document.querySelector("[data-detail]")!.textContent!)).toEqual([]);
    expect(document.querySelector("[data-detail]")!.textContent).not.toContain("job-1");
  });
});
