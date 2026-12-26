import { afterEach, describe, expect, it } from "vitest";
import { FEED } from "../../src/anim/feed";
import { move } from "../../src/anim/kits";
import { swapAt } from "../../src/anim/dress";
import { copiesOf } from "../../src/anim/spots";
import { SERVED, serveLooks } from "../../src/character/outfit";
import { ServerClock } from "../../src/live/clock";
import { LiveState, restingDocks } from "../../src/live/state";
import type { ActorView, AnimationStart, DressView, Look, ServerEnvelope, ServerEvent, Worn } from "../../src/protocol";
import { buildWorld, type World } from "../../src/world";
import { NOON } from "./calendar";
import wardrobe from "../../src/protocol/wardrobe.json";

const GREY = wardrobe.colours.find((c) => c.id === "grey")!.tone;

const S0 = 1_900_000_000_000;
const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });
const m = move("wardrobe");
const item = copiesOf("wardrobe")[0].id;

afterEach(() => {
  serveLooks(null);
});

function plan(): DressView {
  const top: Look = { ...SERVED.male, top: worn("sweater", "black") };
  const bottom: Look = { ...top, bottom: worn("trousers", "grey") };
  const hair: Look = { ...bottom, hair: { style: "bun", colour: "brown", tone: null }, beard: { style: "short_beard", colour: "brown", tone: null } };
  return { beats: [{ slots: ["top"], look: top }, { slots: ["bottom"], look: bottom }, { slots: ["hair", "beard"], look: hair }] };
}

function dressing(start: number, dress: DressView): AnimationStart {
  return { actor: FEED.agent, animation: "wardrobe", item, start, first_cycle_ms: Math.round((m.enter + m.loop * dress.beats.length) * 1000), dress };
}

function screen(agent: ActorView) {
  let local = S0;
  const clock = new ServerClock(() => local);
  clock.sample(S0, S0);
  const live = new LiveState(clock, "male");
  const world = buildWorld(null);
  const env = (event: ServerEvent, t: number): ServerEnvelope => ({ seq: 1, server_time: t, event });
  const snapshot = { type: "snapshot", world: { world_id: 1, name: "", open: true, reason: null, key_person: false }, connection: { connection_id: 1, name: "", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null }, jobs: [], actors: [agent], items: [], approvals: [], docks: restingDocks(), needs: null, activity: null, chat: { answering: null, queued: [] }, limits: { attachments_max: 1, attachments_total_bytes: 1 }, calendar: NOON, chores: { chores: [] } } as ServerEvent;
  live.apply([env(snapshot, S0)]);
  return {
    world,
    push(event: ServerEvent) {
      live.apply([env(event, local)]);
    },
    at(ms: number) {
      local = ms;
      live.frame(world);
      return body(world);
    },
  };
}

function body(world: World) {
  const b = world.bodies.get(FEED.agent)!;
  return { rig: b.rig, worn: b.worn, drawn: b.drawn };
}

const stood = (): ActorView => ({ actor: FEED.agent, robot: false, job_id: null, at: copiesOf("wardrobe")[0].stand, walking: null, animation: null, title: null });

describe("an open screen redraws the engram at each dressing beat, without a reload", () => {
  it("puts the top on as it goes over the head, then the trousers, then the hair and beard, each at its own beat", () => {
    const s = screen(stood());
    const T = S0 + 1000;
    const dress = plan();
    s.push({ type: "animation_start", ...dressing(T, dress) });
    const before = s.at(T + 500);
    expect(before.worn).toBeNull();
    expect(before.drawn).not.toContain("sweater");
    const play = { move: m, start: T / 1000 };
    const at = (n: number, after: number) => Math.round((swapAt(play, n) + after) * 1000);
    const pre = s.at(at(0, -0.1));
    expect(pre.rig).toBe(before.rig);
    const top = s.at(at(0, 0.05));
    expect(top.worn).toBe(dress.beats[0].look);
    expect(top.rig).not.toBe(before.rig);
    expect(top.drawn).toContain("sweater");
    expect(top.drawn).not.toContain(GREY);
    const same = s.at(at(0, 0.6));
    expect(same.rig).toBe(top.rig);
    const bottom = s.at(at(1, 0.05));
    expect(bottom.worn).toBe(dress.beats[1].look);
    expect(bottom.rig).not.toBe(top.rig);
    expect(bottom.drawn).toContain(GREY);
    const hair = s.at(at(2, 0.05));
    expect(hair.drawn).toContain(`"bun"`);
    expect(hair.drawn).toContain("short_beard");
    const after = s.at(T + Math.round((m.enter + m.loop * 3 + m.exit + 5) * 1000));
    expect(after.worn).toBe(dress.beats[2].look);
    expect(after.drawn).toBe(hair.drawn);
  });

  it("changes the body type and build at its beat and refits the actor to them", () => {
    const s = screen(stood());
    const T = S0 + 1000;
    const female: Look = { ...SERVED.male, body: "female" };
    const large: Look = { ...female, build: "large" };
    const dress: DressView = { beats: [{ slots: ["body"], look: female }, { slots: ["build"], look: large }] };
    s.push({ type: "animation_start", ...dressing(T, dress) });
    const play = { move: m, start: T / 1000 };
    const at = (n: number, after: number) => Math.round((swapAt(play, n) + after) * 1000);
    const before = s.at(at(0, -0.1));
    expect(before.drawn.startsWith('["male"')).toBe(true);
    const fitted = () => s.world.bodies.get(FEED.agent)!.actor as unknown as { fitBody: string; build?: string };
    const body = s.at(at(0, 0.05));
    expect(body.drawn.startsWith('["female"')).toBe(true);
    expect(body.rig).not.toBe(before.rig);
    expect(fitted().fitBody).toBe("female");
    const built = s.at(at(1, 0.05));
    expect(built.drawn).toContain('"build":"large"');
    expect([fitted().fitBody, fitted().build]).toEqual(["female", "large"]);
  });

  it("after a reload mid-dressing it shows at once what is already on, and after dressing the stored look", () => {
    const T = S0 - 6000;
    const dress = plan();
    const play = { move: m, start: T / 1000 };
    const mid = Math.round((swapAt(play, 1) + 0.3) * 1000);
    const s = screen({ ...stood(), animation: dressing(T, dress) });
    const first = s.at(mid);
    expect(first.worn).toBe(dress.beats[1].look);
    expect(first.drawn).toContain("sweater");
    expect(first.drawn).not.toContain(`"bun"`);
    serveLooks({ male: dress.beats[2].look, female: dress.beats[2].look });
    const later = screen(stood()).at(S0 + 500);
    expect(later.worn).toBeNull();
    expect(later.drawn).toContain("sweater");
    expect(later.drawn).toContain(`"bun"`);
  });
});
