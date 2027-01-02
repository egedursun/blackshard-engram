import { stationSoftAt, stationSurface } from "../station/registry";
import type { AudioEngine, Source } from "../audio/engine";
import { COOK_CUES, cookCues, eatCueShift, shiftCues } from "./cooking";
import { KAFE_CUE_SOUNDS, kafeCues } from "./kafe";
import { KAMP_CUE_SOUNDS, kampCues } from "./kamp";
import { PARK_CUE_SOUNDS, parkCues } from "./park";
import { PLAJ_CUE_SOUNDS, plajCues } from "./plaj";
import { kafeMove } from "../anim/kits/kafe/plan";
import type { LegTime } from "../anim/kits/types";
import { hearingDistance, type Point } from "../audio/mix";
import { REACH, type Category } from "../audio/rules";
import { animations } from "../anim/animations";
import { move as moveOf } from "../anim/kits";
import { EXTRA_IDS } from "../anim/ekb";
import { house, inside } from "../house";
import type { DayPart } from "../protocol/DayPart";
import { RUGS, doorInfos } from "../scene/building";
import { FLOOR_PATTERNS } from "../scene/theme";
import type { SoundBank } from "./bank";
import { soundById, trimOf } from "./catalogue";
import { spot } from "../anim/spots";
import type { Spot } from "../anim/kits/types";
import type { ItemFx } from "../anim/actor";
import { aheadHits, aheadMove, dressingHits, flowing, watcherFor } from "./ahead";
import { CHORE_CUES, CHORE_EDGES, CHORE_FLOWS, edgeHit, type Edge } from "./chores";
import { hitsFor, timedFor, type Hit } from "./games";
import { AHEAD, BAR, BAR_TAGS, BEVERAGE, BEVERAGE_TAGS, CINEMA_CHANNEL, CINEMA_SCORE, DRESSING_SOUNDS, FLOWS, INSTRUMENTS, WATCH, DOORS, FOOD, GAME_SOUNDS, HOUSE_HUM, ITEM_BEDS, ITEM_CUES, MOVE_CUES, OUTDOOR, MOPS, ROBOT, ROOM_TONES, SFX, STEPS, SURFACE, VARIANTS, ZONE, type Beats, type Bed, type Cue, type Every, type Once, type When, AIRLOCK } from "./rules";


export const OWNER_STEPS = { name: "owner", gain: 0.45 };
export type Later = (run: () => void, ms: number) => void;

export type Play = { item: string; phase: string; t: number; cycle: number; fx: ItemFx };

export type Seen = { name: string; x: number; y: number; move: string | null; phase: string; robot: boolean; opacity: number; feet: Partial<Record<"L" | "R", { x: number; y: number }>>; play?: Play | null };

const items = new Map<string, string | null>([...animations.map((a) => [a.id, a.item] as const), ...EXTRA_IDS.map((l) => [l.id, l.item] as const)]);

export function foodCues(move: string): Cue[] | null {
  const dot = move.indexOf(".");
  if (dot < 0 || !FOOD.families.includes(move.slice(0, dot))) return null;
  const food = move.slice(dot + 1);
  return FOOD.crunch.includes(food) ? FOOD.crunchy : FOOD.soft.includes(food) ? FOOD.softly : null;
}

export function variantCues(move: string): Cue[] | null {
  const dot = move.indexOf(".");
  const base = dot > 0 ? VARIANTS[move.slice(0, dot)] : undefined;
  return base && items.has(move) ? MOVE_CUES[base] : null;
}

// The house meal's legs (its walk from the synthesizer to the table), from the move itself: the shipped timing table
// keeps timings only (vite.config.ts shippedAnimations).
function eatMove(): { legs?: LegTime[] } {
  return moveOf("eat");
}

export function cuesFor(move: string | null, program?: string | null, walkMms: number | null = null): Cue[] {
  if (!move) return [];
  const own = MOVE_CUES[move] ?? CHORE_CUES[move] ?? AHEAD[move]?.cues ?? foodCues(move) ?? variantCues(move) ?? kafeCues(move) ?? parkCues(move, walkMms) ?? plajCues(move, walkMms) ?? kampCues(move, walkMms) ?? cookCues(move, walkMms);
  const score = program && MOVE_CUES[move] && !move.includes(".") ? CINEMA_SCORE[program] : undefined;
  const shift = eatCueShift(move, walkMms, eatMove().legs);
  if (own && score) return shiftCues([...own, ...score], shift);
  if (own) return shiftCues(own, shift);
  const item = items.get(move);
  return item ? shiftCues(ITEM_CUES[item] ?? [], shift) : [];
}

export function timedMove(move: string): boolean {
  const item = items.get(move);
  return (item !== null && item !== undefined && timedFor(item, move)) || aheadMove(move);
}

export function cueSounds(): string[] {
  const cues = [...Object.values(MOVE_CUES), ...Object.values(ITEM_CUES), ...Object.values(AHEAD).map((a) => a.cues), ...Object.values(CINEMA_SCORE), ...Object.values(COOK_CUES)].flat();
  const out = new Set<string>([...STEPS.wood, ...STEPS.tile, ...STEPS.carpet, ...STEPS.robot, ...ROBOT.servos, DOORS.open, DOORS.close, HOUSE_HUM.sound, OUTDOOR.air.sound]);
  for (const c of cues) for (const s of c.kind === "bed" ? [c.sound] : [...c.sounds, ...c.layer]) out.add(s);
  for (const s of KAFE_CUE_SOUNDS) out.add(s);
  for (const s of KAMP_CUE_SOUNDS) out.add(s);
  for (const s of PARK_CUE_SOUNDS) out.add(s);
  for (const s of PLAJ_CUE_SOUNDS) out.add(s);
  for (const b of [...Object.values(ITEM_BEDS), ...Object.values(ROOM_TONES), ...Object.values(OUTDOOR.parts)]) out.add(b.sound);
  for (const c of [...FOOD.crunchy, ...FOOD.softly]) for (const s of c.kind === "bed" ? [c.sound] : [...c.sounds, ...c.layer]) out.add(s);
  for (const g of Object.values(GAME_SOUNDS)) if (typeof g === "object" && "sounds" in g) for (const s of [...g.sounds, ...g.layer]) out.add(s);
  for (const c of [...Object.values(BAR_TAGS), BAR.sip, BAR.put, ...Object.values(BEVERAGE_TAGS), BEVERAGE.sip, BEVERAGE.put.cold, BEVERAGE.put.hot, WATCH.cue, WATCH.clack, WATCH.dart]) for (const s of c.sounds) out.add(s);
  for (const i of Object.values(INSTRUMENTS)) for (const s of i.samples) out.add(s);
  for (const c of [DRESSING_SOUNDS.take, DRESSING_SOUNDS.hang, DRESSING_SOUNDS.swap, DRESSING_SOUNDS.comb]) for (const s of c.sounds) out.add(s);
  for (const f of [...Object.values(FLOWS), ...Object.values(CHORE_FLOWS)]) out.add(f.sound);
  for (const c of Object.values(CHORE_CUES).flat()) for (const s of c.kind === "bed" ? [c.sound] : [...c.sounds, ...c.layer]) out.add(s);
  for (const e of Object.values(CHORE_EDGES).flat()) for (const s of e.sounds) out.add(s);
  out.add(MOPS.hum.sound);
  for (const c of [MOPS.chime, MOPS.undock, MOPS.scan]) for (const s of c.sounds) out.add(s);
  return [...out].sort();
}

export function surfaceAt(x: number, y: number): "wood" | "tile" | "carpet" | "sand" | "water" {
  // The beach's sand, water and decks; then the station's raised floors: the park's rubber lanes, fitness rubber and
  // turf are soft underfoot, its paths hard.
  const out = stationSurface(x, y);
  if (out) return out;
  const soft = stationSoftAt(x, y);
  if (soft !== null) return soft ? "carpet" : "tile";
  if (RUGS.some((r) => r.kind !== "platform" && inside(x, y, r.box))) return "carpet";
  const room = Object.entries(house.rooms).find(([, r]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)?.[0];
  const kind = room ? FLOOR_PATTERNS[room]?.kind ?? "tile" : "tile";
  return SURFACE[kind];
}

function outside(): Point {
  const terrace = house.rooms[OUTDOOR.room];
  return { x: terrace.x + terrace.w / 2, z: terrace.y + terrace.h / 2 };
}

function centre(box: [number, number, number, number]): Point {
  return { x: (box[0] + box[2]) / 2, z: (box[1] + box[3]) / 2 };
}

export function halt(node: AudioScheduledSourceNode): void {
  try {
    node.stop();
  } catch {
    node.disconnect();
    return;
  }
  node.disconnect();
}

export class Loop {
  private source: Source | null = null;
  private node: AudioBufferSourceNode | null = null;
  private stopped = false;
  private level: number;

  constructor(
    private readonly player: Player,
    readonly sound: string,
    private readonly at: Point | null,
    readonly base: number,
    private readonly fade: number,
    duck: number,
    private readonly reach?: number,
    private readonly anchor?: string,
    private readonly rate?: number,
    private readonly category?: Category,
  ) {
    this.level = base * duck;
    const buffer = player.bank.ready(sound);
    if (buffer) this.begin(buffer);
    else
      void player.bank.load(sound).then((b) => {
        if (b && !this.stopped) this.begin(b);
      });
  }

  live(): boolean {
    return this.source !== null && !this.stopped;
  }

  gain(): number {
    return this.level;
  }

  duckTo(duck: number, seconds: number): void {
    this.level = this.base * duck;
    this.source?.setScale(this.level * trimOf(this.sound), seconds);
  }

  stop(seconds = this.fade): void {
    if (this.stopped) return;
    this.stopped = true;
    const source = this.source;
    const node = this.node;
    if (!source) return;
    source.setScale(0, seconds);
    this.player.later(() => {
      if (node) halt(node);
      source.dispose();
    }, (seconds + SFX.restartGap) * 1000);
  }

  private begin(buffer: AudioBuffer): void {
    const made = this.player.start(this.sound, buffer, this.at, true, this.rate, this.reach, this.anchor, this.category);
    if (!made) return;
    this.source = made.source;
    this.node = made.node;
    made.source.setScale(0, 0);
    made.source.setScale(this.level * trimOf(this.sound), this.fade);
    made.source.whenRebuilt(() => this.again(made, buffer));
  }

  private again(made: { source: Source; node: AudioBufferSourceNode }, buffer: AudioBuffer): void {
    if (this.stopped || this.source !== made.source) return;
    halt(made.node);
    made.source.dispose();
    this.source = null;
    this.node = null;
    this.begin(buffer);
  }
}

export class Player {
  constructor(
    readonly engine: AudioEngine,
    readonly bank: SoundBank,
    readonly later: Later,
    readonly random: () => number,
  ) {}

  private time = 0;

  tick(now: number): void {
    this.time = now;
  }

  once(sound: string, at: Point | null, level: number, rate?: number, dur?: number, reach?: number, category?: Category): boolean {
    if (at && reach !== undefined && !inReach(this.engine.listenerAt(), { at, reach }, false)) return false;
    const buffer = this.bank.ready(sound);
    if (buffer) return this.sound(sound, buffer, at, level, rate, dur, reach, category);
    if (this.bank.failed(sound) || !soundById(sound)) return true;
    const asked = this.time;
    void this.bank.load(sound).then((b) => {
      if (b && this.time - asked <= SFX.lateSeconds) this.sound(sound, b, at, level, rate, dur, reach, category);
    });
    return true;
  }

  private sound(sound: string, buffer: AudioBuffer, at: Point | null, level: number, rate?: number, dur?: number, reach?: number, category?: Category): boolean {
    const made = this.start(sound, buffer, at, false, rate, reach, undefined, category);
    if (!made) return true;
    made.source.setScale(level * trimOf(sound), 0);
    if (dur !== undefined && dur < buffer.duration / (rate ?? 1))
      this.later(() => {
        made.source.setScale(0, SFX.release);
        this.later(() => halt(made.node), (SFX.release + SFX.restartGap) * 1000);
      }, dur * 1000);
    return true;
  }

  span(sound: string, at: Point | null, level: number, seconds: number): void {
    const l = this.loop(sound, at, level, SFX.spanFade);
    this.later(() => l.stop(SFX.spanFade), seconds * 1000);
  }

  loop(sound: string, at: Point | null, base: number, fade: number, duck = 1, reach?: number): Loop {
    return new Loop(this, sound, at, base, fade, duck, at ? (reach ?? SFX.loopReach) : undefined);
  }

  follow(sound: string, anchor: string, base: number, fade: number, duck: number, reach: number, rate?: number, category?: Category): Loop {
    return new Loop(this, sound, null, base, fade, duck, reach, anchor, rate, category);
  }

  start(sound: string, buffer: AudioBuffer, at: Point | null, looped: boolean, rate?: number, reach?: number, anchor?: string, category?: Category): { source: Source; node: AudioBufferSourceNode } | null {
    const meta = soundById(sound);
    const ctx = this.engine.context();
    if (!meta || !ctx) return null;
    const source = this.engine.source(category ?? meta.category, anchor ? { anchor, reach, walled: true } : at ? (reach === undefined ? { at } : { at, reach, walled: true }) : {});
    const input = source.input();
    if (!input) {
      source.dispose();
      return null;
    }
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    if (looped) {
      node.loop = true;
      node.loopStart = 0;
      node.loopEnd = Math.min(buffer.duration, meta.loop_seconds ?? meta.seconds);
      if (rate !== undefined) node.playbackRate.value = rate;
    } else node.playbackRate.value = rate ?? 1 + (this.random() * 2 - 1) * SFX.jitter;
    node.connect(input);
    if (!looped)
      node.onended = () => {
        node.disconnect();
        source.dispose();
      };
    this.engine.resume();
    node.start(0, looped ? this.random() * node.loopEnd : 0);
    return { source, node };
  }
}

type FootState = { x: number; y: number; moving: boolean };

// A café move handed over seated starts part-way into its enter (FxState.origin before its start).
function leadOf(a: Seen): number {
  const fx = a.play?.fx;
  if (!fx || a.play!.phase !== "enter" || !kafeMove(a.move) || fx.origin === undefined || fx.started === undefined) return 0;
  return Math.max(0, fx.started - fx.origin);
}

type Track = {
  move: string | null;
  phase: string;
  since: number;
  // How far into its enter the move started (a café order handed over seated starts at its `seated` offset): its
  // cues run on the move's own clock, and the ones before that point (sitting down) never play.
  lead: number;
  seen: number;
  fired: Set<Once>;
  next: Map<Every, number>;
  beds: Map<Bed, Loop>;
  feet: Partial<Record<"L" | "R", FootState>>;
  stepAt: number;
  servoAt: number;
  last: string | null;
  play: Play | null;
  beat: Map<Beats, number>;
  watched: number[][][];
  flow: Loop | null;
  edges: Map<Edge, number>;
};

const PHASES: readonly string[] = ["enter", "loop", "exit"];

type Ranged = { sound: string; at: Point; gain: number; reach: number; fade: number; loop: Loop | null };

export function inReach(listener: Parameters<typeof hearingDistance>[0], r: Pick<Ranged, "at" | "reach">, running: boolean): boolean {
  return hearingDistance(listener, r.at) < r.reach * (running ? REACH.sleep : REACH.wake);
}

export class SfxDirector {
  private tracks = new Map<string, Track>();
  private doorWas: number[] = [];
  private doorDir: number[] = [];
  private zone: { room: string | null; loop: Loop | null } = { room: null, loop: null };
  private fixed: Loop[] = [];
  private ranged: Ranged[] = [];
  private part: { part: DayPart; bed: Ranged | null };
  private duck = 1;
  private started = false;
  private readonly doors = doorInfos();
  private heard = new Map<string, Set<string>>();
  private spots = new Map<string, Spot | null>();

  constructor(
    private readonly player: Player,
    part: DayPart,
  ) {
    this.part = { part, bed: null };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.fixed.push(this.player.loop(HOUSE_HUM.sound, null, HOUSE_HUM.gain, ZONE.fade));
    this.ranged.push({ sound: OUTDOOR.air.sound, at: outside(), gain: OUTDOOR.air.gain, reach: OUTDOOR.reach, fade: ZONE.fade, loop: null });
    for (const item of house.items) {
      const b = ITEM_BEDS[item.item];
      if (b) this.ranged.push({ sound: b.sound, at: centre(item.box), gain: b.gain, reach: b.reach, fade: ZONE.fade, loop: null });
    }
    this.setPart(this.part.part, true);
  }

  setPart(part: DayPart, force = false): void {
    if (!force && part === this.part.part) return;
    const was = this.part.bed;
    if (was) {
      was.loop?.stop(OUTDOOR.fade);
      this.ranged = this.ranged.filter((r) => r !== was);
    }
    const p = OUTDOOR.parts[part];
    const bed: Ranged = { sound: p.sound, at: outside(), gain: p.gain, reach: OUTDOOR.reach, fade: OUTDOOR.fade, loop: null };
    this.ranged.push(bed);
    this.part = { part, bed };
    if (this.started) this.reached();
  }

  view(): { actors: number; beds: string[]; zone: string | null; part: DayPart; duck: number; fixed: string[]; ranged: string[] } {
    const beds = [...this.tracks.values()].flatMap((t) => [...t.beds.values(), ...(t.flow ? [t.flow] : [])].map((l) => l.sound));
    const ranged = this.ranged.filter((r) => r.loop).map((r) => r.sound);
    return { actors: this.tracks.size, beds, zone: this.zone.room, part: this.part.part, duck: this.duck, fixed: this.fixed.map((l) => l.sound), ranged };
  }

  private reached(): void {
    const listener = this.player.engine.listenerAt();
    for (const r of this.ranged) {
      const near = inReach(listener, r, r.loop !== null);
      if (near && !r.loop) r.loop = this.player.loop(r.sound, r.at, r.gain, r.fade, this.duck, r.reach);
      else if (!near && r.loop) {
        r.loop.stop(r.fade);
        r.loop = null;
      }
    }
  }

  frame(actors: Seen[], doors: number[], now: number): void {
    this.player.tick(now);
    if (!this.started) this.start();
    this.ducking();
    this.zoned();
    this.reached();
    const here = new Set<string>();
    for (const a of actors) {
      here.add(a.name);
      this.actor(a, now);
    }
    for (const [name, t] of this.tracks)
      if (!here.has(name)) {
        for (const l of t.beds.values()) l.stop();
        t.flow?.stop();
        this.tracks.delete(name);
      }
    this.door(doors);
  }

  dispose(): void {
    for (const t of this.tracks.values()) for (const l of [...t.beds.values(), ...(t.flow ? [t.flow] : [])]) l.stop(0);
    this.tracks.clear();
    for (const l of this.fixed) l.stop(0);
    this.fixed = [];
    for (const r of this.ranged) r.loop?.stop(0);
    this.ranged = [];
    this.zone.loop?.stop(0);
    this.zone = { room: null, loop: null };
    this.part = { part: this.part.part, bed: null };
    this.started = false;
  }

  private ducking(): void {
    const duck = this.player.engine.playing("voice") ? SFX.voiceDuck : 1;
    if (duck === this.duck) return;
    this.duck = duck;
    const all = [...this.fixed, ...this.ranged.map((r) => r.loop), this.zone.loop, ...[...this.tracks.values()].flatMap((t) => [...t.beds.values(), t.flow])];
    for (const l of all) l?.duckTo(duck, SFX.duckSeconds);
  }

  private zoned(): void {
    const room = this.player.engine.listenerAt().room;
    if (room === this.zone.room) return;
    const tone = room ? ROOM_TONES[room] : undefined;
    const was = this.zone.loop;
    if (was && tone && was.sound === tone.sound) {
      this.zone = { room, loop: was };
      return;
    }
    was?.stop(ZONE.fade);
    this.zone = { room, loop: tone ? this.player.loop(tone.sound, null, tone.gain, ZONE.fade, this.duck) : null };
  }

  private actor(a: Seen, now: number): void {
    let t = this.tracks.get(a.name);
    if (!t) {
      t = { move: a.move, phase: a.phase, since: now - leadOf(a), lead: leadOf(a), seen: now, fired: new Set(), next: new Map(), beds: new Map(), feet: {}, stepAt: -Infinity, servoAt: now + this.gap(ROBOT.servoGap), last: null, play: null, beat: new Map(), watched: [], flow: null, edges: new Map() };
      this.tracks.set(a.name, t);
      this.prime(a.move);
    }
    const dt = now - t.seen;
    t.seen = now;
    if (a.move !== t.move) {
      this.prime(a.move);
      for (const l of t.beds.values()) l.stop();
      t.beds.clear();
      t.next.clear();
      t.move = a.move;
      t.phase = a.phase;
      t.lead = leadOf(a);
      t.since = now - t.lead;
      t.fired.clear();
      t.beat.clear();
      t.watched = [];
      t.edges.clear();
    } else if (a.phase !== t.phase) {
      t.phase = a.phase;
      t.since = now;
      t.lead = 0;
      t.fired.clear();
      t.beat.clear();
    }
    const at: Point = { x: a.x, z: a.y };
    const phase = PHASES.includes(a.phase) ? (a.phase as When) : null;
    const cues = phase ? cuesFor(a.move, a.play?.fx.tv?.channel === CINEMA_CHANNEL ? a.play.fx.tv.program : null, a.play?.fx.walk ?? null) : [];
    const wanted = new Set<Bed>();
    for (const c of cues) {
      if (c.kind === "once") this.onceCue(t, c, phase!, at, now);
      else if (c.kind === "every") this.everyCue(t, c, phase!, at, now);
      else if (c.kind === "beats") this.beatsCue(t, c, a, phase!, at, now);
      else if (c.when.includes(phase!) && (phase !== c.when[0] || now - t.since >= c.start)) wanted.add(c);
    }
    for (const [c, l] of t.beds)
      if (!wanted.has(c)) {
        l.stop();
        t.beds.delete(c);
      }
    for (const c of wanted) if (!t.beds.has(c)) t.beds.set(c, this.player.loop(c.sound, at, c.gain, c.fade, this.duck));
    this.flow(a, t, at);
    this.edged(a, t, at);
    if (a.robot && phase && now >= t.servoAt) {
      this.player.once(this.pick(ROBOT.servos, t), at, ROBOT.servoGain * this.duck);
      t.servoAt = now + this.gap(ROBOT.servoGap);
    }
    this.timed(a, t, at, phase);
    this.steps(a, t, dt, now);
  }

  private flow(a: Seen, t: Track, at: Point): void {
    const f = a.move ? (FLOWS[a.move] ?? CHORE_FLOWS[a.move]) : undefined;
    const on = !!f && !!flowing(a.move, a.play?.fx ?? null);
    if (on && !t.flow) t.flow = this.player.loop(f!.sound, at, f!.gain, f!.fade, this.duck);
    else if (!on && t.flow) {
      t.flow.stop();
      t.flow = null;
    }
  }

  private edged(a: Seen, t: Track, at: Point): void {
    const edges = a.move ? CHORE_EDGES[a.move] : undefined;
    const fx = a.play?.fx;
    if (!edges || !fx || fx.move !== a.move) return;
    for (const e of edges) {
      const now = e.read(fx);
      if (edgeHit(e, t.edges.get(e), now)) this.cue({ sounds: e.sounds, layer: [], gain: e.gain }, t, at);
      t.edges.set(e, now);
    }
  }

  private spotOf(id: string): Spot | null {
    if (!this.spots.has(id)) {
      let s: Spot | null = null;
      try {
        s = spot(id);
      } catch {
        s = null;
      }
      this.spots.set(id, s);
    }
    return this.spots.get(id) ?? null;
  }

  private loopTime(t: Track, a: Seen, len: number, now: number): number {
    const p = a.play;
    if (p && p.phase === "loop" && p.fx.move === a.move) return p.t % len;
    return (now - t.since) % len;
  }

  private beatsCue(t: Track, c: Beats, a: Seen, phase: When, at: Point, now: number): void {
    if (phase !== "loop") return;
    const cur = this.loopTime(t, a, c.len, now);
    const prev = t.beat.get(c);
    t.beat.set(c, cur);
    if (prev === undefined || prev === cur) return;
    const passed = (x: number) => (cur >= prev ? x > prev && x <= cur : x > prev || x <= cur);
    for (const x of c.times) {
      if (!passed(x)) continue;
      if (c.span > 0) this.player.span(c.sounds[0], at, c.gain * this.duck, c.span);
      else this.cue({ sounds: c.sounds, layer: c.layer, gain: c.gain }, t, at);
    }
  }

  private prime(move: string | null): void {
    if (!move) return;
    const ids = new Set<string>();
    for (const c of cuesFor(move)) for (const s of c.kind === "bed" ? [c.sound] : [...c.sounds, ...c.layer]) ids.add(s);
    for (const ph of PHASES) for (const h of aheadHits(move, ph as When) ?? []) for (const s of [...h.sounds, ...h.layer]) ids.add(s);
    const f = FLOWS[move] ?? CHORE_FLOWS[move];
    if (f) ids.add(f.sound);
    for (const e of CHORE_EDGES[move] ?? []) for (const id of e.sounds) ids.add(id);
    for (const id of ids) void this.player.bank.load(id);
  }

  private play(h: Hit, t: Track, at: Point): void {
    if (h.span !== undefined) {
      this.player.span(h.sounds[0], at, h.gain * this.duck, h.span);
      return;
    }
    this.player.once(this.pick(h.sounds, t), at, h.gain * this.duck, h.rate, h.dur);
    for (const l of h.layer) this.player.once(l, at, h.gain * this.duck);
  }

  private hitsOf(s: Spot, move: string, phase: When, cycle: number, fx: ItemFx): Hit[] {
    const ahead = aheadHits(move, phase) ?? [];
    const dressing = (move === "wardrobe" || move === "wardrobe.cabin") && phase === "loop" ? dressingHits(fx, cycle) : [];
    return phase === "loop" ? [...hitsFor(s, move, cycle, fx), ...ahead, ...dressing] : ahead;
  }

  private timed(a: Seen, t: Track, at: Point, phase: When | null): void {
    const p = phase && a.move && a.play && a.play.fx.move === a.move && a.play.phase === phase ? a.play : null;
    const was = t.play;
    t.play = p;
    if (!p || !a.move) return;
    const s = this.spotOf(p.item);
    if (!s) return;
    this.watch(a, t, s, p, at);
    if (!was || was.item !== p.item) {
      this.heard.set(p.item, new Set());
      return;
    }
    const heard = this.heard.get(p.item) ?? new Set<string>();
    this.heard.set(p.item, heard);
    const ph = phase!;
    const key = ph === "loop" ? p.cycle : ph === "enter" ? -1 : -2;
    const fire = (cycle: number, k: number, from: number, to: number) =>
      this.hitsOf(s, a.move!, ph, cycle, p.fx).forEach((h, i) => {
        if (h.t <= from || h.t > to) return;
        const id = `${k}|${i}`;
        if (heard.has(id)) return;
        if (heard.size > GAME_SOUNDS.dedupe) heard.clear();
        heard.add(id);
        this.play(h, t, at);
      });
    if (was.phase !== p.phase) fire(p.cycle, key, -Infinity, p.t);
    else if (p.cycle === was.cycle) fire(p.cycle, key, was.t, p.t);
    else if (p.cycle === was.cycle + 1) {
      fire(was.cycle, was.cycle, was.t, Infinity);
      fire(p.cycle, key, -Infinity, p.t);
    }
  }

  private watch(a: Seen, t: Track, s: Spot, p: Play, at: Point): void {
    const w = watcherFor(a.move);
    if (!w) return;
    const { read, hits } = w(s, p.fx, t.watched);
    t.watched = [read, ...t.watched].slice(0, 2);
    for (const h of hits) this.cue({ sounds: h.sounds, layer: [], gain: h.gain }, t, h.at ?? at, WATCH.reach);
  }

  private onceCue(t: Track, c: Once, phase: When, at: Point, now: number): void {
    if (c.when !== phase || t.fired.has(c) || now - t.since < c.at || c.at < t.lead) return;
    t.fired.add(c);
    this.cue(c, t, at);
  }

  private cue(c: Pick<Once, "sounds" | "layer" | "gain">, t: Track, at: Point, reach?: number): void {
    this.player.once(this.pick(c.sounds, t), at, c.gain * this.duck, undefined, undefined, reach);
    for (const l of c.layer) this.player.once(l, at, c.gain * this.duck, undefined, undefined, reach);
  }

  private everyCue(t: Track, c: Every, phase: When, at: Point, now: number): void {
    if (phase !== "loop") return;
    const due = t.next.get(c) ?? t.since + c.first;
    if (!t.next.has(c)) t.next.set(c, due);
    if (now < due) return;
    this.cue(c, t, at);
    t.next.set(c, now + this.gap(c.gap));
  }

  private steps(a: Seen, t: Track, dt: number, now: number): void {
    const fresh = dt <= 0 || dt > STEPS.maxDt || a.opacity < 0.5 || a.phase === "teleporting";
    for (const side of ["L", "R"] as const) {
      const p = a.feet[side];
      if (!p) {
        delete t.feet[side];
        continue;
      }
      const was = t.feet[side];
      t.feet[side] = { x: p.x, y: p.y, moving: was?.moving ?? false };
      if (!was || fresh) continue;
      const speed = Math.hypot(p.x - was.x, p.y - was.y) / dt;
      const foot = t.feet[side]!;
      if (speed >= STEPS.moving) foot.moving = true;
      else if (was.moving && speed <= STEPS.planted) {
        foot.moving = false;
        if (now - t.stepAt >= STEPS.minGap) {
          t.stepAt = now;
          this.step(a, t, p);
        }
      }
    }
  }

  private step(a: Seen, t: Track, p: { x: number; y: number }): void {
    const at: Point = { x: p.x, z: p.y };
    if (a.robot) {
      this.player.once(this.pick(STEPS.robot, t), at, STEPS.robotGain * this.duck);
      if (this.player.random() < ROBOT.stepServo) this.player.once(this.pick(ROBOT.servos, t), at, ROBOT.servoGain * this.duck);
      return;
    }
    // The person's own body (owner/bridge.ts OWNER_BODY), walked to an item by the engram's player: its footfalls are
    // as soft as its steps by the keys (owner/first-person.ts `stepGain`).
    const soft = a.name === OWNER_STEPS.name ? OWNER_STEPS.gain : 1;
    this.player.once(this.pick(STEPS[surfaceAt(p.x, p.y)], t), at, STEPS.gain * soft * this.duck);
  }

  /// One footfall of the person's own body in first person (DUNYAYA-GIRIS.md): the house's step for the floor
  /// underfoot, at `soft` of its gain.
  ownerStep(x: number, y: number, soft: number): void {
    const list = STEPS[surfaceAt(x, y)];
    this.player.once(list[Math.floor(this.player.random() * list.length) % list.length], { x, z: y }, STEPS.gain * soft * this.duck);
  }

  private lockWas: number[] = [];
  private lockDir: number[] = [];

  /// The station airlock's two doors, at `centres`, each opening (rising) or sealing (falling) as `open` says.
  airlock(open: number[], centres: { x: number; y: number }[]): void {
    open.forEach((v, k) => {
      const was = this.lockWas[k];
      this.lockWas[k] = v;
      if (was === undefined) return;
      const dir = v - was > DOORS.rising ? 1 : was - v > DOORS.rising ? -1 : 0;
      if (dir === 0 || dir === this.lockDir[k]) return;
      this.lockDir[k] = dir;
      const c = centres[k];
      if (!c) return;
      const at = { x: c.x, z: c.y };
      this.player.once(dir > 0 ? AIRLOCK.open : AIRLOCK.close, at, AIRLOCK.gain * this.duck);
      this.player.once(AIRLOCK.hiss, at, AIRLOCK.hissGain * this.duck);
    });
  }

  private door(open: number[]): void {
    open.forEach((v, k) => {
      const was = this.doorWas[k];
      this.doorWas[k] = v;
      if (was === undefined) return;
      const dir = v - was > DOORS.rising ? 1 : was - v > DOORS.rising ? -1 : 0;
      if (dir === 0 || dir === this.doorDir[k]) return;
      this.doorDir[k] = dir;
      const d = this.doors[k];
      if (d) this.player.once(dir > 0 ? DOORS.open : DOORS.close, { x: d.center.x, z: d.center.y }, DOORS.gain * this.duck);
    });
  }

  private gap([lo, hi]: [number, number]): number {
    return lo + this.player.random() * (hi - lo);
  }

  private pick(sounds: string[], t: Track): string {
    if (sounds.length === 1) return sounds[0];
    const pool = sounds.filter((s) => s !== t.last);
    const s = pool[Math.min(pool.length - 1, Math.floor(this.player.random() * pool.length))];
    t.last = s;
    return s;
  }
}
