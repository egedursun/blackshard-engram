import type { AudioEngine } from "../audio/engine";
import type { ActorFrame } from "../anim/actor";
import { FEED } from "../anim/feed";
import { toWorld } from "../anim/frame";
import { calendarIn } from "../live/calendar";
import type { ServerEnvelope } from "../protocol";
import type { DayPart } from "../protocol/DayPart";
import { SoundBank } from "./bank";
import { SFX_CATALOGUE } from "./catalogue";
import { SFX } from "./rules";
import { Player, SfxDirector, type Later, type Seen } from "./director";
import { MopSounds } from "./mops";
import type { Heard } from "../items/mops/layer";

export type Sfx = {
  director: SfxDirector;
  bank: SoundBank;
  take(batch: readonly ServerEnvelope[]): void;
  frame(frames: Map<string, ActorFrame>, doors: number[], now: number): void;
  mops(heard: Heard[], now: number, quiet: boolean): void;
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
  const fx = f.items.find((i) => i.move === f.move) ?? null;
  return { name, x: f.x, y: f.y, move: f.move, phase: f.phase, robot: robotName(name), opacity: f.opacity, feet, play: fx ? { item: fx.id, phase: fx.phase, t: fx.t, cycle: fx.cycle, fx } : null };
}

const later: Later = (run, ms) => void setTimeout(run, ms);

type IdleHost = { requestIdleCallback?: (run: () => void, o?: { timeout: number }) => number };

export function whenIdle(host: IdleHost = globalThis as IdleHost): (run: () => void) => void {
  return (run) => (host.requestIdleCallback ? host.requestIdleCallback(run, { timeout: SFX.warmWait * 1000 }) : setTimeout(run, SFX.warmGap * 1000));
}

export function startSfx(engine: AudioEngine, part: DayPart, bank = new SoundBank(() => engine.context())): Sfx {
  const player = new Player(engine, bank, later, Math.random);
  const director = new SfxDirector(player, part);
  const mops = new MopSounds(player);
  bank.warm(SFX_CATALOGUE.sounds.map((s) => s.id), whenIdle());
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
    mops(heard, now, quiet) {
      mops.frame(heard, now, quiet);
    },
    dispose() {
      mops.dispose();
      director.dispose();
    },
  };
}
