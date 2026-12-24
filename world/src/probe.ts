import type { ServerEnvelope } from "./protocol";

export type WorldProbe = {
  ready: boolean;
  time: number;
  phase: string;
  frames: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  ghosts: string[];
  feed?: ServerEnvelope[];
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
