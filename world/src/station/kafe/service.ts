import * as THREE from "three";
import { blend, solve, type Frame } from "../../anim/frame";
import { smooth } from "../../anim/sequence";
import { drinkOfKafe, mealOfKafe } from "../../anim/kits/kafe/guest";
import { KAFE_HANDED, SERVE, TABLE_CLOCK, TABLE_STATES, departOf, kafeMove, railLength, walkSeconds, type P2 } from "../../anim/kits/kafe/plan";
import { LOAD, ROBOT, abortFrame, clearFrame, clearSeconds, idleFrame, leftHeld, railOf, serveFrame, type Order, type Rail, type RobotFrame } from "../../anim/kits/kafe/robot";
import { cupBase, guestHeading, platePoint } from "../../anim/kits/kafe/table";
import { spot } from "../../anim/spots";
import { applyPose } from "../../character/pose";
import { buildRobotRig, type RobotRig } from "../../character/robot";
import { heldLayer, type HeldLayer } from "../../fx/held";
import type { FxState } from "../../anim/kits/types";
import { KAFE_ROBOT_SOUND, type RobotHeard } from "./sound";
import type { Box } from "../../house";
import { KAFE_TONES as T } from "./theme";

// The café's own service robots. Each one owns a few tables. It reads the table's live state (published by the
// table kit, anim/kits/kafe.ts) and plays a pure function of time: serve while the guest sits, take the order back
// if the guest leaves before it is on the table, and clear the table once the guest has gone. The house helper
// robots never come here.

export type ServiceSeat = { item: string; route: P2[]; table: P2 };
export type ServiceRobot = { id: string; post: P2; pass: [number, number, number]; seats: ServiceSeat[] };

type Job =
  | { kind: "serve"; table: string; order: Order; started: number; cut: number | null; handed: boolean; left: number | null }
  | { kind: "abort"; table: string; order: Order; started: number; cut: number }
  | { kind: "clear"; table: string; order: Order; from: number };

type Bot = {
  id: string;
  rig: RobotRig;
  held: HeldLayer;
  rails: Map<string, Rail>;
  home: Rail;
  job: Job | null;
  leftovers: Map<string, { order: Order; since: number }>;
  fading: { held: Frame["held"]; from: number }[];
  glide: { from: Frame; at: number } | null;
  shown: Frame | null;
  idle: boolean;
  clock: { key: string; at: number } | null;
  sounds: { sound: string; gain: number }[];
};

export const GLIDE = 0.8;
export const FADE = 0.6;

export const LIVERY: Record<string, string> = { plate: T.green, shade: T.cream, joint: T.iron, visor: "#141a17", eyes: T.lamp, core: T.lamp };

export function orderOf(move: string | null | undefined): Order | null {
  const meal = mealOfKafe(move);
  if (meal) return { kind: "meal", meal };
  const drink = drinkOfKafe(move);
  return drink ? { kind: "drink", drink } : null;
}

function dress(rig: RobotRig): void {
  for (const m of rig.materials as THREE.MeshStandardMaterial[]) {
    const c = LIVERY[m.name];
    if (c) m.color.set(c);
  }
  rig.setEyes(1, T.lamp);
}

// The moments a robot's job sounds (the guest-side sounds come from the guest's move): taking the order off the
// pass, picking it up from the table when clearing, and putting it back on the pass. A cut that sends the order
// back from the pass is silent: it is the reverse of a take that was itself barely begun.
function moments(job: Job, rail: Rail): { at: number; sound: string; gain: number }[] {
  const S = KAFE_ROBOT_SOUND;
  const length = railLength(rail.route.map((p) => [p.x, p.y]));
  if (job.kind === "serve") return [{ at: departOf(rail.route.map((p) => [p.x, p.y])) - SERVE.load * (1 - LOAD.reach), sound: S.set.sound, gain: S.set.gain }];
  if (job.kind === "clear") {
    const walk = walkSeconds(length);
    const home = walk + SERVE.clear.pick + ROBOT.back.time + SERVE.turn + walkSeconds(length - ROBOT.back.step) + SERVE.turn + ROBOT.unload * 0.5;
    return [
      { at: walk + SERVE.clear.pick * 0.45, sound: job.order.kind === "meal" ? S.clear.meal : S.clear.drink, gain: S.clear.gain },
      { at: home, sound: S.set.sound, gain: S.set.gain },
    ];
  }
  return [];
}

function jobClock(job: Job, time: number): number {
  return job.kind === "serve" ? time - job.started : job.kind === "clear" ? time - job.from : time - job.started - job.cut;
}

export type Service = {
  group: THREE.Group;
  update(time: number, actors?: { x: number; y: number }[]): void;
  moving(): boolean;
  probe(): { id: string; job: string | null; table: string | null; x: number; y: number; heading: number; carrying: boolean }[];
  heard(): RobotHeard[];
};

// Leftovers are cleared once nobody is in the café (`zone`): the guest's old table is bussed after it has left,
// so a robot is never asked to serve while it is still clearing.
export function buildService(robots: ServiceRobot[], options: { reducedMotion?: boolean; zone?: Box } = {}): Service {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "kafe.service";
  const bots: Bot[] = robots.map((r) => {
    const rig = buildRobotRig({ merged: true });
    dress(rig);
    const held = heldLayer();
    group.add(rig.root, held.group);
    const rails = new Map<string, Rail>();
    for (const s of r.seats) {
      const sp = spot(s.item);
      rails.set(s.item, railOf(s.route, r.pass, platePoint(sp), cupBase(sp), guestHeading(sp)));
    }
    const home = rails.get(r.seats[0].item)!;
    return { id: r.id, rig, held, rails, home, job: null, leftovers: new Map(), fading: [], glide: null, shown: null, idle: false, clock: null, sounds: [] };
  });
  const last = new Map<Bot, { frame: RobotFrame; job: string | null; table: string | null }>();
  const tables = bots.flatMap((b) => [...b.rails.keys()]);

  const draw = (b: Bot, f: Frame, extra: Frame["held"], time: number) => {
    let shown = f;
    if (b.glide) {
      const k = (time - b.glide.at) / GLIDE;
      if (k >= 1) b.glide = null;
      else shown = blend(b.glide.from, f, smooth(k));
    }
    b.shown = shown;
    const fades = b.fading.flatMap((x) => x.held.map((h) => ({ ...h, opacity: h.opacity * (1 - smooth((time - x.from) / FADE)) })));
    b.fading = b.fading.filter((x) => time - x.from < FADE);
    const s = solve({ ...shown, held: [...shown.held, ...extra, ...fades] }, null);
    b.rig.root.position.set(s.x, s.rootY, s.y);
    b.rig.root.rotation.y = s.heading;
    applyPose(b.rig, s.pose);
    b.held.update(s);
  };

  const left = (b: Bot, skip: string | null): Frame["held"] => {
    const out: Frame["held"] = [];
    for (const [table, l] of b.leftovers) if (table !== skip) out.push(...leftHeld(b.rails.get(table)!, l.order));
    return out;
  };

  const active = (st: FxState | undefined) => !!st && kafeMove(st.move) && st.phase !== "idle" && st.started !== undefined;

  const begin = (b: Bot, table: string, order: Order, started: number, time: number) => {
    const old = b.leftovers.get(table);
    if (old) {
      b.fading.push({ held: leftHeld(b.rails.get(table)!, old.order), from: time });
      b.leftovers.delete(table);
    }
    const prev = b.job;
    if (prev && prev.kind === "clear") {
      const s = time - prev.from;
      const f = clearFrame(b.rails.get(prev.table)!, prev.order, s, time).frame;
      b.fading.push({ held: f.held, from: time });
    }
    if (prev && b.shown) b.glide = { from: { ...b.shown, held: [] }, at: time };
    b.job = { kind: "serve", table, order, started, cut: null, handed: false, left: null };
  };

  const observe = (b: Bot, time: number) => {
    for (const table of b.rails.keys()) {
      const st = TABLE_STATES.get(table);
      const job = b.job;
      const mine = job && job.kind !== "clear" && job.table === table ? job : null;
      if (active(st)) {
        const order = orderOf(st!.move);
        if (!order) continue;
        if (!mine || mine.started !== st!.started) begin(b, table, order, st!.started!, time);
        const j = b.job;
        if (j && j.kind === "serve" && j.table === table && st!.phase === "exit" && st!.cut && j.cut === null) {
          const at = time - st!.t;
          if (at - j.started < KAFE_HANDED) b.job = { kind: "abort", table, order: j.order, started: j.started, cut: at - j.started };
          else j.cut = at;
        }
      } else if (mine && mine.kind === "serve" && mine.left === null && time - mine.started >= KAFE_HANDED) mine.left = time;
    }
  };

  let guests: { x: number; y: number }[] = [];
  const zone = options.zone;
  const inside = (p: { x: number; y: number }) => !!zone && p.x >= zone[0] && p.x <= zone[2] && p.y >= zone[1] && p.y <= zone[3];
  const quiet = () => !tables.some((t) => active(TABLE_STATES.get(t))) && !guests.some(inside);

  const step = (b: Bot, time: number): { frame: RobotFrame; extra: Frame["held"] } => {
    const job = b.job;
    if (!job) {
      const next = [...b.leftovers.entries()].sort((a, c) => a[1].since - c[1].since)[0];
      if (next && quiet() && time >= next[1].since + SERVE.clear.wait) {
        b.leftovers.delete(next[0]);
        b.job = { kind: "clear", table: next[0], order: next[1].order, from: time };
        return step(b, time);
      }
      return { frame: { frame: idleFrame(b.home, time), carrying: false, busy: false }, extra: left(b, null) };
    }
    const rail = b.rails.get(job.table)!;
    if (job.kind === "serve") {
      const since = time - job.started;
      const f = serveFrame(rail, job.order, still ? Math.max(since, SERVE.arrive + SERVE.place + 60) : since, time);
      if (job.left !== null && !f.busy) {
        b.leftovers.set(job.table, { order: job.order, since: job.left });
        b.job = null;
      }
      return { frame: f, extra: left(b, job.table) };
    }
    if (job.kind === "abort") {
      const f = abortFrame(rail, job.order, job.cut, still ? 1e3 : time - job.started - job.cut, time);
      if (!f.busy) b.job = null;
      return { frame: f, extra: left(b, job.table) };
    }
    const s = time - job.from;
    if (still || s >= clearSeconds(rail)) {
      b.job = null;
      return { frame: { frame: idleFrame(b.home, time), carrying: false, busy: false }, extra: left(b, null) };
    }
    return { frame: clearFrame(rail, job.order, s, time), extra: left(b, job.table) };
  };

  for (const b of bots) draw(b, idleFrame(b.home, 0), [], 0);

  return {
    group,
    update(animTime, actors = []) {
      guests = actors;
      const time = TABLE_CLOCK.frame === TABLE_CLOCK.now ? TABLE_CLOCK.time : animTime;
      TABLE_CLOCK.now++;
      for (const b of bots) {
        observe(b, time);
        const { frame, extra } = step(b, time);
        const job = b.job;
        if (job) {
          const key = `${job.kind}:${job.table}:${"started" in job ? job.started : job.from}`;
          const now = jobClock(job, time);
          if (b.clock?.key === key) for (const m of moments(job, b.rails.get(job.table)!)) if (b.clock.at < m.at && now >= m.at) b.sounds.push({ sound: m.sound, gain: m.gain });
          b.clock = { key, at: now };
        } else b.clock = null;
        const rest = !b.job && !frame.busy && !b.glide && b.fading.length === 0;
        if (rest && b.idle && extra.length === 0) continue;
        draw(b, frame.frame, extra, time);
        b.idle = rest;
        last.set(b, { frame, job: b.job?.kind ?? null, table: b.job?.table ?? null });
      }
    },
    heard: () =>
      bots.map((b) => {
        const sounds = b.sounds;
        b.sounds = [];
        const f = b.shown;
        return { id: b.id, x: f?.x ?? b.home.post.x, y: f?.y ?? b.home.post.y, heading: f?.heading ?? b.home.rest, sounds };
      }),
    moving: () => bots.some((b) => b.job !== null || b.leftovers.size > 0 || b.glide !== null || b.fading.length > 0),
    probe: () =>
      bots.map((b) => {
        const l = last.get(b);
        const f = l?.frame.frame;
        return { id: b.id, job: l?.job ?? null, table: l?.table ?? null, x: f?.x ?? 0, y: f?.y ?? 0, heading: f?.heading ?? 0, carrying: l?.frame.carrying ?? false };
      }),
  };
}
