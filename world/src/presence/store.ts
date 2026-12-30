import type { CalendarView, ChoreView, DressView, MopsView, ServerEnvelope } from "../protocol";

export const AGENT = "agent";
const LEAVING = new Set(["robot_dock_in", "robot_lift_down"]);

export type NeedState = { need: string; value: number; tr: string; en: string };
export type Robot = { id: string; title: string | null };

export type Presence = {
  ready: boolean;
  open: boolean;
  name: string;
  animation: string | null;
  dressing: boolean;
  restyle: boolean;
  answering: boolean;
  approval: boolean;
  waiting: string[];
  needs: NeedState[] | null;
  robots: Robot[];
  calendar: CalendarView | null;
  chores: ChoreView[] | null;
  mops: MopsView | null;
  /// The tablet outside: the tool on its screen ("typing" while the answer is written) and what it waits for.
  tablet?: { tool: string | null; waiting: string | null } | null;
};

const TABLET_MOVES = /^tablet(_seat\.|$)/;

function tabletOf(a: { animation: string; tablet?: { tool?: string; waiting?: string } } | null | undefined): Presence["tablet"] {
  return a && TABLET_MOVES.test(a.animation) ? { tool: a.tablet?.tool ?? null, waiting: a.tablet?.waiting ?? null } : null;
}

export const EMPTY: Presence = { ready: false, open: false, name: "", animation: null, dressing: false, restyle: false, answering: false, approval: false, waiting: [], needs: null, robots: [], calendar: null, chores: null, mops: null };

function same(a: Presence, b: Presence): boolean {
  return (
    a.ready === b.ready &&
    a.open === b.open &&
    a.name === b.name &&
    a.animation === b.animation &&
    a.dressing === b.dressing &&
    a.restyle === b.restyle &&
    a.answering === b.answering &&
    a.approval === b.approval &&
    a.waiting.join() === b.waiting.join() &&
    JSON.stringify(a.needs) === JSON.stringify(b.needs) &&
    a.robots.length === b.robots.length &&
    a.robots.every((r, i) => r.id === b.robots[i].id && r.title === b.robots[i].title) &&
    JSON.stringify(a.calendar) === JSON.stringify(b.calendar) &&
    JSON.stringify(a.chores) === JSON.stringify(b.chores) &&
    JSON.stringify(a.mops) === JSON.stringify(b.mops) &&
    JSON.stringify(a.tablet ?? null) === JSON.stringify(b.tablet ?? null)
  );
}

const RESTYLED = new Set(["body", "build", "skin", "eyes", "hair", "beard"]);

function restyled(d: DressView): boolean {
  return d.beats.length > 0 && d.beats.every((b) => b.slots.every((s) => RESTYLED.has(s)));
}

export function reduce(p: Presence, env: ServerEnvelope): Presence {
  const e = env.event;
  switch (e.type) {
    case "snapshot": {
      const agent = e.actors.find((a) => !a.robot && a.actor === AGENT) ?? e.actors.find((a) => !a.robot);
      const titles = new Map(e.jobs.map((j) => [j.job_id, j.title] as const));
      const homeward = new Set((e.docks ?? []).flatMap((d) => d.moves.filter((m) => m.kind === "settle" && m.actor).map((m) => m.actor as string)));
      const walking = e.activity?.status === "walking" ? e.activity : null;
      return {
        ready: true,
        open: e.world.open,
        name: e.world.name,
        animation: walking ? walking.animation : (agent?.animation?.animation ?? (e.activity && e.activity.status === "running" ? e.activity.animation : null)),
        dressing: !!agent?.animation?.dress?.beats.length || (!!e.activity?.dressing && (e.activity.status === "running" || e.activity.status === "walking")),
        restyle: agent?.animation?.dress ? restyled(agent.animation.dress) : !!e.activity?.restyle,
        answering: e.chat.answering !== null,
        approval: e.approvals.some((a) => a.state === "waiting"),
        waiting: e.approvals.filter((a) => a.state === "waiting").map((a) => `${a.job_id}/${a.call_id ?? a.tool}`),
        needs: e.needs?.needs.map((n) => ({ need: n.need, value: n.value, tr: n.tr, en: n.en })) ?? null,
        robots: e.actors.filter((a) => a.robot && !homeward.has(a.actor)).map((a) => ({ id: a.actor, title: a.title ?? (a.job_id ? (titles.get(a.job_id) ?? null) : null) })),
        calendar: e.calendar ?? null,
        chores: e.chores?.chores ?? null,
        mops: e.mops ?? null,
        tablet: tabletOf(agent?.animation),
      };
    }
    case "chores":
      return { ...p, chores: e.chores };
    case "mops":
      return { ...p, mops: { robots: e.robots, frozen_at: e.frozen_at, quiet: e.quiet } };
    case "calendar": {
      const { type, ...calendar } = e;
      void type;
      return { ...p, calendar };
    }
    case "station": {
      const { type, ...station } = e;
      void type;
      return p.calendar ? { ...p, calendar: { ...p.calendar, station } } : p;
    }
    case "world_state":
      return { ...p, open: e.open, name: e.name || p.name };
    case "chat_state":
      return { ...p, answering: e.answering !== null };
    case "approval": {
      const key = `${e.job_id}/${e.call_id ?? e.tool}`;
      const rest = p.waiting.filter((k) => k !== key);
      const waiting = e.state === "waiting" ? [...rest, key] : rest;
      return { ...p, waiting, approval: waiting.length > 0 };
    }
    case "needs":
      return { ...p, needs: e.needs.map((n) => ({ need: n.need, value: n.value, tr: n.tr, en: n.en })) };
    case "animation_start": {
      if (e.actor === AGENT) return { ...p, animation: e.animation, dressing: !!e.dress?.beats.length, restyle: !!e.dress && restyled(e.dress), tablet: tabletOf(e) };
      if (!e.actor.startsWith("robot")) return p;
      if (LEAVING.has(e.animation)) return { ...p, robots: p.robots.filter((r) => r.id !== e.actor) };
      return p.robots.some((r) => r.id === e.actor) ? p : { ...p, robots: [...p.robots, { id: e.actor, title: null }] };
    }
    case "animation_stop":
      return e.actor === AGENT && p.animation === e.animation ? { ...p, animation: null, dressing: false, restyle: false, tablet: null } : p;
    case "robot_state": {
      let robots = p.robots;
      for (const m of e.moves) {
        const id = m.actor;
        if (!id) continue;
        if (m.kind === "settle") {
          if (robots.some((r) => r.id === id)) robots = robots.filter((r) => r.id !== id);
          continue;
        }
        const known = robots.find((r) => r.id === id);
        const title = m.title ?? known?.title ?? null;
        if (known && known.title === title) continue;
        robots = known ? robots.map((r) => (r.id === id ? { ...r, title } : r)) : [...robots, { id, title }];
      }
      return robots === p.robots ? p : { ...p, robots };
    }
    case "activity_state":
      if (e.status === "running" || e.status === "walking") return { ...p, animation: e.animation, dressing: e.dressing === true, restyle: e.restyle === true };
      return p.animation === e.animation ? { ...p, animation: null, dressing: false, restyle: false } : p;
    default:
      return p;
  }
}

export class PresenceStore {
  view: Presence = EMPTY;
  private listeners = new Set<() => void>();

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  get = (): Presence => this.view;

  apply(env: ServerEnvelope): void {
    const next = reduce(this.view, env);
    if (next === this.view || same(next, this.view)) return;
    this.view = next;
    for (const l of [...this.listeners]) l();
  }

  set(view: Presence): void {
    this.view = view;
    for (const l of [...this.listeners]) l();
  }

  reset(): void {
    this.set(EMPTY);
  }
}
