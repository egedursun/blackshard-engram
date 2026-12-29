import * as THREE from "three";
import type { HitchReport } from "../protocol/HitchReport";
import type { SegmentInfo } from "../anim/actor";
import type { Skeleton } from "../anim/ik";
import { JOINTS } from "../character/rig";
import { SNAPS } from "./snaps";

// The screen's hitch detector: motion that is continuous in position (the snap detector, snaps.ts, sees none of
// it) but badly shaped. It is the same code in the running screen (main.ts, logged as `hitch` lines through
// `POST /api/hitch`) and in the gates (tests/anim/snap.ts, the boundary harness, the venue, mop and drone tests),
// so what a gate passes is what the screen stays quiet about. Per actor, every drawn frame:
// - `start` / `stop` / `speed`: the root's speed changes faster than any body accelerates, between two frames (a
//   walk that starts or stops at full speed, a speed spike or dip in mid-walk);
// - `corner`: the root's direction of travel turns faster than a body can turn while moving (a sharp rail or path
//   corner taken at speed);
// - `spin`: the body's facing starts or stops turning at once (an instant 90° or 180° turn);
// - `pop`: a bone's angular velocity jumps between two frames (a pose that pops instead of moving);
// - `slide`: a planted sole slides on the floor during a walk, a turn or a rail;
// - `freeze` / `blend`: a play hands over to a walk (or a walk to a play) on a frozen frame or with no blend (a pop
//   at the hand-over).
export const HITCH = {
  route: "/api/hitch",
  hz: SNAPS.hz,
  // Under this root speed (m/s) a body counts as standing.
  still: 0.05,
  // The steepest speed change (m/s²) a body makes between two frames. The walk profile's steepest ramp (the brisk
  // ramp after a pivot, or a run's short ramp) is about 20 m/s²; a start or stop at full walking speed in one frame
  // is 120 m/s² and more.
  accel: 36,
  // A start or stop at full speed for a slow body: from standing to at least `lurch` m/s in one frame, holding that
  // speed within `hold` of it the next frame (or the reverse).
  lurch: 0.1,
  hold: 0.25,
  // Travel direction counts above this speed (m/s), and turns at most `corner` rad/s: the tightest rounded path
  // corner at the fastest walk. A 90° polyline corner at walking speed turns 90° in one frame (about 94 rad/s).
  moving: 0.25,
  corner: 9,
  // The largest angular acceleration (rad/s²) of the body's facing or of any bone. A smooth 180° turn in 0.3 s peaks
  // near 210 rad/s²; a turn that starts at full rate, or a pose popping by a few degrees in one frame, is far above.
  pop: 700,
  // A planted sole (within `contact` m of the floor in both frames) may slide at most `slip` m per 60 Hz frame.
  contact: 0.004,
  slip: 0.002,
  // A hand-over from a play to a walk (or back) is checked for this long (s) after the segment starts.
  seam: 0.35,
  // A frame whose root and bones all moved less than this (m, rad) since the last is frozen; it is a freeze when a
  // bone turned faster than `moved` rad/s (or the root moved) the frame before.
  frozen: 1e-6,
  moved: 0.5,
  stall: SNAPS.stall,
  perMinute: SNAPS.perMinute,
  episode: SNAPS.episode,
};

export type HitchKind = "start" | "stop" | "speed" | "corner" | "spin" | "pop" | "slide" | "freeze" | "blend";
export const HITCH_KINDS: HitchKind[] = ["start", "stop", "speed", "corner", "spin", "pop", "slide", "freeze", "blend"];

export type Trail = { cur: SegmentInfo; prev: SegmentInfo | null };

// One drawn frame of one actor. `skeleton` (the solved rig, in root space) adds the pose checks, and the sole check
// while `planted` (a walk's or a rail's gait, or a move that plants its feet); `floor` is the floor height under the
// root (soles are measured from it); `slides` names a foot a move lets slide (a bowling delivery); `trail` names the segments for the log and the
// hand-over checks.
export type HitchSeen = { x: number; y: number; heading?: number; opacity?: number; rootY?: number; floor?: number; skeleton?: Skeleton; planted?: boolean; slides?: { L?: boolean; R?: boolean }; trail?: () => Trail | null };

// A venue robot as drawn this frame (VenueLayer.roots): its root, and its solved rig for the pose and sole checks.
export type DrawnRoot = { id: string; x: number; y: number; heading?: number; rootY?: number; skeleton?: Skeleton; planted?: boolean };

// The drawn root of a solved frame.
export function drawnRoot(id: string, s: { x: number; y: number; heading: number; rootY: number; skeleton: Skeleton }, planted = false): DrawnRoot {
  return { id, x: s.x, y: s.y, heading: s.heading, rootY: s.rootY, skeleton: s.skeleton, planted };
}

export type HitchFound = { kind: HitchKind; part: string; value: number; limit: number };

const SOLE = [-0.06, 0.045, 0.15];
const SOLE_DOWN = -0.061;

// The soles of both feet in world space (x, height above the root's floor, z), three points each, left first.
export function solesOf(s: { x: number; y: number; heading: number; rootY: number; skeleton: Skeleton }, floor = 0): THREE.Vector3[] {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.rootY - floor, s.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.heading), new THREE.Vector3(1, 1, 1));
  return (["L", "R"] as const).flatMap((side) => SOLE.map((z) => new THREE.Vector3(0, SOLE_DOWN, z).applyMatrix4(s.skeleton[`foot.${side}`]).applyMatrix4(m)));
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const scratch = { p: new THREE.Vector3(), s: new THREE.Vector3(), q: new THREE.Quaternion(), d: new THREE.Quaternion() };

function rotations(sk: Skeleton): THREE.Quaternion[] {
  return JOINTS.map((j) => {
    sk[j].decompose(scratch.p, scratch.q, scratch.s);
    return scratch.q.clone();
  });
}

// The angular velocity (rad/s, as a vector) that turns `a` into `b` over `dt`.
function omega(a: THREE.Quaternion, b: THREE.Quaternion, dt: number): THREE.Vector3 {
  const d = scratch.d.copy(b).multiply(a.clone().invert());
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const s = Math.sqrt(Math.max(0, 1 - d.w * d.w));
  const angle = 2 * Math.atan2(s, d.w);
  return s < 1e-9 ? new THREE.Vector3() : new THREE.Vector3(d.x / s, d.y / s, d.z / s).multiplyScalar(angle / dt);
}

type Past = { t: number; x: number; y: number; h: number | null; q: THREE.Quaternion[] | null; soles: THREE.Vector3[] | null; vx?: number; vy?: number; s?: number; ps?: number; w?: number; om?: THREE.Vector3[] | null };

// One actor's motion, frame by frame: what the last frame did wrong, if anything. Pure bookkeeping: the caller
// decides what to do with it (the screen logs episodes, the gates fail).
export class Motion {
  private a: Past | null = null;

  reset(): void {
    this.a = null;
  }

  push(t: number, seen: HitchSeen, trail?: Trail | null): HitchFound[] {
    const o = seen.opacity ?? 1;
    if (o < 0.99) {
      this.a = null;
      return [];
    }
    const sk = seen.skeleton;
    const h = seen.heading ?? null;
    const now: Past = { t, x: seen.x, y: seen.y, h, q: sk ? rotations(sk) : null, soles: sk && h !== null && seen.planted ? solesOf({ x: seen.x, y: seen.y, heading: h, rootY: seen.rootY ?? 0, skeleton: sk }, seen.floor ?? 0) : null };
    const a = this.a;
    this.a = now;
    if (!a) return [];
    const dt = t - a.t;
    if (dt <= 1e-6 || dt > HITCH.stall) {
      this.a = { ...now };
      return [];
    }
    const out: HitchFound[] = [];
    now.vx = (now.x - a.x) / dt;
    now.vy = (now.y - a.y) / dt;
    if (h !== null && a.h !== null) now.w = wrap(h - a.h) / dt;
    if (now.q && a.q) now.om = now.q.map((q, k) => omega(a.q![k], q, dt));
    if (a.vx !== undefined && a.vy !== undefined) {
      const s0 = Math.hypot(a.vx, a.vy);
      const s1 = Math.hypot(now.vx, now.vy);
      now.s = s1;
      now.ps = s0;
      const accel = Math.abs(s1 - s0) / dt;
      if (accel > HITCH.accel) out.push({ kind: s0 < HITCH.still ? "start" : s1 < HITCH.still ? "stop" : "speed", part: "root", value: accel, limit: HITCH.accel });
      else if (a.ps !== undefined) {
        // A slow body (a mop at 0.3 m/s) that starts or stops at full speed changes its speed by less than `accel`
        // in that frame, but then holds it: from standing to `lurch` or more in one frame, and the same speed the
        // next (or the reverse). An eased ramp keeps changing speed after its first frame.
        const held = (x: number, y: number) => Math.abs(x - y) <= HITCH.hold * Math.max(x, y);
        if (a.ps < HITCH.still && s0 >= HITCH.lurch && held(s0, s1)) out.push({ kind: "start", part: "root", value: s0 / dt, limit: HITCH.lurch / dt });
        else if (s1 < HITCH.still && s0 >= HITCH.lurch && held(a.ps, s0)) out.push({ kind: "stop", part: "root", value: s0 / dt, limit: HITCH.lurch / dt });
      }
      if (s0 > HITCH.moving && s1 > HITCH.moving) {
        const turn = Math.abs(wrap(Math.atan2(now.vx, now.vy) - Math.atan2(a.vx, a.vy))) / dt;
        if (turn > HITCH.corner) out.push({ kind: "corner", part: "root", value: turn, limit: HITCH.corner });
      }
    }
    if (now.w !== undefined && a.w !== undefined) {
      const spin = Math.abs(now.w - a.w) / dt;
      if (spin > HITCH.pop) out.push({ kind: "spin", part: "heading", value: spin, limit: HITCH.pop });
    }
    if (now.om && a.om) {
      let worst = { k: -1, v: 0 };
      now.om.forEach((w, k) => {
        const v = w.distanceTo(a.om![k]) / dt;
        if (v > worst.v) worst = { k, v };
      });
      if (worst.v > HITCH.pop) out.push({ kind: "pop", part: JOINTS[worst.k], value: worst.v, limit: HITCH.pop });
    }
    if (now.soles && a.soles) {
      const per = HITCH.slip * HITCH.hz * dt;
      let worst = { side: "", d: 0 };
      now.soles.forEach((p, k) => {
        const q = a.soles![k];
        if (Math.abs(p.y) > HITCH.contact || Math.abs(q.y) > HITCH.contact) return;
        const side = k < SOLE.length ? "L" : "R";
        if (seen.slides?.[side]) return;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        if (d > per && d > worst.d) worst = { side, d };
      });
      if (worst.side) out.push({ kind: "slide", part: `foot.${worst.side}`, value: (worst.d / dt) * 1000, limit: HITCH.slip * HITCH.hz * 1000 });
    }
    // The hand-over between a play and a walk: a frozen frame or a pop there is a missing blend.
    const seam = trail && trail.prev && t - trail.cur.t0 <= HITCH.seam && ((trail.cur.kind === "walk" && trail.prev.kind === "play") || (trail.cur.kind === "play" && trail.prev.kind === "walk"));
    if (seam) {
      // Frozen: nothing moved this frame although the body was moving the frame before.
      const still = Math.hypot(now.x - a.x, now.y - a.y) < HITCH.frozen && (!now.om || now.om.every((w) => w.length() * dt < HITCH.frozen));
      const was = (a.s ?? 0) > HITCH.still || (a.om ?? []).some((w) => w.length() > HITCH.moved);
      if (still && was) out.push({ kind: "freeze", part: trail!.cur.kind, value: dt * 1000, limit: 0 });
      const pop = out.findIndex((f) => f.kind === "pop" || f.kind === "spin");
      if (pop >= 0) out[pop] = { ...out[pop], kind: "blend" };
    }
    return out;
  }
}

export type HitchContext = { teleport: boolean; activity: string; reconnectMs: number; returnMs: number };
export type HitchSend = (r: HitchReport) => void;

const phaseOf = (s: SegmentInfo | null | undefined) => s?.phase ?? "none";

// The screen's half: one Motion per actor, breaches grouped into one episode per actor (half a second apart at
// most), logged once when the episode ends, at most `perMinute` lines a minute.
export class HitchWatch {
  private motions = new Map<string, Motion>();
  private episodes = new Map<string, { report: HitchReport; first: number; last: number; worst: number }>();
  private sent: number[] = [];
  count = 0;

  constructor(
    private send: HitchSend,
    private context: () => HitchContext,
  ) {}

  forget(actor: string): void {
    this.motions.delete(actor);
  }

  reset(): void {
    this.motions.clear();
  }

  private close(actor: string, e: { report: HitchReport; last: number }): void {
    this.episodes.delete(actor);
    this.count++;
    const minute = e.last - 60;
    this.sent = this.sent.filter((t) => t > minute);
    if (this.sent.length < HITCH.perMinute) {
      this.sent.push(e.last);
      this.send(e.report);
    }
  }

  settle(now: number): void {
    for (const [actor, e] of [...this.episodes]) if (now - e.last > HITCH.episode) this.close(actor, e);
  }

  see(actor: string, now: number, seen: HitchSeen): HitchReport | null {
    this.settle(now);
    let m = this.motions.get(actor);
    if (!m) {
      m = new Motion();
      this.motions.set(actor, m);
    }
    const trail = seen.trail?.() ?? null;
    const found = m.push(now, seen, trail);
    if (!found.length) return null;
    const ctx = this.context();
    if (ctx.teleport) return null;
    const top = found.reduce((a, b) => (b.value / Math.max(b.limit, 1e-9) > a.value / Math.max(a.limit, 1e-9) ? b : a));
    const ratio = top.limit > 0 ? top.value / top.limit : Infinity;
    const report: HitchReport = {
      actor,
      kind: top.kind,
      part: top.part,
      value: top.value,
      limit: top.limit,
      kinds: [...new Set(found.map((f) => f.kind))].join("-"),
      x: seen.x,
      y: seen.y,
      move: trail?.cur.move ?? trail?.cur.kind ?? "none",
      phase: phaseOf(trail?.cur),
      segment_ms: trail ? Math.round(trail.cur.t0 * 1000) : -1,
      prev_move: trail?.prev?.move ?? trail?.prev?.kind ?? "none",
      prev_phase: phaseOf(trail?.prev),
      prev_segment_ms: trail?.prev ? Math.round(trail.prev.t0 * 1000) : -1,
      activity: ctx.activity,
      reconnect_ms: ctx.reconnectMs,
      return_ms: ctx.returnMs,
      frames: 1,
      span_ms: 0,
    };
    const open = this.episodes.get(actor);
    if (open && now - open.last <= HITCH.episode) {
      const kinds = [...new Set([...open.report.kinds.split("-"), ...report.kinds.split("-")])].join("-");
      const worse = ratio > open.worst;
      open.report = { ...(worse ? report : open.report), kinds, frames: open.report.frames + 1, span_ms: Math.round((now - open.first) * 1000) };
      open.worst = Math.max(open.worst, ratio);
      open.last = now;
      return open.report;
    }
    if (open) this.close(actor, open);
    this.episodes.set(actor, { report, first: now, last: now, worst: ratio });
    return report;
  }
}

export function postHitch(fetcher: typeof fetch = fetch): HitchSend {
  return (report) => {
    try {
      void fetcher(HITCH.route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(report), credentials: "same-origin", keepalive: true }).catch(() => undefined);
    } catch {
      void 0;
    }
  };
}
