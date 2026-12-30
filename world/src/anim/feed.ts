import type { BodyType } from "../character/outfit";
import type { Vec3 } from "../character/pose";
import { flightSeconds, type Flight } from "../fx/capsule";
import type { ActorMove, ActorTeleport, AnimationStart, AnimationStop, Capsule, DockLight, DockMove, RobotState, ServerEvent, Snapshot } from "../protocol";
import { Actor, SEGMENT_BLEND, type ActorEvent, type TabletEvent } from "./actor";
import { dockedAt } from "./bays";
import { IN_PLACE } from "./ekb";
import { hasMove, move } from "./moves";
import { nearestOf, spot } from "./spots";
import { house } from "../house";
import { onStationLoaded, stationLoaded } from "../station/registry";

export const FEED = {
  agent: "agent",
  robotPrefix: "robot:",
  residentPrefix: "dock:",
  station: "robot_station",
  idle: "idle",
  once: ["cryo_out"] as readonly string[],
  tube: { up: 1.25, forward: 0.45 },
  flightY: 1.4,
  pathMatch: 0.05,
  moves: { out: "robot_dock_out", into: "robot_dock_in", up: "robot_lift_up", down: "robot_lift_down" },
};

export type FeedCast = { name: string; actor: Actor; since: number; until: number | null };

type Exit = { dock: string; start: number; duration: number; ready: number; stand: { x: number; y: number } };

type Timed = { type: "actor_move"; e: ActorMove } | { type: "actor_teleport"; e: ActorTeleport } | { type: "animation_start"; e: AnimationStart } | { type: "animation_stop"; e: AnimationStop };

export function isRobot(name: string): boolean {
  return name.startsWith(FEED.robotPrefix);
}

export function residentName(dock: string): string {
  return `${FEED.residentPrefix}${dock}`;
}

export class Feed {
  readonly cast = new Map<string, FeedCast>();
  readonly flights: Flight[] = [];
  readonly lights = new Map<string, DockLight>();
  readonly lag = new Map<string, number>();
  readonly titles = new Map<string, string>();
  private readonly seen = new Set<string>();
  private readonly resident = new Map<string, string>();
  private readonly exits = new Map<string, Exit>();
  private readonly pending = new Map<string, Timed[]>();
  // Events of an actor held, in order, while one of its moves names a station item (a café table) before the
  // station has loaded; they play as soon as it has (it loads right after the house is first drawn).
  private readonly held = new Map<string, Timed[]>();
  private holding = false;

  constructor(
    readonly epoch: number,
    readonly body: BodyType = "male",
  ) {}

  sec(ms: number): number {
    return (ms - this.epoch) / 1000;
  }

  residentOf(dock: string): string | null {
    return this.resident.get(dock) ?? null;
  }

  visible(t: number): FeedCast[] {
    return [...this.cast.values()].filter((c) => c.since <= t && (c.until === null || t < c.until));
  }

  snapshot(s: Pick<Snapshot, "docks" | "actors">): void {
    for (const d of s.docks) {
      this.lights.set(d.dock, d.light);
      // A bay whose robot is still being drawn on its way in gets that robot as its resident from the settle below.
      const settling = d.moves.some((m) => m.kind === "settle" && !!m.actor && s.actors.some((a) => a.actor === m.actor));
      if (d.occupied && !settling && !this.resident.has(d.dock)) this.addResident(d.dock, -Infinity);
    }
    for (const d of s.docks) for (const m of d.moves) if (m.kind !== "settle") this.dockMove(d.dock, m);
    for (const a of s.actors) {
      if (a.title) this.titles.set(a.actor, a.title);
      const from = a.replanned?.[0]?.path[0] ?? a.walking?.path[0] ?? a.at;
      if (!this.cast.has(a.actor) && !(a.robot && this.exits.has(a.actor))) this.create(a.actor, a.robot, { x: from.x, y: from.y, heading: 0 }, -Infinity);
      // The last play and its stop come first, so the body stands where that exit left it, as on a watching screen.
      if (a.ended) {
        this.timed({ type: "animation_start", e: a.ended.start });
        this.timed({ type: "animation_stop", e: a.ended.stop });
      }
      for (const w of a.replanned ?? []) this.timed({ type: "actor_move", e: w });
      // A play that starts with the walk (the walk holds for its exit) was sent before it, so it goes first here too.
      const first = !!a.animation && !!a.walking && a.animation.start <= a.walking.start;
      if (first && a.animation) this.timed({ type: "animation_start", e: a.animation });
      if (a.walking) this.timed({ type: "actor_move", e: a.walking });
      if (!first && a.animation) this.timed({ type: "animation_start", e: a.animation });
      if (a.animation && FEED.once.includes(a.animation.animation) && a.animation.first_cycle_ms > 0)
        this.timed({ type: "animation_stop", e: { actor: a.actor, animation: a.animation.animation, at: a.animation.start + a.animation.first_cycle_ms, cut: false } });
    }
    for (const d of s.docks) for (const m of d.moves) if (m.kind === "settle") this.dockMove(d.dock, m);
  }

  event(ev: ServerEvent): void {
    switch (ev.type) {
      case "snapshot":
        this.snapshot(ev);
        break;
      case "actor_move":
        this.timed({ type: "actor_move", e: ev });
        break;
      case "actor_teleport":
        this.timed({ type: "actor_teleport", e: ev });
        break;
      case "animation_start":
        this.timed({ type: "animation_start", e: ev });
        break;
      case "animation_stop":
        this.timed({ type: "animation_stop", e: ev });
        break;
      case "robot_state":
        this.robotState(ev);
        break;
      case "capsule":
        this.capsule(ev);
        break;
      default:
        break;
    }
  }

  robotState(r: RobotState): void {
    this.lights.set(r.dock, r.light);
    for (const m of r.moves) this.dockMove(r.dock, m);
  }

  private create(name: string, robot: boolean, start: { x: number; y: number; heading: number }, since: number): FeedCast {
    const c: FeedCast = { name, actor: new Actor({ robot, start, body: this.body }), since, until: null };
    this.cast.set(name, c);
    return c;
  }

  private addResident(dock: string, since: number): FeedCast {
    const c = this.create(residentName(dock), true, dockedAt(spot(dock)), since);
    this.resident.set(dock, c.name);
    return c;
  }

  private rename(from: string, to: string): FeedCast | null {
    const c = this.cast.get(from);
    if (!c) return null;
    this.cast.delete(from);
    const next = { ...c, name: to };
    this.cast.set(to, next);
    return next;
  }

  private dockMove(dock: string, m: DockMove): void {
    const key = `${dock}|${m.kind}|${m.start}|${m.actor ?? ""}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    if (m.actor && m.title) this.titles.set(m.actor, m.title);
    const s = spot(dock);
    const t = this.sec(m.start);
    const d = m.duration_ms / 1000;
    if (m.kind === "fetch" && m.actor) {
      const c = this.cast.get(m.actor) ?? this.create(m.actor, true, { x: s.pose.x, y: s.pose.y, heading: s.poseLook }, d > 0 ? t + SEGMENT_BLEND : t);
      if (d > 0) {
        const up = move(FEED.moves.up);
        c.actor.push({ type: "animation_start", start: t, animation: up.id, item: dock });
        c.actor.push({ type: "animation_stop", at: t + up.loop, animation: up.id });
        this.exits.set(m.actor, { dock, start: m.start, duration: 0, ready: t + up.loop + up.exit, stand: s.pose });
      }
    } else if (m.kind === "exit" && m.actor) {
      const fetched = this.exits.get(m.actor);
      let c = this.cast.get(m.actor) ?? null;
      if (!c) {
        const r = this.resident.get(dock);
        this.resident.delete(dock);
        c = (r ? this.rename(r, m.actor) : null) ?? this.create(m.actor, true, dockedAt(s), t);
      }
      let ready = Math.max(t, fetched?.ready ?? t);
      if (d > 0 && !fetched) {
        const out = move(FEED.moves.out);
        c.actor.push({ type: "animation_start", start: t, animation: out.id, item: dock });
        c.actor.push({ type: "animation_stop", at: t + out.loop, animation: out.id });
        ready = t + out.loop + out.exit;
      }
      this.exits.set(m.actor, { dock, start: m.start, duration: m.duration_ms, ready, stand: s.pose });
      const queued = this.pending.get(m.actor) ?? [];
      this.pending.delete(m.actor);
      for (const q of queued) this.timed(q);
    } else if (m.kind === "store") {
      const r = this.resident.get(dock);
      const c = (r ? this.cast.get(r) : null) ?? this.addResident(dock, -Infinity);
      this.resident.delete(dock);
      if (d > 0) {
        const down = move(FEED.moves.down);
        c.actor.push({ type: "animation_start", start: t, animation: down.id, item: dock });
        c.actor.push({ type: "animation_stop", at: t + down.loop, animation: down.id });
        c.until = t + down.loop + down.exit;
      } else c.until = t;
    } else if (m.kind === "settle" && m.actor) {
      const c = this.cast.get(m.actor);
      if (!c) {
        this.addResident(dock, t);
        return;
      }
      const into = move(FEED.moves.into);
      c.actor.push({ type: "animation_start", start: t + (this.lag.get(m.actor) ?? 0), animation: into.id, item: dock });
      this.resident.set(dock, m.actor);
      this.exits.delete(m.actor);
    }
  }

  private early(q: Timed): boolean {
    if (q.type !== "animation_start" || stationLoaded() || !hasMove(q.e.animation)) return false;
    const kind = move(q.e.animation).item;
    const known = (id: string) => house.items.some((i) => i.id === id);
    if (q.e.item !== null) return !known(q.e.item);
    return kind !== null && kind !== IN_PLACE && !house.items.some((i) => i.item === kind);
  }

  private waitStation(): void {
    if (this.holding) return;
    this.holding = true;
    const off = onStationLoaded(() => {
      off();
      this.holding = false;
      const all = [...this.held];
      this.held.clear();
      for (const [, list] of all) for (const q of list) this.timed(q);
    });
  }

  private known(q: Extract<Timed, { type: "animation_start" }>, at: { x: number; y: number }): Timed | null {
    if (!hasMove(q.e.animation) || q.e.animation === FEED.idle) return null;
    const m = move(q.e.animation);
    let item = q.e.item;
    if (item !== null) {
      try {
        spot(item);
      } catch {
        item = null;
      }
    }
    if (item === null && m.item !== null && m.item !== IN_PLACE) {
      try {
        item = nearestOf(m.item, at).id;
      } catch {
        item = null;
      }
    }
    return item === q.e.item ? q : { type: "animation_start", e: { ...q.e, item } };
  }

  private timed(raw: Timed): void {
    let q: Timed | null = raw;
    const name = q.e.actor;
    if (!this.cast.has(name)) {
      if (isRobot(name)) {
        const list = this.pending.get(name) ?? [];
        list.push(q);
        this.pending.set(name, list);
        return;
      }
      const at = q.type === "actor_move" ? q.e.path[0] : q.type === "actor_teleport" ? q.e.from : null;
      this.create(name, false, { x: at?.x ?? 0, y: at?.y ?? 0, heading: 0 }, -Infinity);
    }
    const c = this.cast.get(name)!;
    if (this.held.has(name) || this.early(q)) {
      const list = this.held.get(name) ?? [];
      list.push(q);
      this.held.set(name, list);
      this.waitStation();
      return;
    }
    if (q.type === "animation_start") {
      q = this.known(q, c.actor.frameAt(this.sec(q.e.start)));
      if (!q) return;
    }
    if (q.type === "actor_move" && this.exitWalk(name, q.e, c)) return;
    const lag = this.lag.get(name) ?? 0;
    c.actor.push(this.shifted(q, lag));
  }

  private exitWalk(name: string, e: ActorMove, c: FeedCast): boolean {
    const x = this.exits.get(name);
    if (!x || x.duration <= 0 || e.duration_ms <= 0 || e.teleport) return false;
    const first = e.path[0];
    if (!first || Math.hypot(first.x - x.stand.x, first.y - x.stand.y) > FEED.pathMatch || e.start < x.start) return false;
    const natural = Math.max(e.duration_ms - (e.hold_ms ?? 0), 1) / 1000;
    const start = Math.max(x.ready, this.sec(e.start));
    c.actor.push({ type: "actor_move", start, duration: natural, path: e.path });
    this.lag.set(name, Math.max(0, start + natural - this.sec(e.start + e.duration_ms)));
    this.exits.set(name, { ...x, duration: 0 });
    return true;
  }

  private shifted(q: Timed, lag: number): ActorEvent {
    if (q.type === "actor_move") return { type: "actor_move", start: this.sec(q.e.start) + lag, duration: q.e.duration_ms / 1000, path: q.e.path, teleport: q.e.teleport, hold: (q.e.hold_ms ?? 0) / 1000 };
    if (q.type === "actor_teleport") {
      const halt = q.e.duration_ms === 0 && Math.hypot(q.e.at.x - q.e.from.x, q.e.at.y - q.e.from.y) < FEED.pathMatch;
      if (halt) return { type: "actor_move", start: this.sec(q.e.start) + lag, duration: 0, path: [q.e.at] };
      return { type: "actor_move", start: this.sec(q.e.start) + lag, duration: q.e.duration_ms / 1000, path: [q.e.from, q.e.at], teleport: true, hold: (q.e.hold_ms ?? 0) / 1000 };
    }
    if (q.type === "animation_start") {
      const tb = q.e.tablet;
      const tablet: TabletEvent | null = tb
        ? {
            tool: tb.tool ?? null,
            waiting: tb.waiting ?? null,
            since: this.sec(tb.since) + lag,
            base: tb.base ? { animation: tb.base.animation, start: this.sec(tb.base.start) + lag, item: tb.base.item, book: tb.base.book ?? null, board: null, dress: tb.base.dress ?? null, track: tb.base.track ?? null, dish: tb.base.dish ?? null, walk: tb.base.walk_mms ?? null } : null,
            holdFrom: tb.hold_from === undefined ? null : this.sec(tb.hold_from) + lag,
            setDown: tb.set_down,
            standing: tb.standing,
            swim: tb.swim ? { seconds: tb.swim.swim_ms / 1000 } : null,
          }
        : null;
      return { type: "animation_start", start: this.sec(q.e.start) + lag, animation: q.e.animation, item: q.e.item, seats: q.e.people === undefined ? null : { people: q.e.people, lit: q.e.lit ?? [] }, tv: q.e.tv ?? null, book: q.e.book ?? null, dress: q.e.dress ?? null, track: q.e.track ?? null, dish: q.e.dish ?? null, walk: q.e.walk_mms ?? null, board: q.e.board ? { view: q.e.board, at: q.e.board.moved && q.e.board.moved.at > 0 ? this.sec(q.e.board.moved.at) + lag : null, shift: this.sec(q.e.start) + lag - q.e.start / 1000 } : null, tablet, resumed: q.e.resumed === undefined ? null : q.e.resumed / 1000 };
    }
    return { type: "animation_stop", at: this.sec(q.e.at) + lag, animation: q.e.animation, cut: !!q.e.cut };
  }

  capsule(c: Capsule): void {
    const from = this.cast.get(c.from);
    const to = this.cast.get(c.to);
    if (!from || !to) return;
    const start = this.sec(c.start);
    const a = from.actor.frameAt(start);
    const b = to.actor.frameAt(start);
    const near = c.color === "blue" ? a : b;
    const tube = c.tube ? nearestOf(FEED.station, { x: near.x, y: near.y }).front(0, FEED.tube.up, FEED.tube.forward) : null;
    const pa: Vec3 = c.color === "blue" && tube ? tube : [a.x, FEED.flightY, a.y];
    const pb: Vec3 = c.color === "green" && tube ? tube : [b.x, FEED.flightY, b.y];
    const duration = flightSeconds(pa, pb);
    this.flights.push({ color: c.color, from: c.from, to: c.to, start, duration, tube });
  }
}
