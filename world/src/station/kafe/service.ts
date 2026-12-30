import * as THREE from "three";
import { solve, type Frame, type Solved } from "../../anim/frame";
import { drawnRoot, type DrawnRoot } from "../../live/drawn";
import { smooth } from "../../anim/sequence";
import { KAFE_ORDER_KEEP, KAFE_ORDERS, SERVE, TABLE_STATES, readTableClock, departOf, railLength, servedMove, walkSeconds, type P2 } from "../../anim/kits/kafe/plan";
import { LOAD, ROBOT, abortFrame, clearFrame, clearSeconds, idleFrame, leftHeld, passYaw, railOf, serveFrame, type Order, type Rail, type RobotFrame } from "../../anim/kits/kafe/robot";
import { orderOf, timesOf } from "../../anim/kits/kafe/times";
import type { AnyOrder } from "../../anim/kits/kafe/order";
import { barLeft } from "../../anim/kits/bar/moves";
import { drinkLeft } from "../../anim/kits/kafe/guest";
import type { Spot as SeatSpot } from "../../anim/kits/types";
import type { Vec3 } from "../../character/pose";
import { baristaFrame, cookFrame, homeFrame, kitchenIdle, kitchenMoments, restTools, type Kitchen, type KitchenFrame, type Spot } from "../../anim/kits/kafe/kitchen";
import { itemHeld } from "../../anim/kits/kafe/order";
import { loadAt } from "../../anim/kits/kafe/robot";
import { prepKind, prepSeconds } from "../../anim/kits/kafe/times";
import type { Held } from "../../anim/frame";
import { cupBase, guestHeading, platePoint } from "../../anim/kits/kafe/table";
import { spot } from "../../anim/spots";
import { applyPose } from "../../character/pose";
import { glided, glideFrom, type Glide } from "../../live/catchup";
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
export type KitchenEntry = { id: string; kitchen: Kitchen };
export type ServiceEntry = ServiceRobot | KitchenEntry;

export function isKitchen(e: ServiceEntry): e is KitchenEntry {
  return "kitchen" in e;
}

type Job =
  | { kind: "serve"; table: string; order: AnyOrder; started: number; cut: number | null; handed: boolean; left: number | null }
  | { kind: "abort"; table: string; order: AnyOrder; started: number; cut: number }
  | { kind: "clear"; table: string; order: AnyOrder; from: number };

type Bot = {
  id: string;
  rig: RobotRig;
  held: HeldLayer;
  rails: Map<string, Rail>;
  home: Rail;
  job: Job | null;
  // What a guest left on its tables, by table and place (plate or cup), drawn until it is cleared; `until` is
  // when a new order for the same place replaces it.
  leftovers: Map<string, Leftover>;
  fading: { held: Frame["held"]; from: number }[];
  glide: Glide | null;
  shown: Frame | null;
  // The rig as last drawn, for the screen's snap and hitch logs (roots).
  solved: Solved | null;
  idle: boolean;
  clock: { key: string; at: number } | null;
  sounds: { sound: string; gain: number }[];
};

type Leftover = { table: string; order: AnyOrder; since: number; until: number | null };

const placeOf = (table: string, o: AnyOrder) => `${table}:${o.kind === "meal" ? "plate" : "cup"}`;

// The clock a café move runs on: its start less the offset it began at (a seated hand-over starts at `seated`).
const clockOf = (st: FxState) => st.origin ?? st.started!;

export const FADE = 0.6;

export const LIVERY: Record<string, string> = { plate: T.green, shade: T.cream, joint: T.iron, visor: "#141a17", eyes: T.lamp, core: T.lamp };

// The barista and the cook wear the café's colours the other way round, so the kitchen reads apart from the floor.
export const KITCHEN_LIVERY: Record<string, string> = { ...LIVERY, plate: T.cream, shade: T.green };

// Held props turn with the body that draws them. Props that stand still in the world (an order left on a table or
// waiting on the pass, a fading prop) are kept with their world yaw and turned to the drawing body when drawn.
export function toWorld(held: Held[], heading: number): Held[] {
  return held.map((h) => ({ ...h, rot: [h.rot?.[0] ?? 0, (h.rot?.[1] ?? 0) + heading, h.rot?.[2] ?? 0] }));
}

export { orderOf } from "../../anim/kits/kafe/times";

function dress(rig: RobotRig, livery: Record<string, string> = LIVERY): void {
  for (const m of rig.materials as THREE.MeshStandardMaterial[]) {
    const c = livery[m.name];
    if (c) m.color.set(c);
  }
  rig.setEyes(1, livery.eyes ?? T.lamp);
}

// The moments a robot's job sounds (the guest-side sounds come from the guest's move): taking the order off the
// pass, picking it up from the table when clearing, and putting it back on the pass. A cut that sends the order
// back from the pass is silent: it is the reverse of a take that was itself barely begun.
function moments(job: Job, rail: Rail): { at: number; sound: string; gain: number }[] {
  const S = KAFE_ROBOT_SOUND;
  const length = railLength(rail.route.map((p) => [p.x, p.y]));
  if (job.kind === "serve")
    return [
      {
        at:
          departOf(
            rail.route.map((p) => [p.x, p.y]),
            timesOf(job.order, rail.reach).arrive,
          ) -
          SERVE.load * (1 - LOAD.reach),
        sound: S.set.sound,
        gain: S.set.gain,
      },
    ];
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
  // `seats`: the seats' clock for this frame when the venue read it for all its services (readTableClock).
  update(time: number, actors?: { x: number; y: number }[], seats?: number): void;
  moving(): boolean;
  probe(): { id: string; job: string | null; table: string | null; x: number; y: number; heading: number; carrying: boolean; left: number }[];
  heard(): RobotHeard[];
  // Every café robot's root as last drawn (after any glide), by its id, for the screen's snap log.
  roots(): DrawnRoot[];
  kitchen(): { id: string; who: "barista" | "chef"; job: string | null; table: string | null; frame: Frame | null; pass: Held[] }[];
};

// Leftovers are cleared once nobody is in the café (`zone`): the guest's old table is bussed after it has left,
// so a robot is never asked to serve while it is still clearing. The restaurant runs the same service with its own
// name, liveries and longest rail (`reach`); the bar's waiter with its own seats and orders.
export type ServiceOptions = {
  reducedMotion?: boolean;
  zone?: Box;
  name?: string;
  reach?: number;
  livery?: Record<string, string>;
  kitchenLivery?: Record<string, string>;
  // Which guest moves this service answers (the café's and the restaurant's served moves by default).
  serves?: (move: string | null | undefined) => boolean;
  // Where an order lands at a seat and which way its guest faces (the café table's plate and cup by default).
  seat?: (sp: SeatSpot) => { plate: Vec3; cup: Vec3; guest: number };
};

export function buildService(entries: ServiceEntry[], options: ServiceOptions = {}): Service {
  const still = options.reducedMotion ?? false;
  const name = options.name ?? "kafe";
  const reach = options.reach ?? SERVE.reach;
  const robots = entries.filter((e): e is ServiceRobot => !isKitchen(e));
  const kitchenData = entries.find(isKitchen)?.kitchen ?? null;
  const group = new THREE.Group();
  group.name = `${name}.service`;
  const bots: Bot[] = robots.map((r) => {
    const rig = buildRobotRig({ merged: true });
    dress(rig, options.livery);
    const held = heldLayer();
    group.add(rig.root, held.group);
    const rails = new Map<string, Rail>();
    for (const s of r.seats) {
      const sp = spot(s.item);
      const at = options.seat ? options.seat(sp) : { plate: platePoint(sp), cup: cupBase(sp), guest: guestHeading(sp) };
      rails.set(s.item, railOf(s.route, r.pass, at.plate, at.cup, at.guest, reach));
    }
    const home = rails.get(r.seats[0].item)!;
    return { id: r.id, rig, held, rails, home, job: null, leftovers: new Map(), fading: [], glide: null, shown: null, solved: null, idle: false, clock: null, sounds: [] };
  });
  const last = new Map<Bot, { frame: RobotFrame; job: string | null; table: string | null }>();
  // When this service last drew (the catch-up rule: a job change after an unseen gap draws the present, no glide).
  let drawnAt: number | null = null;
  const tables = bots.flatMap((b) => [...b.rails.keys()]);

  // `extra` and the fading props are in world yaw (toWorld).
  const draw = (b: Pick<Bot, "glide" | "shown" | "fading" | "rig" | "held" | "solved">, f: Frame, extra: Frame["held"], time: number) => {
    let shown = f;
    if (b.glide) {
      const g = glided(b.glide, f, time);
      if (g.done) b.glide = null;
      else shown = g.frame;
    }
    b.shown = shown;
    const fades = b.fading.flatMap((x) => x.held.map((h) => ({ ...h, opacity: h.opacity * (1 - smooth((time - x.from) / FADE)) })));
    b.fading = b.fading.filter((x) => time - x.from < FADE);
    const s = solve({ ...shown, held: [...shown.held, ...toWorld([...extra, ...fades], -shown.heading)] }, null);
    b.solved = s;
    b.rig.root.position.set(s.x, s.rootY, s.y);
    b.rig.root.rotation.y = s.heading;
    applyPose(b.rig, s.pose);
    b.held.update(s);
  };

  const left = (b: Bot, skip: string | null, time: number): Frame["held"] => {
    const out: Frame["held"] = [];
    for (const [key, l] of b.leftovers) {
      if (l.until !== null && time >= l.until) {
        b.fading.push({ held: leftHeld(b.rails.get(l.table)!, l.order, 0), from: time });
        b.leftovers.delete(key);
        continue;
      }
      if (key !== skip) out.push(...leftHeld(b.rails.get(l.table)!, l.order, 0));
    }
    return out;
  };

  const serves = options.serves ?? servedMove;
  const active = (st: FxState | undefined) => !!st && serves(st.move) && st.phase !== "idle" && st.started !== undefined;

  const begin = (b: Bot, table: string, order: AnyOrder, started: number, time: number) => {
    const prev = b.job;
    // A second order at the same table while the guest stays seated: the first one stays on the table.
    if (prev && prev.kind === "serve" && prev.table === table && prev.cut === null && time - prev.started >= timesOf(prev.order, reach).set) b.leftovers.set(placeOf(table, prev.order), { table, order: prev.order, since: time, until: null });
    // Whatever stands where the new order goes is taken away as the robot arrives with it.
    const old = b.leftovers.get(placeOf(table, order));
    if (old) old.until = Math.max(time, started + timesOf(order, reach).arrive);
    if (prev && prev.kind === "clear") {
      const s = time - prev.from;
      const f = clearFrame(b.rails.get(prev.table)!, prev.order, s, time).frame;
      b.fading.push({ held: toWorld(f.held, f.heading), from: time });
    }
    if (prev && b.shown) b.glide = glideFrom({ ...b.shown, held: [] }, time, drawnAt);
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
        if (!mine || mine.started !== clockOf(st!)) begin(b, table, order, clockOf(st!), time);
        const j = b.job;
        // A bar glass keeps what the guest left in it.
        if (j && j.kind === "serve" && j.table === table && st!.phase === "exit" && j.order.kind === "bar" && j.order.left === undefined) j.order = { ...j.order, left: barLeft(st!.stopped, st!.cycle) };
        // A drink keeps the level the guest's sips left in it.
        if (j && j.kind === "serve" && j.table === table && st!.phase === "exit" && j.order.kind === "drink" && j.order.left === undefined) j.order = { ...j.order, left: drinkLeft(st!.stopped, st!.cycle) };
        if (j && j.kind === "serve" && j.table === table && st!.phase === "exit" && st!.cut && j.cut === null) {
          const at = time - st!.t;
          if (at - j.started < timesOf(j.order, reach).set) b.job = { kind: "abort", table, order: j.order, started: j.started, cut: at - j.started };
          else j.cut = at;
        }
      } else if (mine && mine.kind === "serve" && mine.left === null && time - mine.started >= timesOf(mine.order, reach).set) mine.left = time;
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
        b.job = { kind: "clear", table: next[1].table, order: next[1].order, from: time };
        return step(b, time);
      }
      return { frame: { frame: idleFrame(b.home, time), carrying: false, busy: false }, extra: left(b, null, time) };
    }
    const rail = b.rails.get(job.table)!;
    if (job.kind === "serve") {
      const since = time - job.started;
      const f = serveFrame(rail, job.order, still ? Math.max(since, timesOf(job.order, reach).arrive + SERVE.place + 60) : since, time);
      if (job.left !== null && !f.busy) {
        b.leftovers.set(placeOf(job.table, job.order), { table: job.table, order: job.order, since: job.left, until: null });
        b.job = null;
      }
      return { frame: f, extra: left(b, null, time) };
    }
    if (job.kind === "abort") {
      const f = abortFrame(rail, job.order, job.cut, still ? 1e3 : time - job.started - job.cut, time);
      if (!f.busy) b.job = null;
      return { frame: f, extra: left(b, null, time) };
    }
    const s = time - job.from;
    if (still || s >= clearSeconds(rail)) {
      b.job = null;
      return { frame: { frame: idleFrame(b.home, time), carrying: false, busy: false }, extra: left(b, null, time) };
    }
    return { frame: clearFrame(rail, job.order, s, time), extra: left(b, null, time) };
  };

  // The kitchen: the barista makes every drink and the cook every meal, each a pure function of the order's clock
  // (anim/kits/kafe/kitchen.ts), and sets it on the pass at the spot the table's service robot takes it from.
  // The order stands there, drawn by the kitchen robot's layer, until the service robot starts to take it.
  type Cook = Pick<Bot, "rig" | "held" | "fading" | "glide" | "shown" | "solved" | "sounds"> & {
    id: string;
    who: "barista" | "chef";
    job: KJob | null;
    seen: Set<string>;
    clock: { key: string; at: number } | null;
    idle: boolean;
    last: KitchenAt | null;
  };
  // `started` is the kitchen's clock (preparation begins at started + SERVE.sit); `serve` the clock of the guest's
  // move the order is served on, once it is known (an order asked while seated is made before its move starts).
  type KJob = { table: string; order: Order; move: string; started: number; serve: number | null; planned: number | null; rail: Rail; spot: Spot };
  type KitchenAt = { frame: Frame; pass: Held[]; busy: boolean; job: string | null };
  const K = kitchenData;
  const railFor = new Map<string, Rail>();
  for (const b of bots) for (const [t, r] of b.rails) railFor.set(t, r);
  const cooks: Cook[] = K
    ? (["barista", "chef"] as const).map((who) => {
        const rig = buildRobotRig({ merged: true });
        dress(rig, options.kitchenLivery ?? KITCHEN_LIVERY);
        const held = heldLayer();
        group.add(rig.root, held.group);
        return { id: `${name}_${who}`, who, rig, held, fading: [], glide: null, shown: null, solved: null, sounds: [], job: null, seen: new Set(), clock: null, idle: false, last: null };
      })
    : [];

  const kitchenAt = (c: Cook, time: number): KitchenAt => {
    const idle = (): KitchenAt => {
      const f = kitchenIdle(K!, c.who, time);
      f.held = restTools(K!, f.heading, c.who);
      return { frame: f, pass: [], busy: false, job: null };
    };
    const j = c.job;
    if (!j || still) return idle();
    const since = time - j.started;
    const s = since - SERVE.sit;
    if (s < 0) return idle();
    const prep = prepSeconds(prepKind(j.order));
    if (s < prep) {
      const k: KitchenFrame = j.order.kind === "drink" ? baristaFrame(K!, j.order, j.spot, s, time) : cookFrame(K!, j.order, j.spot, s, time);
      return { frame: k.frame, pass: [], busy: true, job: "prep" };
    }
    const home = homeFrame(K!, c.who, j.spot.at[0], s - prep, time);
    home.frame.held = restTools(K!, home.frame.heading, c.who);
    const waiting = j.serve === null || time < j.serve + loadAt(j.rail, j.order);
    return { frame: home.frame, pass: waiting ? itemHeld(j.order, j.spot.at, j.spot.yaw, 0) : [], busy: !home.done || waiting, job: home.done ? null : "home" };
  };

  // A cut before the service robot has taken the order: whatever the kitchen holds or has set on the pass fades
  // away and the robot goes back to its post.
  const drop = (c: Cook, time: number) => {
    const at = c.last;
    if (at) {
      const tools = new Set(restTools(K!, 0, c.who).map((h) => h.kind));
      c.fading.push({
        held: [
          ...toWorld(
            at.frame.held.filter((h) => !tools.has(h.kind)),
            at.frame.heading,
          ),
          ...at.pass,
        ],
        from: time,
      });
    }
    if (c.shown) c.glide = glideFrom({ ...c.shown, held: restTools(K!, c.shown.heading, c.who) }, time, drawnAt);
    c.job = null;
  };

  const mineKind = (c: Cook, o: AnyOrder): o is Order => o.kind !== "bar" && (o.kind === "drink") === (c.who === "barista");
  const jobOf = (table: string, rail: Rail, order: Order, move: string, started: number, serve: number | null, planned: number | null): KJob => ({ table, order, move, started, serve, planned, rail, spot: { at: rail.pass, yaw: passYaw(rail) } });

  const observeKitchen = (time: number) => {
    for (const c of cooks) {
      // An order asked while the guest sits at its table: made from the moment it is asked.
      for (const o of KAFE_ORDERS.values()) {
        const rail = railFor.get(o.table);
        const order = orderOf(o.move);
        if (!rail || !order || !mineKind(c, order)) continue;
        const j = c.job;
        if (o.status === "gone") {
          if (j && j.planned === o.id && j.serve === null) drop(c, time);
          continue;
        }
        const key = `order:${o.id}`;
        if (c.seen.has(key)) continue;
        c.seen.add(key);
        if (j) drop(c, time);
        c.job = jobOf(o.table, rail, order, o.move, o.at - SERVE.sit, null, o.id);
      }
      for (const [table, rail] of railFor) {
        const st = TABLE_STATES.get(table);
        if (!active(st)) continue;
        const order = orderOf(st!.move);
        if (!order || !mineKind(c, order)) continue;
        const clock = clockOf(st!);
        const key = `${table}:${clock}`;
        const j = c.job;
        // The guest's move for an order already being made (or made) starts: it is served on that move's clock.
        if (j && j.table === table && j.serve === null && j.move === st!.move) {
          j.serve = clock;
          c.seen.add(key);
        }
        if (j && j.table === table && j.serve === clock) {
          if (st!.phase === "exit" && st!.cut && time - st!.t - clock < loadAt(j.rail, j.order)) drop(c, time);
          continue;
        }
        if (c.seen.has(key)) continue;
        c.seen.add(key);
        if (j) drop(c, time);
        c.job = jobOf(table, rail, order, st!.move!, clock, clock, null);
      }
      // Never served (the order was never started and never cancelled): it does not wait on the pass for ever.
      const j = c.job;
      if (j && j.serve === null && time - j.started > KAFE_ORDER_KEEP) drop(c, time);
    }
  };

  for (const b of bots) draw(b, idleFrame(b.home, 0), [], 0);
  for (const c of cooks) {
    const at = kitchenAt(c, 0);
    draw(c, at.frame, [], 0);
  }

  return {
    group,
    update(animTime, actors = [], seats) {
      guests = actors;
      const time = seats ?? readTableClock(animTime);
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
      if (cooks.length) observeKitchen(time);
      for (const c of cooks) {
        const at = kitchenAt(c, time);
        const j = c.job;
        if (j) {
          const key = `${j.table}:${j.started}`;
          const now = time - j.started;
          if (c.clock?.key === key) for (const m of kitchenMoments(j.order)) if (c.clock.at < m.at && now >= m.at) c.sounds.push({ sound: m.sound, gain: m.gain });
          c.clock = { key, at: now };
          if (!at.busy && now > SERVE.sit) c.job = null;
        } else c.clock = null;
        c.last = at;
        const rest = !c.job && !c.glide && c.fading.length === 0;
        if (rest && c.idle) continue;
        draw(c, at.frame, at.pass, time);
        c.idle = rest;
      }
      drawnAt = time;
    },
    heard: () => [
      ...bots.map((b) => {
        const sounds = b.sounds;
        b.sounds = [];
        const f = b.shown;
        return { id: b.id, x: f?.x ?? b.home.post.x, y: f?.y ?? b.home.post.y, heading: f?.heading ?? b.home.rest, sounds };
      }),
      ...cooks.map((c) => {
        const sounds = c.sounds;
        c.sounds = [];
        const f = c.shown;
        return { id: c.id, x: f?.x ?? 0, y: f?.y ?? 0, heading: f?.heading ?? 0, sounds };
      }),
    ],
    moving: () => bots.some((b) => b.job !== null || b.leftovers.size > 0 || b.glide !== null || b.fading.length > 0) || cooks.some((c) => c.job !== null || c.glide !== null || c.fading.length > 0),
    roots: () => [...bots, ...cooks].flatMap((r) => (r.solved ? [drawnRoot(r.id, r.solved, !!r.shown?.planted)] : r.shown ? [{ id: r.id, x: r.shown.x, y: r.shown.y }] : [])),
    kitchen: () =>
      cooks.map((c) => {
        const at = c.last;
        // The frame as drawn (after any glide), so a probe sees exactly what the screen shows.
        return { id: c.id, who: c.who, job: at?.job ?? null, table: c.job?.table ?? null, frame: c.shown ?? at?.frame ?? null, pass: at?.pass ?? [] };
      }),
    probe: () =>
      bots.map((b) => {
        const l = last.get(b);
        const f = l?.frame.frame;
        return { id: b.id, job: l?.job ?? null, table: l?.table ?? null, x: f?.x ?? 0, y: f?.y ?? 0, heading: f?.heading ?? 0, carrying: l?.frame.carrying ?? false, left: b.leftovers.size };
      }),
  };
}
