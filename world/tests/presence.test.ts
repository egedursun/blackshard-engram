import { describe, expect, it } from "vitest";

import { ACTIVITIES, ITEMS, TOOLS } from "../src/names";
import { ACTIVITY_PHRASES, phraseOf, robotsLine, tabletLine, TOOL_GROUPS, toolGroup } from "../src/presence/phrases";
import { EMPTY, reduce } from "../src/presence/store";
import { parseView } from "../src/view";
import type { ServerEnvelope } from "../src/protocol";

const env = (event: Record<string, unknown>, seq = 1) => ({ seq, server_time: 0, event }) as unknown as ServerEnvelope;

describe("the status card speaks in plain words", () => {
  it("has a phrase for every tool, activity and pastime in Turkish and English", () => {
    for (const id of Object.keys(TOOLS)) expect(toolGroup(id), id).not.toBeNull();
    for (const id of Object.keys(ACTIVITIES)) expect(ACTIVITY_PHRASES[id], id).toBeDefined();
    for (const p of [...Object.values(TOOL_GROUPS), ...Object.values(ACTIVITY_PHRASES)]) {
      expect(p.tr.trim()).not.toBe("");
      expect(p.en.trim()).not.toBe("");
      expect(p.tr).not.toBe(p.en);
    }
    expect(phraseOf("artifact_create.typewriter", "tr")).toBe("Bir belge yazıyor");
    expect(phraseOf("coffee", "tr")).toBe("Kahve yapıyor");
    expect(phraseOf("sleep", "en")).toBe("Sleeping");
    expect(phraseOf("exercise.treadmill", "en")).toBe("Running on the treadmill");
    expect(phraseOf("eat.ramen", "tr")).toBe("Ramen yiyor");
    expect(phraseOf("eat.ramen", "en")).toBe("Eating ramen");
    expect(phraseOf("eat.english_breakfast", "tr")).toBe("İngiliz kahvaltısı yiyor");
    expect(phraseOf("eat.hamburger", "en")).toBe("Eating a hamburger");
    // The tablet's own moves are not kinds in the server's table; they speak as the tablet's status line does.
    expect(phraseOf("tablet", "en")).toBe(tabletLine(null, false, false, "en"));
    expect(phraseOf("tablet_seat.park_bench_1", "tr")).toBe(tabletLine(null, true, false, "tr"));
    expect(robotsLine(3, "tr")).toBe("3 robot çalışıyor");
    expect(robotsLine(1, "en")).toBe("1 robot at work");
  });

  it("never lets a tool, activity or item id through", () => {
    const ids = [...Object.keys(TOOLS), ...Object.keys(ACTIVITIES), ...Object.keys(ITEMS)];
    for (const id of [...Object.keys(TOOLS), ...Object.keys(ACTIVITIES)]) {
      for (const lang of ["tr", "en"] as const) {
        const text = phraseOf(id, lang)!;
        expect(text, id).not.toMatch(/[_.]|Tool\b/);
        for (const raw of ids) if (/[_.A-Z]/.test(raw)) expect(text.split(/\s+/), `${id} → ${raw}`).not.toContain(raw);
      }
    }
    expect(phraseOf("mystery_tool_v2", "en")).toBeNull();
  });

  it("follows the agent, robots, approvals and needs from the server's events", () => {
    let p = reduce(EMPTY, env({ type: "snapshot", world: { world_id: 1, name: "Lumen", open: true, reason: null }, connection: null, jobs: [{ job_id: "r1", kind: "helper", embodied: "robot", title: "Teklifleri karşılaştır", started_at: 0 }], actors: [{ actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: null, title: null }, { actor: "robot-1", robot: true, job_id: "r1", at: { x: 0, y: 0 }, walking: null, animation: null, title: null }], items: [], approvals: [], needs: { open: true, at: 0, needs: [{ need: "sleep", value: 20, tr: "Uykum var", en: "I'm sleepy" }] }, activity: null, chat: { answering: null, queued: [] }, limits: { attachments_max: 1, attachments_total_bytes: 1 } }));
    expect(p).toMatchObject({ ready: true, name: "Lumen", animation: null, robots: [{ id: "robot-1", title: "Teklifleri karşılaştır" }] });
    expect(p.needs![0]).toMatchObject({ need: "sleep", value: 20 });
    p = reduce(p, env({ type: "animation_start", actor: "agent", animation: "coffee", item: "coffee_machine", start: 0, first_cycle_ms: 1 }));
    expect(p.animation).toBe("coffee");
    p = reduce(p, env({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null }));
    expect(p.approval).toBe(true);
    p = reduce(p, env({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "allowed", item: null }));
    expect(p.approval).toBe(false);
    p = reduce(p, env({ type: "animation_start", actor: "robot-1", animation: "robot_lift_down", item: null, start: 0, first_cycle_ms: 1 }));
    expect(p.robots).toEqual([]);
    p = reduce(p, env({ type: "robot_state", dock: "robot_bay_2", index: 1, light: "on_duty", occupied: false, robots: ["robot:j2"], moves: [{ kind: "exit", actor: "robot:j2", start: 0, duration_ms: 3000, title: "Fener araştırması" }] }));
    expect(p.robots).toEqual([{ id: "robot:j2", title: "Fener araştırması" }]);
    p = reduce(p, env({ type: "robot_state", dock: "robot_bay_2", index: 1, light: "docked", occupied: true, robots: ["robot:j2"], moves: [{ kind: "settle", actor: "robot:j2", start: 9000, duration_ms: 0, title: null }] }));
    expect(p.robots).toEqual([]);
    const same = reduce(p, env({ type: "chat_delta", message_id: 1, conversation_id: 1, text: "x", at: 0 }));
    expect(same).toBe(p);
  });

  it("drops a robot from the working chip when the server settles it back into its dock", () => {
    let p = reduce(EMPTY, env({ type: "animation_start", actor: "robot:j1", animation: "web_search", item: "hacker_station", start: 0, first_cycle_ms: 1 }));
    p = reduce(p, env({ type: "animation_start", actor: "robot:j2", animation: "think", item: null, start: 0, first_cycle_ms: 1 }));
    expect(p.robots.map((r) => r.id)).toEqual(["robot:j1", "robot:j2"]);
    const exit = reduce(p, env({ type: "robot_state", dock: "robot_bay_1", index: 0, light: "on_duty", occupied: false, robots: [], moves: [{ kind: "exit", actor: "robot:j1", start: 0, duration_ms: 1 }] }));
    expect(exit).toBe(p);
    p = reduce(p, env({ type: "robot_state", dock: "robot_bay_1", index: 0, light: "docked", occupied: true, robots: ["robot:j1"], moves: [{ kind: "store", actor: null, start: 0, duration_ms: 1 }, { kind: "settle", actor: "robot:j1", start: 0, duration_ms: 1 }] }));
    expect(p.robots.map((r) => r.id)).toEqual(["robot:j2"]);
  });

  it("keeps the debug HUD for ?debug=1 and the animation demos only", () => {
    expect(parseView("", false).hud).toBe(false);
    expect(parseView("?debug=1", false).hud).toBe(true);
    expect(parseView("?debug=1&hud=0", false).hud).toBe(false);
    expect(parseView("?anim=coffee", false).hud).toBe(true);
  });
});

describe("a reconnecting screen's status line matches the live one", () => {
  const base = { type: "snapshot", world: { world_id: 1, name: "Lumen", open: true, reason: null }, connection: null, jobs: [], items: [], approvals: [], needs: null, chat: { answering: null, queued: [] }, limits: { attachments_max: 1, attachments_total_bytes: 1 } };
  const agent = (animation: string | null) => ({ actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: animation ? { actor: "agent", animation, item: null, start: 0, first_cycle_ms: 1 } : null, title: null });
  const walkingTo = { activity_id: 3, activity: "dishes", variant: null, leisure: false, animation: "dishes", status: "walking", item: "kitchen_sink", stops: [], forced: false, engine: false, source: "chat", started_at: null, ends_at: null, gained: null, at: 0 };

  it("says what the engram walks to do, as the live screen does", () => {
    const live = reduce(reduce(EMPTY, env({ ...base, actors: [agent(null)], activity: null, docks: [] } as never)), env({ type: "activity_state", ...walkingTo } as never));
    const again = reduce(EMPTY, env({ ...base, actors: [agent("idle")], activity: walkingTo, docks: [] } as never));
    expect(again.animation).toBe("dishes");
    expect(again.animation).toBe(live.animation);
  });

  it("does not count a robot already on its way home, as the live screen stopped counting it", () => {
    const robot = { actor: "robot-2", robot: true, job_id: "r2", at: { x: 0, y: 0 }, walking: null, animation: null, title: null };
    const docks = [{ dock: "robot_bay_1", index: 0, light: "docked", occupied: true, robots: ["robot-2"], moves: [{ kind: "settle", actor: "robot-2", start: 10, duration_ms: 0, title: null }] }];
    const again = reduce(EMPTY, env({ ...base, actors: [agent(null), robot], activity: null, docks } as never));
    expect(again.robots).toEqual([]);
  });
});

describe("the station readings in the presence", () => {
  it("lays a station event over the calendar it already holds and ignores one before any calendar", () => {
    const env = (event: Record<string, unknown>) => ({ seq: 1, server_time: 0, event }) as unknown as ServerEnvelope;
    const calendar = { date: "2026-07-15", time: "12:00", weekday: 3, zone: "local", offset_minutes: 0, season: "summer", part: "noon", mix: { winter: 0, spring: 0, summer: 1, autumn: 0 }, daylight: 1, dusk: 0, day_fraction: 0.5, station: { water: 88, oxygen: 93, battery: 86, solar_kw: 13.6, draw_kw: 4.7, state: "charging", water_normal: 88, oxygen_normal: 96, battery_normal: 86, solar_normal_kw: 13.6 } };
    const station = { ...calendar.station, oxygen: 96 };
    expect(reduce(EMPTY, env({ type: "station", ...station }))).toBe(EMPTY);
    const p = reduce(reduce(EMPTY, env({ type: "calendar", ...calendar })), env({ type: "station", ...station }));
    expect(p.calendar).toEqual({ ...calendar, station });
  });
});
