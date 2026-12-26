import { act } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { BUDGETS } from "../../src/perf-budgets";
import { renders } from "./react-hook";
import { msg, rig, settle, snapshot } from "./rig";

async function deltaFrame(rows: number): Promise<{ count: number; by: [string, number][] }> {
  const history = Array.from({ length: rows }, (_, i) =>
    msg({ message_id: i + 1, seq: i + 1, role: i % 2 ? "agent" : "person", job_id: i % 2 ? `job-${i}` : null, text: `m${i + 1} **eski** cevap [bağ](https://example.com/${i})`, created_at: 1_000 + i }),
  );
  const r = await rig({ messages: history, manualFrames: true });
  r.push(snapshot());
  r.runFrames();
  r.push({ type: "message", ...msg({ message_id: 9_999, seq: rows + 1, status: "streaming", job_id: "job-live", text: "akan" }) });
  r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 9_999, stopping: false }, queued: [] });
  r.runFrames();
  await act(async () => await vi.advanceTimersByTimeAsync(1_000));
  await settle();
  expect(document.querySelectorAll("li[data-id]")).toHaveLength(rows + 1);
  renders.count = 0;
  renders.by.clear();
  renders.on = true;
  for (const [word, at] of [[" bir", 4], [" iki", 8], [" üç", 12]] as const) r.push({ type: "chat_delta", message_id: 9_999, conversation_id: 1, text: word, at });
  r.runFrames();
  await act(async () => await Promise.resolve());
  renders.on = false;
  expect(document.querySelector('li[data-id="9999"]')!.textContent).toContain("akan bir iki üç");
  return { count: renders.count, by: [...renders.by].sort((a, b) => b[1] - a[1]) };
}

describe("a streaming answer re-renders a fixed amount, whatever the length of the conversation", () => {
  beforeAll(async () => {
    await import("../../src/panel/settings");
    await import("../../src/panel/activity");
  });

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  let short = { count: 0, by: [] as [string, number][] };

  it("stays within the render budget for one frame of deltas in a short conversation", async () => {
    short = await deltaFrame(BUDGETS.streamRows[0]);
    expect(short.count, JSON.stringify(short.by)).toBeGreaterThan(0);
    expect(short.count, JSON.stringify(short.by)).toBeLessThanOrEqual(BUDGETS.streamRenders);
  });

  it("re-renders exactly as much in a long conversation", async () => {
    const long = await deltaFrame(BUDGETS.streamRows[1]);
    expect(long.count, JSON.stringify(long.by)).toBe(short.count);
  });
});
