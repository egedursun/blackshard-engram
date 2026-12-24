import { hasMove, move } from "../anim/kits";
import { FEED, isRobot } from "../anim/feed";
import type { ActivityView, ActorMove, ActorTeleport, AnimationStart, NeedView, ServerEnvelope, ServerEvent, Snapshot } from "../protocol";
import type { BusState } from "./bus";

export type AgentState = "idle" | "walking" | "working" | "thinking" | "talking" | "approval" | "sleeping" | "cryo";

export type RobotModel = { actor: string; title: string | null; state: AgentState; activity: string | null; item: string | null };

export type AgentModel = { state: AgentState; activity: string | null; group: string | null; item: string | null; kind: string | null; copy: number | null };

export type NeedModel = { need: string; value: number; label: { tr: string; en: string } };

export type WorldModel = {
  connected: boolean;
  open: boolean | null;
  name: string | null;
  agent: AgentModel;
  robots: RobotModel[];
  needs: NeedModel[] | null;
  life: ActivityView | null;
};

type Body = { title: string | null; play: { id: string; item: string | null; start: number } | null; walkEnd: number };

const STATE: Record<string, AgentState> = { think: "thinking", talk: "talking", approval: "approval", answer_wait: "approval", sleep: "sleeping", cryo_in: "cryo", cryo_out: "cryo" };

export function stateOf(animation: string | null, walking: boolean, open: boolean | null): AgentState {
  if (open === false) return "cryo";
  if (walking) return "walking";
  if (!animation) return "idle";
  const named = STATE[animation];
  if (named) return named;
  const group = hasMove(animation) ? move(animation).group : null;
  if (group === "tool" || group === "activity" || group === "idle_time") return "working";
  return "idle";
}

export function copyOf(item: string | null): { kind: string | null; copy: number | null } {
  const m = item ? /^(.*)_(\d+)$/.exec(item) : null;
  return m ? { kind: m[1], copy: Number(m[2]) } : { kind: item, copy: null };
}

export function emptyModel(): WorldModel {
  return { connected: false, open: null, name: null, agent: { state: "cryo", activity: null, group: null, item: null, kind: null, copy: null }, robots: [], needs: null, life: null };
}

export type Timer = { set(run: () => void, ms: number): unknown; clear(handle: unknown): void };

const realTimer: Timer = { set: (run, ms) => setTimeout(run, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export class WorldViewModel {
  private model: WorldModel = emptyModel();
  private key = JSON.stringify(this.model);
  private readonly listeners = new Set<(m: WorldModel) => void>();
  private bodies = new Map<string, Body>();
  private needs: NeedView[] | null = null;
  private life: ActivityView | null = null;
  private open: boolean | null = null;
  private name: string | null = null;
  private connected = false;
  private timer: unknown = null;

  constructor(
    private readonly now: () => number,
    private readonly timers: Timer = realTimer,
  ) {}

  get(): WorldModel {
    return this.model;
  }

  subscribe(listener: (m: WorldModel) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  apply(batch: readonly ServerEnvelope[]): void {
    for (const env of batch) this.event(env.event);
    this.publish();
  }

  connection(s: BusState): void {
    const connected = s === "open";
    if (s === "idle") this.clear();
    if (connected !== this.connected) {
      this.connected = connected;
      this.publish();
    }
  }

  private clear(): void {
    this.bodies.clear();
    this.needs = null;
    this.life = null;
    this.open = null;
    this.name = null;
  }

  private body(actor: string): Body {
    let b = this.bodies.get(actor);
    if (!b) {
      b = { title: null, play: null, walkEnd: 0 };
      this.bodies.set(actor, b);
    }
    return b;
  }

  private snapshot(s: Snapshot): void {
    this.clear();
    this.open = s.world.open;
    this.name = s.world.name;
    this.needs = s.needs?.needs ?? null;
    this.life = s.activity;
    for (const a of s.actors) {
      const b = this.body(a.actor);
      b.title = a.title;
      if (a.animation) b.play = { id: a.animation.animation, item: a.animation.item, start: a.animation.start };
      if (a.walking) b.walkEnd = a.walking.start + a.walking.duration_ms;
    }
    for (const d of s.docks) for (const m of d.moves) if (m.actor && m.title) this.body(m.actor).title = m.title;
  }

  private walk(e: ActorMove | ActorTeleport): void {
    this.body(e.actor).walkEnd = e.start + e.duration_ms;
  }

  private start(e: AnimationStart): void {
    this.body(e.actor).play = { id: e.animation, item: e.item, start: e.start };
  }

  private event(e: ServerEvent): void {
    switch (e.type) {
      case "snapshot":
        this.snapshot(e);
        break;
      case "world_state":
        this.open = e.open;
        this.name = e.name;
        break;
      case "needs":
        this.needs = e.needs;
        break;
      case "activity_state":
        this.life = e;
        break;
      case "actor_move":
      case "actor_teleport":
        this.walk(e);
        break;
      case "animation_start":
        this.start(e);
        break;
      case "animation_stop": {
        const b = this.bodies.get(e.actor);
        if (b?.play?.id === e.animation) b.play = null;
        break;
      }
      case "robot_state":
        for (const m of e.moves) {
          if (!m.actor) continue;
          if (m.title) this.body(m.actor).title = m.title;
          if (m.kind === "settle") this.bodies.delete(m.actor);
        }
        break;
      default:
        break;
    }
  }

  private build(now: number): WorldModel {
    const agent = this.bodies.get(FEED.agent);
    const play = agent?.play ?? null;
    const where = copyOf(play?.item ?? null);
    const robots: RobotModel[] = [...this.bodies.entries()]
      .filter(([name]) => isRobot(name))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([actor, b]) => ({ actor, title: b.title, state: stateOf(b.play?.id ?? null, now < b.walkEnd, true), activity: b.play?.id ?? null, item: b.play?.item ?? null }));
    return {
      connected: this.connected,
      open: this.open,
      name: this.name,
      agent: {
        state: this.open === null ? "cryo" : stateOf(play?.id ?? null, !!agent && now < agent.walkEnd, this.open),
        activity: play?.id ?? null,
        group: play && hasMove(play.id) ? move(play.id).group : null,
        item: play?.item ?? null,
        kind: where.kind,
        copy: where.copy,
      },
      robots,
      needs: this.needs?.map((n) => ({ need: n.need, value: n.value, label: { tr: n.tr, en: n.en } })) ?? null,
      life: this.life,
    };
  }

  private publish(): void {
    const now = this.now();
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    const ends = [...this.bodies.values()].map((b) => b.walkEnd).filter((t) => t > now);
    if (ends.length) this.timer = this.timers.set(() => this.publish(), Math.min(...ends) - now + 1);
    const next = this.build(now);
    const key = JSON.stringify(next);
    if (key === this.key) return;
    this.key = key;
    this.model = next;
    for (const l of [...this.listeners]) l(next);
  }
}
