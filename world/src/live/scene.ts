import type { Actor, ActorFrame } from "../anim/actor";
import { FEED } from "../anim/feed";
import { CAPSULE } from "../fx/capsule";
import type { ItemTrail, LiveState } from "./state";

export type SceneActor = { x: number; y: number; animation: string | null; item: string | null };

export type Scene = {
  actors: Record<string, SceneActor>;
  items: Record<string, { lit: boolean; lock: boolean; queue: number | null }>;
  docks: Record<string, { robots: string[]; light: string }>;
  capsules: { color: "blue" | "green"; from: string; to: string }[];
  closed: boolean;
  passed: Record<string, PassedActor[]>;
  passedItems: Record<string, PassedItem[]>;
};

export type PassedItem = { lit: boolean; lock: boolean };

export type PassedActor = { x: number; y: number; animation: string | null };

export const PASSED_STEP = 0.05;
export const PASSED_SPAN = 10;
export const PASSED_STEPS = 12;

export function passedBetween(actors: Iterable<[string, Actor]>, from: number, to: number): Record<string, PassedActor[]> {
  const out: Record<string, PassedActor[]> = {};
  for (const [name, actor] of actors) {
    if (name.startsWith(FEED.residentPrefix)) continue;
    const seen: PassedActor[] = [];
    const start = Math.max(from, to - PASSED_SPAN);
    const step = Math.max(PASSED_STEP, (to - start) / PASSED_STEPS);
    for (let t = start + step; t < to; t += step) {
      const f = actor.at(t);
      seen.push({ x: f.x, y: f.y, animation: animationOf(f) });
    }
    const looked = new Set(seen.map((p) => p.animation));
    for (const played of actor.playedBetween(start, to)) {
      if (looked.has(played.move)) continue;
      looked.add(played.move);
      const f = actor.at(played.t);
      seen.push({ x: f.x, y: f.y, animation: played.move });
    }
    if (seen.length) out[name] = seen;
  }
  return out;
}

export function itemsBetween(actors: Iterable<[string, Actor]>, from: number, to: number, trail: readonly ItemTrail[] = []): Record<string, PassedItem[]> {
  const out: Record<string, PassedItem[]> = {};
  const add = (id: string, lit: boolean, lock: boolean) => {
    if (!lit && !lock) return;
    const list = (out[id] ??= []);
    if (!list.some((x) => x.lit === lit && x.lock === lock)) list.push({ lit, lock });
  };
  for (const [name, actor] of actors) {
    if (name.startsWith(FEED.residentPrefix)) continue;
    const start = Math.max(from, to - PASSED_SPAN);
    const step = Math.max(PASSED_STEP, (to - start) / PASSED_STEPS);
    for (let t = start + step; t < to; t += step) for (const fx of actor.at(t).items) add(fx.id, fx.lit > 0.5, fx.lock > 0.5);
  }
  for (const c of trail) add(c.id, c.lit, c.lock);
  return out;
}

export function animationOf(f: ActorFrame): string | null {
  if (f.phase === "walking") return "walk";
  if (f.phase === "done" || f.phase === "idle") return null;
  return f.move;
}

export function sceneOf(live: LiveState, frames: Map<string, ActorFrame>, t: number, passed: Record<string, PassedActor[]> = {}, since = t, passedItems: Record<string, PassedItem[]> = {}): Scene {
  const actors: Scene["actors"] = {};
  for (const [name, f] of frames) {
    if (name.startsWith(FEED.residentPrefix)) continue;
    actors[name] = { x: f.x, y: f.y, animation: animationOf(f), item: f.items.find((i) => i.actor !== null)?.id ?? null };
  }
  const items: Scene["items"] = {};
  for (const [id, c] of live.copies) {
    const waiting = live.queueOf(c.kind).length;
    items[id] = { lit: c.lit, lock: c.lock, queue: waiting > 0 ? waiting : null };
  }
  for (const f of frames.values())
    for (const fx of f.items) {
      const known = items[fx.id] ?? { lit: false, lock: false, queue: null };
      items[fx.id] = { ...known, lit: known.lit || fx.lit > 0.5, lock: known.lock || fx.lock > 0.5 };
    }
  const docks: Scene["docks"] = {};
  for (const [id, d] of live.docks) {
    const home = live.feed.residentOf(id);
    docks[id] = { robots: home && !home.startsWith(FEED.residentPrefix) && !d.robots.includes(home) ? [...d.robots, home] : [...d.robots], light: d.light };
  }
  const capsules = live.feed.flights.filter((f) => t >= f.start && Math.min(since, t) <= f.start + f.duration + CAPSULE.open).map((f) => ({ color: f.color, from: f.from, to: f.to }));
  return { actors, items, docks, capsules, closed: live.world?.open === false, passed, passedItems };
}
