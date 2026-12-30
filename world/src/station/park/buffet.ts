import * as THREE from "three";
import type { AudioEngine } from "../../audio/engine";
import type { SoundBank } from "../../sfx/bank";
import { Player } from "../../sfx/director";
import { blend, solve, type Frame, type Held, type Solved } from "../../anim/frame";
import { drawnRoot } from "../../live/drawn";
import { smooth } from "../../anim/sequence";
import { spot } from "../../anim/spots";
import { applyPose } from "../../character/pose";
import { buildRobotRig, type RobotRig } from "../../character/robot";
import { heldLayer, type HeldLayer } from "../../fx/held";
import "../../fx/props/park";
import { addThermosCups } from "../../fx/props/park";
import type { FxState } from "../../anim/kits/types";
import { PARK_STATES, parkTime } from "../../anim/kits/park/states";
import { BENCH_STEPS, KIOSK, THERMOS_BEVERAGES, buffetMove, orderOfPark, thermosLoopCues, timesOf, type BuffetOrder, type Times } from "../../anim/kits/park/buffet-plan";
import { BUFFET_STEPS, buffetAt, stockHeld, type BuffetJob } from "../../anim/kits/park/buffet-service";
import { kioskOf, type Kiosk } from "../../anim/kits/park/buffet-kiosk";
import { buffetSounds, engramMoments, returnMoments, robotMoments, type Moment } from "../../anim/kits/park/buffet-sound";
import { carriedOf, cutPlan, tripOf } from "../../anim/kits/park/buffet-trip";
import { picnicCut } from "../../anim/kits/park/buffet-picnic";
import { thermosCut } from "../../anim/kits/park/buffet-thermos";
import { placeOf } from "../../anim/kits/park/buffet-ground";
import { KafeSound } from "../kafe/sound";
import { stationItems } from "../registry";
import type { Venue } from "../layout";
import type { VenueLayer } from "../venues";
import { PARK_TONES as T } from "./theme";

// The park kiosk's buffet robot (anim/kits/park/buffet-robot.ts for its motion) and everything movable in the kiosk:
// the baskets and thermoses on the racks, the kettle, the pan and the pot. It reads the picnic places' and the
// benches' live state (anim/kits/park/states.ts, written by the park kits' effects) and plays a pure function of
// each order's clock: the robot makes the order at the prep line and sets it on the counter; the engram's move takes
// it from there (the engram's copy fades in over this layer's at the same transform, and this layer stops drawing its
// copy at the frame the hand closes on it); when the engram sets it back on the counter the robot takes it back to its
// rack. A stock copy is drawn on the rack until the robot's hands close on it, and again from the frame it is set back.

export const LIVERY: Record<string, string> = { plate: T.frameGreen, shade: T.timberLight, joint: T.frame, visor: "#141a17", eyes: "#ffd27a", core: "#ffd27a" };

export const GLIDE = 0.8;
export const FADE = 0.6;

function dress(rig: RobotRig): void {
  for (const m of rig.materials as THREE.MeshStandardMaterial[]) {
    const c = LIVERY[m.name];
    if (c) m.color.set(c);
  }
  rig.setEyes(1, LIVERY.eyes);
}

// Held props are drawn turned with the body that draws them: world yaw to body-relative.
function rel(held: Held[], heading: number): Held[] {
  return held.map((h) => ({ ...h, rot: [h.rot?.[0] ?? 0, (h.rot?.[1] ?? 0) - heading, h.rot?.[2] ?? 0] }));
}

export type BuffetProbe = { id: string; x: number; y: number; heading: number; job: string | null; stock: { baskets: boolean[]; thermoses: boolean[] }; counter: Held[]; frame: Frame | null };

export type Buffet = VenueLayer & { probe(): BuffetProbe; kiosk: Kiosk | null };

export function buildBuffet(v: Venue, options: { reducedMotion?: boolean } = {}): Buffet {
  const group = new THREE.Group();
  group.name = "park.buffet";
  const item = stationItems().find((i) => i.item === KIOSK && i.stand[0] >= v.box[0] && i.stand[0] <= v.box[2] && i.stand[1] >= v.box[1] && i.stand[1] <= v.box[3]);
  if (!item) return { group, probe: () => ({ id: "park_buffet", x: 0, y: 0, heading: 0, job: null, stock: { baskets: [], thermoses: [] }, counter: [], frame: null }), kiosk: null };
  addThermosCups(THERMOS_BEVERAGES);
  const k = kioskOf(spot(item.id));
  const still = options.reducedMotion ?? false;
  const rig = buildRobotRig({ merged: true });
  // The robot works under the kiosk's roof, in its shade: it casts no shadow of its own, which keeps the station inside
  // its draw budget (tests/station-budget.test.ts).
  rig.root.traverse((o) => (o.castShadow = false));
  dress(rig);
  const held: HeldLayer = heldLayer();
  group.add(rig.root, held.group);
  const jobs = new Map<string, BuffetJob>();
  let shown: Frame | null = null;
  // The rig as last drawn, for the screen's snap and hitch logs (roots).
  let drawn: Solved | null = null;
  let glide: { from: Frame; at: number } | null = null;
  let source: string | null = null;
  let last: ReturnType<typeof buffetAt> | null = null;
  let sound: BuffetSound | null = null;
  const sounds: { sound: string; gain: number; at: { x: number; y: number } }[] = [];
  const clocks = new Map<string, number>();

  const observe = (time: number) => {
    const seen = new Set<string>();
    for (const [id, st] of PARK_STATES) {
      const live = !!st && buffetMove(st.move) && st.phase !== "idle" && st.started !== undefined;
      if (!live) continue;
      const origin = st.origin ?? st.started!;
      const key = `${id}:${origin}`;
      seen.add(key);
      let j = jobs.get(key);
      const order = orderOfPark(st.move)!;
      if (!j) {
        j = newJob(key, id, order, origin, st);
        jobs.set(key, j);
      }
      j.state = st;
      j.seen = time;
      if (st.phase === "exit" && j.returned === null && j.cut === null) {
        // Cut in the enter: a walk-out cut brings the order back to the counter (setAt), unless it was never taken.
        const enterCut = st.cut && st.stopped?.phase === "enter";
        const setAt = enterCut ? cutSetAt(j, st) : j.T.handed;
        if (setAt === null) j.cut = time - st.t;
        else if (st.t >= setAt) j.returned = time - (st.t - setAt);
      }
    }
    // A move that ended without setting its order back (a cut the layer did not see, a reload): its stock comes back.
    for (const j of jobs.values()) if (!seen.has(j.key) && j.cut === null && j.returned === null) j.cut = j.seen;
  };

  const newJob = (key: string, id: string, order: BuffetOrder, origin: number, st: FxState): BuffetJob => {
    const kind = order.kind;
    const slots = kind === "picnic" ? 2 : 3;
    const used = new Set([...jobs.values()].filter((j) => j.order.kind === kind && !j.done).map((j) => j.slot));
    let slot = 0;
    while (used.has(slot) && slot < slots - 1) slot++;
    const place = spot(id);
    const own = tripOf({ move: st.move!, copy: 0, spot: place, stops: [k.spot, place, k.spot], origin: { x: 0, y: 0, heading: 0 }, robot: false, walk: st.walk ?? null }).own;
    const T: Times = timesOf(order, st.walk ?? null);
    const where = { kiosk: { x: k.spot.stand.x, y: k.spot.stand.y }, place: placeOf(spot(id)).pt(0, 0) };
    return { key, item: id, order, origin, slot, T, own, cut: null, returned: null, back: null, done: false, state: st, seen: 0, where };
  };

  // When a walk-out cut sets the order back on the counter (exit time), or null if it never took it.
  const cutSetAt = (j: BuffetJob, st: FxState): number | null => {
    const place = spot(j.item);
    const ctx = { move: st.move!, copy: 0, spot: place, stops: [k.spot, place, k.spot], origin: { x: 0, y: 0, heading: 0 }, robot: false, walk: st.walk ?? null };
    const info = { cycle: st.cycle, cut: true, from: null, stopped: st.stopped };
    const c = carriedOf(j.order);
    const cut = j.order.kind === "picnic" ? picnicCut(j.order.meal, ctx, info) : thermosCut(j.order.drink, ctx, info);
    return cutPlan(ctx, j.T, c, info, cut).setAt;
  };

  const step = (time: number) => {
    observe(time);
    const at = buffetAt(k, [...jobs.values()], time, still);
    for (const j of jobs.values()) if (at.finished.includes(j.key)) j.done = true;
    for (const [key, j] of jobs) if (j.done && time - (j.back ?? j.seen) > 60) jobs.delete(key);
    return at;
  };

  const draw = (f: Frame, props: Held[], time: number) => {
    let s = f;
    if (glide) {
      const q = (time - glide.at) / GLIDE;
      if (q >= 1) glide = null;
      else s = blend(glide.from, f, smooth(q));
    }
    shown = s;
    const solved = solve({ ...s, held: rel(props, s.heading) }, null);
    drawn = solved;
    rig.root.position.set(solved.x, solved.rootY, solved.y);
    rig.root.rotation.y = solved.heading;
    applyPose(rig, solved.pose);
    held.update(solved);
  };

  // The sounds of every job whose clock crossed one of its moments this frame.
  const listen = (time: number) => {
    for (const j of jobs.values()) {
      const st = j.state;
      const now = time - j.origin;
      const prev = clocks.get(j.key) ?? now;
      clocks.set(j.key, now);
      if (now <= prev || j.cut !== null) continue;
      const robot = j.robotAt;
      const fire = (ms: Moment[], a: number, b: number) => {
        for (const mo of ms) if (mo.at > a && mo.at <= b) sounds.push({ sound: mo.sound, gain: mo.gain, at: mo.where === "robot" ? (robot ?? j.where.kiosk) : mo.where === "kiosk" ? j.where.kiosk : j.where.place });
      };
      fire(robotMoments(j.order, j.T), prev, now);
      if (j.back !== null) fire(returnMoments(j.order.kind), prev - (j.back - j.origin), now - (j.back - j.origin));
      if (!st) continue;
      const E = engramMoments(j.order, j.T, j.own);
      if (st.phase === "enter") fire(E.enter, prev, now);
      if (st.phase === "exit" && !st.cut) fire(E.exit, st.t - (now - prev), st.t);
      if (st.phase === "loop" && j.order.kind === "thermos") {
        // The thermos loop's period of sips and a refill, by the cycle it is in.
        const P = thermosLoopCues();
        const L = BENCH_STEPS.loop;
        const ms = P.at.map((c) => ({ at: c.at, sound: c.sound, gain: c.gain, where: "place" as const }));
        const b = (st.cycle * L + st.t) % P.len;
        const a = b - (now - prev);
        fire(ms, a, b);
        if (a < 0) fire(ms, a + P.len, P.len);
      }

    }
  };

  draw(buffetAt(k, [], 0, still).frame, [], 0);

  return {
    group,
    kiosk: k,
    update(animTime) {
      const time = parkTime(animTime);
      const at = step(time);
      if (at.source !== source && shown && source !== null) glide = { from: { ...shown, held: [] }, at: time };
      source = at.source;
      for (const j of jobs.values()) j.robotAt = { x: at.frame.x, y: at.frame.y };
      draw(at.frame, [...at.props], time);
      last = at;
      listen(time);
      if (sound) {
        sound.update([{ id: "park_buffet", x: at.frame.x, y: at.frame.y, heading: at.frame.heading, sounds: [] }], sounds.splice(0), time);
      } else sounds.length = 0;
    },
    moving: () => [...jobs.values()].some((j) => !j.done) || glide !== null,
    listen(audio: AudioEngine, bank: SoundBank) {
      sound ??= new BuffetSound(audio, bank);
    },
    roots: () => [drawn ? drawnRoot("park_buffet", drawn, !!shown?.planted) : { id: "park_buffet", x: shown?.x ?? 0, y: shown?.y ?? 0 }],
    probe: () => ({
      id: "park_buffet",
      x: shown?.x ?? 0,
      y: shown?.y ?? 0,
      heading: shown?.heading ?? 0,
      job: last?.source ?? null,
      stock: last?.stock ?? { baskets: [], thermoses: [] },
      counter: last?.counter ?? [],
      frame: shown,
    }),
  };
}

// The robot's steps and servos (the café robots' sound), and the buffet's own moments where they happen.
class BuffetSound {
  private readonly robot: KafeSound;
  private readonly player: Player;

  constructor(
    private readonly engine: AudioEngine,
    bank: SoundBank,
  ) {
    this.robot = new KafeSound(engine, bank);
    this.player = new Player(engine, bank, (run, ms) => void setTimeout(run, ms), Math.random);
    for (const id of buffetSounds()) void bank.load(id);
  }

  update(robots: { id: string; x: number; y: number; heading: number; sounds: { sound: string; gain: number }[] }[], moments: { sound: string; gain: number; at: { x: number; y: number } }[], time: number): void {
    this.robot.update(robots, time);
    this.player.tick(time);
    for (const m of moments) this.player.once(m.sound, { x: m.at.x, z: m.at.y }, m.gain);
    void this.engine;
  }
}

export { stockHeld, BUFFET_STEPS };
