import { describe, expect, it } from "vitest";
import type { ActorFrame } from "../../src/anim/actor";
import { worldJoint } from "../../src/anim/frame";
import { FEED } from "../../src/anim/feed";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot, walkRoute } from "../../src/anim/spots";
import { ServerClock } from "../../src/live/clock";
import { LiveState, restingDocks } from "../../src/live/state";
import type { ActorView, ServerEnvelope, ServerEvent } from "../../src/protocol";
import { buildWorld } from "../../src/world";
import { NOON } from "./calendar";

const S0 = 1_900_000_000_000;
const FPS = 60;
const CORE = ["hips", "chest", "head", "hand.L", "hand.R"] as const;
const STEP = { root: 0.06, core: 0.12 };

type Case = { name: string; anim: string; item: string; late?: number; events(T: number, stand: { x: number; y: number }): ServerEvent[] };

const target = spot("hacker_station_1").stand;

function walk(T: number, from: { x: number; y: number }, hold: number): ServerEvent {
  const path = walkRoute(from, target);
  return { type: "actor_move", actor: FEED.agent, path, start: T, duration_ms: hold + Math.round((pathOf(path).length / WALK) * 1000), hold_ms: 0, teleport: false };
}

const stop = (animation: string, at: number, cut: boolean): ServerEvent => ({ type: "animation_stop", actor: FEED.agent, animation, at, cut });
const start = (animation: string, at: number, item: string | null = null): ServerEvent => ({ type: "animation_start", actor: FEED.agent, animation, item, start: at, first_cycle_ms: 0 });

function worst(c: Case): { root: number; core: number; at: string } {
  let local = S0;
  const clock = new ServerClock(() => local);
  clock.sample(S0, S0);
  const live = new LiveState(clock);
  const world = buildWorld(null);
  const s = spot(c.item);
  const agent: ActorView = { actor: FEED.agent, robot: false, job_id: null, at: s.stand, walking: null, animation: { actor: FEED.agent, animation: c.anim, item: c.item, start: S0 - 60_000, first_cycle_ms: 0 }, title: null };
  const env = (event: ServerEvent, t: number): ServerEnvelope => ({ seq: 1, server_time: t, event });
  live.apply([
    env(
      { type: "snapshot", world: { world_id: 1, name: "", open: true, reason: null, key_person: false }, connection: { connection_id: 1, name: "", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null }, jobs: [], actors: [agent], items: [], approvals: [], docks: restingDocks(), needs: null, activity: null, chat: { answering: null, queued: [] }, limits: { attachments_max: 1, attachments_total_bytes: 1 }, calendar: NOON, chores: { chores: [] } } as ServerEvent,
      S0,
    ),
  ]);
  const T = S0 + 2000;
  const arrive = T + (c.late ?? 0);
  let told = false;
  let prev: ActorFrame | null = null;
  const out = { root: 0, core: 0, at: "" };
  for (let t = T - 500; t < T + 14_000; t += 1000 / FPS) {
    local = t;
    if (!told && t >= arrive) {
      told = true;
      clock.sample(t, t);
      live.apply(c.events(T, s.stand).map((e) => env(e, t)));
    }
    const f = live.frame(world).get(FEED.agent)!;
    if (prev) {
      const root = Math.hypot(f.x - prev.x, f.y - prev.y, f.rootY - prev.rootY);
      if (root > out.root) out.root = root;
      for (const j of CORE) {
        const d = worldJoint(f, j).distanceTo(worldJoint(prev, j));
        if (d > out.core) {
          out.core = d;
          out.at = `${j} at ${(t - T).toFixed(0)} ms, ${prev.phase}/${prev.move} -> ${f.phase}/${f.move}`;
        }
      }
    }
    prev = f;
  }
  return out;
}

const SEATED: [string, string][] = [
  ["lounge", "sofa_1"],
  ["handheld", "armchair_1"],
  ["spin", "swivel_chair_1"],
  ["sleep", "bed_1"],
  ["artifact_create.typewriter", "typewriter_1"],
];

const cases: Case[] = [
  ...SEATED.flatMap(([anim, item]): Case[] => [
    { name: `${anim}: a cut stop, then the walk after the fast exit`, anim, item, events: (T, st) => [stop(anim, T, true), start("idle", T), walk(T, st, 1000)] },
    { name: `${anim}: a natural stop and think at the same moment`, anim, item, events: (T) => [stop(anim, T, false), start("think", T)] },
    { name: `${anim}: a walk with no stop before it`, anim, item, events: (T, st) => [walk(T, st, 1000)] },
    { name: `${anim}: a cut stop told a second late together with its walk`, anim, item, late: 1000, events: (T, st) => [stop(anim, T, true), walk(T + 1000, st, 0)] },
    { name: `${anim}: stop, think, then the walk before the think could begin`, anim, item, events: (T, st) => [stop(anim, T, false), start("think", T), walk(T + 300, st, 1000)] },
  ]),
  { name: "cryo_in: the pod opens with cryo_out", anim: "cryo_in", item: "cryo_pod_1", events: (T) => [stop("cryo_in", T, false), start("cryo_out", T)] },
  { name: "cryo_out: a job arrives while stepping out of the pod", anim: "cryo_out", item: "cryo_pod_1", events: (T, st) => [stop("cryo_out", T, true), start("think", T), walk(T + 200, st, 1000)] },
];

describe("a seated, lying or pod state stopped by the server eases out without a jump", () => {
  for (const c of cases)
    it(c.name, () => {
      const w = worst(c);
      expect(w.root, `root ${w.root.toFixed(3)} m`).toBeLessThan(STEP.root);
      expect(w.core, `core ${w.core.toFixed(3)} m, ${w.at}`).toBeLessThan(STEP.core);
    });
});

describe("an approval right after a tool starts at its copy is seen", () => {
  it("shows approval between the tool start and the allowed restart", () => {
    let local = S0;
    const clock = new ServerClock(() => local);
    clock.sample(S0, S0);
    const live = new LiveState(clock);
    const world = buildWorld(null);
    const orb = spot("orb_cabinet_1");
    const env = (event: ServerEvent, t: number): ServerEnvelope => ({ seq: 1, server_time: t, event });
    const agent: ActorView = { actor: FEED.agent, robot: false, job_id: "j", at: orb.stand, walking: null, animation: null, title: null };
    live.apply([env({ type: "snapshot", world: { world_id: 1, name: "", open: true, reason: null, key_person: false }, connection: { connection_id: 1, name: "", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: null }, jobs: [], actors: [agent], items: [], approvals: [], docks: restingDocks(), needs: null, activity: null, chat: { answering: null, queued: [] }, limits: { attachments_max: 1, attachments_total_bytes: 1 }, calendar: NOON, chores: { chores: [] } } as ServerEvent, S0)]);
    const A = S0 + 1000;
    const batches: [number, ServerEvent[]][] = [
      [A, [start("SearchIndexTool", A, orb.id)]],
      [A + 50, [start("approval", A + 50, orb.id)]],
      [A + 700, [stop("approval", A + 700, false), start("SearchIndexTool", A + 700, orb.id)]],
    ];
    const seen = new Set<string>();
    let k = 0;
    for (let t = S0; t < A + 3000; t += 1000 / FPS) {
      while (k < batches.length && batches[k][0] <= t) {
        clock.sample(batches[k][0], batches[k][0]);
        live.apply(batches[k][1].map((e) => env(e, batches[k][0])));
        k++;
      }
      local = t;
      const f = live.frame(world).get(FEED.agent)!;
      if (f.move) seen.add(f.move);
    }
    expect([...seen]).toContain("approval");
  });
});
