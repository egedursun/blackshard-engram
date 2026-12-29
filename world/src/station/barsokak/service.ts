import * as THREE from "three";
import { solve, type Frame, type Held, type Solved } from "../../anim/frame";
import { drawnRoot, type DrawnRoot } from "../../live/hitch";
import { glided, glideFrom, type Glide } from "../../live/catchup";
import { smooth } from "../../anim/sequence";
import { TABLE_CLOCK, TABLE_STATES } from "../../anim/kits/kafe/plan";
import { loadAt, passYaw, railOf, type Rail } from "../../anim/kits/kafe/robot";
import { barLeft, barLevel } from "../../anim/kits/bar/moves";
import { sampleAt, type Beat } from "../../anim/kits/bar/common";
import { BAR_REACH, SEAT_BAR, STREET_BAR, atCounter, barSeatMove, drinkOfBar } from "../../anim/kits/barsokak/plan";
import { stoolTimes, tableTimes } from "../../anim/kits/barsokak/times";
import { seatGeo } from "../../anim/kits/barsokak/guest";
import { clearFrame, clearSeconds, deliveryOf, prepAt, serveAfter, stationGeo, tenderBeats, tenderPrep, type Delivery } from "../../anim/kits/barsokak/tender";
import { stand } from "../../anim/kits/private/util";
import type { FxState, Spot } from "../../anim/kits/types";
import { spot } from "../../anim/spots";
import { applyPose } from "../../character/pose";
import { buildRobotRig, type RobotRig } from "../../character/robot";
import { heldLayer, type HeldLayer } from "../../fx/held";
import type { Box } from "../../house";
import { drinkKind } from "../../fx/props/bar";
import type { Drink } from "../../items/drinks";
import type { Placement } from "../../items/spec";
import { TABLE_H } from "../../items/salon";
import { BAR_TAGS } from "../../sfx/rules";
import { buildService, toWorld, type Service, type ServiceEntry, type ServiceRobot } from "../kafe/service";
import { BARSOKAK_TONES as T } from "./theme";

// The bar's robots. The bartender works the house bar's station behind the counter: it makes each drink with the
// house bar's ritual (anim/kits/barsokak/tender.ts), serves a stool guest across the counter itself and puts a
// high-table order on the pass, where the bar's waiter (the café's service robot, in the bar's livery) takes it to the
// table. Both are pure functions of the guest's clock, read from the seat's live state.

export type TenderEntry = { id: string; bar: { station: string; shelf: Box; line: number; front: number; pass: [number, number, number]; stools: { item: string; x: number }[] } };
export type BarEntry = ServiceRobot | TenderEntry;

export function isTender(e: ServiceEntry | BarEntry): e is TenderEntry {
  return "bar" in e;
}

export const BAR_LIVERY: Record<string, string> = { plate: T.navy, shade: T.copper, joint: T.iron, visor: "#0d1118", eyes: T.amber, core: T.amber };
export const TENDER_LIVERY: Record<string, string> = { ...BAR_LIVERY, plate: T.teal, shade: T.navy, joint: T.copper };

const FADE = 0.6;

type Job = { seat: string; drink: Drink; started: number; counter: boolean; del: Delivery; rail: Rail | null; dropped: number | null };
type Left = { seat: string; drink: Drink; level: number; del: Delivery; since: number; until: number | null };

export type TenderState = { job: string | null; seat: string | null; frame: Frame | null; held: Held[]; out: Set<string>; bottle: number | null; pull: number; blend: number };

export type BarService = {
  group: THREE.Group;
  waiter: Service;
  update(time: number, actors?: { x: number; y: number }[]): void;
  moving(): boolean;
  tender(): TenderState;
  // The waiter's and the bartender's floor positions after the last update, for the screen's snap log.
  roots(): DrawnRoot[];
  heard(): { id: string; x: number; y: number; heading: number; sounds: { sound: string; gain: number }[] }[];
};

// Which of the counter's own tools the bartender has in hand at this point of the ritual, so the counter hides them.
const TOOL_PART: Record<string, string[]> = {
  "bar.shaker": ["bar.shaker"],
  "bar.mixing": ["bar.mixing"],
  "bar.spoon": ["bar.spoon"],
  "bar.jug": ["bar.blender.jug"],
  "bar.scoop": ["bar.ice.scoop"],
};

export function partsOut(beats: Beat[], s: number): { out: Set<string>; bottle: number | null; pull: number; blend: number } {
  const sm = sampleAt(beats, s);
  const out = new Set<string>();
  for (const p of [sm.inR, sm.inL]) for (const part of TOOL_PART[p?.kind ?? ""] ?? []) out.add(part);
  const pull = sm.tag === "pull" ? smooth(sm.k) : sm.tag === "fill" ? 1 : sm.tag === "release" ? 1 - smooth(sm.k) : 0;
  return { out, bottle: sm.bottle, pull, blend: sm.tag === "blend" ? 1 : 0 };
}

// The sound moments of a drink's ritual, in seconds into it, from the house bar's tag sounds.
export function ritualMoments(beats: Beat[]): { at: number; sound: string; gain: number }[] {
  const out: { at: number; sound: string; gain: number }[] = [];
  let at = 0;
  let last: string | undefined;
  for (const b of beats) {
    const c = b.tag ? BAR_TAGS[b.tag] : undefined;
    if (c && b.tag !== last) out.push({ at, sound: c.sounds[0], gain: c.gain });
    last = b.tag;
    at += b.dur;
  }
  return out;
}

export function buildBarService(entries: BarEntry[], options: { reducedMotion?: boolean; zone?: Box; shelf?: Placement | null } = {}): BarService {
  const still = options.reducedMotion ?? false;
  const group = new THREE.Group();
  group.name = "barsokak.service";
  const waiterEntries = entries.filter((e): e is ServiceRobot => !isTender(e));
  const tenderEntry = entries.find(isTender) ?? null;
  const highSeat = (sp: Spot) => {
    const g = seatGeo(sp, "table");
    return { plate: [sp.lookAt.x, TABLE_H, sp.lookAt.y] as [number, number, number], cup: g.guest, guest: g.seat.heading };
  };
  const waiter = buildService(waiterEntries, { ...options, name: "bar", reach: BAR_REACH, livery: BAR_LIVERY, serves: (m) => barSeatMove(m) && !atCounter(m), seat: highSeat });
  group.add(waiter.group);

  const rails = new Map<string, Rail>();
  for (const r of waiterEntries)
    for (const s of r.seats) {
      const sp = spot(s.item);
      const h = highSeat(sp);
      rails.set(s.item, railOf(s.route, r.pass, h.plate, h.cup, h.guest, BAR_REACH));
    }

  const B = tenderEntry?.bar ?? null;
  const station = B ? spot(B.station) : null;
  const geo = station ? stationGeo(station, options.shelf ?? null) : null;
  const rig: RobotRig | null = B ? buildRobotRig({ merged: true }) : null;
  const held: HeldLayer | null = B ? heldLayer() : null;
  if (rig && held) {
    for (const m of rig.materials as THREE.MeshStandardMaterial[]) {
      const c = TENDER_LIVERY[m.name];
      if (c) m.color.set(c);
    }
    rig.setEyes(1, T.amber);
    group.add(rig.root, held.group);
  }
  const stools = new Map((B?.stools ?? []).map((s) => [s.item, s]));

  let job: Job | null = null;
  const seen = new Set<string>();
  const leftovers = new Map<string, Left>();
  let clearing: { left: Left; from: number } | null = null;
  let fading: { held: Held[]; from: number }[] = [];
  let glide: Glide | null = null;
  // When the bartender was last drawn, and the draw before this one (the catch-up rule: no glide after an unseen gap).
  let drawnAt: number | null = null;
  let before: number | null = null;
  let shown: Frame | null = null;
  let solved: Solved | null = null;
  let state: TenderState = { job: null, seat: null, frame: null, held: [], out: new Set(), bottle: null, pull: 0, blend: 0 };
  let sounds: { sound: string; gain: number }[] = [];
  let clock: { key: string; at: number } | null = null;
  let guests: { x: number; y: number }[] = [];

  const zone = options.zone;
  const inside = (p: { x: number; y: number }) => !!zone && p.x >= zone[0] && p.x <= zone[2] && p.y >= zone[1] && p.y <= zone[3];
  const active = (st: FxState | undefined) => !!st && barSeatMove(st.move) && st.phase !== "idle" && st.started !== undefined;
  const seats = [...stools.keys(), ...rails.keys()];
  // The level in each seat's glass as the guest last sipped it, for a glass left at the seat by a second order.
  const levels = new Map<string, number>();
  const clockOf = (st: FxState) => st.origin ?? st.started!;
  const quiet = () => !seats.some((s) => active(TABLE_STATES.get(s))) && !guests.some(inside);

  const deliveryFor = (seat: string, counter: boolean): { del: Delivery; rail: Rail | null } => {
    if (counter) {
      const g = seatGeo(spot(seat), "counter");
      return { del: deliveryOf(geo!, g.guest, g.seat.heading), rail: null };
    }
    const rail = rails.get(seat)!;
    return { del: deliveryOf(geo!, rail.pass, passYaw(rail)), rail };
  };

  const idle = (time: number): Frame => {
    const f = stand(station!.stand, station!.look, time);
    f.eyes = 1;
    return f;
  };

  // What the bartender's layer shows for the current job, `since` the guest began to mount.
  const tenderAt = (j: Job, time: number): { frame: Frame; extra: Held[]; busy: boolean; parts: ReturnType<typeof partsOut> | null } => {
    const since = time - j.started;
    const s = since - SEAT_BAR.mount;
    const none = null;
    if (s < 0 || still) return { frame: idle(time), extra: [], busy: !still && s < 0, parts: none };
    const prep = tenderPrep(geo!, j.drink);
    if (s < prep) {
      const f = prepAt(geo!, j.drink, s, j.del.yaw);
      f.eyes = 1;
      return { frame: f, extra: [], busy: true, parts: partsOut(tenderBeats(geo!, j.drink), s) };
    }
    const r = serveAfter(geo!, j.drink, j.del, s - prep, time);
    r.frame.eyes = 1;
    // After it lets go the glass is the guest's (at a stool) or waits on the pass until the waiter takes it.
    const onPass = !j.counter && j.rail && since < loadAt(j.rail, { kind: "bar", drink: j.drink }) ? r.set : [];
    return { frame: r.frame, extra: onPass, busy: r.busy || onPass.length > 0, parts: null };
  };

  const draw = (f: Frame, extra: Held[], time: number) => {
    let s = f;
    if (glide) {
      const g = glided(glide, f, time);
      if (g.done) glide = null;
      else s = g.frame;
    }
    shown = s;
    const fades = fading.flatMap((x) => x.held.map((h) => ({ ...h, opacity: h.opacity * (1 - smooth((time - x.from) / FADE)) })));
    fading = fading.filter((x) => time - x.from < FADE);
    const sol = solve({ ...s, held: [...s.held, ...toWorld([...extra, ...fades], -s.heading)] }, null);
    solved = sol;
    rig!.root.position.set(sol.x, sol.rootY, sol.y);
    rig!.root.rotation.y = sol.heading;
    applyPose(rig!, sol.pose);
    held!.update(sol);
  };

  const drop = (time: number) => {
    if (shown) {
      fading.push({ held: toWorld(shown.held, shown.heading), from: time });
      glide = glideFrom({ ...shown, held: [] }, time, before);
    }
    job = null;
  };

  const observe = (time: number) => {
    for (const seat of seats) {
      const st = TABLE_STATES.get(seat);
      const counter = stools.has(seat);
      if (active(st)) {
        const d = drinkOfBar(st!.move);
        if (!d) continue;
        const clock = clockOf(st!);
        const key = `${seat}:${clock}`;
        const T = counter ? stoolTimes(d) : tableTimes(d);
        if (st!.phase === "loop") levels.set(seat, barLevel(st!.t, st!.cycle));
        // A guest leaving a stool after its glass was set down leaves the glass on the counter, at the level it left.
        if (counter && st!.phase === "exit" && !leftovers.has(seat) && time - st!.t - clock >= T.set) leftovers.set(seat, { seat, drink: d, level: barLeft(st!.stopped, st!.cycle), del: deliveryFor(seat, true).del, since: Infinity, until: null });
        if (job && job.seat === seat && job.started === clock) {
          // The guest left before the glass was set down (or before the waiter took it from the pass): it goes.
          if (st!.phase === "exit" && st!.cut && job.dropped === null) {
            const at = time - st!.t - job.started;
            const gone = counter ? at < T.set : at < loadAt(job.rail!, { kind: "bar", drink: d });
            if (gone) {
              job.dropped = time;
              drop(time);
            }
          }
          continue;
        }
        if (seen.has(key)) continue;
        seen.add(key);
        // A second drink at the same stool, handed over seated: the first glass stays where it stands until the new
        // one is set down there.
        const prev = job;
        if (prev && prev.seat === seat && prev.counter && counter && time - prev.started >= stoolTimes(prev.drink).set) {
          leftovers.set(seat, { seat, drink: prev.drink, level: levels.get(seat) ?? 1, del: prev.del, since: time, until: clock + T.set });
          job = null;
        }
        if (job) drop(time);
        const old = leftovers.get(seat);
        if (old && old.until === null) {
          fading.push({ held: [{ kind: drinkKind(old.drink, old.level), hand: null, opacity: 1, at: old.del.at, rot: [0, old.del.yaw, 0] }], from: time });
          leftovers.delete(seat);
        }
        // A new order while the bartender is clearing a glass: the glass it carries goes, and it glides from where it
        // was into the new order's work. From its post it simply starts (the ritual starts from the post).
        if (clearing) {
          if (shown) {
            fading.push({ held: toWorld(shown.held, shown.heading), from: time });
            glide = glideFrom({ ...shown, held: [] }, time, before);
          }
          clearing = null;
        }
        const { del, rail } = deliveryFor(seat, counter);
        job = { seat, drink: d, started: clock, counter, del, rail, dropped: null };
      } else {
        const l = leftovers.get(seat);
        if (l && l.since === Infinity) l.since = time;
      }
    }
  };

  if (rig && station) draw(idle(0), [], 0);

  return {
    group,
    waiter,
    update(animTime, actors = []) {
      guests = actors;
      // The seats' clock, read before the waiter's service moves the frame count on.
      const time = TABLE_CLOCK.frame === TABLE_CLOCK.now ? TABLE_CLOCK.time : animTime;
      before = drawnAt;
      drawnAt = time;
      waiter.update(animTime, actors);
      if (!rig || !geo) return;
      observe(time);
      let frame: Frame;
      let extra: Held[] = [];
      let parts: ReturnType<typeof partsOut> | null = null;
      for (const [seat, l] of leftovers)
        if (l.until !== null && time >= l.until) {
          fading.push({ held: [{ kind: drinkKind(l.drink, l.level), hand: null, opacity: 1, at: l.del.at, rot: [0, l.del.yaw, 0] }], from: time });
          leftovers.delete(seat);
        }
      const lefts = (skip: string | null): Held[] => [...leftovers.values()].filter((l) => l.seat !== skip && l.since !== Infinity).map((l) => ({ kind: drinkKind(l.drink, l.level), hand: null, opacity: 1, at: l.del.at, rot: [0, l.del.yaw, 0] }));
      if (job) {
        const at = tenderAt(job, time);
        frame = at.frame;
        extra = at.extra;
        parts = at.parts;
        if (!at.busy && time - job.started > SEAT_BAR.mount) job = null;
        const key = `${job?.seat}:${job?.started}`;
        if (job) {
          const now = time - job.started - SEAT_BAR.mount;
          if (clock?.key === key) for (const m of ritualMoments(tenderBeats(geo, job.drink))) if (clock.at < m.at && now >= m.at) sounds.push({ sound: m.sound, gain: m.gain });
          clock = { key, at: now };
        }
        extra = [...extra, ...lefts(null)];
      } else if (clearing) {
        const u = time - clearing.from;
        const c = clearing.left;
        if (u >= clearSeconds(geo, c.del)) {
          clearing = null;
          frame = idle(time);
        } else frame = clearFrame(geo, c.drink, c.del, c.level, u, time).frame;
        extra = lefts(c.seat);
      } else {
        const next = [...leftovers.values()].filter((l) => l.since !== Infinity && l.until === null).sort((a, b) => a.since - b.since)[0];
        if (next && quiet() && time >= next.since + 1.0) {
          leftovers.delete(next.seat);
          clearing = { left: next, from: time };
          frame = clearFrame(geo, next.drink, next.del, next.level, 0, time).frame;
          extra = lefts(next.seat);
        } else {
          frame = idle(time);
          extra = lefts(null);
        }
      }
      frame.eyes = 1;
      draw(frame, extra, time);
      state = { job: job ? (job.counter ? "stool" : "pass") : clearing ? "clear" : null, seat: job?.seat ?? clearing?.left.seat ?? null, frame: shown, held: shown?.held ?? [], out: parts?.out ?? new Set(), bottle: parts?.bottle ?? null, pull: parts?.pull ?? 0, blend: parts?.blend ?? 0 };
    },
    moving: () => waiter.moving() || job !== null || clearing !== null || glide !== null || fading.length > 0 || [...leftovers.values()].some((l) => l.since !== Infinity),
    tender: () => state,
    roots: () => [...waiter.roots(), ...(rig && solved ? [drawnRoot("bar_tender", solved, !!shown?.planted)] : rig && shown ? [{ id: "bar_tender", x: shown.x, y: shown.y }] : [])],
    heard: () => {
      const out = waiter.heard();
      if (rig && shown) {
        out.push({ id: "bar_tender", x: shown.x, y: shown.y, heading: shown.heading, sounds });
        sounds = [];
      }
      return out;
    },
  };
}

export { STREET_BAR };
