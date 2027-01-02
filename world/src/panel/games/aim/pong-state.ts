import { useSyncExternalStore } from "react";
import type { PongCup, PongThrowView, PongView } from "../../../protocol";
import { PONG, rimY, type RackCup } from "../../../items/pong/dims";

// Beer pong's pane state that is pure: both racks after any number of the game's throws (replayed from the throws'
// own `left`, as the engine keeps them), what a throw came to in words the pane shows, the sides' tallies, and the aimed
// lob the trajectory hint draws (the engine's physics.rs `solve`, the high solution).

export type Racks = { owner: PongCup[]; engram: PongCup[] };

const cupsOf = (list: RackCup[]): PongCup[] => list.map(([n, x, y]) => ({ n, x, y }));

export const FULL = (): PongCup[] => cupsOf(PONG.rack);
export const SMALL = (): PongCup[] => cupsOf(PONG.small);

/// Both racks after the first `k` throws: each throw leaves the defender's cups as the engine left them (after a
/// re-rack, in the small triangle), and the throw that starts overtime sets both sides' three again.
export function racksAt(view: Pick<PongView, "throws">, k: number): Racks {
  const out: Racks = { owner: FULL(), engram: FULL() };
  for (const t of view.throws.slice(0, k)) {
    if (t.then === "overtime") {
      out.owner = SMALL();
      out.engram = SMALL();
    } else if (t.by === "owner") out.engram = t.left.map((c) => ({ ...c }));
    else out.owner = t.left.map((c) => ({ ...c }));
  }
  return out;
}

/// Whether a side's cups stand in the small triangle after `k` throws (re-racked, or overtime).
export function smallAt(view: Pick<PongView, "throws">, k: number, side: "owner" | "engram"): boolean {
  let small = false;
  for (const t of view.throws.slice(0, k)) {
    if (t.then === "overtime") small = true;
    else if (t.rerack && (t.by === "owner" ? "engram" : "owner") === side) small = true;
  }
  return small;
}

export function hit(t: Pick<PongThrowView, "landing">): boolean {
  return t.landing === "cup" || t.landing === "rim" || t.landing === "next";
}

export type Said = "cup" | "rim" | "next" | "out" | "short" | "table" | "long" | "wide";

/// What a throw came to, as the pane says it: a table ball in front of the rack is short.
export function saidOf(t: Pick<PongThrowView, "landing" | "y">): Said {
  if (t.landing === "table") {
    const front = Math.max(...PONG.rack.map((c) => c[2])) + PONG.cup.rim * 1000;
    return t.y > front ? "short" : "table";
  }
  return t.landing as Said;
}

export type Tally = { throws: number; hits: number; left: number };

/// Each side's throws, the cups it sank and its cups left, after the first `k` throws.
export function talliesAt(view: Pick<PongView, "throws">, k: number): { owner: Tally; engram: Tally } {
  const racks = racksAt(view, k);
  const seen = view.throws.slice(0, k);
  const of = (by: "owner" | "engram"): Tally => ({ throws: seen.filter((t) => t.by === by).length, hits: seen.filter((t) => t.by === by && hit(t)).length, left: racks[by].length });
  return { owner: of("owner"), engram: of("engram") };
}

/// Where the turn stands after `k` throws: who throws, the throw in the turn (0 or 1), and the flags.
export function turnAt(view: Pick<PongView, "throws">, k: number, first: "owner" | "engram"): { by: "owner" | "engram"; thrown: number; back: boolean; rebuttal: boolean; overtime: number } {
  let by = first;
  let thrown = 0;
  let back = false;
  let rebuttal = false;
  let overtime = 0;
  for (const t of view.throws.slice(0, k)) {
    const other = t.by === "owner" ? "engram" : "owner";
    back = false;
    switch (t.then) {
      case "again":
        thrown = rebuttal ? 0 : thrown + 1;
        break;
      case "next":
        by = other;
        thrown = 0;
        break;
      case "back":
        thrown = 0;
        back = true;
        break;
      case "rebuttal":
        by = other;
        thrown = 0;
        rebuttal = true;
        break;
      case "overtime":
        by = other;
        thrown = 0;
        rebuttal = false;
        overtime += 1;
        break;
      default:
        break;
    }
    if (t.then === "next" || t.then === "back") rebuttal = false;
  }
  return { by, thrown, back, rebuttal, overtime };
}

// ---- the aimed lob (rules/pong.rs, minigames/pong/physics.rs) -----------------------------------------------------

const drop = () => PONG.release.height - rimY();

/// The pitch of the lob that reaches rack point (x, y) mm at `speed`, and the flight time: the engine's high solution.
export function lobTo(x: number, y: number, speed: number): { pitch: number; yaw: number; flight: number } {
  const along = PONG.table.length + PONG.release.back - y / 1000;
  const across = x / 1000;
  const d = Math.hypot(along, across);
  const yaw = Math.atan2(across, along);
  const dy = -drop();
  const g = PONG.gravity;
  const a = (g * d * d) / (2 * speed * speed);
  const disc = d * d - 4 * a * (a + dy);
  const pitch = disc < 0 ? (Math.PI / 2 + Math.atan(dy / d)) / 2 : Math.atan((d + Math.sqrt(disc)) / (2 * a));
  const vz = speed * Math.sin(pitch);
  const flight = (vz + Math.sqrt(vz * vz + 2 * g * drop())) / g;
  return { pitch, yaw, flight };
}

export function speedOf(power: number): number {
  return PONG.speed.min + Math.max(0, Math.min(1, power)) * (PONG.speed.max - PONG.speed.min);
}

export function powerOf(speed: number): number {
  return Math.max(0, Math.min(1, (speed - PONG.speed.min) / (PONG.speed.max - PONG.speed.min)));
}

/// The speed whose lob at the natural launch angle comes down on rack point (x, y) mm: the engine's `natural_speed`.
export function naturalSpeed(x: number, y: number): number {
  const d = Math.hypot(PONG.table.length + PONG.release.back - y / 1000, x / 1000);
  const c = Math.cos(PONG.naturalPitch);
  const t = Math.tan(PONG.naturalPitch);
  return Math.sqrt((PONG.gravity * d * d) / (2 * c * c * (d * t + drop())));
}

/// The rack depth (mm) a launch comes down at through the rim plane: the engine's `fly`.
function reachY(pitch: number, yaw: number, speed: number): number {
  const vh = speed * Math.cos(pitch);
  const vz = speed * Math.sin(pitch);
  const t = (vz + Math.sqrt(vz * vz + 2 * PONG.gravity * drop())) / PONG.gravity;
  return (PONG.table.length + PONG.release.back - vh * Math.cos(yaw) * t) * 1000;
}

/// The meter's sweet band for an aim at (x, y) mm, as the engine's `sweet`: the powers whose lob (worked out at the
/// depth's natural speed, thrown at the power's) comes down within the meter's band of the aimed depth, and its middle.
/// The far cups' band sits higher and is narrower.
export function sweetOf(x: number, y: number): { lo: number; mid: number; hi: number } {
  const nat = naturalSpeed(x, y);
  const { pitch, yaw } = lobTo(x, y, nat);
  const reach = (power: number) => reachY(pitch, yaw, speedOf(power));
  const mid = powerOf(nat);
  const h = 1e-4;
  const per = Math.max(1e-6, Math.abs((reach(mid - h) - reach(mid + h)) / (2 * h)));
  const half = PONG.meter.band / per;
  return { lo: mid - half, mid, hi: mid + half };
}

// ---- what the pane has shown: the pinned scoreboard follows the throws as they land in the scene ---------------

/// `shown`: the throws whose landing the pane has shown (the racks and tallies follow these); `done`: the throws it has
/// played out to their end (the turn follows these, as the owner's controls do).
type Shown = { game: number; shown: number; done?: number } | null;

let shownNow: Shown = null;
const listeners = new Set<() => void>();

export function publishShown(next: Shown): void {
  if (next?.game === shownNow?.game && next?.shown === shownNow?.shown && next?.done === shownNow?.done) return;
  shownNow = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/// How many of game `game`'s throws the pane has played out (all of them when the pane is not showing it).
export function useShown(game: number, total: number): number {
  const s = useSyncExternalStore(subscribe, () => shownNow, () => shownNow);
  return s && s.game === game ? Math.min(total, s.shown) : total;
}

/// How many of game `game`'s throws the pane has played out to their end, drinks and follows and all (all of them when
/// the pane is not showing it): the turn the scoreboard lights goes by these.
export function useDone(game: number, total: number): number {
  const s = useSyncExternalStore(subscribe, () => shownNow, () => shownNow);
  return s && s.game === game ? Math.min(total, s.done ?? s.shown) : total;
}
