import type { ServerEnvelope } from "./protocol";
import type { Scene } from "./live/scene";
import type { Gpu } from "./scene/prime";
import type { ScreenStats } from "./fx/screen";
import type { FirstPersonProbe } from "./owner/first-person";

export type ActorProbe = { x: number; y: number; rootY: number; heading: number; phase: string; move: string | null; opacity: number };

export type LiveProbe = { serverTime: number; t: number; offset: number | null; seq: number; gaps: number; snapshots: number; events: number; open: boolean | null; serving: boolean; socket: string };

export type WorldProbe = {
  ready: boolean;
  time: number;
  phase: string;
  frames: number;
  frameMs: number;
  drawCalls: number;
  // The draw calls of the first frame drawn, before any layer loaded after the house arrives (ROOM_DRAWS).
  firstDrawCalls?: number;
  // The draw calls of the first frame drawn once every layer loaded after the house is in (main.ts `layers`): the steady
  // scene (ROOM_DRAWS_STEADY).
  steadyDrawCalls?: number;
  triangles: number;
  ghosts: string[];
  feed?: ServerEnvelope[];
  live?: LiveProbe;
  actors?: Record<string, ActorProbe>;
  lit?: string[];
  flights?: number;
  scene?: Scene;
  bodies?: ReadonlyMap<string, { actor: { playedBetween(from: number, to: number): { move: string; t: number }[]; at(t: number): { x: number; y: number } } }>;
  now?: () => number;
  // Every item state each probed frame showed, drawn or passed between frames, with its screen time (probe-kit noteItems).
  itemTrail?: { t: number; id: string; lit: boolean; lock: boolean }[];
  fx?: Record<string, number>;
  face?: { angle: number; hidden: boolean; shown: boolean; at: number };
  sky?: { mix: Record<string, number>; daylight: number; dusk: number; turn: number; pools: number; glow: number };
  gpu?: Gpu;
  tv?: ScreenStats;
  game?: ScreenStats;
  cinema?: { level: number; beam: boolean; veil: number; screen: ScreenStats } | null;
  drones?: { flying: number; mist: number; scans: number; holograms: number; waves: number; shown: boolean } | null;
  memory?: { geometries: number; textures: number; programs: number };
  // The person's own body in first person (owner/first-person.ts), or null when they are not in the world.
  owner?: FirstPersonProbe | null;
  mops?: { shown: boolean; robots: number; trail: number; scans: number; at: { x: number; y: number; kind: string }[] };
};

declare global {
  interface Window {
    __world?: WorldProbe;
  }
}

export const FEED_MAX = 5000;

export function probing(search: string): boolean {
  return new URLSearchParams(search).has("probe");
}

export function probeOf(win: Window): WorldProbe {
  win.__world ??= { ready: false, time: 0, phase: "", frames: 0, frameMs: 0, drawCalls: 0, triangles: 0, ghosts: [] };
  return win.__world;
}

export function record(win: Window, env: ServerEnvelope): void {
  const probe = probeOf(win);
  const feed = (probe.feed ??= []);
  feed.push(env);
  if (feed.length > FEED_MAX) feed.splice(0, feed.length - FEED_MAX);
}
