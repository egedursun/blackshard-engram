import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Feed } from "../../src/anim/feed";
import type { Seam } from "../../src/anim/actor";
import type { ActorView, RobotState, ServerEvent } from "../../src/protocol";
import { BOUNDARY } from "../../src/anim/boundary";
import { useStation } from "../station-setup";
import { rule } from "../rules";
import { Motion } from "../../src/live/hitch";
import { knownHitch } from "../anim/hitches";

// The segment boundary gate, screen half. The streams come from the real server (`server/src/body/boundary.rs`
// runs every life kind and variant through chained, cut, stopped and closed-and-reopened sequences) and play here
// through the screen's real Feed and Actor, for every actor in them. Two things are checked:
// - the start pose agreement: every play begins where the rendered root already is (the server walked the body to
//   the move's entry stand), and every walk asks for no more than the fastest legal walk;
// - root continuity: sampled at the frame rate, no root moves more than one frame's legal step.
// Regenerate the streams with `ENGRAM_WORLD_WRITE_BOUNDARY=1 cargo test boundary` in world/server.

useStation();

export type View = { at: number; seen: number; actors: ActorView[]; docks: RobotState[] };
// `closed`: the span (ms) the world was closed. No screen watches a closed world, so the running screen's checks end
// where it closes, and the screen that comes back is checked from its reconnect snapshot on.
export type Scenario = { name: string; start: { x: number; y: number }; events: ServerEvent[]; views: View[]; closed: [number, number] | null };

// Where the running screen stops watching: the end of the stream, or the moment the world closed.
export function watched(s: Scenario, end: number): number {
  return s.closed ? Math.min(end, s.closed[0] / 1000) : end;
}
const DIR = join(__dirname, "fixtures", "boundary");
const parts = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .sort((a, b) => parseInt(a) - parseInt(b))
  .map((f) => JSON.parse(readFileSync(join(DIR, f), "utf8")) as { scenarios: Scenario[]; moves: string[] });
export const data = { scenarios: parts.flatMap((p) => p.scenarios), moves: [...new Set(parts.flatMap((p) => p.moves))].sort() };

const FPS = rule("FRAME_HZ");
const STEP = rule("ROOT_FRAME_MM") / 1000;
const FASTEST = rule("walk_speed_max_mms") / 1000;

function timeOf(e: ServerEvent): number {
  if (e.type === "animation_stop") return e.at;
  if (e.type === "actor_move" || e.type === "actor_teleport" || e.type === "animation_start") return e.start;
  return 0;
}

export type Found = { scenario: string; actor: string; what: string };

export function play(s: Scenario): { feed: Feed; end: number } {
  const feed = new Feed(0);
  const first = s.views[0];
  feed.snapshot({ docks: first.docks, actors: first.actors });
  let end = 0;
  for (const e of s.events) {
    feed.event(e);
    const t = timeOf(e) / 1000;
    end = Math.max(end, t + (e.type === "actor_move" || e.type === "actor_teleport" ? e.duration_ms / 1000 : 0));
  }
  return { feed, end: end + BOUNDARY.tail };
}

// A screen that connects (or comes back and asks for a snapshot) at `v.at` builds a fresh Feed from the snapshot's
// actors and the events sent after it. Every root it draws must be where the running screen drew it.
export function reconnectProblems(s: Scenario, running: Feed, end: number): Found[] {
  const out: Found[] = [];
  for (const v of s.views.slice(1)) {
    const fresh = new Feed(0);
    fresh.snapshot({ docks: v.docks, actors: v.actors });
    for (const e of s.events.slice(v.seen)) fresh.event(e);
    const t = v.at / 1000;
    const back = !!s.closed && v.at >= s.closed[1];
    for (const c of back ? [] : fresh.cast.values()) {
      const old = running.cast.get(c.name);
      if (!old || old.since > t) continue;
      const a = old.actor.frameAt(t);
      const b = c.actor.frameAt(t);
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const tr = old.actor.trail(t);
      if (d > BOUNDARY.start && a.opacity > 0.99) out.push({ scenario: s.name, actor: c.name, what: `reconnect at ${t.toFixed(2)} s draws the root ${d.toFixed(2)} m away, in ${tr.cur.kind} ${tr.cur.move ?? ""} (${tr.cur.phase})` });
    }
    out.push(...rootProblems(`${s.name} reconnected at ${t.toFixed(2)} s`, fresh, end, t, s.events).map((f) => ({ ...f, what: `after reconnect: ${f.what}` })));
  }
  return out;
}

export function seamProblems(name: string, actor: string, seams: Seam[]): Found[] {
  const out: Found[] = [];
  for (const m of seams) {
    const at = `${m.kind} ${m.move ?? ""} at ${m.t0.toFixed(2)} s after ${m.prev.kind} ${m.prev.move ?? ""} (${m.prev.phase})`;
    if (m.bridged && m.length > BOUNDARY.settle) out.push({ scenario: name, actor, what: `bridged ${m.length.toFixed(2)} m: ${at}` });
    else if (m.gap > BOUNDARY.start) out.push({ scenario: name, actor, what: `start gap ${m.gap.toFixed(2)} m: ${at}` });
    if (m.kind === "walk" && !m.bridged && m.length > BOUNDARY.start && m.speed > FASTEST + 1e-3) out.push({ scenario: name, actor, what: `rushed ${m.speed.toFixed(2)} m/s over ${m.length.toFixed(2)} m: ${at}` });
  }
  return out;
}

// Inside a segment the root is a continuous function of time; a jump can only happen at a boundary. So the root is
// sampled at the frame rate from just before every segment start and event until `BOUNDARY.dense` seconds after
// it, and at a coarse rate elsewhere, where the bound is the fastest legal walk over the longer step.
export function samples(marks: number[], from: number, end: number): number[] {
  const at = new Set<number>();
  for (let i = Math.floor(from * FPS); i <= Math.ceil(end * FPS); i += BOUNDARY.coarse) at.add(i);
  for (const m of marks) {
    if (!Number.isFinite(m)) continue;
    for (let i = Math.max(Math.floor(from * FPS), Math.floor((m - BOUNDARY.before) * FPS)); i <= Math.min(Math.ceil(end * FPS), Math.ceil((m + BOUNDARY.dense) * FPS)); i++) at.add(i);
  }
  return [...at].sort((a, b) => a - b);
}

export function rootProblems(name: string, feed: Feed, end: number, from = 0, events: ServerEvent[] = []): Found[] {
  const out: Found[] = [];
  const times = events.map((e) => timeOf(e) / 1000);
  for (const c of feed.cast.values()) {
    let prev: { x: number; y: number; o: number; i: number } | null = null;
    const first = Math.max(from, c.since);
    const marks = [...times, ...c.actor.seams(end).map((m) => m.t0)];
    for (const i of samples(marks, first, end)) {
      const t = i / FPS;
      const f = c.actor.frameAt(t);
      if (prev && f.opacity > 0.99 && prev.o > 0.99) {
        const d = Math.hypot(f.x - prev.x, f.y - prev.y);
        const dt = (i - prev.i) / FPS;
        if (d > (dt * FPS <= 1 + 1e-9 ? STEP : STEP + FASTEST * dt) + 1e-6) {
          const tr = c.actor.trail(t);
          out.push({ scenario: name, actor: c.name, what: `root jumps ${d.toFixed(2)} m at ${t.toFixed(2)} s in ${tr.cur.kind} ${tr.cur.move ?? ""} (${tr.cur.phase}) after ${tr.prev?.kind ?? "-"} ${tr.prev?.move ?? ""} (${tr.prev?.phase ?? "-"})` });
          break;
        }
      }
      prev = { x: f.x, y: f.y, o: f.opacity, i };
    }
  }
  return out;
}


// The hitch half of the gate (src/live/hitch.ts): every actor's motion frame by frame from `HITCH_WINDOW.before` s
// ahead of every segment start and event until `HITCH_WINDOW.after` s after it (where hand-overs, cut exits, halts
// and re-plans settle), through the screen's own hitch detector, root, pose and soles. One finding per actor and
// kind.
export const HITCH_WINDOW = { before: 0.25, after: 1.2 };

export function hitchProblems(name: string, feed: Feed, end: number, from = 0, events: ServerEvent[] = []): Found[] {
  const out: Found[] = [];
  for (const c of feed.cast.values()) {
    const first = Math.max(from, c.since);
    const marks = [...events.filter((e) => "actor" in e && e.actor === c.name).map((e) => timeOf(e) / 1000), ...c.actor.seams(end).map((m) => m.t0)];
    const at = new Set<number>();
    for (const m of marks) {
      if (!Number.isFinite(m)) continue;
      for (let i = Math.max(Math.ceil(first * FPS), Math.floor((m - HITCH_WINDOW.before) * FPS)); i <= Math.min(Math.floor(end * FPS), Math.ceil((m + HITCH_WINDOW.after) * FPS)); i++) at.add(i);
    }
    const motion = new Motion();
    const seen = new Set<string>();
    let last = -2;
    for (const i of [...at].sort((a, b) => a - b)) {
      if (i !== last + 1) motion.reset();
      last = i;
      const t = i / FPS;
      const f = c.actor.at(t);
      const tr = c.actor.trail(t);
      for (const h of motion.push(t, { x: f.x, y: f.y, heading: f.heading, opacity: f.opacity, rootY: f.rootY, skeleton: f.skeleton, planted: !!f.frame.planted || f.phase === "walking" }, tr)) {
        const key = `${h.kind} ${h.part}`;
        if (seen.has(key) || knownHitch(`hitch ${key}`, `${name} · ${c.name}`)) continue;
        seen.add(key);
        out.push({ scenario: name, actor: c.name, what: `hitch ${key} ${h.value.toFixed(1)} over ${h.limit.toFixed(1)} at ${t.toFixed(2)} s in ${tr.cur.kind} ${tr.cur.move ?? ""} (${tr.cur.phase}) after ${tr.prev?.kind ?? "-"} ${tr.prev?.move ?? ""} (${tr.prev?.phase ?? "-"})` });
      }
    }
  }
  return out;
}
