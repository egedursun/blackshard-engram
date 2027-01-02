import { Actor, type ActorFrame } from "../anim/actor";
import { WALK } from "../anim/kits/kit";
import { hasMove, move } from "../anim/moves";
import { spot, walkRoute } from "../anim/spots";
import type { BodyType, Build } from "../character/outfit";
import type { Point } from "../layout";
import type { BookView } from "../protocol/BookView";
import type { TvView } from "../protocol/TvView";

// The person's own body doing what the engram does at an item (DUNYAYA-GIRIS.md: "Senin animasyonların engramınkilerle
// aynıdır"): the engram's own move, played by the engram's own player (anim/actor.ts) on the person's rig, with the
// same props, item effects and sounds (the body joins the world's bodies while it plays: world.ts `own`). It walks
// there first at the engram's walk (the same gait), plays the move's enter and loops its loop for as long as the
// person stays, and on `stop` plays the move's exit and hands the body back to the keys where it stands.
//
// A seat the engram already sits on is shared along its bench (the corner sofa): the whole play runs `shift` metres
// aside, the walk, the move, the props and the body, so the person sits beside the engram instead of in it.

export type Use = {
  move: string;
  item: string;
  tv?: TvView | null;
  book?: BookView | null;
  // What the screen reports for it (presence `activity`): the move, and a detail after a colon (`tv:haber`).
  activity: string;
  // A walk only (no move: `move` is empty), to `to`, turning to face `face` on arrival (a game's table).
  to?: Point;
  face?: Point;
};

export type Shift = { x: number; y: number };

export const PLAY = {
  // A walk shorter than this (metres) is no walk: the move's own bridge takes the body across.
  still: 0.15,
  least: 0.3,
  // After a stop, the longest the exit may take before the body is handed back anyway (seconds).
  exitMax: 20,
};

function shifted(f: ActorFrame, s: Shift): ActorFrame {
  if (s.x === 0 && s.y === 0) return f;
  const held = f.held.map((h) => (h.at ? { ...h, at: [h.at[0] + s.x, h.at[1], h.at[2] + s.y] as [number, number, number] } : h));
  const items = f.items.map((i) => (i.actor ? { ...i, actor: { ...i.actor, x: i.actor.x + s.x, y: i.actor.y + s.y, held: i.actor.held.map((h) => (h.at ? { ...h, at: [h.at[0] + s.x, h.at[1], h.at[2] + s.y] as [number, number, number] } : h)) } } : i));
  return { ...f, x: f.x + s.x, y: f.y + s.y, held, items, frame: { ...f.frame, x: f.frame.x + s.x, y: f.frame.y + s.y } };
}

/// The engram's player, drawn `shift` aside.
export class OwnerActor extends Actor {
  constructor(
    start: { x: number; y: number; heading: number },
    body: BodyType,
    build: Build | undefined,
    readonly shift: Shift,
  ) {
    super({ start: { x: start.x - shift.x, y: start.y - shift.y, heading: start.heading }, body, build });
  }

  at(t: number): ActorFrame {
    return shifted(super.at(t), this.shift);
  }
}

export function usable(id: string): boolean {
  return hasMove(id);
}

export class OwnerPlay {
  readonly actor: OwnerActor;
  readonly begins: number;
  private stopAt: number | null = null;
  private haltAt: number | null = null;

  constructor(
    readonly use: Use,
    from: { x: number; y: number; heading: number },
    body: BodyType,
    build: Build | undefined,
    now: number,
    readonly shift: Shift = { x: 0, y: 0 },
  ) {
    this.actor = new OwnerActor(from, body, build, shift);
    const goal = use.move ? this.goalOf(use) : (use.to ?? from);
    const to: Point = { x: goal.x + shift.x, y: goal.y + shift.y };
    const gap = Math.hypot(to.x - from.x, to.y - from.y);
    let begins = now;
    if (gap > PLAY.still) {
      const path = walkRoute({ x: from.x, y: from.y }, to);
      let length = 0;
      for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      const duration = Math.max(PLAY.least, length / WALK);
      this.actor.push({ type: "actor_move", start: now, duration, path: path.map((p) => ({ x: p.x - shift.x, y: p.y - shift.y })) });
      begins = now + duration;
    }
    this.begins = begins;
    if (use.move) this.actor.push({ type: "animation_start", start: begins, animation: use.move, item: use.item, tv: use.tv ?? null, book: use.book ?? null });
  }

  private goalOf(use: Use): Point {
    const m = move(use.move);
    const s = spot(use.item);
    return m.startAt ? m.startAt(s) : { x: s.stand.x, y: s.stand.y };
  }

  /// Whether it is a walk only (to a game's table).
  get walkOnly(): boolean {
    return !this.use.move;
  }

  /// Whether the person asked it to end.
  get stopping(): boolean {
    return this.stopAt !== null;
  }

  /// Ends it: the move's exit (or, still on the way there, a halt where the body is).
  stop(now: number): void {
    if (this.stopAt !== null) return;
    this.stopAt = now;
    if (now < this.begins) {
      const at = this.actor.frameAt(now);
      if (this.use.move) this.actor.push({ type: "animation_stop", at: now, animation: this.use.move });
      this.actor.push({ type: "actor_move", start: now, duration: 0, path: [{ x: at.x, y: at.y }] });
      this.haltAt = now;
    } else this.actor.push({ type: "animation_stop", at: now, animation: this.use.move, cut: false });
  }

  /// A new TV channel (or cinema show) on the play running: the same play goes on (the person stays seated), its
  /// screen shows the new one. The play holds the very view it was started with, so it changes in place.
  retune(tv: TvView, activity: string): void {
    if (this.stopAt !== null || !this.use.tv) return;
    Object.assign(this.use.tv, { channel: tv.channel, program: tv.program, lines: tv.lines });
    this.use.activity = activity;
  }

  /// Whether it is over and the body may go back to the keys: the exit has played out (or the halt has settled).
  done(f: ActorFrame | null, now: number): boolean {
    if (this.walkOnly && now >= this.begins + 0.1) return true;
    if (this.stopAt === null) return false;
    if (this.haltAt !== null) return now >= this.haltAt + 0.05;
    if (now - this.stopAt > PLAY.exitMax) return true;
    return !!f && now > this.stopAt && (f.phase === "done" || f.phase === "idle");
  }

  /// Whether the body has sat down (or otherwise begun the move), not still walking there.
  arrived(now: number): boolean {
    return now >= this.begins;
  }
}
