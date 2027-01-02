import { Actor, type ActorFrame } from "../anim/actor";
import type { Held } from "../anim/frame";
import { hasMove, move } from "../anim/moves";
import { spot } from "../anim/spots";
import type { BodyType, Build } from "../character/outfit";
import type { Point } from "../layout";
import type { BookView } from "../protocol/BookView";
import type { TvView } from "../protocol/TvView";

// The person's own body doing what the engram does at an item (DUNYAYA-GIRIS.md: "Senin animasyonların engramınkilerle
// aynıdır"): the engram's own move, played by the engram's own player (anim/actor.ts) on the person's rig, with the
// same props, item effects and sounds (the body joins the world's bodies while it plays: owner/bridge.ts). The body
// walks there first by the keys' own motion (owner/first-person.ts `approach`: it slides along furniture and yields
// to the engram and the robots like a walk by the keys), then plays the move's enter from where it arrived, loops its
// loop for as long as the person stays, and on `stop` plays the move's exit and hands the body back to the keys.
//
// The whole play can be placed elsewhere than the engram's own spot, rigidly (`Place`): a seat the engram already
// sits on is shared along its bench (the corner sofa: moved aside), and a table game's other side is the engram's
// own side turned half round the table (chess, Go: the same seated pose, facing the engram).

export type Use = {
  move: string;
  item: string;
  tv?: TvView | null;
  book?: BookView | null;
  // What the screen reports for it (presence `activity`): the move, and a detail after a colon (`tv:haber`).
  activity: string;
  // A walk only (no move: `move` is empty), to `to`, turning to face `face` on arrival (a game's lane).
  to?: Point;
  face?: Point;
  // A game with the engram the body sits in on (not reported as the person's own activity).
  game?: boolean;
};

// Where the play runs: turned `turn` radians round `pivot`, then moved (`x`, `y`).
export type Place = { x: number; y: number; turn?: number; pivot?: Point };
export type Shift = Place;

export const PLAY = {
  // After a stop, the longest the exit may take before the body is handed back anyway (seconds).
  exitMax: 20,
};

const turned = (p: Point, a: number): Point => ({ x: p.x * Math.cos(a) + p.y * Math.sin(a), y: p.y * Math.cos(a) - p.x * Math.sin(a) });

/// A point of the engram's own play where the person's play has it.
export function placed(p: Point, s: Place): Point {
  const a = s.turn ?? 0;
  const c = s.pivot ?? { x: 0, y: 0 };
  const r = a ? turned({ x: p.x - c.x, y: p.y - c.y }, a) : { x: p.x - c.x, y: p.y - c.y };
  return { x: r.x + c.x + s.x, y: r.y + c.y + s.y };
}

/// The inverse: where the engram's own play has a point of the person's play.
export function unplaced(p: Point, s: Place): Point {
  const a = s.turn ?? 0;
  const c = s.pivot ?? { x: 0, y: 0 };
  const r = { x: p.x - s.x - c.x, y: p.y - s.y - c.y };
  const back = a ? turned(r, -a) : r;
  return { x: back.x + c.x, y: back.y + c.y };
}

function still(s: Place): boolean {
  return s.x === 0 && s.y === 0 && !s.turn;
}

function heldAt(list: Held[], s: Place): Held[] {
  return list.map((h) => {
    if (!h.at) return h;
    const p = placed({ x: h.at[0], y: h.at[2] }, s);
    return { ...h, at: [p.x, h.at[1], p.y] as [number, number, number] };
  });
}

function moved(f: ActorFrame, s: Place): ActorFrame {
  if (still(s)) return f;
  const a = s.turn ?? 0;
  const p = placed(f, s);
  const q = placed(f.frame, s);
  const items = f.items.map((i) => {
    if (!i.actor) return i;
    const r = placed(i.actor, s);
    return { ...i, actor: { ...i.actor, x: r.x, y: r.y, heading: i.actor.heading + a, held: heldAt(i.actor.held, s) } };
  });
  return { ...f, x: p.x, y: p.y, heading: f.heading + a, held: heldAt(f.held, s), items, frame: { ...f.frame, x: q.x, y: q.y, heading: f.frame.heading + a } };
}

/// The engram's player, drawn where `place` puts it.
export class OwnerActor extends Actor {
  constructor(
    start: { x: number; y: number; heading: number },
    body: BodyType,
    build: Build | undefined,
    readonly place: Place,
  ) {
    const p = unplaced(start, place);
    super({ start: { x: p.x, y: p.y, heading: start.heading - (place.turn ?? 0) }, body, build });
  }

  at(t: number): ActorFrame {
    return moved(super.at(t), this.place);
  }
}

export function usable(id: string): boolean {
  return hasMove(id);
}

/// Where the body walks to before the move (its start, where the person's play has it) and the way it then faces.
export function goalOf(use: Use, place: Place): { at: Point; heading: number } | null {
  if (!use.move) return use.to ? { at: use.to, heading: use.face ? Math.atan2(use.face.x - use.to.x, use.face.y - use.to.y) : 0 } : null;
  const m = move(use.move);
  const s = spot(use.item);
  const o = m.startAt ? m.startAt(s) : { x: s.stand.x, y: s.stand.y, heading: s.look };
  return { at: placed(o, place), heading: o.heading + (place.turn ?? 0) };
}

export class OwnerPlay {
  readonly actor: OwnerActor;
  readonly begins: number;
  private stopAt: number | null = null;

  constructor(
    readonly use: Use,
    from: { x: number; y: number; heading: number },
    body: BodyType,
    build: Build | undefined,
    now: number,
    readonly place: Place = { x: 0, y: 0 },
  ) {
    this.actor = new OwnerActor(from, body, build, place);
    this.begins = now;
    this.actor.push({ type: "animation_start", start: now, animation: use.move, item: use.item, tv: use.tv ?? null, book: use.book ?? null });
  }

  /// Whether the person asked it to end.
  get stopping(): boolean {
    return this.stopAt !== null;
  }

  /// Ends it: the move's exit.
  stop(now: number): void {
    if (this.stopAt !== null) return;
    this.stopAt = now;
    this.actor.push({ type: "animation_stop", at: Math.max(now, this.begins + 1e-3), animation: this.use.move, cut: false });
  }

  /// A new TV channel (or cinema show) on the play running: the same play goes on (the person stays seated), its
  /// screen shows the new one. The play holds the very view it was started with, so it changes in place.
  retune(tv: TvView, activity: string): void {
    if (this.stopAt !== null || !this.use.tv) return;
    Object.assign(this.use.tv, { channel: tv.channel, program: tv.program, lines: tv.lines });
    this.use.activity = activity;
  }

  /// Whether it is over and the body may go back to the keys: the exit has played out.
  done(f: ActorFrame | null, now: number): boolean {
    if (this.stopAt === null) return false;
    if (now - this.stopAt > PLAY.exitMax) return true;
    return !!f && now > this.stopAt + 0.05 && (f.phase === "done" || f.phase === "idle");
  }
}
