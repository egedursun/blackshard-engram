import { JUKEBOX } from "../../../items/karaoke/dims";
import { blend, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { bump, clamp01, standing, stepBetween } from "../kit";
import { reachTo, lookTo } from "../private/util";
import { musicDance } from "../salon/living";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";

export const JUKE = {
  enter: 2.6,
  loop: 2.8,
  exit: 1.2,
  press: [0.35, 1.35] as [number, number],
  turn: [1.4, 2.3] as [number, number],
  settle: 0.3,
  keyZ: 0.28,
  elbow: [-0.9, -0.7, 0.2] as [number, number, number],
  ahead: 0.26,
};

export function keyPoint(s: Spot): [number, number, number] {
  return s.model(0, JUKEBOX.keyY, JUKE.keyZ);
}

function room(s: Spot): number {
  return s.look + Math.PI;
}

function dancing(s: Spot, t: number): Frame {
  return musicDance(standing(s.stand.x, s.stand.y, room(s), t), t, JUKE.ahead);
}

function enterFrame(s: Spot, t: number): Frame {
  const [p0, p1] = JUKE.press;
  const [t0, t1] = JUKE.turn;
  if (t < t0) {
    const f = standing(s.stand.x, s.stand.y, s.look, t);
    const w = bump(t, p0, p1, 0.4);
    const k = keyPoint(s);
    const tap = 0.012 * Math.max(0, Math.sin(((t - p0) / (p1 - p0)) * Math.PI * 4));
    reachTo(f, "R", [k[0], k[1] - tap, k[2]], w, { elbow: JUKE.elbow });
    lookTo(f, k, 0.7 * w);
    return f;
  }
  const turned = stepBetween(standing(s.stand.x, s.stand.y, s.look, t), standing(s.stand.x, s.stand.y, room(s), t), clamp01((t - t0) / (t1 - t0)));
  if (t < JUKE.enter - JUKE.settle) return turned;
  return blend(standing(s.stand.x, s.stand.y, room(s), t), dancing(s, 0), smooth(clamp01((t - (JUKE.enter - JUKE.settle)) / JUKE.settle)));
}

function exitFrame(s: Spot, t: number, info: Info): Frame {
  const k = clamp01(t / JUKE.exit);
  const end = standing(s.stand.x, s.stand.y, room(s), t);
  const st = info.cut ? info.stopped : null;
  if (st && st.phase === "enter") return blend(enterFrame(s, st.t), end, smooth(k));
  return blend(dancing(s, 0), end, smooth(k));
}

function jukeboxFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = ctx.spot!;
  if (phase === "enter") return enterFrame(s, t);
  if (phase === "loop") return dancing(s, t);
  return exitFrame(s, t, info);
}

export const jukebox: MoveDef = {
  id: "listen_music.jukebox",
  group: "idle_time",
  item: "jukebox",
  held: null,
  enter: JUKE.enter,
  loop: JUKE.loop,
  exit: JUKE.exit,
  facing: "free",
  allow: [{ body: /^(hand|forearm)\.R$/, part: /^jukebox\.(key|body|grille)$/ }],
  frame: jukeboxFrame,
};
