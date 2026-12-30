import type { ChoreView, ServerEnvelope } from "../protocol";
import type { ActorFrame } from "../anim/actor";

export function choresIn(env: ServerEnvelope): ChoreView[] | null {
  const e = env.event;
  if (e.type === "snapshot") return e.chores?.chores ?? null;
  if (e.type === "chores") return e.chores;
  return null;
}

// The `?chores=` fixture: a build-up per chore, 1 to 3. A fraction is a level between two stages (1.5 is half way
// from build-up one to two), so a still can show the build-up mid-way. It holds at the fixture's time 0.
const SPAN = 1e12;

export function choresParam(search: string): ChoreView[] | null {
  const raw = new URLSearchParams(search).get("chores");
  if (!raw) return null;
  try {
    const stages = JSON.parse(raw) as Record<string, number>;
    if (!stages || typeof stages !== "object") return null;
    const out: ChoreView[] = [];
    for (const [chore, n] of Object.entries(stages)) {
      const level = Math.max(0, Math.min(3, Number(n)));
      if (!(level >= 0.5)) continue;
      const whole = Math.max(1, Math.min(3, Math.floor(level)));
      const frac = whole >= 3 ? 0 : level - whole;
      const last = -frac * SPAN;
      const at = (k: number) => (k < whole - 1 ? last : k === whole - 1 ? last : k === whole && frac > 0 ? (1 - frac) * SPAN : Number.MAX_SAFE_INTEGER);
      out.push({ chore, since: at(0), stages: [at(0), at(1), at(2)] });
    }
    return out;
  } catch {
    return null;
  }
}

/** How long each chore's work runs, the loop the engram or a robot plays (server `rules::chores::CHORE_MS`; a test
 * reads the Rust table and holds the two equal). The work that counts is this less the move's enter. */
export const CHORE_MS: Record<string, number> = {
  dishes: 60_000,
  wipe_table: 30_000,
  make_bed: 30_000,
  laundry: 30_000,
  fold: 40_000,
  iron: 60_000,
  trash: 45_000,
  sweep: 60_000,
  dust: 45_000,
  mop: 60_000,
  clean_bathroom: 60_000,
  windows: 45_000,
  scrubber_filter: 45_000,
  tank_check: 30_000,
  power_check: 40_000,
};

/** A chore being worked on now, as an actor frame shows it: the move's phase and its time in it, whether it was cut,
 * when its loop started (server ms) and how long its enter is (s). The engram, a robot it handed the chore to and a
 * robot that took the chore over on its own all show the same. */
export type ChoreWork = { chore: string; phase: "enter" | "loop" | "exit"; t: number; cut: boolean; loopAt: number; enter: number };

export function choreWork(frames: Iterable<ActorFrame>, actorTime: number, nowMs: number): ChoreWork[] {
  const out = new Map<string, ChoreWork>();
  for (const f of frames)
    for (const i of f.items) {
      if (!i.move || !(i.move in CHORE_MS) || i.phase === "idle" || i.loopAt === undefined || out.has(i.move)) continue;
      out.set(i.move, { chore: i.move, phase: i.phase, t: i.t, cut: i.cut, loopAt: nowMs - (actorTime - i.loopAt) * 1000, enter: i.enter ?? 0 });
    }
  return [...out.values()];
}
