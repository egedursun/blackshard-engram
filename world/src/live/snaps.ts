import type { SnapReport } from "../protocol/SnapReport";
import type { SegmentInfo } from "../anim/actor";

// The screen's snap detector. Every drawn frame it is shown each actor's rendered root (the engram, helper robots,
// residents, mop robots, drones and the café's robots). When a root moves more than one frame's legal step, or
// faster than the fastest legal walk, while teleport mode is off and the actor is fully shown, it logs a `snap`
// line to engram-world.log through `POST /api/snap`, with the segments around it, the server activity and how
// long ago the screen reconnected or came back to the front. It is cheap: one distance per actor per frame.
export const SNAPS = {
  route: "/api/snap",
  // One frame's legal step at the frame rate the walk profile is built for (ROOT_FRAME_MM at FRAME_HZ).
  step: 0.08,
  hz: 60,
  // The fastest legal root speed (m/s): walk_speed_max_mms at its peak, with a little room for frame jitter.
  fastest: 4.8 * 1.25,
  // A frame gap longer than this is a stall or a hidden tab, not motion; the actor's next root starts afresh.
  stall: 0.25,
  // Sent at most this many per minute, so a broken stream can't flood the log.
  perMinute: 12,
  // Breaches of one actor less than this apart (s) are one episode, logged once when it ends, with its frame count
  // and span, so one fast-forward or one glide is one line and is never counted once per frame.
  episode: 0.5,
};

export type SnapSeen = { x: number; y: number; opacity?: number; trail?: () => { cur: SegmentInfo; prev: SegmentInfo | null } | null };
export type SnapContext = { teleport: boolean; activity: string; reconnectMs: number; returnMs: number };
export type SnapSend = (r: SnapReport) => void;

const phaseOf = (s: SegmentInfo | null | undefined) => s?.phase ?? "none";

export class SnapWatch {
  private last = new Map<string, { x: number; y: number; o: number; t: number }>();
  private sent: number[] = [];
  count = 0;

  constructor(
    private send: SnapSend,
    private context: () => SnapContext,
  ) {}

  forget(actor: string): void {
    this.last.delete(actor);
  }

  reset(): void {
    this.last.clear();
  }

  private episodes = new Map<string, { report: SnapReport; first: number; last: number }>();

  private close(actor: string, e: { report: SnapReport; last: number }): void {
    this.episodes.delete(actor);
    this.count++;
    const minute = e.last - 60;
    this.sent = this.sent.filter((t) => t > minute);
    if (this.sent.length < SNAPS.perMinute) {
      this.sent.push(e.last);
      this.send(e.report);
    }
  }

  // Sends every episode that has ended by `now` (called every frame; also on its own when the screen stops).
  settle(now: number): void {
    for (const [actor, e] of [...this.episodes]) if (now - e.last > SNAPS.episode) this.close(actor, e);
  }

  see(actor: string, now: number, seen: SnapSeen): SnapReport | null {
    this.settle(now);
    const o = seen.opacity ?? 1;
    const before = this.last.get(actor);
    this.last.set(actor, { x: seen.x, y: seen.y, o, t: now });
    if (!before) return null;
    const dt = now - before.t;
    if (dt <= 0 || dt > SNAPS.stall || o < 0.99 || before.o < 0.99) return null;
    const d = Math.hypot(seen.x - before.x, seen.y - before.y);
    const jump = d > Math.max(SNAPS.step, SNAPS.step * dt * SNAPS.hz) + 1e-6;
    const fast = d > SNAPS.step / 2 && d / dt > SNAPS.fastest;
    if (!jump && !fast) return null;
    const ctx = this.context();
    if (ctx.teleport) return null;
    const trail = seen.trail?.() ?? null;
    const report: SnapReport = {
      actor,
      kind: jump ? "jump" : "speed",
      from_x: before.x,
      from_y: before.y,
      to_x: seen.x,
      to_y: seen.y,
      distance_m: d,
      dt_ms: dt * 1000,
      move: trail?.cur.move ?? trail?.cur.kind ?? "none",
      phase: phaseOf(trail?.cur),
      segment_ms: trail ? Math.round(trail.cur.t0 * 1000) : -1,
      prev_move: trail?.prev?.move ?? trail?.prev?.kind ?? "none",
      prev_phase: phaseOf(trail?.prev),
      prev_segment_ms: trail?.prev ? Math.round(trail.prev.t0 * 1000) : -1,
      activity: ctx.activity,
      reconnect_ms: ctx.reconnectMs,
      return_ms: ctx.returnMs,
      segment_speed_mms: trail?.cur.speed !== undefined ? Math.round(trail.cur.speed * 1000) : -1,
      frames: 1,
      span_ms: Math.round(dt * 1000),
    };
    const open = this.episodes.get(actor);
    if (open && now - open.last <= SNAPS.episode) {
      const r = open.report;
      open.report = { ...r, kind: r.kind === "jump" || jump ? "jump" : "speed", to_x: seen.x, to_y: seen.y, distance_m: Math.max(r.distance_m, d), frames: r.frames + 1, span_ms: Math.round((now - open.first) * 1000) };
      open.last = now;
      return open.report;
    }
    if (open) this.close(actor, open);
    this.episodes.set(actor, { report, first: now - dt, last: now });
    return report;
  }
}

export function postSnap(fetcher: typeof fetch = fetch): SnapSend {
  return (report) => {
    try {
      void fetcher(SNAPS.route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(report), credentials: "same-origin", keepalive: true }).catch(() => undefined);
    } catch {
      void 0;
    }
  };
}
