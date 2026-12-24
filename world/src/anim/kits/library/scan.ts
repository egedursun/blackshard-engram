import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { CABIN } from "../../../items/command/lab";
import { blend, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { body, bump, clamp01, easedWalk, num, pathOf, ramp, standing } from "../kit";
import { cutSeconds } from "../../play";
import { spot } from "../../spots";
import type { FxState, Info, Kit, Live, Spot } from "../types";
import { camSide, camSign, effect, reach, tool } from "./common";

export const SCAN = {
  face: 3.2,
  body: 3.0,
  enter: 2.6,
  exit: 1.7,
  exitBlend: 0.2,
  walkIn: 0.45,
  turn: 0.7,
  walkOut: 0.3,
  release: 0.12,
  cutTurn: 0.4,
  shuffle: 0.05,
  glassAngle: 0.95,
  glassR: 0.47,
  palm: 0.035,
  door: 0.62,
  faceY: 1.62,
  ringTop: 2.06,
  ringBottom: 0.12,
  screen: { y: CABIN.screenY, w: 0.19, h: 0.13 },
  veil: 0.22,
};

export const STEP_UP = CABIN.base + 0.008;
export const STEP_EDGE = { outer: 0.68, inner: 0.42 };

function inside(s: Spot, t: number): Frame {
  const f = standing(s.pose.x, s.pose.y, s.poseLook, t);
  f.rootY = STEP_UP;
  return f;
}

function center(s: Spot): { x: number; y: number } {
  const c = s.model(0, 0, 0);
  return { x: c[0], y: c[2] };
}

function door(s: Spot): { x: number; y: number } {
  const c = s.model(0, 0, SCAN.door);
  return { x: c[0], y: c[2] };
}

function faceSign(s: Spot): number {
  return -camSign(s.poseLook);
}

function lift(s: Spot, f: Frame): Frame {
  const c = center(s);
  const r = Math.hypot(f.x - c.x, f.y - c.y);
  const k = smooth((STEP_EDGE.outer - r) / (STEP_EDGE.outer - STEP_EDGE.inner));
  f.rootY = STEP_UP * k;
  return f;
}

function tuck(f: Frame): Frame {
  f.hands.L = { p: body(f, [0.19, 0.92, 0.1]), w: 1, elbow: [0.4, -1, -0.5] };
  f.hands.R = { p: body(f, [-0.19, 0.92, 0.1]), w: 1, elbow: [-0.4, -1, -0.5] };
  return f;
}

function shuffle(f: Frame, q: number): Frame {
  const ph = Math.sin(clamp01(q) * Math.PI * 4);
  for (const side of ["L", "R"] as const) {
    const foot = f.feet[side];
    if (foot) foot.p = [foot.p[0], ANKLE + SCAN.shuffle * Math.max(0, side === "L" ? ph : -ph), foot.p[2]];
  }
  return f;
}

function enterCabin(s: Spot, t: number, k: number, work: Frame): Frame {
  if (k < SCAN.walkIn) {
    const path = pathOf([s.stand, door(s), s.pose]);
    const f = lift(s, easedWalk(path, k / SCAN.walkIn, SCAN.enter * SCAN.walkIn, t));
    return blend(f, tuck(f), Math.min(1, (k / SCAN.walkIn) * 3));
  }
  if (k < SCAN.turn) {
    const q = smooth((k - SCAN.walkIn) / (SCAN.turn - SCAN.walkIn));
    const f = standing(s.pose.x, s.pose.y, s.look + Math.PI * q, t);
    f.rootY = STEP_UP;
    return tuck(shuffle(f, q));
  }
  return blend(tuck(inside(s, t)), work, smooth((k - SCAN.turn) / (1 - SCAN.turn)));
}

function exitCabin(s: Spot, t: number, k: number, info: Info, work: Frame): Frame {
  if (info.cut && info.stopped?.phase === "enter" && info.from) {
    const from = info.from;
    const c = center(s);
    const d = door(s);
    const within = Math.hypot(from.x - c.x, from.y - c.y) < Math.hypot(d.x - c.x, d.y - c.y);
    const next = within ? d : s.stand;
    const path = pathOf(within ? [{ x: from.x, y: from.y }, d, s.stand] : [{ x: from.x, y: from.y }, s.stand]);
    const out = Math.atan2(next.x - from.x, next.y - from.y);
    if (k < SCAN.cutTurn) {
      const q = smooth(k / SCAN.cutTurn);
      const f = standing(from.x, from.y, from.heading + Math.atan2(Math.sin(out - from.heading), Math.cos(out - from.heading)) * q, t);
      return tuck(lift(s, shuffle(f, q)));
    }
    return tuck(lift(s, easedWalk(path, (k - SCAN.cutTurn) / (1 - SCAN.cutTurn), cutSeconds({ exit: SCAN.exit }) * (1 - SCAN.cutTurn), t)));
  }
  if (k < SCAN.release) {
    return blend(work, tuck(inside(s, t)), smooth(k / SCAN.walkOut));
  }
  if (k < SCAN.walkOut) {
    return blend(work, tuck(inside(s, t)), smooth(k / SCAN.walkOut));
  }
  const path = pathOf([s.pose, door(s), s.stand]);
  const q = (k - SCAN.walkOut) / (1 - SCAN.walkOut);
  const f = lift(s, easedWalk(path, q, (info.cut ? cutSeconds({ exit: SCAN.exit }) : SCAN.exit) * (1 - SCAN.walkOut), t));
  return blend(tuck(f), f, smooth((q - 0.6) / 0.4));
}

function glassPoint(s: Spot, y: number, r = SCAN.glassR, sign = faceSign(s)): Vec3 {
  const a = sign * SCAN.glassAngle;
  return s.model(Math.sin(a) * r, y - STEP_UP, Math.cos(a) * r);
}

function facePose(s: Spot, f: Frame, t: number): Frame {
  const L = SCAN.face;
  const near = num(t, [
    [0, 0.35],
    [0.5, 1],
    [2.6, 1],
    [L, 0.35],
  ]);
  const side = camSide(s.poseLook);
  const sg = side === "R" ? -1 : 1;
  nudge(f.body, "spine", 0.08 * near, 0.18 * near * sg, -0.05 * near * sg);
  nudge(f.body, "chest", 0.08 * near, 0.14 * near * sg, -0.05 * near * sg);
  f.hands[side] = reach(glassPoint(s, 1.42 + 0.02 * near, SCAN.glassR - SCAN.palm), side, { w: near, elbow: [-sg, -0.8, -0.4], wrist: [0, 0, -0.4 * sg] });
  f.look = { p: glassPoint(s, SCAN.faceY + 0.02 * Math.sin(t * 2.2), 0.6), w: 1 };
  return f;
}

function bodyPose(_s: Spot, f: Frame, t: number): Frame {
  const breathe = 0.015 * Math.sin((t / SCAN.body) * Math.PI * 2);
  f.hands.L = reach(body(f, [0.31, 0.94 + breathe, 0.12]), "L", { elbow: [0.4, -0.2, -1], wrist: [0, 0, -0.3] });
  f.hands.R = reach(body(f, [-0.31, 0.94 + breathe, 0.12]), "R", { elbow: [-0.4, -0.2, -1], wrist: [0, 0, 0.3] });
  const y = ringY(t);
  f.look = { p: body(f, [0, 1.5 + 0.1 * clamp01((y - 1.2) / 0.8), 0.9]), w: 0.7 };
  return f;
}

export function ringY(t: number): number {
  const k = ramp(t, 0.3, 2.4);
  const back = ramp(t, 2.4, SCAN.body);
  return SCAN.ringTop + (SCAN.ringBottom - SCAN.ringTop) * k * (1 - back);
}

function cabinTool(id: string, loop: number, pose: (s: Spot, f: Frame, t: number) => Frame) {
  return tool({
    id,
    item: "scan_cabin",
    loop,
    enter: SCAN.enter,
    exit: SCAN.exit,
    exitBlend: SCAN.exitBlend,
    allow: [
      { body: /^foot\./, part: /^(cabin\.base|cabin\.pad)$/ },
      { body: /^hand\.[LR]$/, part: /^cabin\.glass$/ },
    ],
    pose: (_ctx, s, f, t) => {
      f.rootY = STEP_UP;
      return pose(s, f, t);
    },
    enterFrame: (_ctx, s, t, k) => enterCabin(s, t, k, pose(s, inside(s, 0), 0)),
    exitFrame: (_ctx, s, t, k, info) => exitCabin(s, t, k, info, pose(s, inside(s, 0), 0)),
  });
}

const seeOwnFace = cabinTool("see_own_face", SCAN.face, facePose);
const seeOwnBody = cabinTool("see_own_body", SCAN.body, bodyPose);

function scanFx(live: Live) {
  const ring = live.part("glow.scan");
  const baseRingY = ring ? ring.position.y : CABIN.ringY;
  const glow = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.02, 10, 48), fxMat("#59d6e8", 2.6, 0.9));
  glow.rotation.x = Math.PI / 2;
  glow.name = "fx.scan.ring";
  live.overlay.add(glow);
  const sheet = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.08, 40, 1, true), fxMat("#22d3ee", 1.4, 0.45));
  sheet.name = "fx.scan.sheet";
  (sheet.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  live.overlay.add(sheet);
  const line = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.022, 0.014), fxMat("#22d3ee", 4.5, 0.8));
  line.name = "fx.scan.line";
  live.overlay.add(line);
  const lineSign = (() => {
    try {
      return faceSign(spot(live.id));
    } catch {
      return -1;
    }
  })();
  const lineA = lineSign * SCAN.glassAngle;
  line.rotation.y = lineA;
  const sx = live.place.w / 2 - 0.12;
  const sz = live.place.d / 2 - 0.08 + 0.0165;
  const face = new THREE.Group();
  face.name = "fx.screen.face";
  face.position.set(sx, SCAN.screen.y, sz);
  const ink = fxMat("#22d3ee", 2.4);
  const outline = new THREE.Mesh(new THREE.RingGeometry(0.044, 0.053, 28), ink);
  const eyes = [-1, 1].map((k) => {
    const e = new THREE.Mesh(new THREE.CircleGeometry(0.0075, 12), ink);
    e.position.set(k * 0.017, 0.012, 0.001);
    return e;
  });
  const smile = new THREE.Mesh(new THREE.RingGeometry(0.017, 0.023, 20, 1, Math.PI * 1.15, Math.PI * 0.7), ink);
  smile.position.set(0, -0.003, 0.001);
  const hair = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.016), ink);
  hair.position.set(0, 0.042, 0.001);
  face.add(outline, ...eyes, smile, hair);
  for (const c of face.children) c.name = "fx.screen.face";
  live.overlay.add(face);
  const bars = Array.from({ length: 5 }, (_, i) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.1 - i * 0.012, 0.006, 0.002), fxMat("#59d6e8", 1.8));
    b.position.set(sx + 0.005, SCAN.screen.y - 0.05 + i * 0.012, sz);
    b.name = "fx.screen.bar";
    live.overlay.add(b);
    return b;
  });
  const veils = [...live.parts("cabin.shell"), ...live.parts("cabin.top"), ...live.parts("cabin.rim")];
  const veilBase = veils.map((o) => ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity);
  return (st: FxState) => {
    const clear = st.move && (st.move === "see_own_face" || st.move === "see_own_body") ? st.lit : 0;
    veils.forEach((o, i) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const target = Math.min(veilBase[i], SCAN.veil);
      mat.transparent = true;
      mat.opacity = veilBase[i] + (target - veilBase[i]) * clear;
      mat.depthWrite = mat.opacity > 0.99;
    });
    glow.visible = sheet.visible = line.visible = face.visible = false;
    for (const b of bars) b.visible = false;
    if (ring) ring.position.y = baseRingY;
    const on = effect(st);
    if (!st.move || st.phase === "idle" || on <= 0) return;
    const t = st.phase === "loop" ? st.t : 0;
    if (st.move === "see_own_body") {
      const y = st.phase === "loop" ? ringY(t) : SCAN.ringTop;
      if (ring) ring.position.y = y;
      glow.visible = sheet.visible = true;
      glow.position.y = sheet.position.y = y;
      const bright = st.phase === "loop" ? 1 - 0.6 * ramp(t, 2.4, 2.6) * (1 - ramp(t, 2.8, SCAN.body)) : 0.5;
      fade(glow, on * bright);
      fade(sheet, on * bright * 0.6);
      bars.forEach((b, i) => {
        b.visible = true;
        fade(b, on * clamp01((SCAN.ringTop - y) / (SCAN.ringTop - SCAN.ringBottom) * 5 - i));
      });
      return;
    }
    if (st.move === "see_own_face") {
      const sweep = st.phase === "loop" ? bump(t, 0.6, 2.4, 1.2) : 0;
      if (sweep > 0) {
        line.visible = true;
        const y = SCAN.faceY - 0.14 + 0.3 * (0.5 - 0.5 * Math.cos(((t - 0.6) / 1.8) * Math.PI * 2));
        const r = SCAN.glassR + 0.005;
        line.position.set(Math.sin(lineA) * r, y, Math.cos(lineA) * r);
        fade(line, sweep * on);
      }
      const shown = st.phase === "loop" ? ramp(t, 1.4, 1.9) * (1 - ramp(t, 2.9, SCAN.face)) : 0;
      if (shown > 0) {
        face.visible = true;
        face.scale.setScalar(0.7 + 0.3 * shown);
        fade(face, shown * on);
      }
    }
  };
}

export const SCAN_KIT: Kit = { kind: "scan_cabin", moves: [seeOwnFace, seeOwnBody], fx: scanFx };
