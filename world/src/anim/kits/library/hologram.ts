import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { PEDESTAL_HEIGHT } from "../../../items/library";
import type { Placement } from "../../../items/spec";
import type { Frame, Hand } from "../../frame";
import { headingOf } from "../../path";
import { leanBody } from "../../stance";
import { bump, clamp01, num, ramp, smooth, standing, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { camSide, effect, glide, hinge, modelPoint, palmLocal, reach, tool } from "./common";
import { forwardOf } from "../../../layout";
import { ISO } from "../../../scene/camera";

export const HOLO = {
  find: 3.2,
  read: 3.8,
  speaker: 3.0,
  update: 2.8,
  faces: 7,
  facesY: 1.3,
  facesR: 0.36,
  card: { w: 0.2, h: 0.25 },
  idleSpin: 0.5,
  findTurns: 3,
  spinFrom: 0.6,
  spinFor: 1.6,
  pickFrom: 2.05,
  pickPush: 0.08,
  pickGrow: 0.3,
  walkR: 0.85,
  walkTurn: 0.5,
  arc: 0.55,
  frames: 6,
  frameR: 1.12,
  frameY: 1.36,
  frameSpin: 0.45,
  frame: { w: 0.26, h: 0.2 },
  palm: { y: PEDESTAL_HEIGHT - 0.02, z: 0.3, tilt: 0.35, rise: 0.28, out: 0.1, tiltUp: 0.25, top: 0.0135 },
  speakerForward: 0.09,
  speakerLean: 0.5,
  updateForward: 0.2,
  fill: { from: 0.92, to: 1.56 },
  chest: { y: 1.1, z: 0.14 },
  personScale: 1.55,
  figure: 0.8,
  fillColor: "#f472b6",
  chipColor: "#fbbf24",
  pickColor: "#fbbf24",
  blurColor: "#c4b5fd",
  cardColors: ["#22d3ee", "#8b6cff", "#f472b6", "#c4b5fd", "#34d399", "#22d3ee", "#8b6cff"],
  frameColors: ["#22d3ee", "#8b6cff", "#f472b6", "#34d399", "#fbbf24", "#c4b5fd"],
};

type Side = "L" | "R";

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

function sideOf(s: Spot): { side: Side; sx: number } {
  const side = camSide(s.poseLook);
  return { side, sx: side === "R" ? 1 : -1 };
}

function grip(s: Spot, p: Vec3, extra: Partial<Hand> = {}): { side: Side; hand: Hand } {
  const { side, sx } = sideOf(s);
  const e = { ...extra };
  if (sx < 0) {
    if (e.elbow) e.elbow = [-e.elbow[0], e.elbow[1], e.elbow[2]];
    if (e.wrist) e.wrist = [e.wrist[0], -e.wrist[1], -e.wrist[2]];
    if (e.twist !== undefined) e.twist = -e.twist;
  }
  return { side, hand: reach(m(s, p[0] * sx, p[1], p[2]), side, e) };
}

function put(f: Frame, s: Spot, p: Vec3, extra: Partial<Hand> = {}): Frame {
  const g = grip(s, p, extra);
  f.hands[g.side] = g.hand;
  return f;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function camAngle(place: Pick<Placement, "yaw">): number {
  const c = Math.cos(place.yaw);
  const sn = Math.sin(place.yaw);
  const x = Math.SQRT1_2;
  return Math.atan2(x * c - x * sn, x * sn + x * c);
}

export function pickAim(place: Pick<Placement, "yaw">): number {
  return wrap(camAngle(place)) * 0.45;
}

function findHand(t: number): Vec3 {
  return vec(t, [
    [0, [0.18, 1.0, 0.62]],
    [0.35, [0.34, 1.36, 0.58]],
    [0.75, [-0.2, 1.3, 0.58]],
    [1.2, [-0.06, 1.12, 0.64]],
    [2.3, [0.12, 1.03, 0.66]],
    [HOLO.find, [0.18, 1.0, 0.62]],
  ]);
}

export function faceAngle(t: number): number {
  const total = HOLO.findTurns * Math.PI * 2;
  const k = clamp01((t - HOLO.spinFrom) / HOLO.spinFor);
  return total * (1 - Math.pow(1 - k, 3));
}

export function faceSpeed(t: number): number {
  const total = HOLO.findTurns * Math.PI * 2;
  const k = clamp01((t - HOLO.spinFrom) / HOLO.spinFor);
  return k <= 0 || k >= 1 ? 0 : (3 * total * Math.pow(1 - k, 2)) / HOLO.spinFor;
}

export function pickLevel(t: number): number {
  return bump(t, HOLO.pickFrom, HOLO.find, 0.7);
}

const findPeople = tool({
  id: "find_people",
  item: "hologram",
  loop: HOLO.find,
  offset: { right: 0, forward: 0.06 },
  pose(_ctx, s, f, t) {
    f.body = leanBody(f.body, 0.15);
    put(f, s, findHand(t), { elbow: [-1, -0.7, -0.3], wrist: [0, 0, 0.3 * bump(t, 0.3, 0.9)] });
    const a = pickAim(s.place);
    const pick: Vec3 = [Math.sin(a) * HOLO.facesR, HOLO.facesY, Math.cos(a) * HOLO.facesR];
    const k = ramp(t, 1.6, 2.2) * (1 - ramp(t, 2.9, HOLO.find));
    f.look = { p: m(s, pick[0] * k, HOLO.facesY + 0.02 * k, HOLO.facesR * (1 - k) + pick[2] * k), w: 1 };
    return f;
  },
});

type Seg = { t0: number; t1: number; a0: number; a1: number };

const READ_SEGS: Seg[] = [
  { t0: 0.15, t1: 1.0, a0: 0, a1: HOLO.arc },
  { t0: 1.45, t1: 2.75, a0: HOLO.arc, a1: -HOLO.arc },
  { t0: 3.0, t1: 3.65, a0: -HOLO.arc, a1: 0 },
];

function arcPoint(s: Spot, a: number): { x: number; y: number } {
  const p = m(s, Math.sin(a) * HOLO.walkR, 0, Math.cos(a) * HOLO.walkR);
  return { x: p[0], y: p[2] };
}

function toCenter(s: Spot, a: number): number {
  const p = arcPoint(s, a);
  const c = m(s, 0, 0, 0);
  return headingOf(c[0] - p.x, c[2] - p.y);
}

export function readAngle(t: number): number {
  for (const g of READ_SEGS) if (t >= g.t0 && t <= g.t1) return g.a0 + (g.a1 - g.a0) * smooth((t - g.t0) / (g.t1 - g.t0));
  let a = READ_SEGS[0].a0;
  for (const g of READ_SEGS) if (t > g.t1) a = g.a1;
  return a;
}

function readFrame(s: Spot, t: number): Frame {
  const seg = READ_SEGS.find((g) => t > g.t0 && t < g.t1);
  if (seg) {
    const dir = Math.sign(seg.a1 - seg.a0);
    return glide(
      {
        length: Math.abs(seg.a1 - seg.a0) * HOLO.walkR,
        at: (k) => arcPoint(s, seg.a0 + (seg.a1 - seg.a0) * k),
        heading: (k) => toCenter(s, seg.a0 + (seg.a1 - seg.a0) * k) - dir * HOLO.walkTurn * Math.sin(Math.PI * k),
      },
      (t - seg.t0) / (seg.t1 - seg.t0),
      seg.t1 - seg.t0,
      t,
    );
  }
  const a = readAngle(t);
  const p = arcPoint(s, a);
  return standing(p.x, p.y, toCenter(s, a), t);
}

const readPerson = tool({
  id: "read_person",
  item: "hologram",
  loop: HOLO.read,
  facing: "item",
  pose(_ctx, s, _f, t) {
    const w = readFrame(s, t);
    const a = readAngle(t);
    const pause = t > READ_SEGS[0].t1 && t < READ_SEGS[1].t0 ? 1 : t > READ_SEGS[1].t1 && t < READ_SEGS[2].t0 ? 1 : 0;
    const side = a + (pause ? 0.5 * Math.sign(a) : 0);
    w.look = { p: m(s, Math.sin(side) * 0.5, 1.45 - 0.05 * pause, Math.cos(side) * 0.5), w: 0.9 };
    return w;
  },
});

export function padRise(st: Pick<FxState, "phase" | "k" | "cut">): number {
  if (st.phase === "enter") return ramp(st.k, 0.05, 0.6);
  if (st.phase === "loop") return 1;
  if (st.phase === "exit") return 1 - ramp(st.k, st.cut ? 0.25 : 0.35, 1);
  return 0;
}

export function padPose(rise: number): { y: number; z: number; tilt: number } {
  const P = HOLO.palm;
  const k = smooth(rise);
  return { y: P.y + P.rise * k, z: P.z + P.out * k, tilt: P.tilt + P.tiltUp * k };
}

function padTop(rise: number, lift: number): Vec3 {
  const p = padPose(rise);
  const n: Vec3 = [0, Math.cos(p.tilt), Math.sin(p.tilt)];
  const top = HOLO.palm.top + lift;
  return [0, p.y + n[1] * top, p.z + n[2] * top];
}

const speakerSet = tool({
  id: "speaker_set",
  item: "hologram",
  loop: HOLO.speaker,
  offset: { right: 0, forward: HOLO.speakerForward },
  approach: { lift: 0.16, back: 0.12, split: 0.55 },
  allow: [{ body: /^hand\.[LR]$/, part: /^(holo\.pad|holo\.pedestal|glow\.palm|glow\.finger)$/ }],
  pose(_ctx, s, f, t) {
    hinge(f, HOLO.speakerLean);
    const press = 0.006 * Math.sin((t / HOLO.speaker) * Math.PI * 2);
    const top = padTop(1, 0.03 + press);
    put(f, s, [0.05, top[1], top[2] + 0.01], { elbow: [-0.7, -0.8, -0.3], twist: 0.15, wrist: [0.7, 0, 0.1] });
    const fillY = HOLO.fill.from + (HOLO.fill.to - HOLO.fill.from) * ramp(t, 0.5, 2.0);
    f.look = { p: m(s, 0, num(t, [[0, 1.02], [0.5, 1.02], [2.0, fillY], [2.6, fillY], [HOLO.speaker, 1.02]]), 0.04), w: 1 };
    return f;
  },
});

function chipPath(t: number): { p: Vec3; inHand: boolean; sink: number } {
  const p = vec(t, [
    [0, [0.16, 1.02, 0.58]],
    [0.45, [0.18, 1.15, 0.54]],
    [1.2, [0.05, HOLO.chest.y, HOLO.chest.z + 0.1]],
    [1.5, [0.05, HOLO.chest.y, HOLO.chest.z + 0.1]],
    [2.2, [0.18, 1.04, 0.54]],
    [HOLO.update, [0.16, 1.02, 0.58]],
  ]);
  return { p, inHand: t < 1.4, sink: ramp(t, 1.4, 2.2) };
}

const personUpdate = tool({
  id: "person_update",
  item: "hologram",
  loop: HOLO.update,
  offset: { right: 0, forward: HOLO.updateForward },
  pose(_ctx, s, f, t) {
    hinge(f, 0.35);
    const c = chipPath(t);
    put(f, s, c.p, { elbow: [-1, -0.8, -0.2], twist: -0.9, wrist: [0.3, 0, 0] });
    const at = c.inHand ? m(s, c.p[0] * sideOf(s).sx, c.p[1], c.p[2]) : m(s, 0, HOLO.chest.y + 0.05, HOLO.chest.z);
    f.look = { p: [at[0], at[1], at[2]], w: 1 };
    return f;
  },
});

function frameAt(time: number, i: number): { x: number; z: number; a: number } {
  const a = time * HOLO.frameSpin + (i / HOLO.frames) * Math.PI * 2;
  return { x: Math.sin(a) * HOLO.frameR, z: Math.cos(a) * HOLO.frameR, a };
}

function holoMat(color: string, glow: number, opacity: number): THREE.MeshStandardMaterial {
  const m2 = fxMat(color, glow, opacity);
  m2.side = THREE.DoubleSide;
  m2.depthWrite = false;
  return m2;
}

function slices(x: number, y0: number, y1: number, w0: number, w1: number, d: number, rz = 0): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const n = Math.max(1, Math.round((y1 - y0) / 0.032));
  for (let i = 0; i < n; i++) {
    const k = n === 1 ? 0 : i / (n - 1);
    const y = y0 + ((y1 - y0) * (i + 0.5)) / n;
    const g = new THREE.BoxGeometry(w0 + (w1 - w0) * k, 0.022, d);
    g.rotateZ(rz);
    g.translate(x - Math.sin(rz) * (y - (y0 + y1) / 2), y, 0);
    out.push(g);
  }
  return out;
}

function person(): THREE.Group {
  const g = new THREE.Group();
  g.name = "fx.person";
  const body = mergeGeometries([
    ...slices(0, 0.9, 1.02, 0.12, 0.12, 0.13),
    ...slices(0, 0.86, 0.9, 0.06, 0.06, 0.06),
    ...slices(0, 0.53, 0.8, 0.2, 0.24, 0.12),
    ...slices(0, 0.4, 0.53, 0.17, 0.19, 0.11),
    ...[-1, 1].flatMap((sx) => [...slices(sx * 0.05, 0.02, 0.4, 0.07, 0.075, 0.08), ...slices(sx * 0.155, 0.48, 0.79, 0.055, 0.06, 0.07, sx * 0.1)]),
  ])!;
  const shoulders = mergeGeometries([...slices(0, 0.8, 0.87, 0.34, 0.3, 0.14)])!;
  for (const geo of [body, shoulders]) geo.scale(HOLO.figure, HOLO.figure, HOLO.figure);
  for (const [geo, color] of [[body, "#22d3ee"], [shoulders, "#8b6cff"]] as const) {
    const o = new THREE.Mesh(geo, fxMat(color, 0.9, 0.95));
    o.name = "fx.person.part";
    g.add(o);
  }
  return g;
}

function faceCard(color: string, i: number): THREE.Group {
  const g = new THREE.Group();
  g.name = "fx.card";
  const C = HOLO.card;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(C.w, C.h), holoMat(color, 1.5, 0.75));
  plate.name = "fx.card.plate";
  const ink = holoMat("#07070b", 0, 0.85);
  const head = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), ink);
  head.position.set(0, 0.03, 0.002);
  const body = new THREE.Mesh(new THREE.CircleGeometry(0.075, 24, 0, Math.PI), ink);
  body.position.set(0, -0.11, 0.002);
  const hair = new THREE.Mesh(new THREE.PlaneGeometry(0.1 - 0.02 * (i % 3), 0.03 + 0.01 * (i % 2)), ink);
  hair.position.set(0, 0.07, 0.002);
  for (const o of [head, body, hair]) o.name = "fx.card.ink";
  g.add(plate, head, body, hair);
  return g;
}

function hologramFx(live: Live) {
  const faces = live.part("fx.faces");
  const small = ["fx.torso", "fx.shoulders", "fx.neck", "fx.head"].map((n) => live.part(n)).filter((o): o is THREE.Object3D => !!o);
  const pad = live.part("holo.palm");
  const ring = new THREE.Group();
  ring.name = "fx.faces.spin";
  ring.position.set(0, HOLO.facesY, 0);
  live.overlay.add(ring);
  const step = (Math.PI * 2) / HOLO.faces;
  const cards = Array.from({ length: HOLO.faces }, (_, i) => {
    const c = faceCard(HOLO.cardColors[i % HOLO.cardColors.length], i);
    const a = i * step;
    c.position.set(Math.sin(a) * HOLO.facesR, 0, Math.cos(a) * HOLO.facesR);
    c.rotation.y = a;
    ring.add(c);
    return c;
  });
  const frameMat = holoMat(HOLO.pickColor, 2.6, 0.95);
  const pickFrame = new THREE.Group();
  pickFrame.name = "fx.face.pick";
  const C = HOLO.card;
  for (const [w, h, x, y] of [
    [C.w + 0.04, 0.02, 0, C.h / 2 + 0.01],
    [C.w + 0.04, 0.02, 0, -C.h / 2 - 0.01],
    [0.02, C.h, C.w / 2 + 0.01, 0],
    [0.02, C.h, -C.w / 2 - 0.01, 0],
  ]) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), frameMat);
    o.position.set(x, y, 0.004);
    o.name = "fx.face.pick";
    pickFrame.add(o);
  }
  cards[0].add(pickFrame);
  const blur = new THREE.Mesh(new THREE.CylinderGeometry(HOLO.facesR, HOLO.facesR, C.h, 48, 1, true), holoMat(HOLO.blurColor, 1.6, 0.55));
  blur.name = "fx.faces.blur";
  ring.add(blur);
  const full = person();
  live.overlay.add(full);
  const frames = Array.from({ length: HOLO.frames }, (_, i) => {
    const g = new THREE.Group();
    g.name = "fx.memory";
    const o = new THREE.Mesh(new THREE.PlaneGeometry(HOLO.frame.w, HOLO.frame.h), holoMat(HOLO.frameColors[i % HOLO.frameColors.length], 1.6, 0.85));
    o.name = "fx.memory.plate";
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(HOLO.frame.w * 0.8, 0.012), holoMat("#ffffff", 2, 0.8));
    edge.position.set(0, -HOLO.frame.h / 2 + 0.03, 0.002);
    edge.name = "fx.memory.line";
    g.add(o, edge);
    live.overlay.add(g);
    return g;
  });
  const fill = small.map((o) => {
    const c = (o as THREE.Mesh).clone();
    c.material = holoMat(HOLO.fillColor, 2.2, 0.9);
    c.name = "fx.fill";
    c.scale.multiplyScalar(1.05);
    live.overlay.add(c);
    return c;
  });
  const line = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.008, 8, 32), fxMat(HOLO.fillColor, 3));
  line.rotation.x = Math.PI / 2;
  line.name = "fx.fill.line";
  live.overlay.add(line);
  const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1, 0.04), new THREE.MeshStandardMaterial({ color: "#d6dce4", metalness: 0.6, roughness: 0.3 }));
  stalk.name = "fx.palm.stalk";
  live.overlay.add(stalk);
  const chip = new THREE.Group();
  chip.name = "fx.chip";
  const chipBody = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.085, 0.018), fxMat(HOLO.chipColor, 2.8));
  chipBody.name = "fx.chip";
  chip.add(chipBody);
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.09 - i * 0.02, 0.008, 0.004), fxMat("#07070b", 0));
    l.position.set(-0.01 * i, 0.022 - i * 0.02, 0.011);
    l.name = "fx.chip";
    chip.add(l);
  }
  live.overlay.add(chip);
  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.04, 0.058, 28), holoMat(HOLO.chipColor, 2.4, 0.85));
  ripple.name = "fx.ripple";
  live.overlay.add(ripple);
  const aim = pickAim(live.place);
  const cam = wrap(camAngle(live.place));
  const padBase = pad ? { y: pad.position.y, z: pad.position.z, rx: pad.rotation.x } : null;
  const setPad = (rise: number) => {
    if (!pad || !padBase) return;
    const p = padPose(rise);
    pad.position.y = padBase.y + (p.y - HOLO.palm.y);
    pad.position.z = padBase.z + (p.z - HOLO.palm.z);
    pad.rotation.x = padBase.rx + (p.tilt - HOLO.palm.tilt);
    stalk.visible = rise > 0.01;
    const h = Math.max(0.01, pad.position.y - (PEDESTAL_HEIGHT - 0.1));
    stalk.scale.y = h;
    stalk.position.set(0, PEDESTAL_HEIGHT - 0.1 + h / 2, pad.position.z - 0.02);
  };
  return (st: FxState) => {
    ring.visible = full.visible = line.visible = chip.visible = ripple.visible = false;
    for (const f of frames) f.visible = false;
    for (const f of fill) f.visible = false;
    for (const o of small) o.visible = true;
    const idle = st.time * HOLO.idleSpin;
    if (faces) {
      faces.rotation.y = idle;
      fade(faces, 1);
    }
    setPad(st.move === "speaker_set" ? padRise(st) : 0);
    const on = effect(st);
    if (!st.move || st.phase === "idle") return;
    const t = st.phase === "loop" ? st.t : 0;
    if (st.move === "find_people") {
      const stopT = st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : HOLO.find;
      let rot = aim;
      if (st.phase === "enter") rot = idle + wrap(aim - idle) * ramp(st.k, 0.1, 1);
      else if (st.phase === "loop") rot = aim + faceAngle(t);
      else {
        const from = aim + faceAngle(stopT);
        rot = from + wrap(idle - from) * ramp(st.k, 0, 1);
      }
      ring.visible = on > 0.01;
      ring.rotation.y = rot;
      fade(ring, on);
      if (faces) fade(faces, 1 - on);
      const speed = st.phase === "loop" ? faceSpeed(t) : 0;
      const max = (3 * HOLO.findTurns * Math.PI * 2) / HOLO.spinFor;
      fade(blur, on * Math.min(1, (speed / max) * 1.8));
      const pick = st.phase === "loop" ? pickLevel(t) : 0;
      cards.forEach((c, i) => {
        const a = i * step;
        const k = i === 0 ? pick : 0;
        c.position.set(Math.sin(a) * (HOLO.facesR + HOLO.pickPush * k), 0.02 * k, Math.cos(a) * (HOLO.facesR + HOLO.pickPush * k));
        c.rotation.y = a + k * wrap(cam - aim) * 0.6;
        c.scale.setScalar(1 + HOLO.pickGrow * k);
        fade(c, on * (i === 0 || pick <= 0 ? 1 : 1 - 0.55 * pick));
      });
      fade(pickFrame, on * pick);
      return;
    }
    if (st.move === "read_person") {
      const grow = st.phase === "loop" ? 1 : on;
      for (const o of small) o.visible = grow < 0.5;
      full.visible = true;
      full.position.set(0, PEDESTAL_HEIGHT + 0.03, 0);
      full.scale.setScalar(0.6 + (HOLO.personScale - 0.6) * grow);
      full.rotation.y = Math.sin(st.time * 0.6) * 0.3;
      fade(full, Math.max(0.2, grow));
      if (faces) fade(faces, 1 - on);
      const eye = faceRay(live.place, st);
      frames.forEach((o, i) => {
        const p = frameAt(st.time, i);
        o.position.set(p.x, HOLO.frameY + 0.12 * Math.sin(st.time * 1.3 + i), p.z);
        o.rotation.y = p.a;
        fade(o, on * clear(eye, o.position));
      });
      return;
    }
    const frozen = st.phase === "loop" ? st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : null;
    const tail = st.phase === "loop" ? 1 : st.phase === "exit" ? 1 - ramp(st.k, 0, 0.6) : 0;
    if (st.move === "speaker_set") {
      if (frozen === null) return;
      const level = ramp(frozen, 0.5, 2.0);
      const gone = 1 - ramp(frozen, 2.6, HOLO.speaker);
      const y = HOLO.fill.from + (HOLO.fill.to - HOLO.fill.from) * level;
      fill.forEach((o, i) => {
        const src = small[i];
        o.position.copy(src.position);
        o.rotation.copy(src.rotation);
        const mat = o.material as THREE.MeshStandardMaterial;
        mat.color.set(HOLO.fillColor);
        mat.emissive.set(HOLO.fillColor);
        fade(o, ramp(y, src.position.y - 0.12, src.position.y + 0.05) * gone * tail);
      });
      line.visible = level > 0 && level < 1;
      line.position.set(0, y, 0);
      fade(line, tail * bump(level, 0, 1, 0.8));
      return;
    }
    if (st.move === "person_update") {
      if (frozen === null) return;
      const palm = palmLocal(live.place, st, camSide(headingOfPlace(live.place)));
      const c = chipPath(frozen);
      const seat = new THREE.Vector3(0.02, HOLO.chest.y, HOLO.chest.z + 0.03);
      const inHand = c.inHand && (st.phase === "loop" || frozen < 1.2);
      if (inHand && !palm) return;
      chip.visible = true;
      if (inHand && palm) chip.position.copy(palm).add(new THREE.Vector3(0, 0.05, 0));
      else chip.position.copy(seat).add(new THREE.Vector3(0, 0, -0.12 * c.sink));
      chip.rotation.set(inHand ? -0.3 : 0, 0, 0.15);
      chip.scale.setScalar(1 - 0.5 * c.sink);
      fade(chip, ramp(frozen, 0, 0.3) * (1 - c.sink) * tail);
      const absorb = bump(c.sink, 0.05, 1, 0.3);
      fill.forEach((o, i) => {
        const src = small[i];
        o.position.copy(src.position);
        o.rotation.copy(src.rotation);
        const mat = o.material as THREE.MeshStandardMaterial;
        mat.color.set(HOLO.chipColor);
        mat.emissive.set(HOLO.chipColor);
        fade(o, absorb * 0.9 * tail);
      });
      ripple.visible = c.sink > 0 && c.sink < 1;
      ripple.position.copy(seat).add(new THREE.Vector3(0, 0, 0.01));
      ripple.scale.setScalar(1 + 3 * c.sink);
      fade(ripple, bump(c.sink, 0, 1) * tail);
    }
  };
}

function faceRay(place: Placement, st: FxState): { o: THREE.Vector3; d: THREE.Vector3 } | null {
  const a = st.actor;
  if (!a) return null;
  const f = forwardOf(a.heading);
  const o = modelPoint(place, new THREE.Vector3(a.x + f.x * 0.1, a.rootY + 1.55, a.y + f.y * 0.1));
  const c = Math.cos(place.yaw);
  const sn = Math.sin(place.yaw);
  return { o, d: new THREE.Vector3(ISO.x * c - ISO.z * sn, ISO.y, ISO.x * sn + ISO.z * c).normalize() };
}

function clear(eye: { o: THREE.Vector3; d: THREE.Vector3 } | null, p: THREE.Vector3): number {
  if (!eye) return 1;
  const v = p.clone().sub(eye.o);
  const along = v.dot(eye.d);
  if (along <= 0) return 1;
  const perp = v.sub(eye.d.clone().multiplyScalar(along)).length();
  return 0.25 + 0.75 * smooth((perp - 0.16) / 0.2);
}

function headingOfPlace(place: Pick<Placement, "yaw">): number {
  return place.yaw + Math.PI;
}

export const HOLOGRAM_KIT: Kit = { kind: "hologram", moves: [findPeople, readPerson, speakerSet, personUpdate], fx: hologramFx };
