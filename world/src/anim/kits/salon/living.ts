import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { LOUNGE_TABLE_H, PLANT_HOLDER, PLANT_WALL_H, PUZZLE_AT } from "../../../items/salon";
import { dirToWorld, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { add3, body, bump, held, lerp3, spotOf, wave } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { bow, crouchTo, ghostLive, grip, kneelTo, show, sm, stepped } from "./common";

export const MUSIC = {
  enter: 2.2,
  loop: 2.8,
  exit: 1.0,
  beat: 0.7,
  step: 0.1,
  knob: { x: 0.33, y: 0.605, z: 0.15 },
  crouch: 0.75,
  lean: 0.6,
  sway: 0.035,
  bounce: 0.05,
  notes: 4,
  noteSize: 1.8,
};

export const STARGAZE = {
  enter: 1.2,
  loop: 4.4,
  exit: 1.2,
  glass: 0.031,
  palm: { up: 1.46, side: 0.24 },
  fog: { up: 1.5, side: 0.02, r: 0.17 },
  star: 0.1,
  gaze: 8,
};

export const PLANTS = {
  enter: 2.0,
  loop: 4.0,
  exit: 2.0,
  step: 0.12,
  crouch: 0,
  lean: 0.3,
  bottle: { x: PLANT_HOLDER.x, y: PLANT_HOLDER.y + 0.075 + 0.012, z: PLANT_HOLDER.z },
  spray: { up: 1.3, out: 0.36, side: -0.12 },
  leaf: { x: -0.32, y: 1.18, z: 0.15 },
  puffs: 6,
};

export const PUZZLE = {
  enter: 2.4,
  loop: 3.2,
  exit: 2.2,
  step: 0,
  crouch: 1,
  lean: 0.95,
  chest: { up: 1.08, out: 0.27 },
  half: 0.05,
  top: 0.05,
  twist: [
    [0.4, 1.2],
    [1.9, 2.7],
  ] as [number, number][],
};

function towards(s: Spot, d: number): Vec3 {
  const a = s.model(0, 0, 0);
  const b = s.model(0, 0, 1);
  return [(b[0] - a[0]) * d, 0, (b[2] - a[2]) * d];
}

function musicDance(f: Frame, t: number): Frame {
  const M = MUSIC;
  const beat = (t / M.beat) * Math.PI * 2;
  const sway = Math.sin(beat / 2);
  const bounce = Math.abs(Math.sin(beat / 2));
  f.body.hips = [f.body.hips[0] + M.sway * sway, f.body.hips[1] - M.bounce * bounce, f.body.hips[2]];
  nudge(f.body, "hips", 0, 0.08 * sway, -0.06 * sway);
  nudge(f.body, "spine", 0, -0.04 * sway, 0.07 * sway);
  nudge(f.body, "chest", 0, -0.05 * sway, 0.04 * sway);
  nudge(f.body, "head", 0.08 * bounce, 0.06 * sway, -0.06 * sway);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    const lift = side === "L" ? Math.max(0, sway) : Math.max(0, -sway);
    if (ft) ft.p = [ft.p[0], ft.p[1] + 0.03 * lift, ft.p[2]];
  }
  const swing = Math.sin(beat / 2 + 0.6);
  f.hands.L = grip(body(f, [0.2 + 0.03 * swing, 1.0 + 0.05 * Math.max(0, swing), 0.2]), { elbow: [0.9, -1, -0.2], wrist: [-0.4, 0, -0.3] });
  f.hands.R = grip(body(f, [-0.2 + 0.03 * swing, 1.0 + 0.05 * Math.max(0, -swing), 0.2]), { elbow: [-0.9, -1, -0.2], wrist: [-0.4, 0, 0.3] });
  return f;
}

function musicFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  const M = MUSIC;
  if (phase === "loop") return musicDance(stepped(s, 0, t), t);
  if (phase === "enter") {
    const f = stepped(s, M.step * (sm(t, 0, 0.4) - sm(t, 1.1, 1.6)), t);
    const point = bump(t, 0.25, 1.45, 0.5);
    const snap = bump(t, 0.85, 1.0);
    const knob = s.model(M.knob.x, M.knob.y, M.knob.z);
    const aim = body(f, [-0.16, 1.22, 0.42]);
    f.hands.R = grip(add3(aim, [0, 0.02 * snap, 0]), { w: point, elbow: [-0.9, -0.8, -0.2], wrist: [0.3 - 0.5 * snap, 0, 0.2] });
    f.look = { p: knob, w: 0.7 * point };
    if (t > 1.5) {
      const k = sm(t, 1.5, M.enter);
      const d = musicDance(stepped(s, 0, t), 0);
      return k >= 1 ? d : blendFrames(f, d, k);
    }
    return f;
  }
  const d = musicDance(stepped(s, 0, t), M.loop);
  return blendFrames(d, stepped(s, 0, t), sm(t, 0, M.exit));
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
    const mat = fxMat(i % 2 ? "#ffb347" : "#9b8cf2", 1.3);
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
    for (const r of record) r.rotation.y = on ? st.time * 3.5 : 0;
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

function stargazeFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  const S = STARGAZE;
  const f = stepped(s, 0, t);
  const out: Vec3 = [-S.gaze, 1.6, f.y - S.gaze * 0.3];
  const palm: Vec3 = [S.glass + 0.05, S.palm.up, f.y + S.palm.side];
  const restL = body(f, [0.2, 0.9, 0.05]);
  const on = phase === "enter" ? sm(t, 0.2, S.enter) : phase === "exit" ? 1 - sm(t, 0, S.exit * 0.8) : 1;
  void restL;
  let p = palm;
  let wrist: Vec3 = [-0.9 * on, 0, -0.3 * on];
  f.look = { p: out, w: 0.8 * on };
  if (phase === "loop") {
    const near = bump(t, 0.7, 3.8, 0.9);
    nudge(f.body, "spine", 0, 0.12 * near, 0.1 * near);
    nudge(f.body, "chest", 0.06 * near, 0.1 * near, 0.06 * near);
    const draw = bump(t, 1.6, 3.6, 1.6);
    const k = sm(t, 1.75, 3.35);
    const fc = fogCenter(f);
    const [u, v] = starPath(k);
    const tip: Vec3 = [S.glass + 0.075, fc[1] + v * S.star, fc[2] + u * S.star];
    p = lerp3(palm, tip, draw);
    wrist = lerp3(wrist, [-0.2, 0, 0], draw);
    f.look = { p: near > 0.3 ? fc : out, w: 0.9 };
  }
  if (on > 0.001) f.hands.L = grip(p, { w: on, elbow: [0.6, -0.8, -0.4], wrist });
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
  facing: "pose",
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

function plantsFrame(ctx: Ctx, phase: Phase, t: number): Frame {
  const s = spotOf(ctx);
  const P = PLANTS;
  const bottle = s.model(P.bottle.x, P.bottle.y, P.bottle.z);
  const restR = (f: Frame) => body(f, [-0.2, 0.9, 0.05]);
  const sprayAt = (f: Frame) => body(f, [P.spray.side, P.spray.up, P.spray.out]);
  if (phase === "loop") {
    const f = stepped(s, 0, t);
    const aim = bump(t, 0, 1.9, 1.2);
    const sweep = Math.sin(sm(t, 0.3, 1.6) * Math.PI * 2) * 0.16 * aim;
    const p = add3(sprayAt(f), dirToWorld(f.heading, [-sweep, 0.08 * aim, 0.06 * aim]));
    f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2], wrist: [-0.3 * aim, 0, 0] });
    const wipe = bump(t, 2.0, 3.8, 1.0);
    const leaf = s.model(P.leaf.x + 0.04 * Math.sin((t - 2.3) * 6) * (wipe > 0.9 ? 1 : 0), P.leaf.y, P.leaf.z + 0.02);
    f.hands.L = grip(lerp3(body(f, [0.2, 0.9, 0.05]), leaf, wipe), { elbow: [0.8, -1, -0.2], wrist: [-0.6 * wipe, 0, 0] });
    f.look = { p: wipe > 0.3 ? leaf : add3(p, towards(s, -0.4)), w: 0.8 };
    f.held = [held("spray", null, 1, { at: add3(p, [0, 0.03, 0]), rot: [0.5 * aim, 0, 0] })];
    return f;
  }
  if (phase === "enter") {
    const f = stepped(s, P.step * (sm(t, 0, 0.5) - sm(t, 1.2, 1.7)), t);
    const low = bump(t, 0.3, 1.5, 0.4);
    crouchTo(f, P.crouch * low);
    bow(f, P.lean * low);
    const take = sm(t, 0.5, 0.9);
    const lift = sm(t, 1.0, P.enter);
    const end = sprayAt(stepped(s, 0, 0));
    const p = lift > 0 ? lerp3(bottle, end, lift) : lerp3(restR(f), bottle, take);
    f.hands.R = grip(p, { elbow: [-0.8, -1, -0.2] });
    f.look = { p: bottle, w: 0.8 * (1 - lift) };
    f.held = [held("spray", null, 1, { at: add3(p, [0, 0.03, 0]) })];
    return f;
  }
  if (phase === "exit") {
    const f = stepped(s, P.step * (sm(t, 0, 0.5) - sm(t, 1.4, 1.9)), t);
    const low = bump(t, 0.3, 1.6, 0.4);
    crouchTo(f, P.crouch * low);
    bow(f, P.lean * low);
    const put = sm(t, 0.2, 1.0);
    const off = sm(t, 1.0, 1.5);
    const start = sprayAt(stepped(s, 0, 0));
    const p = off > 0 ? lerp3(bottle, restR(f), off) : lerp3(start, bottle, put);
    f.hands.R = grip(p, { w: 1 - off, elbow: [-0.8, -1, -0.2] });
    f.held = [held("spray", null, 1, { at: off > 0 ? add3(bottle, [0, 0.03, 0]) : add3(p, [0, 0.03, 0]) })];
    return f;
  }
  return stepped(s, 0, t);
}

function plantsFrameCut(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  if (phase === "exit" && info.cut) return stepped(spotOf(ctx), 0, t);
  return plantsFrame(ctx, phase, t);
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
  allow: [{ body: /^hand\.[LR]$/, part: /^(plantwall\.(leaves|holder)|fx\.bottle)$/ }],
  frame: plantsFrameCut,
};

export function plantsFx(live: Live) {
  const bottle = new THREE.Group();
  bottle.name = "fx.bottle";
  const body0 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 18), new THREE.MeshStandardMaterial({ color: "#7fb8ff", roughness: 0.3, transparent: true, opacity: 0.8 }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.03, 12), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4 }));
  cap.position.y = 0.09;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, 0.04), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4 }));
  head.position.set(0, 0.115, 0.012);
  bottle.add(body0, cap, head);
  bottle.position.set(PLANTS.bottle.x, PLANTS.bottle.y, PLANTS.bottle.z);
  live.overlay.add(bottle);
  const puffs = Array.from({ length: PLANTS.puffs }, () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), fxMat("#e8f6ff", 0.6, 0.4));
    m.name = "fx.mist";
    m.castShadow = false;
    live.root.add(m);
    return m;
  });
  return (st: FxState) => {
    ghostLive(live, st);
    const active = st.move === "plants" && st.phase !== "idle";
    const inHand = active && (st.phase === "loop" || (st.phase === "enter" && st.t >= 0.9) || (st.phase === "exit" && (st.cut || st.t < 1.0)));
    if (active && st.cut && st.phase === "exit") show(bottle, true, sm(st.k, 0.2, 1));
    else show(bottle, !inHand, 1);
    const spray = st.actor?.held.find((h) => h.kind === "spray" && h.at);
    puffs.forEach((m, i) => {
      const on = active && st.phase === "loop" && st.t > 0.3 && st.t < 1.7 && !!spray;
      m.visible = on;
      if (!on || !spray?.at) return;
      const k = ((st.t * 2.5 + i / PLANTS.puffs) % 1 + 1) % 1;
      const dir = dirToWorld(st.actor!.heading, [0.1 * Math.sin(i * 2.1), 0.05, 1]);
      m.position.set(spray.at[0] + dir[0] * (0.08 + k * 0.32), spray.at[1] + 0.1 + dir[1] * k * 0.32, spray.at[2] + dir[2] * (0.08 + k * 0.32));
      m.scale.setScalar(0.2 + k * 1.1);
      fade(m, 0.6 * (1 - k));
    });
  };
}

function puzzleHold(f: Frame): Vec3 {
  return body(f, [0, PUZZLE.chest.up + f.body.hips[1], PUZZLE.chest.out]);
}

function puzzleFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const P = PUZZLE;
  const cube = s.model(PUZZLE_AT.x, LOUNGE_TABLE_H + 0.016 + 0.045, PUZZLE_AT.z);
  const pair = (f: Frame, c: Vec3, twist: number, w = 1, wl = w) => {
    const side = dirToWorld(f.heading, [P.half, 0, 0]);
    const restL = body(f, [0.2, 0.9, 0.05]);
    const restR = body(f, [-0.2, 0.9, 0.05]);
    const up = dirToWorld(f.heading, [0, 0.02 * twist + PUZZLE.top * (1 - wl), 0]);
    void restL;
    void restR;
    f.hands.L = grip(add3(c, side), { w: wl, elbow: [0.9, -1, -0.3], wrist: [0, 0, -0.6 * wl] });
    f.hands.R = grip(add3(add3(c, [-side[0], -side[1], -side[2]]), up), { w, elbow: [-0.9, -1, -0.3], wrist: [0, 0.6 * twist, 0.6 * w] });
  };
  const pieces = (c: Vec3, spin: number, wobble: number) => [held("puzzle_base", null, 1, { at: c, rot: [wobble, 0, 0] }), held("puzzle_top", null, 1, { at: c, rot: [wobble, spin, 0] })];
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
  if (phase === "exit" && info.cut) return stepped(s, 0, t);
  const enter = phase === "enter";
  const span = enter ? P.enter : P.exit;
  const k = t / span;
  const stepK = enter ? sm(k, 0, 0.25) - sm(k, 0.6, 0.9) : sm(k, 0, 0.25) - sm(k, 0.7, 1);
  const f = stepped(s, P.step * stepK, t);
  const low = enter ? bump(k, 0.05, 0.98, 0.43) : bump(k, 0.0, 0.85, 0.4);
  kneelTo(f, P.crouch * low);
  bow(f, P.lean * low);
  const toChest = enter ? sm(k, 0.45, 0.72) : 1 - sm(k, 0.12, 0.38);
  const grabbed = enter ? k >= 0.4 : k < 0.6;
  const reach = enter ? sm(k, 0.15, 0.4) : 1 - sm(k, 0.6, 0.85);
  const chest = puzzleHold(f);
  const c = grabbed ? lerp3(cube, chest, toChest) : cube;
  pair(f, c, 0, reach, reach * (enter ? sm(k, 0.55, 0.9) : 1 - sm(k, 0.1, 0.4)));
  f.held = pieces(grabbed ? c : cube, 0, 0);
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
  allow: [{ body: /^hand\.[LR]$/, part: /^(puzzle\.cube|puzzle\.tray)$/ }],
  frame: puzzleFrame,
};

export function puzzleFx(live: Live) {
  const cubes = live.parts("puzzle.cube");
  return (st: FxState) => {
    const active = st.move === "puzzle" && st.phase !== "idle";
    const back = active && st.cut && st.phase === "exit" ? sm(st.k, 0.2, 1) : 1;
    for (const c of cubes) show(c, !active || (st.cut && st.phase === "exit"), back);
  };
}

export { PLANT_WALL_H, wave };
