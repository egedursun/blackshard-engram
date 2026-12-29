import type { ItemFx } from "../anim/actor";
import { basinWater } from "../anim/kits/care/basin";
import { CHORE_EDGES, CHORE_FLOWS } from "./chores";
import { SIP, shapeBeats as beverageBeats } from "../anim/kits/drinks/moves";
import { beatOf, browseAt, WARDROBE } from "../anim/kits/private/room";
import { DRESSING } from "../anim/dress";
import { beverageOfMove, BEVERAGES, type Poured } from "../items/beverages";
import { POOL } from "../anim/kits/gameroom/pool";
import type { Spot } from "../anim/kits/types";
import { soundById } from "./catalogue";
import type { Hit } from "./games";
import { BAR, BAR_TAGS, BEVERAGE, BEVERAGE_TAGS, CHORD, DRESSING_SOUNDS, FLOWS, INSTRUMENTS, WATCH, type TagCue, type When } from "./rules";

type BarBeat = { dur: number; tag?: string };

type Note = { at: number; dur: number; pitch: number; bow?: 1 | -1 };

type Score = { bpm: number; notes: Note[] };

type Kits = {
  shapeBeats?: (d: unknown) => BarBeat[];
  BAR_MOVE?: { loopMarks: number[] };
  DRINKS?: { id: string }[];
  SCORES?: Record<string, Score>;
  gameDarts?: (s: Spot, st: ItemFx) => { k: number; spot: [number, number]; shown: boolean }[];
  tableFor?: (s: Spot) => unknown;
  poolPlan?: (board: unknown, tb: unknown) => unknown;
  demoPool?: (started: number, cycle: number, tb: unknown) => unknown;
  contactsBetween?: (plan: unknown, from: number, to: number, tb: unknown) => { t: number; hit: string; speed: number }[];
  gameLoop?: () => number;
  laneCues?: (s: Pick<Spot, "id">, st: ItemFx) => { rolling: boolean; fallen: number; big: boolean; sweep: boolean } | null;
  rangeCues?: (st: ItemFx) => { draw: number; loose: number; hit: number; nock: number; archer: { x: number; z: number }; target: { x: number; z: number } } | null;
  singHeld?: (phase: ItemFx["phase"], t: number, cut: boolean, stopped: ItemFx["stopped"]) => number;
};

const found = import.meta.glob(["../anim/kits/bar/moves.ts", "../anim/kits/bar/common.ts", "../items/drinks.ts", "../anim/kits/music/score.ts", "../anim/kits/gameroom/darts-game.ts", "../anim/kits/gameroom/pool-game.ts", "../anim/kits/gameroom/pool.ts", "../anim/kits/bowling/fx.ts", "../anim/kits/archery/fx.ts", "../anim/kits/karaoke/moves.ts"], { eager: true }) as Record<string, Kits>;

const kits: Kits = Object.assign({}, ...Object.values(found));

export function kitsFound(): string[] {
  return Object.keys(found).sort();
}

const hit = (t: number, c: { sounds: string[]; gain: number }, extra: Partial<Hit> = {}): Hit => ({ t, sounds: c.sounds, layer: [], gain: c.gain, ...extra });

function drinkOf(move: string): unknown {
  if (!move.startsWith(BAR.prefix) || !kits.DRINKS) return null;
  return kits.DRINKS.find((d) => d.id === move.slice(BAR.prefix.length)) ?? null;
}

function bar(move: string, phase: When): Hit[] | null {
  const drink = drinkOf(move);
  if (!drink || !kits.shapeBeats || !kits.BAR_MOVE) return null;
  if (phase === "loop") return [hit(kits.BAR_MOVE.loopMarks[3], BAR.sip)];
  if (phase === "exit") return [hit(BAR.put.at, BAR.put)];
  const out: Hit[] = [];
  let at = 0;
  for (const b of kits.shapeBeats(drink)) {
    const c = b.tag ? BAR_TAGS[b.tag] : undefined;
    if (c) out.push(hit(at, c, c.span ? { span: b.dur } : {}));
    at += b.dur;
  }
  return out;
}

export function beverageTag(b: Poured, tag: string): TagCue | null {
  const keys = [`${b.prep}.${tag}`, ...(BEVERAGE.fizzy.includes(b.id) ? [`fizzy.${tag}`] : []), `${b.served}.${tag}`, tag];
  for (const k of keys) if (BEVERAGE_TAGS[k]) return BEVERAGE_TAGS[k];
  return null;
}

type Run = { tag: string; at: number; dur: number };

function runs(beats: { dur: number; tag?: string }[]): Run[] {
  const out: Run[] = [];
  let at = 0;
  let last: string | undefined;
  for (const b of beats) {
    const cur = out[out.length - 1];
    if (b.tag && b.tag === last && cur) cur.dur += b.dur;
    else if (b.tag) out.push({ tag: b.tag, at, dur: b.dur });
    last = b.tag;
    at += b.dur;
  }
  return out;
}

export function sipAt(): number {
  return SIP.marks[3];
}

export function putAt(): number {
  return SIP.exit.turn + SIP.exit.down;
}

function beverage(move: string, phase: When): Hit[] | null {
  if (!BEVERAGE.prefixes.some((p) => move.startsWith(p))) return null;
  const b = beverageOfMove(move);
  if (!b) return null;
  if (phase === "loop") return [hit(sipAt(), BEVERAGE.sip)];
  if (phase === "exit") return [hit(putAt(), BEVERAGE.put[b.served])];
  const out: Hit[] = [];
  for (const r of runs(beverageBeats(b))) {
    const c = beverageTag(b, r.tag);
    if (!c) continue;
    if (c.span) out.push(hit(r.at, c, { span: r.dur }));
    else if (c.end) out.push(hit(r.at + r.dur, c));
    else out.push(hit(r.at, c, c.cut ? { dur: r.dur } : {}));
  }
  return out;
}

export function beverageTags(): string[] {
  const tags = new Set<string>();
  for (const b of BEVERAGES) for (const r of runs(beverageBeats(b))) tags.add(r.tag);
  return [...tags].sort();
}

function nearest(samples: string[], pitch: number): { id: string; rate: number } | null {
  let best: { id: string; rate: number; d: number } | null = null;
  for (const id of samples) {
    const root = soundById(id)?.pitch;
    if (root === null || root === undefined) continue;
    const d = Math.abs(pitch - root);
    if (!best || d < best.d) best = { id, rate: 2 ** ((pitch - root) / 12), d };
  }
  return best ? { id: best.id, rate: best.rate } : null;
}

export function chordOf(root: number): number[] {
  const minor = CHORD.minorRoots.includes(((root % CHORD.octave) + CHORD.octave) % CHORD.octave);
  return (minor ? CHORD.minor : CHORD.major).map((i) => root + i);
}

// The camp's guitar by the fire is the music room's guitar (anim/kits/kamp/guitar.ts plays its score).
function instrumentOf(move: string): string {
  return move === "kamp_guitar" || move === "kamp_guitar.light" ? "guitar" : move;
}

function instrument(at: string, phase: When): Hit[] | null {
  const move = instrumentOf(at);
  const kind = INSTRUMENTS[move];
  const score = kits.SCORES?.[move];
  if (!kind || !score) return null;
  if (phase !== "loop") return [];
  const beat = 60 / score.bpm;
  const out: Hit[] = [];
  for (const n of score.notes) {
    if (move === "guitar") {
      if (!n.bow) continue;
      const tones = chordOf(n.pitch);
      (n.bow > 0 ? tones : [...tones].reverse()).forEach((p, i) => {
        const s = nearest(kind.samples, p);
        if (s) out.push({ t: n.at * beat + i * kind.strum, sounds: [s.id], layer: [], gain: kind.gain, rate: s.rate, dur: n.dur * beat + kind.release });
      });
      continue;
    }
    const s = nearest(kind.samples, n.pitch);
    if (s) out.push({ t: n.at * beat, sounds: [s.id], layer: [], gain: kind.gain, rate: s.rate, dur: n.dur * beat + kind.release });
  }
  return out;
}

export function barTags(): string[] | null {
  if (!kits.DRINKS || !kits.shapeBeats) return null;
  const tags = new Set<string>();
  for (const d of kits.DRINKS) for (const b of kits.shapeBeats(d)) if (b.tag) tags.add(b.tag);
  return [...tags].sort();
}

export function scoredInstruments(): string[] | null {
  return kits.SCORES ? Object.keys(kits.SCORES).sort() : null;
}

export function aheadHits(move: string, phase: When): Hit[] | null {
  return bar(move, phase) ?? beverage(move, phase) ?? instrument(move, phase);
}

export function dressingHits(fx: Pick<ItemFx, "dress">, cycle: number): Hit[] {
  const D = DRESSING_SOUNDS;
  const beats = fx.dress?.beats.length ?? 0;
  if (beats && cycle >= beats) return [];
  const swap = DRESSING.swap * WARDROBE.loop;
  if (!beats) {
    const from = browseAt(cycle, 0);
    const within = (x: number) => x >= from && x < from + WARDROBE.loop;
    return [
      ...D.browse.take.filter(within).map((x) => hit(x - from, D.take)),
      ...D.browse.swap.filter(within).map((x) => hit(x - from, D.swap)),
      ...D.browse.hang.filter(within).map((x) => hit(x - from, D.hang)),
    ];
  }
  const b = beatOf(fx, cycle)!;
  const out: Hit[] = [];
  const railed = D.railed.includes(b.family);
  const worn = D.worn.includes(b.family) || (!!b.kind && D.rustled.includes(b.kind));
  if (b.off) {
    if (worn) out.push(hit(swap - D.lead, D.swap));
    if (railed) out.push(hit(WARDROBE.dropMarks[1], D.hang));
  } else {
    if (railed) out.push(hit(WARDROBE.beatMarks[1], D.take));
    if (worn) out.push(hit(swap - D.lead, D.swap));
  }
  if (D.combed.includes(b.slot)) out.push(hit(WARDROBE.beatMarks[3], D.comb), hit(swap, D.comb));
  return out;
}

export function aheadMove(move: string): boolean {
  return aheadHits(move, "loop") !== null || watcherFor(move) !== null || flowing(move, null) !== null || CHORE_EDGES[move] !== undefined;
}

export function flowing(move: string | null, fx: ItemFx | null): boolean | null {
  if (!move) return null;
  const chore = CHORE_FLOWS[move];
  if (!FLOWS[move] && !chore) return null;
  return !!fx && fx.move === move && (chore ? chore.on(fx) : basinWater(fx));
}

export type Watcher = (s: Spot, fx: ItemFx, past: number[][][]) => { read: number[][]; hits: { sounds: string[]; gain: number; at?: { x: number; z: number } }[] };

const moved = (a: number[] | undefined, b: number[] | undefined) => !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) > WATCH.still;

const darts: Watcher = (s, fx, past) => {
  const read = kits.gameDarts!(s, fx).map((d) => [d.spot[0], d.spot[1], d.shown ? 1 : 0]);
  const prev = past[0];
  const hits = prev ? read.filter((d, i) => d[2] === 1 && moved(d, prev[i])).map(() => WATCH.dart) : [];
  return { read, hits };
};

const contactGain = (base: number, speed: number) => base * Math.min(1, Math.sqrt(Math.max(0, speed) / WATCH.full));

const pool: Watcher = (s, fx, past) => {
  const tb = kits.tableFor!(s);
  const st = fx as ItemFx & { board?: unknown; started?: number };
  const plan = kits.poolPlan!(st.board, tb) ?? (fx.phase === "loop" ? kits.demoPool!(st.started ?? 0, fx.cycle, tb) : null);
  if (!plan) return { read: [], hits: [] };
  const now = (st.started ?? 0) + (fx.phase === "enter" ? fx.t : POOL.enter + fx.cycle * kits.gameLoop!() + fx.t);
  const before = past[0]?.[0]?.[0];
  const read = [[now]];
  if (before === undefined || now <= before || now - before > WATCH.span) return { read, hits: [] };
  const hits = kits.contactsBetween!(plan, before, now, tb).flatMap((c) => {
    const cue = c.hit === "cue" ? WATCH.cue : c.hit === "ball" ? WATCH.clack : null;
    return cue ? [{ sounds: cue.sounds, gain: contactGain(cue.gain, c.speed) }] : [];
  });
  return { read, hits };
};

const bowling: Watcher = (s, fx, past) => {
  const c = kits.laneCues!(s, fx);
  if (!c) return { read: [], hits: [] };
  const read = [[c.rolling ? 1 : 0, c.fallen, c.big ? 1 : 0, c.sweep ? 1 : 0]];
  const prev = past[0]?.[0];
  if (!prev) return { read, hits: [] };
  const hits: { sounds: string[]; gain: number }[] = [];
  if (read[0][0] === 1 && prev[0] === 0) hits.push(WATCH.bowlRoll);
  if (read[0][1] > 0 && prev[1] === 0) hits.push(c.big ? WATCH.bowlStrike : WATCH.bowlPins);
  if (read[0][3] === 1 && prev[3] === 0) hits.push(WATCH.bowlSweep);
  return { read, hits };
};

const mic: Watcher = (_s, fx, past) => {
  const read = [[fx.phase === "idle" ? 0 : kits.singHeld!(fx.phase, fx.t, fx.cut, fx.stopped)]];
  const prev = past[0]?.[0];
  return { read, hits: prev && prev[0] !== read[0][0] ? [WATCH.micStand] : [] };
};

const applause: Watcher = (_s, fx, past) => {
  const read = [[fx.phase === "exit" && !fx.cut ? 1 : 0]];
  const prev = past[0]?.[0];
  return { read, hits: prev && prev[0] === 0 && read[0][0] === 1 ? [WATCH.applause] : [] };
};

const archery: Watcher = (_s, fx, past) => {
  const c = kits.rangeCues!(fx);
  if (!c) return { read: [], hits: [] };
  const read = [[c.draw, c.loose, c.hit, c.nock]];
  const prev = past[0]?.[0];
  if (!prev) return { read, hits: [] };
  const fresh = (k: number) => read[0][k] >= 0 && read[0][k] !== prev[k];
  const hits: { sounds: string[]; gain: number; at?: { x: number; z: number } }[] = [];
  if (fresh(3)) hits.push({ ...WATCH.arrowNock, at: c.archer });
  if (fresh(0)) hits.push({ ...WATCH.bowDraw, at: c.archer });
  if (fresh(1)) hits.push({ ...WATCH.bowRelease, at: c.archer });
  if (fresh(2)) hits.push({ ...WATCH.arrowHit, at: c.target });
  return { read, hits };
};

export function watcherFor(move: string | null): Watcher | null {
  if (move === "archery_game" && kits.rangeCues) return archery;
  if (move === "darts_game" && kits.gameDarts) return darts;
  if (move === "bowling_game" && kits.laneCues) return bowling;
  if (move === "karaoke" && kits.singHeld) return mic;
  if (move === "karaoke.robot") return applause;
  if (move === "pool_game" && kits.tableFor && kits.poolPlan && kits.demoPool && kits.contactsBetween && kits.gameLoop) return pool;
  return null;
}
