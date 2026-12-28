import type { Vec3 } from "../../../character/pose";
import { beatIn, beatsAt, songAt, type Plan } from "../../../dance/clock";
import { DANCE } from "../../../dance/rules";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import type { Origin } from "../types";
import { HOME, MOVE, addHands, armsAt, bumpAt, compose, edge, homeFeet, pulse, rest, rot, stepFeet, styleOf, supportShift, type Body, type Side, type Step, type Style, type V2 } from "./common";

export const CENTRE = { idle: 0.35, rise: 0.6, fall: 0.6, fade: 0.3, nod: 0.08, hands: 0.04, sway: 0.7 };

type Block = (q: number, s: Style) => Body;

const L = 8;

function cycle(o: number, side: Side, d: V2, back = false): Step[] {
  const other: Side = side === "R" ? "L" : "R";
  const out: V2 = [HOME[side][0] + d[0], HOME[side][1] + d[1]];
  const with_: V2 = [HOME[other][0] + d[0], HOME[other][1] + d[1]];
  const first: Step[] = [
    { side, a: o + 0.35, b: o + 1, to: out },
    { side: other, a: o + 1.35, b: o + 2, to: with_ },
  ];
  const second: Step[] = back
    ? [
        { side, a: o + 2.35, b: o + 3, to: HOME[side] },
        { side: other, a: o + 3.35, b: o + 4, to: HOME[other] },
      ]
    : [
        { side: other, a: o + 2.35, b: o + 3, to: HOME[other] },
        { side, a: o + 3.35, b: o + 4, to: HOME[side] },
      ];
  return [...first, ...second];
}

function travelled(q: number, steps: Step[]): Body {
  const b = rest();
  b.feet = stepFeet(q, steps);
  b.root = [(b.feet.L.p[0] + b.feet.R.p[0]) / 2 + supportShift(b.feet), (b.feet.L.p[1] + b.feet.R.p[1]) / 2];
  return b;
}

const groove: Block = (q) => {
  const b = rest();
  const k = edge(q, L);
  const s = Math.sin(Math.PI * q);
  b.hands = armsAt({ L: [0.05 * s, 0.04, 0.06], R: [0.05 * s, 0.04, 0.06] }, k);
  b.twist = 0.08 * k * Math.sin((Math.PI * q) / 2);
  return b;
};

function stepTouch(size: number, claps: number, lift = MOVE.lift): Block {
  return (q, s) => {
    const d = -s.step * size;
    const steps = [...cycle(0, "R", [d, 0]), ...cycle(4, "R", [d, 0])].map((x) => ({ ...x, lift }));
    const b = travelled(q, steps);
    const k = edge(q, L);
    let clap = 0;
    for (const at of [2, 4, 6]) clap = Math.max(clap, bumpAt(q, at, 0.55));
    clap *= claps;
    const lean = Math.sin((Math.PI * q) / 2);
    b.hands = armsAt({ L: [-0.16 * clap + 0.04 * lean, 0.24 * clap, 0.2 * clap], R: [0.16 * clap + 0.04 * lean, 0.24 * clap, 0.2 * clap] }, k);
    b.roll = 0.05 * k * lean;
    return b;
  };
}

const stepArms: Block = (q, s) => {
  const base = stepTouch(1, 0)(q, s);
  const k = edge(q, L);
  const ph = q % 4;
  const right = bumpAt(ph, 1, 1.15);
  const left = bumpAt(ph, 3, 1.15);
  base.hands = armsAt(
    {
      L: [0.22 * left * s.arm, 0.85 * left * s.arm, 0.08 * left],
      R: [-0.22 * right * s.arm, 0.85 * right * s.arm, 0.08 * right],
    },
    k,
    {
      L: [0.9, -0.4 + 0.9 * left, -0.4],
      R: [-0.9, -0.4 + 0.9 * right, -0.4],
    },
  );
  base.roll = 0.06 * k * (right - left);
  return base;
};

const shoulder: Block = (q) => {
  const b = rest();
  const k = edge(q, L);
  const roll = Math.sin(Math.PI * q);
  b.roll = 0.1 * k * roll;
  b.twist = 0.08 * k * Math.sin(Math.PI * q + 0.6);
  b.hands = armsAt({ L: [0.0, 0.04 + 0.04 * Math.max(0, roll), -0.1], R: [0.0, 0.04 + 0.04 * Math.max(0, -roll), -0.1] }, k, { L: [1.2, -0.6, -0.4], R: [-1.2, -0.6, -0.4] });
  return b;
};

const box: Block = (q, s) => {
  const fwd = s.step * 0.85;
  const steps: Step[] = [];
  for (const o of [0, 4]) {
    steps.push(
      { side: "R", a: o + 0.35, b: o + 1, to: [HOME.R[0] - 0.05, fwd] },
      { side: "L", a: o + 1.35, b: o + 2, to: [HOME.L[0] - 0.05, fwd] },
      { side: "R", a: o + 2.35, b: o + 3, to: HOME.R },
      { side: "L", a: o + 3.35, b: o + 4, to: HOME.L },
    );
  }
  const b = travelled(q, steps);
  const k = edge(q, L);
  const ph = q % 2;
  const punch = bumpAt(ph, 1, 0.7);
  const which = Math.floor(q / 2) % 2 === 0;
  const left = which ? punch : 0;
  const right = which ? 0 : punch;
  b.hands = armsAt({ L: [-0.06 * left, 0.25 * left, 0.24 * left], R: [0.06 * right, 0.25 * right, 0.24 * right] }, k);
  b.twist = 0.06 * k * (left - right);
  b.lean = 0.04 * k * Math.sin((Math.PI * q) / 2);
  return b;
};

export const TURN = { steps: 8, span: 4, gap: 0.05 };

function turnSteps(): { steps: Step[]; angles: number[] } {
  const steps: Step[] = [];
  const angles: number[] = [];
  const each = TURN.span / TURN.steps;
  for (let i = 0; i < TURN.steps; i++) {
    const side: Side = i % 2 === 0 ? "R" : "L";
    const a = -((2 * Math.PI) / TURN.steps) * (i + 1);
    angles.push(a);
    steps.push({ side, a: i * each + TURN.gap, b: (i + 1) * each, to: rot(HOME[side], a), yaw: a, lift: MOVE.lift * 0.8 });
  }
  const last = angles[angles.length - 1];
  steps.push({ side: "R", a: TURN.span + TURN.gap, b: TURN.span + each, to: rot(HOME.R, last), yaw: last, lift: MOVE.lift * 0.6 });
  return { steps, angles };
}

const TURNING = turnSteps();

function turnAngle(q: number): number {
  const each = TURN.span / TURN.steps;
  if (q >= TURN.span) return TURNING.angles[TURNING.angles.length - 1];
  const i = Math.min(TURN.steps - 1, Math.floor(q / each));
  const from = i === 0 ? 0 : TURNING.angles[i - 1];
  const u = clamp01((q - i * each - TURN.gap) / (each - TURN.gap));
  return from + (TURNING.angles[i] - from) * smooth(u);
}

function waveHands(q: number, s: Style, k: number): Body["hands"] {
  const out = 0.34 * s.arm;
  const w = (ph: number) => 0.14 * Math.sin(((2 * Math.PI) / 4) * q - ph);
  return armsAt(
    { L: [out, 0.42 + w(0), -0.06], R: [-out, 0.42 + w(Math.PI / 2), -0.06] },
    k,
    { L: [0.6, 0.2 + w(0.6) * 4, -0.6], R: [-0.6, 0.2 + w(Math.PI / 2 + 0.6) * 4, -0.6] },
  );
}

const turnWave: Block = (q, s) => {
  const b = rest();
  b.feet = stepFeet(q, TURNING.steps);
  b.root = [(b.feet.L.p[0] + b.feet.R.p[0]) / 2, (b.feet.L.p[1] + b.feet.R.p[1]) / 2];
  b.turn = turnAngle(q);
  const inK = edge(q, TURN.span + 0.5, 0.6);
  const outK = smooth(clamp01((q - TURN.span) / 0.8)) * smooth(clamp01((L - q) / MOVE.edge));
  const tuck = armsAt({ L: [-0.08, 0.27, 0.14], R: [0.08, 0.27, 0.14] }, inK, { L: [1.1, -0.3, -0.2], R: [-1.1, -0.3, -0.2] });
  b.hands = mixHands(tuck, waveHands(q, s, outK), outK / Math.max(1e-6, inK + outK));
  b.roll = 0.05 * outK * Math.sin((Math.PI * q) / 2);
  return b;
};

function mixHands(a: Body["hands"], b: Body["hands"], k: number): Body["hands"] {
  const out: Body["hands"] = {};
  for (const side of ["L", "R"] as const) {
    const x = a[side];
    const y = b[side];
    if (!x || !y) continue;
    const m = (p: Vec3, q: Vec3): Vec3 => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
    out[side] = { p: m(x.p, y.p), elbow: m(x.elbow, y.elbow) };
  }
  return out;
}

const armWave: Block = (q, s) => {
  const b = rest();
  const k = edge(q, L, 1);
  b.hands = waveHands(q, s, k);
  b.roll = 0.05 * k * Math.sin(((2 * Math.PI) / 4) * q - Math.PI / 4);
  return b;
};

const sway: Block = (q, s) => {
  const b = rest();
  const k = edge(q, L);
  const side = Math.sin(Math.PI * q);
  b.sway = s.sway * 1.2 * k * side;
  b.roll = -0.05 * k * side;
  const snapR = bumpAt(q % 2, 1, 0.6);
  const snapL = bumpAt(q % 2, 0, 0.6) + bumpAt(q % 2, 2, 0.6);
  b.hands = armsAt({ L: [0.08 * snapL, 0.36 * snapL, 0.12 * snapL], R: [-0.08 * snapR, 0.36 * snapR, 0.12 * snapR] }, k, { L: [1.0, -0.5, -0.3], R: [-1.0, -0.5, -0.3] });
  return b;
};

const reset: Block = (q) => {
  const b = rest();
  const k = edge(q, L);
  b.hands = armsAt({ L: [0.0, 0.03, -0.15], R: [0.0, 0.03, -0.15] }, k, { L: [1.3, -0.5, -0.5], R: [-1.3, -0.5, -0.5] });
  b.lean = -0.02 * k;
  return b;
};

export const FREE: Block[] = [groove, stepTouch(1, 1), stepArms, shoulder, box, turnWave, armWave, sway];

export const DRILL: Block[] = [groove, stepTouch(0.5, 0, MOVE.lift * 0.6), stepTouch(1, 1), box, turnWave, reset, stepArms, sway];

export const CALM: Record<number, number> = { 5: 0.4 };

function songEnv(plan: Plan, time: number): number {
  const k = songAt(plan.songs, time);
  const s = plan.songs[k];
  const from = Math.max(plan.ready, s.start);
  const up = smooth(clamp01((time - from) / CENTRE.rise));
  const down = Number.isFinite(s.end) ? smooth(clamp01((s.end - CENTRE.fade - time) / CENTRE.fall)) : 1;
  return time < plan.ready ? 0 : up * down;
}

export function centreBody(plan: Plan, time: number, blocks: Block[]): Body & { handW: number } {
  const at = beatIn(plan, plan.centre, time);
  const style = styleOf(at.song.bpm);
  const idle = CENTRE.idle * songEnv(plan, time);
  let b: Body;
  let move = 0;
  if (at.window) {
    const index = Math.floor(at.phrase / L);
    const q = at.phrase - index * L;
    b = blocks[index](q, style);
    move = at.env;
    const calm = CALM[index] ?? 1;
    move *= blocks === DRILL ? calm + (1 - calm) * (1 - edge(q, L)) : 1;
  } else {
    b = rest();
    b.feet = homeFeet();
  }
  const env = Math.max(idle, idle + (1 - CENTRE.idle) * move);
  const beat = beatsAt(at.song, time);
  const p = pulse(beat);
  b.dip += env * style.dip * p;
  b.nod += env * CENTRE.nod * pulse(beat - 0.12);
  b.sway += env * style.sway * CENTRE.sway * Math.sin(Math.PI * beat);
  if (!b.hands.L) b.hands = armsAt({}, 1);
  b.hands = addHands(b.hands, { L: [0, env * CENTRE.hands * p, 0], R: [0, env * CENTRE.hands * p, 0] });
  const handW = smooth(clamp01(idle / CENTRE.idle));
  return { ...b, handW };
}

export function centreFrame(home: Origin, plan: Plan, time: number, t: number, blocks: Block[], mirrorAt: Vec3 | null): Frame {
  const b = centreBody(plan, time, blocks);
  b.look = mirrorAt;
  const f = compose(home, b, t);
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h && b.handW > 1e-3) h.w = b.handW;
    else delete f.hands[side];
  }
  return f;
}

export function phraseLoop(bpm: number): number {
  return (DANCE.phrase * 60) / bpm;
}
