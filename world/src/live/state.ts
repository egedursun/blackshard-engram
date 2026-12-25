import { COALESCE, KEPT, type ActorFrame } from "../anim/actor";
import { groupOf } from "../anim/moves";
import { BAYS } from "../anim/bays";
import { Feed, FEED } from "../anim/feed";
import { copiesOf } from "../anim/spots";
import type { BodyType } from "../character/outfit";
import type { ActorView, DockLight, ItemState, RobotState, ServerEnvelope, ServerEvent, Snapshot, WorldView } from "../protocol";
import type { Cues, World } from "../world";
import type { BusState } from "./bus";
import type { ServerClock } from "./clock";

export const LIVE = { squeeze: 0.6, grace: 5_000, cryo: "cryo_in", pod: "cryo_pod", asleep: 3_600_000, flightKeep: 10, kept: KEPT, flush: 50, trail: 256, lagCap: 3_000 };

export type ItemTrail = { id: string; lit: boolean; lock: boolean };

type Timed = Extract<ServerEvent, { type: "animation_stop" | "animation_start" | "actor_move" | "actor_teleport" }>;

export function retimed(e: Timed, now: number): Timed {
  if (e.type === "animation_stop") return e.at < now ? { ...e, at: now } : e;
  if (e.type === "animation_start") return e.start < now ? { ...e, start: now } : e;
  if (e.start >= now) return e;
  return { ...e, start: now, duration_ms: Math.max(e.start + e.duration_ms - now, e.duration_ms * LIVE.squeeze), hold_ms: Math.max(0, e.start + (e.hold_ms ?? 0) - now) };
}

export function restingDocks(): RobotState[] {
  return BAYS.map((dock, index) => ({ dock, index, light: "docked", occupied: true, robots: [], moves: [] }));
}

export function cryoAgent(at: number): ActorView {
  const pod = copiesOf(LIVE.pod)[0];
  return {
    actor: FEED.agent,
    robot: false,
    job_id: null,
    at: pod.stand,
    walking: null,
    animation: { actor: FEED.agent, animation: LIVE.cryo, item: pod.id, start: at, first_cycle_ms: 0 },
    title: null,
  };
}

function timeOf(e: Timed): number {
  return e.type === "animation_stop" ? e.at : e.start;
}

function shiftedBy(e: Timed, lag: number): Timed {
  if (lag <= 0) return e;
  if (e.type === "animation_stop") return { ...e, at: e.at + lag };
  return { ...e, start: e.start + lag };
}

export class Lags {
  private readonly lag = new Map<string, number>();

  of(actor: string): number {
    return this.lag.get(actor) ?? 0;
  }

  clear(): void {
    this.lag.clear();
  }

  paced(e: Timed, now: number): Timed {
    const t = timeOf(e);
    const late = Math.max(this.of(e.actor), now - t);
    if (late <= 0) return e;
    if (late > LIVE.lagCap) {
      this.lag.delete(e.actor);
      return retimed(e, now);
    }
    if (e.type === "actor_move" || e.type === "actor_teleport") {
      const end = e.start + e.duration_ms;
      const start = e.start + late;
      const duration = Math.max(end - start, e.duration_ms * LIVE.squeeze);
      const left = start + duration - end;
      if (left > 0) this.lag.set(e.actor, left);
      else this.lag.delete(e.actor);
      return { ...e, start, duration_ms: duration, hold_ms: Math.max(0, (e.hold_ms ?? 0) - late) };
    }
    if (e.type === "animation_start" && e.animation === FEED.idle) {
      this.lag.delete(e.actor);
      return shiftedBy(e, late);
    }
    this.lag.set(e.actor, late);
    return shiftedBy(e, late);
  }
}

export class LiveState {
  feed: Feed;
  world: WorldView | null = null;
  snapshots = 0;
  events = 0;
  readonly epoch: number;
  private readonly items = new Map<string, { lit: boolean; lock: boolean }>();
  private readonly queues = new Map<string, string[]>();
  readonly copies = new Map<string, { kind: string; lit: boolean; lock: boolean }>();
  private trail: ItemTrail[] = [];
  readonly docks = new Map<string, { robots: string[]; light: string }>();
  private lost: number | null = null;
  readonly lags = new Lags();
  private dialing = false;
  private live = false;

  constructor(
    readonly clock: ServerClock,
    private body: BodyType = "male",
  ) {
    this.epoch = clock.now();
    this.feed = this.resting();
  }

  get serving(): boolean {
    return this.live;
  }

  time(): number {
    return (this.clock.now() - this.epoch) / 1000;
  }

  setBody(body: BodyType): void {
    this.body = body;
  }

  apply(batch: readonly ServerEnvelope[]): void {
    const blips = new Set<ServerEvent>();
    batch.forEach((env, i) => {
      const e = env.event;
      if (e.type !== "animation_start" || groupOf(e.animation) !== "general" || LIVE.kept.includes(e.animation)) return;
      const next = batch.slice(i + 1).find((x) => x.event.type === "animation_start" && x.event.actor === e.actor);
      if (next && next.event.type === "animation_start" && next.event.start - e.start < COALESCE * 1000) {
        blips.add(e);
        for (const x of batch.slice(i + 1)) if (x.event.type === "animation_stop" && x.event.actor === e.actor && x.event.animation === e.animation) blips.add(x.event);
      }
    });
    for (const env of batch) if (!blips.has(env.event)) this.event(env.event);
  }

  event(e: ServerEvent): void {
    this.events++;
    switch (e.type) {
      case "snapshot":
        this.rebuild(e);
        break;
      case "item_state":
        this.item(e);
        break;
      case "world_state":
        this.world = e;
        break;
      case "animation_stop":
      case "animation_start":
      case "actor_move":
      case "actor_teleport":
        if (this.live) this.feed.event(this.lags.paced(e, this.clock.now()));
        break;
      case "capsule":
        if (this.live) this.feed.event(e);
        break;
      case "robot_state":
        this.docks.set(e.dock, { robots: [...e.robots], light: e.light });
        if (this.live) this.feed.event(e);
        break;
      default:
        break;
    }
  }

  connection(s: BusState): void {
    this.dialing = s === "connecting" || s === "open";
    if (s === "open") this.lost = null;
    else if (s === "idle") this.rest();
    else if (this.lost === null) this.lost = this.clock.local();
  }

  rest(): void {
    this.live = false;
    this.lost = null;
    this.world = null;
    this.items.clear();
    this.queues.clear();
    this.copies.clear();
    this.docks.clear();
    this.feed = this.resting();
  }

  lights(): (DockLight | null)[] {
    return BAYS.map((id) => (this.docks.get(id)?.light as DockLight | undefined) ?? this.feed.lights.get(id) ?? null);
  }

  queueOf(kind: string): readonly string[] {
    return this.queues.get(kind) ?? [];
  }

  frame(world: World): Map<string, ActorFrame> {
    if (this.live && this.lost !== null && this.clock.local() - this.lost > LIVE.grace) this.rest();
    const t = this.time();
    const keep = this.feed.flights.filter((f) => t < f.start + f.duration + LIVE.flightKeep);
    if (keep.length !== this.feed.flights.length) this.feed.flights.splice(0, this.feed.flights.length, ...keep);
    world.sync(this.feed.visible(t).filter((c) => this.live || !this.dialing || c.name !== FEED.agent));
    world.flights.splice(0, world.flights.length, ...this.feed.flights);
    return world.update(t, this.cues());
  }

  cues(): Cues {
    const queue = new Map<string, number>();
    for (const list of this.queues.values()) list.forEach((actor, i) => queue.set(actor, i + 1));
    return { items: this.items, queue, titles: this.feed.titles };
  }

  takeTrail(): ItemTrail[] {
    return this.trail.splice(0);
  }

  private item(s: ItemState): void {
    for (const c of s.copies) {
      this.copies.set(c.item_id, { kind: s.kind, lit: c.lit, lock: c.lock });
      this.trail.push({ id: c.item_id, lit: c.lit, lock: c.lock });
      if (this.trail.length > LIVE.trail) this.trail.shift();
      if (c.lit || c.lock) this.items.set(c.item_id, { lit: c.lit, lock: c.lock });
      else this.items.delete(c.item_id);
    }
    this.queues.set(s.kind, [...s.queue]);
  }

  private rebuild(s: Snapshot): void {
    const f = new Feed(this.epoch, this.body);
    this.lags.clear();
    this.items.clear();
    this.queues.clear();
    this.copies.clear();
    this.docks.clear();
    for (const i of s.items) this.item(i);
    for (const d of s.docks) this.docks.set(d.dock, { robots: [...d.robots], light: d.light });
    const agent = s.actors.find((a) => a.actor === FEED.agent);
    const asleep = !agent || (!s.world.open && !agent.animation && !agent.walking);
    const actors = asleep ? [...s.actors.filter((a) => a.actor !== FEED.agent), cryoAgent(this.clock.now() - LIVE.asleep)] : s.actors;
    f.snapshot({ docks: s.docks, actors });
    this.world = s.world;
    this.feed = f;
    this.live = true;
    this.lost = null;
    this.snapshots++;
  }

  private resting(): Feed {
    const f = new Feed(this.epoch, this.body);
    f.snapshot({ docks: restingDocks(), actors: [cryoAgent(this.clock.now() - LIVE.asleep)] });
    return f;
  }
}
