import { beat, cycleSeconds } from "./animations";

export const TOOL = "artifact_create.typewriter";
export const STROKES_PER_LINE = 24;
export const KEY_ROWS = 4;
export const KEY_COLUMNS = 11;
export const SPACE_KEY = KEY_ROWS * KEY_COLUMNS;
export const LINES_PER_PAGE = 9;

export function hash(n: number): number {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function lineWords(line: number): number[] {
  const words: number[] = [];
  let used = 0;
  let i = 0;
  while (used < STROKES_PER_LINE) {
    const len = 2 + Math.floor(hash(line * 131 + i * 17) * 6);
    const room = STROKES_PER_LINE - used - (words.length ? 1 : 0);
    if (room < 2) break;
    const w = Math.min(len, room);
    words.push(w);
    used += w + (words.length > 1 ? 1 : 0);
    i++;
  }
  return words;
}

export function strokeKinds(line: number): ("letter" | "space")[] {
  const kinds: ("letter" | "space")[] = [];
  lineWords(line).forEach((w, i) => {
    if (i > 0) kinds.push("space");
    for (let k = 0; k < w; k++) kinds.push("letter");
  });
  while (kinds.length < STROKES_PER_LINE) kinds.push("letter");
  return kinds.slice(0, STROKES_PER_LINE);
}

export function strokeTimes(): number[] {
  const startAt = beat(TOOL, "type_fast");
  const endAt = beat(TOOL, "carriage_return") - 0.06;
  const span = endAt - startAt;
  const weights: number[] = [];
  for (let i = 0; i < STROKES_PER_LINE; i++) weights.push(0.7 + hash(i * 7 + 3) * 0.6);
  const total = weights.reduce((a, b) => a + b, 0);
  const times: number[] = [];
  let acc = 0;
  for (let i = 0; i < STROKES_PER_LINE; i++) {
    times.push(startAt + (acc / total) * span);
    acc += weights[i];
  }
  return times;
}

const TIMES = strokeTimes();

export type TypingState = {
  line: number;
  strokes: number;
  sinceStroke: number;
  key: number;
  hand: "left" | "right" | "both";
  lineProgress: number;
  returning: number;
};

export function keyFor(line: number, stroke: number): number {
  const kinds = strokeKinds(line);
  if (kinds[stroke] === "space") return SPACE_KEY;
  return Math.floor(hash(line * 977 + stroke * 31 + 5) * SPACE_KEY);
}

export function handFor(key: number): "left" | "right" | "both" {
  if (key === SPACE_KEY) return "both";
  return key % KEY_COLUMNS < KEY_COLUMNS / 2 ? "left" : "right";
}

export function typingAt(cycle: number, cycleTime: number): TypingState {
  const turn = cycleSeconds(TOOL);
  const ret = beat(TOOL, "carriage_return");
  let strokes = 0;
  while (strokes < TIMES.length && TIMES[strokes] <= cycleTime) strokes++;
  const last = strokes - 1;
  const sinceStroke = last >= 0 ? cycleTime - TIMES[last] : Infinity;
  const key = last >= 0 ? keyFor(cycle, last) : -1;
  const returning = cycleTime >= ret ? Math.min(1, (cycleTime - ret) / (turn - ret)) : 0;
  return {
    line: cycle,
    strokes,
    sinceStroke,
    key,
    hand: key >= 0 ? handFor(key) : "both",
    lineProgress: strokes / STROKES_PER_LINE,
    returning,
  };
}
