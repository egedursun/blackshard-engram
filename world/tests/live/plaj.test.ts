import { describe, expect, it } from "vitest";
import { ServerClock } from "../../src/live/clock";
import { LiveState, restingDocks } from "../../src/live/state";
import { PLAJ_CASTLE, plajNow } from "../../src/anim/kits/plaj/states";
import type { ServerEnvelope, ServerEvent } from "../../src/protocol";

// The sandcastle the server keeps reaches the beach's stock layer from the snapshot and from the `plaj` event, and
// its time is read on the server's own clock (the castle's `until` is the server's wall clock), whatever this
// screen's clock says.
const S0 = 1_800_000_000_000;
const SKEW = 7 * 60 * 1000;
const CASTLE = { item: "plaj_sandcastle_1", built_at: S0 - 60_000, until: S0 + 7_140_000, ran_ms: 95_000, loop_ms: 64_800 };

function snapshot(plaj: unknown): ServerEvent {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "Ev", open: true, reason: null, key_person: false },
    connection: { connection_id: 1, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null },
    jobs: [],
    actors: [],
    items: [],
    approvals: [],
    docks: restingDocks(),
    needs: null,
    activity: null,
    chat: { answering: null, queued: [] },
    limits: { attachments_max: 3, attachments_total_bytes: 1000 },
    plaj,
  } as unknown as ServerEvent;
}

describe("the beach's castle in the live state", () => {
  it("is taken from the snapshot and the plaj event, and compared on the server's clock", () => {
    let local = S0 + SKEW;
    const clock = new ServerClock(() => local);
    const live = new LiveState(clock);
    let seq = 0;
    const feed = (event: ServerEvent, at: number) => {
      local = at + SKEW;
      clock.sample(at, at + SKEW);
      const batch: ServerEnvelope[] = [{ seq: ++seq, server_time: at, event }];
      live.apply(batch);
    };
    feed(snapshot({ castle: CASTLE }), S0);
    expect(PLAJ_CASTLE.view).toEqual(CASTLE);
    // The stock layer's now is the server's now, not this screen's skewed clock.
    expect(Math.abs(plajNow() - clock.now())).toBeLessThan(50);
    feed({ type: "plaj", castle: null } as unknown as ServerEvent, S0 + 1000);
    expect(PLAJ_CASTLE.view).toBeNull();
    feed({ type: "plaj", castle: { ...CASTLE, loop_ms: 90_000 } } as unknown as ServerEvent, S0 + 2000);
    expect(PLAJ_CASTLE.view?.loop_ms).toBe(90_000);
    feed(snapshot(undefined), S0 + 3000);
    expect(PLAJ_CASTLE.view).toBeNull();
  });
});
