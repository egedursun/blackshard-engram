import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Actor, type ActorFrame } from "../../src/anim/actor";
import { BAYS, dockedAt } from "../../src/anim/bays";
import { Feed, FEED } from "../../src/anim/feed";
import { MOVES, move } from "../../src/anim/kits";
import { pathOf, WALK } from "../../src/anim/kits/kit";
import { spot, walkRoute } from "../../src/anim/spots";
import { sceneScript, SCENES } from "../../src/anim/scenes";
import type { DockMove, ServerEvent, Snapshot } from "../../src/protocol";
import type { MoveDef } from "../../src/anim/kits/types";
import { heldLayer } from "../../src/fx/held";
import { JOINTS } from "../../src/character/rig";
import { bodiesFor, itemsFor, runFor } from "./harness";
import { pending } from "./pending";

export const SNAP = { fps: 60, root: 0.08, rootSpeed: 3, joint: 0.12, jointSpeed: 7, heading: (17 * Math.PI) / 180, alpha: 0.25, slip: 0.002, contact: 0.004 };

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const POINTS = [-0.06, 0.045, 0.15];
const ENTER_STOPS = [0.2, 0.5, 0.8];

function place(f: ActorFrame): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(f.x, f.rootY, f.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading), new THREE.Vector3(1, 1, 1));
}

function joints(f: ActorFrame): THREE.Vector3[] {
  const m = place(f);
  return JOINTS.map((j) => new THREE.Vector3().setFromMatrixPosition(f.skeleton[j]).applyMatrix4(m));
}

function soles(f: ActorFrame): THREE.Vector3[] {
  const m = place(f);
  return (["L", "R"] as const).flatMap((s) => POINTS.map((z) => new THREE.Vector3(0, -0.061, z).applyMatrix4(f.skeleton[`foot.${s}`]).applyMatrix4(m)));
}

export function snapProblems(m: MoveDef, item: string | null, body: "male" | "female", opts: { stop?: number; cut?: boolean; robot?: boolean }): string[] {
  const run = runFor(m, item, { body, loops: 2, ...opts });
  return actorProblems(run.actor, run.end);
}

export function actorProblems(actor: Actor, end: number, from = 0): string[] {
  const run = { actor, end };
  const held = heldLayer();
  const dt = 1 / SNAP.fps;
  const out: string[] = [];
  const once = (key: string, msg: string) => {
    if (!out.some((x) => x.startsWith(key))) out.push(`${key} ${msg}`);
  };
  let prev: { f: ActorFrame; j: THREE.Vector3[]; s: THREE.Vector3[]; a: Map<string, number> } | null = null;
  const n = Math.ceil(run.end * SNAP.fps);
  for (let i = Math.floor(from * SNAP.fps); i <= n; i++) {
    const t = i * dt;
    const f = run.actor.at(t);
    held.update(f);
    const a = new Map<string, number>();
    for (const h of held.shown()) a.set(h.kind, Math.max(a.get(h.kind) ?? 0, h.opacity));
    const j = joints(f);
    const s = soles(f);
    if (prev && f.opacity > 0.99 && prev.f.opacity > 0.99) {
      const rd = Math.hypot(f.x - prev.f.x, f.y - prev.f.y, f.rootY - prev.f.rootY);
      if (rd > Math.max(SNAP.root, SNAP.rootSpeed * dt)) once("root", `${rd.toFixed(3)} m at ${t.toFixed(3)} (${f.phase})`);
      j.forEach((p, k) => {
        const d = p.distanceTo(prev!.j[k]);
        if (d > Math.max(SNAP.joint, SNAP.jointSpeed * dt)) once(`joint ${JOINTS[k]}`, `${d.toFixed(3)} m at ${t.toFixed(3)} (${f.phase})`);
      });
      const turn = Math.abs(Math.atan2(Math.sin(f.heading - prev.f.heading), Math.cos(f.heading - prev.f.heading)));
      if (turn > SNAP.heading) once("heading", `${((turn * 180) / Math.PI).toFixed(0)}° at ${t.toFixed(3)} (${f.phase})`);
      for (const k of new Set([...a.keys(), ...prev.a.keys()])) {
        const d = Math.abs((a.get(k) ?? 0) - (prev.a.get(k) ?? 0));
        if (d > SNAP.alpha) once(`prop ${k}`, `alpha jumps ${d.toFixed(2)} at ${t.toFixed(3)} (${f.phase})`);
      }
      if ((f.phase === "loop" && prev.f.phase === "loop") || (f.phase === "walking" && prev.f.phase === "walking"))
        s.forEach((p, k) => {
          const q = prev!.s[k];
          if (p.y > SNAP.contact || q.y > SNAP.contact) return;
          const d = Math.hypot(p.x - q.x, p.z - q.z);
          if (d > SNAP.slip) once("slip", `${(d * 1000).toFixed(1)} mm at ${t.toFixed(3)}`);
        });
    }
    prev = { f, j, s, a };
  }
  return out;
}

const WALKS: { name: string; path: { x: number; y: number }[]; heading: number; seconds: number }[] = [
  { name: "straight", path: [{ x: 22, y: 16 }, { x: 22, y: 20 }], heading: 0, seconds: 2 },
  { name: "brisk short", path: [{ x: 22, y: 16 }, { x: 22, y: 19 }], heading: 0, seconds: 1.5 },
  { name: "corners", path: [{ x: 22, y: 16 }, { x: 22, y: 18 }, { x: 24, y: 18.4 }, { x: 24.2, y: 20.5 }], heading: Math.PI / 2, seconds: 3.2 },
  { name: "turn back", path: [{ x: 22, y: 16 }, { x: 22, y: 18.2 }], heading: Math.PI, seconds: 1.45 },
  { name: "step", path: [{ x: 22, y: 16 }, { x: 22.5, y: 16.2 }], heading: 0, seconds: 0.5 },
];

describe("walks on the human and the robot rig: straight, corners, turning back, short steps and stops", () => {
  for (const robot of [false, true])
    for (const w of WALKS) {
      it(`${robot ? "robot" : "agent"} walk ${w.name} has no snaps or sliding feet`, () => {
        const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
        actor.push({ type: "actor_move", start: 0.3, duration: w.seconds, path: w.path });
        expect(actorProblems(actor, 0.3 + w.seconds + 1)).toEqual([]);
      });
      it(`${robot ? "robot" : "agent"} walk ${w.name} stops into a pose without snaps or sliding feet`, () => {
        const actor = new Actor({ robot, start: { x: w.path[0].x, y: w.path[0].y, heading: w.heading } });
        actor.push({ type: "actor_move", start: 0.3, duration: w.seconds, path: w.path });
        const at = 0.3 + w.seconds * 0.6;
        actor.push({ type: "animation_start", start: at, animation: "stopped", item: null });
        expect(actorProblems(actor, at + 2, at - 0.3)).toEqual([]);
      });
    }
});

describe("no snaps, pops or foot slips at 60 fps through enter, loop, exit and cut", () => {
  for (const m of MOVES.filter((x) => (!pick || pick.has(x.id)))) {
    it.skipIf(pending(m.id, "snaps"))(`${m.id} moves without snaps, prop pops or sliding feet`, () => {
      const item = itemsFor(m)[0];
      const problems: string[] = [];
      for (const body of bodiesFor(m)) {
        problems.push(...snapProblems(m, item, body, {}).map((p) => `${body}: ${p}`));
        problems.push(...snapProblems(m, item, body, { stop: m.enter + m.loop * 0.5, cut: true }).map((p) => `${body} cut: ${p}`));
        if (m.enter > 0.3)
          for (const k of ENTER_STOPS)
            for (const cut of [true, false]) problems.push(...snapProblems(m, item, body, { stop: m.enter * k, cut }).map((p) => `${body} ${cut ? "cut" : "stopped"} at ${k} of the enter: ${p}`));
      }
      if (m.group === "general") {
        problems.push(...snapProblems(m, item, "male", { robot: true }).map((p) => `robot: ${p}`));
        problems.push(...snapProblems(m, item, "male", { robot: true, stop: m.enter + m.loop * 0.5, cut: true }).map((p) => `robot cut: ${p}`));
      }
      expect(problems).toEqual([]);
    });
  }
});

const EPOCH = 1_000_000;
const LIFT_MS = 3000;
const EXIT_MS = 2000;

const LIVE_STOPS: { id: string; item: string; ms: number }[] = [
  { id: "window_seat", item: "window_seat_3", ms: 2966 },
  { id: "window_seat", item: "window_seat_1", ms: 2969 },
  { id: "eat", item: "synthesizer_food_1", ms: 5951 },
];

describe("pastimes stopped in their enter through the live feed, as the server sends it after a walk in", () => {
  const live = LIVE_STOPS.filter((x) => !pick || pick.has(x.id));
  if (!live.length) it.skip("has no picked moves", () => {});
  for (const c of live)
    for (const cut of [false, true]) {
      it(`${c.id} at ${c.item} ${cut ? "cut" : "stopped"} ${c.ms} ms into its enter leaves without snaps`, () => {
        const s = spot(c.item);
        const f = new Feed(EPOCH);
        const back = { x: s.stand.x - Math.sin(s.look) * 1.5, y: s.stand.y - Math.cos(s.look) * 1.5 };
        f.snapshot({ docks: [], actors: [{ actor: FEED.agent, robot: false, job_id: null, at: back, walking: null, animation: null, title: null }] });
        const walk = Math.round((1.5 / WALK) * 1000);
        const start = EPOCH + 500 + walk;
        f.event({ type: "actor_move", actor: FEED.agent, path: [back, s.stand], start: EPOCH + 500, duration_ms: walk, hold_ms: 0, teleport: false });
        f.event({ type: "animation_start", actor: FEED.agent, animation: c.id, item: c.item, start, first_cycle_ms: 0 });
        f.event({ type: "animation_stop", actor: FEED.agent, animation: c.id, at: start + c.ms, cut });
        const a = f.cast.get(FEED.agent)!;
        expect(actorProblems(a.actor, f.sec(start + c.ms) + move(c.id).exit + 1, f.sec(start) - 0.2)).toEqual([]);
      });
    }
});

function play(a: Actor, id: string, bay: string, at: number): number {
  const m = move(id);
  a.push({ type: "animation_start", start: at, animation: m.id, item: bay });
  a.push({ type: "animation_stop", at: at + m.loop, animation: m.id });
  return at + m.loop + m.exit;
}

function walk(a: Actor, path: { x: number; y: number }[], at: number): number {
  const d = pathOf(path).length / WALK;
  a.push({ type: "actor_move", start: at, duration: d, path });
  return at + d;
}

function empty(bay: string): Snapshot {
  return { docks: BAYS.map((id, i) => ({ dock: id, index: i, light: "docked", occupied: id !== bay, robots: [], moves: [] })), actors: [] } as unknown as Snapshot;
}

describe.skipIf(!!pick && !pick.has("robot_lift_up") && !pick.has("robot_lift_down"))("robot lift sequences on the robot rig through the dock, the walk and the feed", () => {
  for (const bay of BAYS) {
    it(`${bay}: dock_out, walk out and back, dock_in, lift_down, lift_up and walk out again without snaps or sliding feet`, () => {
      const s = spot(bay);
      const a = new Actor({ robot: true, start: dockedAt(s) });
      let t = play(a, FEED.moves.out, bay, 0.5);
      t = walk(a, [s.pose, s.lookAt], t);
      t = walk(a, [s.lookAt, s.pose], t + 0.6);
      t = play(a, FEED.moves.into, bay, t + 0.1);
      t = play(a, FEED.moves.down, bay, t + 0.5);
      t = play(a, FEED.moves.up, bay, t + 0.5);
      t = walk(a, [s.front(0, 0, 0.25), s.lookAt].map((p) => (Array.isArray(p) ? { x: p[0], y: p[2] } : p)), t);
      expect(actorProblems(a, t + 1)).toEqual([]);
    });

    it(`${bay}: a fetched robot rises on the lift and walks out through the feed without snaps or sliding feet`, () => {
      const s = spot(bay);
      const f = new Feed(EPOCH);
      f.snapshot(empty(bay));
      const start = EPOCH + 500;
      const moves: DockMove[] = [
        { kind: "fetch", actor: "robot:a", start, duration_ms: LIFT_MS, title: null },
        { kind: "exit", actor: "robot:a", start: start + LIFT_MS, duration_ms: EXIT_MS, title: null },
      ];
      const events: ServerEvent[] = [
        { type: "actor_move", actor: "robot:a", path: [s.pose, s.lookAt], start: start + LIFT_MS, duration_ms: EXIT_MS, hold_ms: 0, teleport: false },
        { type: "animation_start", actor: "robot:a", animation: "think", item: null, start: start + LIFT_MS + EXIT_MS, first_cycle_ms: 0 },
        { type: "robot_state", dock: bay, index: BAYS.indexOf(bay), light: "on_duty", occupied: false, robots: ["robot:a"], moves },
      ];
      for (const e of events) f.event(e);
      const c = f.cast.get("robot:a")!;
      const up = move(FEED.moves.up);
      const end = 0.5 + up.loop + up.exit + pathOf([s.pose, s.lookAt]).length / WALK + 2;
      expect(actorProblems(c.actor, end, c.since)).toEqual([]);
    });

    it(`${bay}: a fetched robot walks out and turns back toward a desk through the feed without snaps`, () => {
      const s = spot(bay);
      const f = new Feed(EPOCH);
      f.snapshot(empty(bay));
      const start = EPOCH + 500;
      const route = walkRoute(s.lookAt, spot("hacker_station_4").stand);
      const walkMs = Math.round((pathOf(route).length / WALK) * 1000);
      const moves: DockMove[] = [
        { kind: "fetch", actor: "robot:b", start, duration_ms: LIFT_MS, title: null },
        { kind: "exit", actor: "robot:b", start: start + LIFT_MS, duration_ms: EXIT_MS, title: null },
      ];
      const events: ServerEvent[] = [
        { type: "actor_move", actor: "robot:b", path: [s.pose, s.lookAt], start: start + LIFT_MS, duration_ms: EXIT_MS, hold_ms: 0, teleport: false },
        { type: "animation_start", actor: "robot:b", animation: "think", item: null, start: start + LIFT_MS + EXIT_MS, first_cycle_ms: 0 },
        { type: "animation_stop", actor: "robot:b", animation: "think", at: start + LIFT_MS + EXIT_MS, cut: false },
        { type: "actor_move", actor: "robot:b", path: route, start: start + LIFT_MS + EXIT_MS, duration_ms: walkMs, hold_ms: 0, teleport: false },
        { type: "robot_state", dock: bay, index: BAYS.indexOf(bay), light: "on_duty", occupied: false, robots: ["robot:b"], moves },
      ];
      for (const e of events) f.event(e);
      const c = f.cast.get("robot:b")!;
      const end = 0.5 + (LIFT_MS + EXIT_MS + walkMs) / 1000 + f.lag.get("robot:b")! + 2;
      expect(actorProblems(c.actor, end, c.since)).toEqual([]);
    });

    it(`${bay}: the docked robot walks onto the lift and sinks through the feed without snaps`, () => {
      const f = new Feed(EPOCH);
      f.snapshot(empty("none"));
      const start = EPOCH + 500;
      f.event({ type: "robot_state", dock: bay, index: BAYS.indexOf(bay), light: "docked", occupied: true, robots: [], moves: [{ kind: "store", actor: null, start, duration_ms: LIFT_MS, title: null }] });
      const c = [...f.cast.values()].find((x) => x.until !== null)!;
      expect(actorProblems(c.actor, c.until! - 0.02)).toEqual([]);
    });
  }
});

describe.skipIf(!!pick && !pick.has("robot_lift_up") && !pick.has("robot_lift_down"))("robot scenes walk out of the dock, off the lift and to the door without snaps", () => {
  for (const name of SCENES)
    for (const bay of name === "agent_run" || name === "capsules" ? [1] : BAYS.map((_, i) => i + 1)) {
      it(`${name} at bay ${bay} has no snaps or sliding feet`, () => {
        const sc = sceneScript(name, bay);
        const problems = sc.cast.flatMap((c) => actorProblems(c.actor, sc.length).map((p) => `${c.name}: ${p}`));
        expect(problems).toEqual([]);
      });
    }
});
