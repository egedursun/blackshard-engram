import { BRAND, CUES, NEUTRAL } from "../scene/theme";

export const MARK_SIZE = {
  world: 0.3,
  minPx: 26,
  head: 0.13,
  crown: 0.29,
  clear: 0.22,
  gap: 0.15,
  order: 30,
};

export const MARK_PLATE = {
  half: 0.465,
  chamfer: 0.13,
  keyline: 0.035,
  rim: 0.06,
  inset: 0.028,
  cell: 0.092,
  tail: [
    { w: 0.26, h: 0.07 },
    { w: 0.12, h: 0.07 },
  ],
  bubbles: [
    { size: 0.13, gap: 0.035, x: -0.06 },
    { size: 0.075, gap: 0.03, x: -0.13 },
  ],
};

export const MARK_COLORS = {
  think: CUES.think,
  talk: CUES.talk,
  queue: CUES.queue,
  lock: CUES.lock,
  zzz: CUES.zzz,
  doze: CUES.zzz,
  question: CUES.question,
  idea: CUES.idea,
  orb: CUES.alert,
  plate: BRAND.background,
  face: BRAND.card,
  shine: BRAND.foreground,
  light: NEUTRAL.white,
  metal: BRAND.muted,
};

export const MARK_TONE = {
  light: [-0.55, 0.84] as [number, number],
  lift: 0.5,
  deep: 0.42,
  inset: 0.34,
  faceTop: 0.06,
  inkTop: 0.18,
  dim: 0.5,
  keyline: 0.92,
  alertFace: 0.12,
};

export const MARK_MOTION = {
  from: 0.62,
  overshoot: 1.25,
  out: 0.9,
  fadeIn: 1.6,
  beat: 1.4,
  zzz: { period: 2.6, count: 3, rise: 2.8, drift: 1.1, sway: 0.08, size: [0.52, 0.8] as [number, number], grow: 0.16, fade: 0.72 },
  glow: { size: 1.9, base: 0.55, swing: 0.35, period: 1.6 },
  bulb: { size: 1.7, base: 0.22, swing: 0.14, period: 2.8 },
};

export const DOZE = { count: 3, period: 3.4, rise: 2.4, drift: 0.9, sway: 0.08, size: [0.4, 0.62] as [number, number], alpha: 0.72, grow: 0.15, fade: 0.7 };

export type Bitmap = string[];

export const MARK_GLYPHS: Record<"think" | "talk" | "lock" | "question" | "idea" | "alert" | "z", Bitmap> = {
  think: ["##.##.##", "##.##.##"],
  talk: ["#######", ".......", ".......", "#####.."],
  lock: ["..###..", ".#...#.", ".#...#.", ".#####.", ".##.##.", ".##.##.", ".#####."],
  question: [".###.", "#...#", "....#", "..##.", "..#..", ".....", "..#.."],
  idea: ["..###..", ".#####.", ".#+###.", ".#####.", "..###..", "..mmm..", "...m..."],
  alert: ["#", "#", "#", "#", ".", "#"],
  z: ["#####", "...#.", "..#..", ".#...", "#####"],
};

export const TITLE_PLATE = { chamfer: 10, keyline: 2, rim: 3, inset: 2, faceAlpha: 0.92, gap: 0.04 };

export const MARK_TALK = { line: 3, from: 1, to: 5 };
