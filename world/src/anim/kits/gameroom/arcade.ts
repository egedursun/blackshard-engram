import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { ARCADE_CONTROLS, GAMEROOM_GEAR } from "../../../items/gameroom-gear";
import { forwardOf } from "../../../layout";
import { dirToWorld, type Frame } from "../../frame";
import { orient } from "./orient";
import { smooth } from "../../sequence";
import { nudge, plantedFeet } from "../../stance";
import { bump, clamp01, lean, spotOf, standing } from "../kit";
import type { Ctx, FxState, Kit, Live, Phase, Spot } from "../types";
import { reachTo, lookTo, step } from "../private/util";

const A = GAMEROOM_GEAR.arcade;
const C = ARCADE_CONTROLS;

export const ARCADE = {
  enter: 1.5,
  loop: 8,
  exit: 1.2,
  step: 0.14,
  lean: 0.32,
  feet: { spread: 0.14, forward: 0.02 },
  grip: 0.035,
  fingers: 0.024,
  inward: 0.25,
  down: 0.25,
  press: { steep: 1.0, palm: 0.6 },
  shift: 0.85,
  tap: 0.13,
  move: 0.12,
  stickEvery: [0.32, 0.7] as [number, number],
  buttonEvery: [0.22, 0.55] as [number, number],
  quiet: [0.35, 0.55] as [number, number],
  seeds: 4,
  elbowL: [0.9, -1, -0.5] as Vec3,
  elbowR: [-0.9, -1, -0.5] as Vec3,
  chestYaw: 0.07,
  chestBob: 0.03,
  sway: { period: 4, hips: 0.012 },
  head: { up: 0.02, follow: 0.12 },
  dirs: [[-1, 0], [1, 0], [-0.7, -0.7], [0.7, -0.7], [0, -1], [-0.7, 0.7], [0.7, 0.7], [0, 0], [-1, 0], [1, 0]] as [number, number][],
  keys: [0, 1, 3, 0, 4, 0, 1, 2, 5] as number[],
  attract: { period: 3.2, bullet: 0.9, enemy: 2.4 },
  screen: { ship: 0.16, speed: 0.22, bullet: 0.55, wrap: 0.34 },
};

const K = ARCADE;

export type Plan = { stick: [number, number, number][]; buttons: [number, number][] };

function rng(seed: number): () => number {
  let x = (seed * 7919 + 104729) % 233280;
  return () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
}

const plans = new Map<number, Plan>();

export function arcadePlan(cycle: number): Plan {
  const seed = ((cycle % K.seeds) + K.seeds) % K.seeds;
  const hit = plans.get(seed);
  if (hit) return hit;
  const r = rng(seed + 1);
  const stick: [number, number, number][] = [[0, 0, 0]];
  let t = K.quiet[0];
  while (t < K.loop - K.quiet[1] - K.stickEvery[0]) {
    const d = K.dirs[Math.floor(r() * K.dirs.length)];
    stick.push([t, d[0], d[1]]);
    t += K.stickEvery[0] + r() * (K.stickEvery[1] - K.stickEvery[0]);
  }
  stick.push([K.loop - K.quiet[1], 0, 0]);
  const buttons: [number, number][] = [];
  t = K.quiet[0] + 0.1;
  while (t < K.loop - K.quiet[1] - K.tap) {
    buttons.push([t, K.keys[Math.floor(r() * K.keys.length)]]);
    t += K.buttonEvery[0] + r() * (K.buttonEvery[1] - K.buttonEvery[0]);
  }
  const plan = { stick, buttons };
  plans.set(seed, plan);
  return plan;
}

export function stickAt(t: number, cycle: number): [number, number] {
  const keys = arcadePlan(cycle).stick;
  let prev: [number, number] = [0, 0];
  let out: [number, number] = [0, 0];
  for (let i = 0; i < keys.length; i++) {
    const [kt, x, z] = keys[i];
    if (t < kt) break;
    const k = smooth(clamp01((t - kt) / K.move));
    out = [prev[0] + (x - prev[0]) * k, prev[1] + (z - prev[1]) * k];
    prev = out;
  }
  return out;
}

export function pressAt(t: number, cycle: number): { index: number; k: number }[] {
  return arcadePlan(cycle)
    .buttons.map(([bt, index]) => ({ index, k: bump(t, bt, bt + K.tap, K.tap * 0.4) }))
    .filter((b) => b.k > 0);
}

export function stickEuler(dir: [number, number]): THREE.Euler {
  return new THREE.Euler(dir[1] * C.tilt, 0, -dir[0] * C.tilt, "XYZ");
}

export function knobLocal(dir: [number, number]): THREE.Vector3 {
  return new THREE.Vector3(0, C.shaft + C.knob * 0.6, 0).applyEuler(stickEuler(dir)).add(new THREE.Vector3(C.stick[0], 0.02, C.stick[1]));
}

export function panelAt(s: Spot, p: Vec3): Vec3 {
  const c = Math.cos(C.panelTilt);
  const n = Math.sin(C.panelTilt);
  return s.model(p[0], A.panel + p[1] * c - p[2] * n, s.place.d / 2 - C.inset + p[1] * n + p[2] * c);
}

function panelForward(s: Spot): Vec3 {
  const a = panelAt(s, [0, 0, 0]);
  const b = panelAt(s, [0, 0, -1]);
  return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
}

function panelUp(s: Spot): Vec3 {
  const a = panelAt(s, [0, 0, 0]);
  const b = panelAt(s, [0, 1, 0]);
  return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
}

function stickAxis(s: Spot, dir: [number, number]): Vec3 {
  const a = new THREE.Vector3(0, 1, 0).applyEuler(stickEuler(dir));
  const o = panelAt(s, [0, 0, 0]);
  const b = panelAt(s, [a.x, a.y, a.z]);
  return [b[0] - o[0], b[1] - o[1], b[2] - o[2]];
}

export function stickGrip(s: Spot, dir: [number, number]): Vec3 {
  const p = new THREE.Vector3(0, C.shaft - K.grip, 0).applyEuler(stickEuler(dir)).add(new THREE.Vector3(C.stick[0], 0.02, C.stick[1]));
  return panelAt(s, [p.x, p.y, p.z]);
}

export function buttonTop(s: Spot, index: number, down = 0): Vec3 {
  const [bx, bz] = C.buttons[index];
  return panelAt(s, [bx, 0.02 + C.cap - down * C.press, bz]);
}

function buttonHome(): [number, number] {
  const xs = C.buttons.map((b) => b[0]);
  const zs = C.buttons.map((b) => b[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
}

function rightPalm(s: Spot, t: number, cycle: number): Vec3 {
  const [hx, hz] = buttonHome();
  let x = hx;
  let z = hz;
  let dip = 0;
  for (const p of pressAt(t, cycle)) {
    const [bx, bz] = C.buttons[p.index];
    x += (bx - hx) * K.shift * p.k;
    z += (bz - hz) * K.shift * p.k;
    dip = Math.max(dip, p.k);
  }
  return panelAt(s, [x, 0.02 + C.cap + K.fingers - dip * C.press, z]);
}

function screenAt(s: Spot, dx = 0): Vec3 {
  const y = (A.panel + 0.08 + A.height - A.marquee) / 2 + 0.02;
  return s.model(dx, y, -s.place.d / 2 + s.place.d * 0.7);
}

function posed(s: Spot, t: number): Frame {
  const f = forwardOf(s.look);
  const f0 = standing(s.stand.x + f.x * K.step, s.stand.y + f.y * K.step, s.look, t);
  f0.feet = plantedFeet(K.feet.spread, K.feet.forward);
  return lean(f0, K.lean);
}

function playing(s: Spot, t: number, cycle: number): Frame {
  const f = posed(s, t);
  const dir = stickAt(t, cycle);
  const presses = pressAt(t, cycle);
  const bob = presses.reduce((m, p) => Math.max(m, p.k), 0);
  nudge(f.body, "chest", K.chestBob * bob, -dir[0] * K.chestYaw, 0);
  nudge(f.body, "spine", 0, -dir[0] * K.chestYaw * 0.5, 0);
  const sway = Math.sin((t / K.sway.period) * Math.PI * 2);
  f.body.hips = [f.body.hips[0] + K.sway.hips * sway, f.body.hips[1], f.body.hips[2]];
  reachTo(f, "L", stickGrip(s, dir), 1, { elbow: K.elbowL });
  reachTo(f, "R", rightPalm(s, t, cycle), 1, { elbow: K.elbowR });
  const fw = dirToWorld(f.heading, [0, 0, 1]);
  const right = dirToWorld(f.heading, [-1, 0, 0]);
  const ax = stickAxis(s, dir);
  const up = panelUp(s);
  const pf = panelForward(s);
  orient(f, {
    L: { fingers: [fw[0] + right[0] * K.inward, fw[1] - K.down, fw[2] + right[2] * K.inward], palm: [right[0] - ax[0] * 0.2, right[1], right[2] - ax[2] * 0.2] },
    R: { fingers: [pf[0] - up[0] * K.press.steep, pf[1] - up[1] * K.press.steep, pf[2] - up[2] * K.press.steep], palm: [-up[0] - pf[0] * K.press.palm, -up[1] - pf[1] * K.press.palm, -up[2] - pf[2] * K.press.palm] },
  });
  const sc = screenAt(s, dir[0] * K.head.follow);
  lookTo(f, [sc[0], sc[1] + K.head.up, sc[2]], 0.9);
  return f;
}

function home(s: Spot, t: number): Frame {
  return standing(s.stand.x, s.stand.y, s.look, t);
}

function arcadeFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  if (phase === "loop") return playing(s, t % K.loop, Math.floor(t / K.loop));
  if (phase === "enter") return step(home(s, t), playing(s, 0, 0), t / K.enter);
  return step(playing(s, 0, 0), home(s, t), t / K.exit);
}

export type ArcadeShown = { dir: [number, number]; pressed: number[]; playing: boolean; t: number; cycle: number };

export function arcadeShown(st: FxState): ArcadeShown {
  const none: ArcadeShown = { dir: [0, 0], pressed: C.buttons.map(() => 0), playing: false, t: st.time, cycle: 0 };
  if (st.move !== "arcade" || st.phase === "idle") return none;
  if (st.phase !== "loop") return { ...none, playing: true, t: 0 };
  const pressed = C.buttons.map(() => 0);
  const t = st.t % K.loop;
  const round = Math.floor(st.t / K.loop);
  for (const p of pressAt(t, round)) pressed[p.index] = Math.max(pressed[p.index], p.k);
  return { dir: stickAt(t, round), pressed, playing: true, t, cycle: round };
}

function wrapX(x: number): number {
  const w = K.screen.wrap;
  return ((((x + w / 2) % w) + w) % w) - w / 2;
}

export function shipX(t: number, cycle: number): number {
  const steps = Math.max(1, Math.round(t / 0.05));
  let x = 0;
  for (let i = 1; i <= steps; i++) x += stickAt((i * t) / steps, cycle)[0] * K.screen.speed * (t / steps);
  return Math.max(-K.screen.ship, Math.min(K.screen.ship, x));
}

function arcadeFx(live: Live) {
  const pivot = live.part("arcade.stickpivot");
  const buttons = live.parts("glow.button");
  const pixels = live.parts("glow.pixel");
  const base = buttons.map((b) => b.position.y);
  const rest = pixels.map((p) => p.position.clone());
  const [, ship, e1, e2, score, bullet] = pixels;
  return (st: FxState) => {
    const v = arcadeShown(st);
    if (pivot) pivot.rotation.copy(stickEuler(v.dir));
    buttons.forEach((b, i) => {
      b.position.y = base[i] - C.press * (v.pressed[i] ?? 0);
    });
    if (!ship || !e1 || !e2 || !score || !bullet) return;
    const R = K.attract;
    if (!v.playing) {
      const w = Math.sin((v.t / R.period) * Math.PI * 2);
      ship.position.x = rest[1].x + w * K.screen.ship * 0.8;
      e1.position.x = rest[2].x + Math.sin((v.t / R.enemy) * Math.PI * 2) * 0.05;
      e2.position.x = rest[3].x - Math.sin((v.t / R.enemy) * Math.PI * 2) * 0.05;
      const b = (v.t % R.bullet) / R.bullet;
      bullet.position.set(ship.position.x, rest[1].y + 0.04 + b * K.screen.bullet * R.bullet, rest[5].z);
      bullet.visible = b < 0.8;
      score.scale.x = 1;
      return;
    }
    const sx = shipX(v.t, v.cycle);
    ship.position.x = rest[1].x + 0.12 + sx;
    const fire = arcadePlan(v.cycle).buttons.filter(([bt]) => bt <= v.t).pop();
    const age = fire ? v.t - fire[0] : Infinity;
    bullet.visible = age < 0.45;
    if (fire) bullet.position.set(rest[1].x + 0.12 + shipX(fire[0], v.cycle), rest[1].y + 0.04 + age * K.screen.bullet, rest[5].z);
    e1.position.x = rest[2].x + wrapX(v.t * 0.06);
    e2.position.x = rest[3].x + wrapX(-v.t * 0.08);
    e1.position.y = rest[2].y - (v.t * 0.012) % 0.08;
    e2.position.y = rest[3].y - (v.t * 0.016) % 0.08;
    score.scale.x = 0.3 + 0.7 * clamp01(v.t / K.loop);
  };
}

export const ARCADE_KITS: Kit[] = [
  {
    kind: "arcade_cabinet",
    moves: [
      {
        id: "arcade",
        group: "idle_time",
        item: "arcade_cabinet",
        held: null,
        enter: K.enter,
        loop: K.loop * K.seeds,
        exit: K.exit,
        facing: "free",
        exitBlend: 0.2,
        allow: [{ body: /^hand\.[LR]$/, part: /^(arcade\.(knob|stick|washer|ring)|glow\.button)$/ }],
        frame: arcadeFrame,
      },
    ],
    fx: arcadeFx,
  },
];
