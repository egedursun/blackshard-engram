import type { AudioEngine, Source } from "../audio/engine";
import type { Point } from "../audio/mix";
import { animations } from "../anim/animations";
import { EXTRA_IDS } from "../anim/ekb";
import { house, inside } from "../house";
import type { DayPart } from "../protocol/DayPart";
import { RUGS, doorInfos } from "../scene/building";
import { FLOOR_PATTERNS } from "../scene/theme";
import type { SoundBank } from "./bank";
import { soundById, trimOf } from "./catalogue";
import { spot } from "../anim/spots";
import type { Spot } from "../anim/kits/types";
import { hitsFor, timedItems } from "./games";
import { DOORS, FOOD, GAME_SOUNDS, HOUSE_HUM, ITEM_BEDS, ITEM_CUES, MOVE_CUES, OUTDOOR, ROBOT, ROOM_TONES, SFX, STEPS, SURFACE, ZONE, type Bed, type Cue, type Every, type Once, type When } from "./rules";

export type Later = (run: () => void, ms: number) => void;

export type Play = { item: string; t: number; cycle: number };

export type Seen = { name: string; x: number; y: number; move: string | null; phase: string; robot: boolean; opacity: number; feet: Partial<Record<"L" | "R", { x: number; y: number }>>; play?: Play | null };

const items = new Map<string, string | null>([...animations.map((a) => [a.id, a.item] as const), ...EXTRA_IDS.map((l) => [l.id, l.item] as const)]);

export function foodCues(move: string): Cue[] | null {
  const dot = move.indexOf(".");
  if (dot < 0 || !FOOD.families.includes(move.slice(0, dot))) return null;
  const food = move.slice(dot + 1);
  return FOOD.crunch.includes(food) ? FOOD.crunchy : FOOD.soft.includes(food) ? FOOD.softly : null;
}

export function cuesFor(move: string | null): Cue[] {
  if (!move) return [];
  const own = MOVE_CUES[move] ?? foodCues(move);
  if (own) return own;
  const item = items.get(move);
  return item ? ITEM_CUES[item] ?? [] : [];
}

export function timedMove(move: string): boolean {
  const item = items.get(move);
  return item !== null && item !== undefined && timedItems().includes(item);
}

export function cueSounds(): string[] {
  const cues = [...Object.values(MOVE_CUES), ...Object.values(ITEM_CUES)].flat();
  const out = new Set<string>([...STEPS.wood, ...STEPS.tile, ...STEPS.carpet, ...STEPS.robot, ...ROBOT.servos, DOORS.open, DOORS.close, HOUSE_HUM.sound, OUTDOOR.air.sound]);
  for (const c of cues) for (const s of c.kind === "bed" ? [c.sound] : [...c.sounds, ...c.layer]) out.add(s);
  for (const b of [...Object.values(ITEM_BEDS), ...Object.values(ROOM_TONES), ...Object.values(OUTDOOR.parts)]) out.add(b.sound);
  for (const c of [...FOOD.crunchy, ...FOOD.softly]) for (const s of c.kind === "bed" ? [c.sound] : [...c.sounds, ...c.layer]) out.add(s);
  for (const g of Object.values(GAME_SOUNDS)) if (typeof g === "object" && "sounds" in g) for (const s of [...g.sounds, ...g.layer]) out.add(s);
  return [...out].sort();
}

export function surfaceAt(x: number, y: number): "wood" | "tile" | "carpet" {
  if (RUGS.some((r) => r.kind !== "platform" && inside(x, y, r.box))) return "carpet";
  const room = Object.entries(house.rooms).find(([, r]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)?.[0];
  const kind = room ? FLOOR_PATTERNS[room]?.kind ?? "tile" : "tile";
  return SURFACE[kind];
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
    const made = this.player.start(this.sound, buffer, this.at, true);
    if (!made) return;
    this.source = made.source;
    this.node = made.node;
    made.source.setScale(0, 0);
    made.source.setScale(this.level * trimOf(this.sound), this.fade);
  }
}

export class Player {
  constructor(
    readonly engine: AudioEngine,
    readonly bank: SoundBank,
    readonly later: Later,
    readonly random: () => number,
  ) {}

  once(sound: string, at: Point | null, level: number): boolean {
    const buffer = this.bank.ready(sound);
    if (!buffer) {
      void this.bank.load(sound);
      return this.bank.failed(sound) || !soundById(sound);
    }
    const made = this.start(sound, buffer, at, false);
    if (made) made.source.setScale(level * trimOf(sound), 0);
    return true;
  }

  loop(sound: string, at: Point | null, base: number, fade: number, duck = 1): Loop {
    return new Loop(this, sound, at, base, fade, duck);
  }

  start(sound: string, buffer: AudioBuffer, at: Point | null, looped: boolean): { source: Source; node: AudioBufferSourceNode } | null {
    const meta = soundById(sound);
    const ctx = this.engine.context();
    if (!meta || !ctx) return null;
    const source = this.engine.source(meta.category, at ? { at } : {});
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
    } else node.playbackRate.value = 1 + (this.random() * 2 - 1) * SFX.jitter;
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

type Track = {
  move: string | null;
  phase: string;
  since: number;
  seen: number;
  fired: Set<Once>;
  late: Map<Once, number>;
  next: Map<Every, number>;
  beds: Map<Bed, Loop>;
  feet: Partial<Record<"L" | "R", FootState>>;
  stepAt: number;
  servoAt: number;
  last: string | null;
  play: Play | null;
};

const PHASES: readonly string[] = ["enter", "loop", "exit"];

export class SfxDirector {
  private tracks = new Map<string, Track>();
  private doorWas: number[] = [];
  private doorDir: number[] = [];
  private zone: { room: string | null; loop: Loop | null } = { room: null, loop: null };
  private fixed: Loop[] = [];
  private part: { part: DayPart; loop: Loop | null };
  private duck = 1;
  private started = false;
  private readonly doors = doorInfos();
  private heard = new Set<string>();
  private spots = new Map<string, Spot | null>();

  constructor(
    private readonly player: Player,
    part: DayPart,
  ) {
    this.part = { part, loop: null };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.fixed.push(this.player.loop(HOUSE_HUM.sound, null, HOUSE_HUM.gain, ZONE.fade));
    const terrace = house.rooms[OUTDOOR.room];
    const outside: Point = { x: terrace.x + terrace.w / 2, z: terrace.y + terrace.h / 2 };
    this.fixed.push(this.player.loop(OUTDOOR.air.sound, outside, OUTDOOR.air.gain, ZONE.fade));
    for (const item of house.items) {
      const b = ITEM_BEDS[item.item];
      if (b) this.fixed.push(this.player.loop(b.sound, centre(item.box), b.gain, ZONE.fade));
    }
    this.setPart(this.part.part, true);
  }

  setPart(part: DayPart, force = false): void {
    if (!force && part === this.part.part) return;
    this.part.loop?.stop(OUTDOOR.fade);
    const p = OUTDOOR.parts[part];
    const terrace = house.rooms[OUTDOOR.room];
    this.part = { part, loop: this.player.loop(p.sound, { x: terrace.x + terrace.w / 2, z: terrace.y + terrace.h / 2 }, p.gain, OUTDOOR.fade, this.duck) };
  }

  view(): { actors: number; beds: string[]; zone: string | null; part: DayPart; duck: number; fixed: string[] } {
    const beds = [...this.tracks.values()].flatMap((t) => [...t.beds.values()].map((l) => l.sound));
    return { actors: this.tracks.size, beds, zone: this.zone.room, part: this.part.part, duck: this.duck, fixed: this.fixed.map((l) => l.sound) };
  }

  frame(actors: Seen[], doors: number[], now: number): void {
    if (!this.started) this.start();
    this.ducking();
    this.zoned();
    const here = new Set<string>();
    for (const a of actors) {
      here.add(a.name);
      this.actor(a, now);
    }
    for (const [name, t] of this.tracks)
      if (!here.has(name)) {
        for (const l of t.beds.values()) l.stop();
        this.tracks.delete(name);
      }
    this.door(doors);
  }

  dispose(): void {
    for (const t of this.tracks.values()) for (const l of t.beds.values()) l.stop(0);
    this.tracks.clear();
    for (const l of this.fixed) l.stop(0);
    this.fixed = [];
    this.zone.loop?.stop(0);
    this.zone = { room: null, loop: null };
    this.part.loop?.stop(0);
    this.part = { part: this.part.part, loop: null };
    this.started = false;
  }

  private ducking(): void {
    const duck = this.player.engine.playing("voice") ? SFX.voiceDuck : 1;
    if (duck === this.duck) return;
    this.duck = duck;
    const all = [...this.fixed, this.zone.loop, this.part.loop, ...[...this.tracks.values()].flatMap((t) => [...t.beds.values()])];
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
      t = { move: a.move, phase: a.phase, since: now, seen: now, fired: new Set(), late: new Map(), next: new Map(), beds: new Map(), feet: {}, stepAt: -Infinity, servoAt: now + this.gap(ROBOT.servoGap), last: null, play: null };
      this.tracks.set(a.name, t);
    }
    const dt = now - t.seen;
    t.seen = now;
    if (a.move !== t.move) {
      for (const l of t.beds.values()) l.stop();
      t.beds.clear();
      t.next.clear();
      t.move = a.move;
      t.phase = a.phase;
      t.since = now;
      t.fired.clear();
      t.late.clear();
    } else if (a.phase !== t.phase) {
      t.phase = a.phase;
      t.since = now;
      t.fired.clear();
      t.late.clear();
    }
    const at: Point = { x: a.x, z: a.y };
    const phase = PHASES.includes(a.phase) ? (a.phase as When) : null;
    const cues = phase ? cuesFor(a.move) : [];
    const wanted = new Set<Bed>();
    for (const c of cues) {
      if (c.kind === "once") this.onceCue(t, c, phase!, at, now);
      else if (c.kind === "every") this.everyCue(t, c, phase!, at, now);
      else if (c.when.includes(phase!)) wanted.add(c);
    }
    for (const [c, l] of t.beds)
      if (!wanted.has(c)) {
        l.stop();
        t.beds.delete(c);
      }
    for (const c of wanted) if (!t.beds.has(c)) t.beds.set(c, this.player.loop(c.sound, at, c.gain, c.fade, this.duck));
    if (a.robot && phase && now >= t.servoAt) {
      this.player.once(this.pick(ROBOT.servos, t), at, ROBOT.servoGain * this.duck);
      t.servoAt = now + this.gap(ROBOT.servoGap);
    }
    this.timed(a, t, at, phase);
    this.steps(a, t, dt, now);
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

  private timed(a: Seen, t: Track, at: Point, phase: When | null): void {
    const p = phase === "loop" && a.move && a.play ? a.play : null;
    const was = t.play;
    t.play = p;
    if (!p || !a.move || !was || was.item !== p.item) return;
    const s = this.spotOf(p.item);
    if (!s) return;
    const fire = (cycle: number, from: number, to: number) =>
      hitsFor(s, a.move!, cycle).forEach((h, i) => {
        if (h.t <= from || h.t > to) return;
        const key = `${p.item}|${cycle}|${i}`;
        if (this.heard.has(key)) return;
        if (this.heard.size > GAME_SOUNDS.dedupe) this.heard.clear();
        this.heard.add(key);
        this.player.once(this.pick(h.sounds, t), at, h.gain * this.duck);
        for (const l of h.layer) this.player.once(l, at, h.gain * this.duck);
      });
    if (p.cycle === was.cycle) fire(p.cycle, was.t, p.t);
    else if (p.cycle === was.cycle + 1) {
      fire(was.cycle, was.t, Infinity);
      fire(p.cycle, -Infinity, p.t);
    }
  }

  private onceCue(t: Track, c: Once, phase: When, at: Point, now: number): void {
    if (c.when !== phase || t.fired.has(c) || now - t.since < c.at) return;
    const first = t.late.get(c) ?? now;
    t.late.set(c, first);
    if (this.cue(c, t, at) || now - first > SFX.lateSeconds) t.fired.add(c);
  }

  private cue(c: Once | Every, t: Track, at: Point): boolean {
    const played = this.player.once(this.pick(c.sounds, t), at, c.gain * this.duck);
    if (played) for (const l of c.layer) this.player.once(l, at, c.gain * this.duck);
    return played;
  }

  private everyCue(t: Track, c: Every, phase: When, at: Point, now: number): void {
    if (phase !== "loop") return;
    const due = t.next.get(c) ?? t.since + c.first;
    if (!t.next.has(c)) t.next.set(c, due);
    if (now < due) return;
    if (this.cue(c, t, at) || now - due > SFX.lateSeconds) t.next.set(c, now + this.gap(c.gap));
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
    this.player.once(this.pick(STEPS[surfaceAt(p.x, p.y)], t), at, STEPS.gain * this.duck);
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
