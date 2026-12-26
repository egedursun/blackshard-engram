import type { AudioEngine } from "../audio/engine";
import type { ActorFrame } from "../anim/actor";
import { FEED } from "../anim/feed";
import { toWorld } from "../anim/frame";
import { calendarIn } from "../live/calendar";
import type { ServerEnvelope } from "../protocol";
import type { DayPart } from "../protocol/DayPart";
import { SoundBank } from "./bank";
import { Player, SfxDirector, type Later, type Seen } from "./director";

export type Sfx = {
  director: SfxDirector;
  bank: SoundBank;
  take(batch: readonly ServerEnvelope[]): void;
  frame(frames: Map<string, ActorFrame>, doors: number[], now: number): void;
  dispose(): void;
};

export function robotName(name: string): boolean {
  return name.startsWith(FEED.robotPrefix) || name.startsWith(FEED.residentPrefix);
}

export function seenOf(name: string, f: ActorFrame): Seen {
  const feet: Seen["feet"] = {};
  for (const side of ["L", "R"] as const) {
    const foot = f.frame.feet[side];
    if (!foot) continue;
    const w = toWorld(f.frame, foot.p);
    feet[side] = { x: w[0], y: w[2] };
  }
  const fx = f.items.find((i) => i.move === f.move && i.phase === "loop") ?? null;
  return { name, x: f.x, y: f.y, move: f.move, phase: f.phase, robot: robotName(name), opacity: f.opacity, feet, play: fx ? { item: fx.id, t: fx.t, cycle: fx.cycle } : null };
}

const later: Later = (run, ms) => void setTimeout(run, ms);

export function startSfx(engine: AudioEngine, part: DayPart, bank = new SoundBank(() => engine.context())): Sfx {
  const director = new SfxDirector(new Player(engine, bank, later, Math.random), part);
  return {
    director,
    bank,
    take(batch) {
      for (const env of batch) {
        const c = calendarIn(env);
        if (c) director.setPart(c.part);
      }
    },
    frame(frames, doors, now) {
      director.frame([...frames].map(([name, f]) => seenOf(name, f)), doors, now);
    },
    dispose() {
      director.dispose();
    },
  };
}
