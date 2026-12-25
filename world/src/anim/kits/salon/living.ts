import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { LOUNGE_TABLE_H, PLANT_HOLDER, PLANT_WALL_H, PUZZLE_AT, TURNTABLE, TURNTABLE_SPIN } from "../../../items/salon";
import { forwardOf, rightOf } from "../../../layout";
import { clonePose, dirToWorld, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { add3, body, bump, CAMERA_HEADING, held, lerp3, spotOf, standing, stepBetween, wave } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { bow, FADE, fadeIn, grip, inStep, own, pivot, posed, show, sm, stepped, turned } from "./common";

export const MUSIC = {
  enter: 2.4,
  loop: 2.8,
  exit: 1.0,
  turn: [1.2, 1.95] as [number, number],
  beat: 0.7,
  step: 0.1,
  knob: { x: 0.33, y: 0.605, z: 0.15 },
  crouch: 0.75,
  lean: 0.6,
  sway: 0.028,
  bounce: 0.004,
  notes: 4,
  noteSize: 1.8,
  deck: { back: 0.33, aside: 0.3, lean: { spine: 0.2, chest: 0.12, head: -0.1 }, side: 0.18, hover: 0.17, bob: 0.008, twist: { spine: -0.15, chest: -0.25, head: -0.4 } },
};

export const STARGAZE = {
  enter: 1.2,
  loop: 4.4,
  exit: 1.2,
  glass: 0.031,
  palm: { up: 1.42, side: 0.1 },
  fog: { up: 1.5, side: 0.24, r: 0.17 },
  star: 0.1,
  gaze: { yaw: -0.3, out: 3, up: 2.7 },
  turn: 0.7,
  lean: { yaw: -0.12, roll: -0.1 },
};

export const PLANTS = {
  enter: 2.0,
  loop: 4.0,
  exit: 2.0,
  lean: 0.22,
  dip: 0.12,
  bottle: { x: PLANT_HOLDER.x, y: PLANT_HOLDER.y + 0.075 + 0.012, z: PLANT_HOLDER.z },
  grip: 0.02,
  grab: 0.4,
  put: 0.55,
  hold: { side: 0.1, up: 1.22, out: 0.3 },
  reach: 0.08,
  raise: 0.06,
  sweep: 0.05,
  squeeze: 0.45,
  spray: [0, 1.9] as [number, number],
  wipe: [2.0, 3.9] as [number, number],
  leaf: { x: 0.32, y: 1.3, z: 0.16 },
  stroke: 0.05,
  puffs: 6,
};

export const PUZZLE = {
  enter: 2.4,
  loop: 3.2,
  exit: 2.2,
  step: 0.16,
  chest: { up: 1.08, out: 0.27 },
  half: 0.05,
  top: 0.05,
  hinge: { hips: 1.05, spine: 0.18, chest: 0.12, head: -0.32, drop: 0.15, back: 0.18 },
  t: { step: [0.02, 0.82], low: [0.08, 0.72], hold: 0.25, reach: [0.18, 0.4], grab: 0.42, lift: [0.45, 0.78], turn: [0.74, 0.98] } as { step: [number, number]; low: [number, number]; hold: number; reach: [number, number]; grab: number; lift: [number, number]; turn: [number, number] },
  twist: [
    [0.4, 1.2],
    [1.9, 2.7],
  ] as [number, number][],
};

function deckCenter(s: Spot): Vec3 {
  return s.model(TURNTABLE.x, TURNTABLE.top, TURNTABLE.z);
}

function musicDeck(s: Spot, t: number): Frame {
  const c = deckCenter(s);
  const f = forwardOf(s.poseLook);
  const r = rightOf(s.poseLook);
  const D = MUSIC.deck;
  return standing(c[0] - f.x * D.back + r.x * D.aside, c[2] - f.y * D.back + r.y * D.aside, s.poseLook, t);
}

function onDeck(s: Spot, f: Frame, t: number): Frame {
  const D = MUSIC.deck;
  const c = deckCenter(s);
  const shoulder = body(f, [D.side, 0, 0]);
  const dx = shoulder[0] - c[0];
  const dz = shoulder[2] - c[2];
  const n = Math.hypot(dx, dz) || 1;
  const reach = TURNTABLE.r;
  const beat = (t / MUSIC.beat) * Math.PI * 2;
  f.body = clonePose(f.body);
  nudge(f.body, "spine", D.lean.spine, D.twist.spine, 0);
  nudge(f.body, "chest", D.lean.chest, D.twist.chest, 0);
  nudge(f.body, "head", D.lean.head, D.twist.head, 0);
  f.hands.L = grip([c[0] + (dx / n) * reach, c[1] + D.hover + D.bob * Math.abs(Math.sin(beat / 2)), c[2] + (dz / n) * reach], { elbow: [0.9, -1, -0.2], wrist: [0.2, 0, -0.3] });
  f.look = null;
  return f;
}

function musicDance(f: Frame, t: number): Frame {
  const M = MUSIC;
  const beat = (t / M.beat) * Math.PI * 2;
  const sway = Math.sin(beat / 2);
  const bounce = Math.abs(Math.sin(beat / 2));
  f.body.hips = [f.body.hips[0] + M.sway * sway, f.body.hips[1] - M.bounce * bounce, f.body.hips[2]];
  nudge(f.body, "hips", 0, 0.02 * sway, -0.015 * sway);
  nudge(f.body, "spine", 0.03 * bounce, -0.05 * sway, 0.07 * sway);
  nudge(f.body, "chest", 0, -0.05 * sway, 0.04 * sway);
  nudge(f.body, "head", 0.08 * bounce, 0.06 * sway, -0.06 * sway);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    const lift = side === "L" ? Math.max(0, sway) : Math.max(0, -sway);
    if (ft) ft.p = [ft.p[0], ft.p[1] + 0.004 * lift, ft.p[2]];
  }
  const swing = Math.sin(beat / 2 + 0.6);
  f.hands.L = grip(body(f, [0.2 + 0.03 * swing, 1.0 + 0.05 * Math.max(0, swing), 0.2]), { elbow: [0.9, -1, -0.2], wrist: [-0.4, 0, -0.3] });
  f.hands.R = grip(body(f, [-0.2 + 0.03 * swing, 1.0 + 0.05 * Math.max(0, -swing), 0.2]), { elbow: [-0.9, -1, -0.2], wrist: [-0.4, 0, 0.3] });
  return f;
}

function musicLoop(s: Spot, t: number): Frame {
  return onDeck(s, musicDance(musicDeck(s, t), t), t);
}

function musicFrame(ctx: Ctx, phase: Phase, t: number, info?: Info): Frame {
  const s = spotOf(ctx);
  const M = MUSIC;
  if (phase === "loop") return musicLoop(s, t);
  if (phase === "enter") {
    const f = stepBetween(posed(s, s.look, t), musicDeck(s, t), sm(t, M.turn[0], M.turn[1]));
    const point = bump(t, 0.2, 1.35, 0.45);
    const snap = bump(t, 0.75, 0.9);
    const knob = s.model(M.knob.x, M.knob.y, M.knob.z);
    const aim = body(posed(s, s.look, t), [-0.16, 1.22, 0.42]);
    f.hands.R = grip(add3(aim, [0, 0.02 * snap, 0]), { w: point, elbow: [-0.9, -0.8, -0.2], wrist: [0.3 - 0.5 * snap, 0, 0.2] });
    f.look = { p: knob, w: 0.7 * point };
    if (t > M.turn[1]) {
      const k = sm(t, M.turn[1], M.enter);
      const d = musicLoop(s, 0);
      return k >= 1 ? d : blendFrames(f, d, k);
    }
    return f;
  }
  const st = info?.stopped;
  const from = st && st.phase === "enter" ? musicFrame(ctx, "enter", st.t) : musicLoop(s, M.loop);
  return blendFrames(from, posed(s, s.poseLook, t), sm(t, 0, M.exit));
}

function blendFrames(a: Frame, b: Frame, k: number): Frame {
  return blendImport(a, b, k);
}

import { blend as blendImport } from "../../frame";

export const music: MoveDef = {
  id: "music",
  group: "idle_time",
  item: "music_player",
  held: null,
  enter: MUSIC.enter,
  loop: MUSIC.loop,
  exit: MUSIC.exit,
  facing: "pose",
  allow: [{ body: /^(hand|forearm)\.L$/, part: /^turntable\.(record|label|platter|plinth)$/ }],
  frame: musicFrame,
};

export function musicFx(live: Live) {
  const record = [...live.parts("turntable.record"), ...live.parts("turntable.label")];
  const screen = live.part("screen.amp");
  const bars: THREE.Mesh[] = [];
  if (screen) {
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.018, 1, 0.002), fxMat("#59d6e8", 1.6));
      m.name = "fx.eq";
      m.position.set(screen.position.x - 0.075 + i * 0.03, screen.position.y - 0.015, screen.position.z + 0.002);
      live.overlay.add(m);
      bars.push(m);
    }
  }
  const notes = Array.from({ length: MUSIC.notes }, (_, i) => {
    const g = new THREE.Group();
    g.name = "fx.note";
    const mat = fxMat(i % 2 ? "#fbbf24" : "#8b6cff", 1.3);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), mat);
    head.scale.set(1.2, 0.85, 0.6);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.08, 0.006), mat);
    stem.position.set(0.022, 0.04, 0);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.008, 0.006), mat);
    flag.position.set(0.034, 0.078, 0);
    flag.rotation.z = -0.5;
    g.add(head, stem, flag);
    for (const m of [head, stem, flag]) m.castShadow = false;
    live.overlay.add(g);
    return g;
  });
  const w = live.place.w;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 40), fxMat("#59d6e8", 2, 0.8));
  ring.name = "fx.ring";
  ring.position.set(MUSIC.knob.x - 0.08, MUSIC.knob.y + 0.06, MUSIC.knob.z);
  live.overlay.add(ring);
  return (st: FxState) => {
    const on = st.move === "music" && (st.phase === "loop" || (st.phase === "enter" && st.t > 0.95) || st.phase === "exit");
    const level = st.move === "music" ? (st.phase === "exit" ? 1 - st.k : st.phase === "enter" ? sm(st.t, 0.95, 1.4) : 1) : 0;
    const pulse = st.move === "music" && st.phase === "enter" ? bump(st.t, 0.9, 1.5) : 0;
    ring.visible = pulse > 0.02;
    ring.scale.setScalar(0.05 + 0.6 * sm(st.t, 0.9, 1.5));
    fade(ring, pulse);
    for (const r of record) r.rotation.y = on ? st.time * TURNTABLE_SPIN : 0;
    bars.forEach((b, i) => {
      const h = 0.006 + 0.03 * level * (0.5 + 0.5 * Math.sin(st.time * (5 + i * 1.3) + i));
      b.scale.y = h;
      b.visible = level > 0.02;
    });
    notes.forEach((n, i) => {
      const k = ((st.time * 0.45 + i / MUSIC.notes) % 1 + 1) % 1;
      const sx = i % 2 ? 1 : -1;
      n.visible = level > 0.02;
      n.scale.setScalar(MUSIC.noteSize);
      n.position.set(sx * (w / 2 - 0.15) + 0.06 * Math.sin(st.time * 2 + i), 1.1 + k * 0.7, 0.05);
      n.rotation.z = 0.3 * Math.sin(st.time * 3 + i);
      fade(n, level * Math.sin(k * Math.PI));
    });
  };
}

function starPath(k: number): [number, number] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 5; i++) {
    const a = Math.PI / 2 + (i * 4 * Math.PI) / 5;
    pts.push([Math.cos(a), Math.sin(a)]);
  }
  const u = Math.min(0.9999, Math.max(0, k)) * 5;
  const i = Math.floor(u);
  const r = u - i;
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * r, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * r];
}

export function fogCenter(f: Pick<Frame, "y">): Vec3 {
  return [STARGAZE.glass, STARGAZE.fog.up, f.y + STARGAZE.fog.side];
}

export function toward(heading: number, amount: number): number {
  const gap = Math.atan2(Math.sin(CAMERA_HEADING - heading), Math.cos(CAMERA_HEADING - heading));
  return heading + Math.sign(gap) * Math.min(Math.abs(gap), amount);
}

function stargazeFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  const S = STARGAZE;
  const h = toward(s.poseLook, S.turn);
  const f = stepped(s, 0, t);
  const k = phase === "enter" ? sm(t, 0, S.enter * 0.7) : phase === "exit" ? 1 - sm(t, S.exit * 0.3, S.exit) : 1;
  pivot(f, s.poseLook, h, k);
  const fw = { x: Math.sin(h + S.gaze.yaw), y: Math.cos(h + S.gaze.yaw) };
  const out: Vec3 = [f.x + fw.x * S.gaze.out, S.gaze.up, f.y + fw.y * S.gaze.out];
  const palm: Vec3 = [S.glass + 0.05, S.palm.up, f.y + S.palm.side];
  const on = phase === "enter" ? sm(t, 0.2, S.enter) : phase === "exit" ? 1 - sm(t, 0, S.exit * 0.8) : 1;
  let p = palm;
  let wrist: Vec3 = [-0.9 * on, 0, 0.3 * on];
  f.look = { p: out, w: 0.8 * on };
  if (phase === "loop") {
    const near = bump(t, 0.7, 3.8, 0.9);
    nudge(f.body, "spine", 0, S.lean.yaw * near, S.lean.roll * near);
    nudge(f.body, "chest", 0.04 * near, S.lean.yaw * near, S.lean.roll * 0.6 * near);
    const draw = bump(t, 1.6, 3.6, 1.6);
    const k = sm(t, 1.75, 3.35);
    const fc = fogCenter(f);
    const [u, v] = starPath(k);
    const tip: Vec3 = [S.glass + 0.075, fc[1] + v * S.star, fc[2] + u * S.star];
    p = lerp3(palm, tip, draw);
    wrist = lerp3(wrist, [-0.2, 0, 0], draw);
    f.look = { p: out, w: 0.9 };
  }
  if (on > 0.001) f.hands.R = grip(p, { w: on, elbow: [-0.6, -0.8, -0.4], wrist });
  return f;
}

export const stargaze: MoveDef = {
  id: "stargaze",
  group: "idle_time",
  item: "glass_wall",
  held: null,
  enter: STARGAZE.enter,
  loop: STARGAZE.loop,
  exit: STARGAZE.exit,
  facing: "item",
  face: 1,
  allow: [{ body: /^hand\.[LR]$/, part: /^glasswall\.pane$/ }],
  frame: stargazeFrame,
};

export function stargazeFx(live: Live) {
  const fog = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({ color: "#eaf4ff", roughness: 0.6, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  fog.name = "fx.fog";
  fog.castShadow = false;
  const dots: THREE.Mesh[] = [];
  const dotMat = new THREE.MeshStandardMaterial({ color: "#16202e", roughness: 0.4, transparent: true, opacity: 0.6, depthWrite: false });
  for (let i = 0; i < 60; i++) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.008, 10), dotMat);
    d.name = "fx.trace";
    dots.push(d);
  }
  const root = new THREE.Group();
  root.name = "fx.stargaze";
  root.add(fog, ...dots);
  live.root.add(root);
  return (st: FxState) => {
    const active = st.move === "stargaze" && st.phase === "loop" && !!st.actor;
    root.visible = active;
    if (!active || !st.actor) return;
    const c = fogCenter({ y: st.actor.y });
    const grow = bump(st.t, 0.9, 4.2, 2.2);
    fog.position.set(c[0] + 0.004, c[1], c[2]);
    fog.rotation.set(0, Math.PI / 2, 0);
    fog.scale.setScalar(STARGAZE.fog.r * (0.3 + 0.7 * grow));
    (fog.material as THREE.MeshStandardMaterial).opacity = 0.55 * grow;
    const k = sm(st.t, 1.75, 3.35);
    dots.forEach((d, i) => {
      const at = i / (dots.length - 1);
      d.visible = at <= k && grow > 0.05;
      const [u, v] = starPath(at);
      d.position.set(c[0] + 0.006, c[1] + v * STARGAZE.star, c[2] + u * STARGAZE.star);
      d.rotation.set(0, Math.PI / 2, 0);
    });
    dotMat.opacity = 0.6 * grow;
  };
}

function plantsLoop(s: Spot, t: number): Frame {
  const P = PLANTS;
  const f = bow(stepped(s, 0, t), P.lean);
  const aim = bump(t, P.spray[0], P.spray[1], 1.1);
  const puff = Math.max(0, Math.sin(((t - P.spray[0]) / P.squeeze) * Math.PI * 2)) * aim;
  const sweep = Math.sin(sm(t, P.spray[0] + 0.2, P.spray[1] - 0.2) * Math.PI * 2) * P.sweep * aim;
  const p = add3(sprayHold(f), dirToWorld(f.heading, [sweep, P.raise * aim, P.reach * aim]));
  f.hands.L = grip(p, { elbow: [0.8, -1, -0.2], wrist: [0, 0, -0.3 - 0.25 * puff] });
  const wipe = bump(t, P.wipe[0], P.wipe[1], 1.0);
  const stroke = sm(t, P.wipe[0] + 0.45, P.wipe[1] - 0.45);
  const leaf = s.model(P.leaf.x + P.stroke * Math.sin(stroke * Math.PI * 2), P.leaf.y - 0.02 * Math.sin(stroke * Math.PI), P.leaf.z);
  const restR = body(f, [-0.2, 0.9 + f.body.hips[1], 0.06]);
  f.hands.R = grip(lerp3(restR, leaf, wipe), { w: wipe, elbow: [-0.8, -1, -0.2], wrist: [-0.4 * wipe, 0, 0] });
  const front = s.model(P.leaf.x, P.leaf.y, P.leaf.z);
  f.look = { p: wipe > 0.2 ? leaf : front, w: (0.8 - 0.35 * wipe) * Math.max(aim, wipe, 0.4) };
  f.held = [held("spray", null, 1, { at: add3(p, [0, P.grip, 0]), rot: [0.35 * aim, 0, 0] })];
  return f;
}

function sprayHold(f: Frame): Vec3 {
  return body(f, [PLANTS.hold.side, PLANTS.hold.up + f.body.hips[1], PLANTS.hold.out]);
}

function plantsReach(s: Spot, t: number, k: number, toRack: boolean): Frame {
  const P = PLANTS;
  const f = bow(stepped(s, 0, t), P.lean + P.dip * Math.sin(Math.PI * k));
  const rack = add3(s.model(P.bottle.x, P.bottle.y, P.bottle.z), [0, -P.grip, 0]);
  const restL = body(f, [0.2, 0.9 + f.body.hips[1], 0.06]);
  const hold = sprayHold(f);
  const reach = toRack ? 1 - sm(k, 0.75, 1) : sm(k, 0, 0.3);
  const carry = toRack ? 1 - sm(k, 0.05, 0.5) : sm(k, 0.45, 0.95);
  const inHand = toRack ? k < P.put : k >= P.grab;
  const p = inHand ? lerp3(rack, hold, carry) : lerp3(restL, rack, reach);
  f.hands.L = grip(p, { w: 1, elbow: [0.8, -1, -0.2], wrist: [0, 0, -0.3 * (inHand ? 1 : reach)] });
  f.look = { p: rack, w: 0.7 * (inHand ? 1 - carry : reach) };
  const span = toRack ? P.exit : P.enter;
  const o = toRack ? 1 - fadeIn(k * span, P.put * span - FADE) : fadeIn(k * span, P.grab * span);
  f.held = inHand || o > 0.001 ? [held("spray", null, o, { at: add3(inHand ? p : rack, [0, P.grip, 0]) })] : [];
  return f;
}

function plantsFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const P = PLANTS;
  if (phase === "loop") return plantsLoop(s, t);
  if (phase === "enter") return plantsReach(s, t, t / P.enter, false);
  if (info.cut) return bow(stepped(s, 0, t), P.lean * (1 - sm(t, 0, P.exit)));
  return plantsReach(s, t, t / P.exit, true);
}

export const plants: MoveDef = {
  id: "plants",
  group: "idle_time",
  item: "plant_wall",
  held: "spray",
  enter: PLANTS.enter,
  loop: PLANTS.loop,
  exit: PLANTS.exit,
  facing: "pose",
  face: 1,
  allow: [
    { body: /^hand\.R$/, part: /^plantwall\.(leaves|mat)$/ },
    { body: /^hand\.L$/, part: /^(fx\.bottle|plantwall\.(holder|holderpost|leaves))$/ },
  ],
  frame: plantsFrame,
};

function bottleOpacity(st: FxState): number {
  const P = PLANTS;
  if (st.move !== "plants" || st.phase === "idle") return 1;
  if (st.phase === "enter") return 1 - fadeIn(st.t, P.grab * P.enter);
  if (st.phase === "loop") return 0;
  if (st.cut) return sm(st.k, 0.7, 1);
  return fadeIn(st.t, P.put * P.exit - FADE);
}

export function plantsFx(live: Live) {
  const P = PLANTS;
  const bottle = new THREE.Group();
  bottle.name = "fx.bottle";
  const body0 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 18), new THREE.MeshStandardMaterial({ color: "#7fb8ff", roughness: 0.3, transparent: true, opacity: 0.8 }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.03, 12), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4 }));
  cap.position.y = 0.09;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, 0.04), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4 }));
  head.position.set(0, 0.115, 0.012);
  for (const m of [body0, cap, head]) m.name = "fx.bottle";
  bottle.add(body0, cap, head);
  bottle.position.set(P.bottle.x, P.bottle.y, P.bottle.z);
  live.overlay.add(bottle);
  const puffs = Array.from({ length: P.puffs }, () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), fxMat("#a5f3fc", 0.9, 0.55));
    m.name = "fx.mist";
    m.castShadow = false;
    live.root.add(m);
    return m;
  });
  return (st: FxState) => {
    const o = bottleOpacity(st);
    show(bottle, o > 0.01, o);
    const spray = st.actor?.held.find((h) => h.kind === "spray" && h.at);
    const on = st.move === "plants" && st.phase === "loop" && st.t > P.spray[0] + 0.25 && st.t < P.spray[1] - 0.2 && !!spray;
    puffs.forEach((m, i) => {
      m.visible = on;
      if (!on || !spray?.at) return;
      const k = ((st.t / P.squeeze + i / P.puffs) % 1 + 1) % 1;
      const dir = dirToWorld(st.actor!.heading, [0.08 * Math.sin(i * 2.1), -0.05, 1]);
      const d = 0.06 + k * 0.3;
      m.position.set(spray.at[0] + dir[0] * d, spray.at[1] + 0.12 + dir[1] * d, spray.at[2] + dir[2] * d);
      m.scale.setScalar(0.2 + k * 1.1);
      fade(m, 0.65 * (1 - k));
    });
  };
}

function puzzleHold(f: Frame): Vec3 {
  return body(f, [0, PUZZLE.chest.up + f.body.hips[1], PUZZLE.chest.out]);
}

function hinge(f: Frame, k: number): Frame {
  const H = PUZZLE.hinge;
  f.body = clonePose(f.body);
  nudge(f.body, "hips", H.hips * k);
  nudge(f.body, "spine", H.spine * k);
  nudge(f.body, "chest", H.chest * k);
  nudge(f.body, "head", H.head * k);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - H.drop * k, f.body.hips[2] - H.back * k];
  return f;
}

function puzzleFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const P = PUZZLE;
  const cube = s.model(PUZZLE_AT.x, LOUNGE_TABLE_H + 0.016 + 0.045, PUZZLE_AT.z);
  const pair = (f: Frame, c: Vec3, twist: number, w = 1, wl = w) => {
    const side = dirToWorld(f.heading, [P.half, 0, 0]);
    const up = dirToWorld(f.heading, [0, 0.02 * twist + PUZZLE.top * (1 - wl), 0]);
    f.hands.L = grip(add3(c, side), { w: wl, elbow: [0.9, -1, -0.3], wrist: [0, 0, -0.6 * wl] });
    f.hands.R = grip(add3(add3(c, [-side[0], -side[1], -side[2]]), up), { w, elbow: [-0.9, -1, -0.3], wrist: [0, 0.6 * twist, 0.6 * w] });
  };
  const pieces = (c: Vec3, spin: number, wobble: number, o = 1) => [held("puzzle_base", null, o, { at: c, rot: [wobble, 0, 0] }), held("puzzle_top", null, o, { at: c, rot: [wobble, spin, 0] })];
  if (phase === "loop") {
    const f = stepped(s, 0, t);
    const c = puzzleHold(f);
    const a = sm(t, P.twist[0][0], P.twist[0][1]);
    const b = sm(t, P.twist[1][0], P.twist[1][1]);
    const spin = (Math.PI / 2) * (a + b);
    const wobble = 0.25 * Math.sin((t / P.loop) * Math.PI * 2);
    pair(f, c, bump(t, P.twist[0][0], P.twist[0][1]) + bump(t, P.twist[1][0], P.twist[1][1]));
    f.held = pieces(c, spin, wobble);
    f.look = { p: c, w: 0.9 };
    return f;
  }
  if (phase === "exit" && info.cut) return turned(s, s.look, s.look, 1, t);
  const span = phase === "enter" ? P.enter : P.exit;
  const k = phase === "enter" ? t / span : 1 - t / span;
  const T = P.t;
  const g = inStep(s, s.look, P.step * bump(k, T.step[0], T.step[1], 0.3), s.look, t);
  const f = hinge(pivot(g, s.look, s.poseLook, sm(k, T.turn[0], T.turn[1])), bump(k, T.low[0], T.low[1], T.hold));
  const reach = sm(k, T.reach[0], T.reach[1]);
  const grabbed = k >= T.grab;
  const c = grabbed ? lerp3(cube, puzzleHold(f), sm(k, T.lift[0], T.lift[1])) : cube;
  pair(f, c, 0, reach, reach);
  if (grabbed) f.held = pieces(c, 0, 0, cubeHeld(phase, t));
  f.look = { p: c, w: 0.8 };
  return f;
}

export const puzzle: MoveDef = {
  id: "puzzle",
  group: "idle_time",
  item: "coffee_table",
  held: "puzzle_base",
  enter: PUZZLE.enter,
  loop: PUZZLE.loop,
  exit: PUZZLE.exit,
  facing: "pose",
  face: 1,
  allow: [{ body: /^hand\.[LR]$/, part: /^(puzzle\.cube|puzzle\.tray)$/ }],
  frame: puzzleFrame,
};

function cubeHeld(phase: Phase, t: number): number {
  const P = PUZZLE;
  if (phase === "enter") return fadeIn(t, P.t.grab * P.enter);
  if (phase === "loop") return 1;
  return 1 - fadeIn(t, (1 - P.t.grab) * P.exit - FADE);
}

export function puzzleFx(live: Live) {
  const cubes = live.parts("puzzle.cube");
  own(cubes);
  return (st: FxState) => {
    const P = PUZZLE;
    const active = st.move === "puzzle" && st.phase !== "idle";
    const s = st.stopped;
    const had = !s || s.phase === "loop" || (s.phase === "enter" ? s.t / P.enter >= P.t.grab : 1 - s.t / P.exit >= P.t.grab);
    let o = 1;
    if (active && st.phase === "enter") o = 1 - cubeHeld("enter", st.t);
    else if (active && st.phase === "loop") o = 0;
    else if (active && st.phase === "exit" && !st.cut) o = 1 - cubeHeld("exit", st.t);
    else if (active && st.phase === "exit") o = had ? sm(st.k, 0.7, 1) : 1;
    for (const c of cubes) show(c, o > 0.01, o);
  };
}

export { PLANT_WALL_H, wave };
