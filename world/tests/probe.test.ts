import { describe, expect, it } from "vitest";

import { FEED_MAX, probeOf, probing, record } from "../src/probe";
import type { ServerEnvelope } from "../src/protocol";

const envelope = (seq: number): ServerEnvelope => ({ seq, server_time: seq, event: { type: "connection", connection_id: 1, name: "E2E", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null } });

describe("the screen test hook", () => {
  it("records the feed only when the page asks for the probe", () => {
    expect(probing("?probe=1")).toBe(true);
    expect(probing("?panel=0")).toBe(false);
  });

  it("keeps the frame stats and the bounded feed on window.__world", () => {
    const win = {} as Window;
    Object.assign(probeOf(win), { ready: true, frames: 3 });
    for (let i = 1; i <= FEED_MAX + 5; i++) record(win, envelope(i));
    expect(win.__world!.ready).toBe(true);
    expect(win.__world!.frames).toBe(3);
    expect(win.__world!.feed).toHaveLength(FEED_MAX);
    expect(win.__world!.feed![0].seq).toBe(6);
  });
});
