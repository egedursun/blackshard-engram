import { describe, expect, it } from "vitest";
import { honourMotion, MOTION_KEY } from "../../src/live/motion";
import { copyOf, stateOf, WorldViewModel, type Timer, type WorldModel } from "../../src/live/view";
import type { ServerEnvelope, ServerEvent, Snapshot } from "../../src/protocol";

const T = 1_800_000_000_000;

function snap(over: Partial<Snapshot> = {}): ServerEvent {
  return {
    type: "snapshot",
    world: { world_id: 1, name: "Deniz", open: true, reason: null, key_person: false },
    connection: { connection_id: 1, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null },
    jobs: [],
    actors: [{ actor: "agent", robot: false, job_id: null, at: { x: 1, y: 1 }, walking: null, animation: null, title: null }],
    items: [],
    approvals: [],
    docks: [],
    needs: { open: true, at: T, needs: [{ need: "hunger", value: 72.5, tr: "Açlık", en: "Hunger" }] },
    activity: null,
    chat: { answering: null, queued: [] },
    limits: { attachments_max: 3, attachments_total_bytes: 1000 },
    ...over,
  } as ServerEvent;
}

function vm() {
  let now = T;
  const pending: { run: () => void; at: number }[] = [];
  const timers: Timer = { set: (run, ms) => pending.push({ run, at: now + ms }), clear: () => pending.splice(0) };
  const m = new WorldViewModel(() => now, timers);
  const seen: WorldModel[] = [];
  m.subscribe((x) => seen.push(x));
  let seq = 0;
  return {
    m,
    seen,
    push: (...events: ServerEvent[]) => m.apply(events.map((event): ServerEnvelope => ({ seq: ++seq, server_time: now, event }))),
    tick(to: number) {
      now = to;
      for (const p of pending.splice(0)) if (p.at <= to) p.run();
    },
  };
}

describe("the world view model for the status card", () => {
  it("names the agent's state, activity, item and copy, and only publishes on a change", () => {
    const v = vm();
    v.m.connection("open");
    v.push(snap());
    expect(v.m.get()).toMatchObject({ connected: true, open: true, name: "Deniz", agent: { state: "idle", activity: null } });
    expect(v.m.get().needs).toEqual([{ need: "hunger", value: 72.5, label: { tr: "Açlık", en: "Hunger" } }]);
    const count = v.seen.length;
    v.push({ type: "chat_delta", conversation_id: 1, message_id: 1, text: "a", at: 0 } as ServerEvent);
    expect(v.seen.length).toBe(count);
    v.push({ type: "actor_move", actor: "agent", path: [{ x: 1, y: 1 }, { x: 5, y: 1 }], start: T, duration_ms: 2000, hold_ms: 0, teleport: false });
    expect(v.m.get().agent.state).toBe("walking");
    v.push({ type: "animation_start", actor: "agent", animation: "web_search", item: "hacker_station_2", start: T + 2000, first_cycle_ms: 3000 });
    v.tick(T + 2001);
    expect(v.m.get().agent).toEqual({ state: "working", activity: "web_search", group: "tool", item: "hacker_station_2", kind: "hacker_station", copy: 2 });
    v.push({ type: "animation_start", actor: "agent", animation: "think", item: null, start: T + 5000, first_cycle_ms: 0 });
    expect(v.m.get().agent.state).toBe("thinking");
    v.push({ type: "animation_start", actor: "agent", animation: "approval", item: null, start: T + 6000, first_cycle_ms: 0 });
    expect(v.m.get().agent.state).toBe("approval");
    v.push({ type: "needs", open: true, at: T, needs: [{ need: "hunger", value: 70, tr: "Açlık", en: "Hunger" }] });
    expect(v.m.get().needs![0].value).toBe(70);
    v.push({ type: "world_state", world_id: 1, name: "Deniz", open: false, reason: null, key_person: false });
    expect(v.m.get().agent.state).toBe("cryo");
  });

  it("lists working robots with their job titles until they settle back in a dock", () => {
    const v = vm();
    v.push(snap());
    v.push({ type: "robot_state", dock: "robot_bay_1", index: 0, light: "on_duty", occupied: false, robots: ["robot:j1"], moves: [{ kind: "exit", actor: "robot:j1", start: T, duration_ms: 3000, title: "Fener" }] });
    v.push({ type: "animation_start", actor: "robot:j1", animation: "think", item: null, start: T + 3000, first_cycle_ms: 0 });
    expect(v.m.get().robots).toEqual([{ actor: "robot:j1", title: "Fener", state: "thinking", activity: "think", item: null }]);
    v.push({ type: "robot_state", dock: "robot_bay_1", index: 0, light: "docked", occupied: true, robots: ["robot:j1"], moves: [{ kind: "settle", actor: "robot:j1", start: T + 9000, duration_ms: 0, title: null }] });
    expect(v.m.get().robots).toEqual([]);
  });

  it("maps animations to states and item copies to kind and number", () => {
    expect(stateOf("sleep", false, true)).toBe("sleeping");
    expect(stateOf("cryo_in", false, true)).toBe("cryo");
    expect(stateOf("talk", false, true)).toBe("talking");
    expect(stateOf("eat", false, true)).toBe("working");
    expect(stateOf(null, true, true)).toBe("walking");
    expect(stateOf("think", false, false)).toBe("cryo");
    expect(copyOf("robot_bay_10")).toEqual({ kind: "robot_bay", copy: 10 });
  });
});

describe("reduce motion switches the person's walk mode on the server", () => {
  function api(mode: "walk" | "teleport") {
    const calls: unknown[] = [];
    const s = { walk_mode: mode };
    return {
      calls,
      api: {
        settings: async () => ({ ...s }) as never,
        changeSettings: async (p: { walk_mode?: "walk" | "teleport" }) => {
          calls.push(p);
          if (p.walk_mode) s.walk_mode = p.walk_mode;
          return { ...s } as never;
        },
      },
    };
  }
  function store() {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  }

  it("turns teleport on while the system asks for less motion and gives walking back after", async () => {
    const a = api("walk");
    const st = store();
    expect(await honourMotion(a.api, true, st)).toBe("teleport");
    expect(a.calls).toEqual([{ walk_mode: "teleport" }]);
    expect(st.m.get(MOTION_KEY)).toBe("1");
    expect(await honourMotion(a.api, true, st)).toBe(null);
    expect(await honourMotion(a.api, false, st)).toBe("walk");
    expect(a.calls).toEqual([{ walk_mode: "teleport" }, { walk_mode: "walk" }]);
  });

  it("leaves a teleport the person chose alone", async () => {
    const a = api("teleport");
    expect(await honourMotion(a.api, false, store())).toBe(null);
    expect(await honourMotion(a.api, true, store())).toBe(null);
    expect(a.calls).toEqual([]);
  });
});
