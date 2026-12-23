import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { PEDESTAL_HEIGHT } from "../../../items/library";
import { ANKLE } from "../../ik";
import { headingOf } from "../../path";
import { leanBody } from "../../stance";
import { body, bump, num, ramp, standing, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { crouch, effect, palmLocal, reach, tool } from "./common";

export const HOLO = {
  find: 3.2,
  read: 3.6,
  speaker: 3.0,
  update: 2.8,
  stand: 0.88,
  faces: 7,
  facesY: 1.3,
  facesR: 0.3,
  idleSpin: 0.5,
  findTurns: 2,
  arc: 0.4,
  arcSteps: 4,
  stepLift: 0.06,
  frames: 6,
  frameR: 0.72,
  frameY: 1.32,
  palm: { y: PEDESTAL_HEIGHT - 0.02, z: 0.3, tilt: 0.35 },
  fill: { from: 0.92, to: 1.56 },
  chest: { y: 1.08, z: 0.13 },
  personScale: 1.55,
  fillColor: "#ff9f6b",
  chipColor: "#ffd45c",
  frameColors: ["#62bdf5", "#a985f5", "#ff9f6b", "#9be07a", "#ffd45c", "#7fb8ff"],
};

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

function findHand(t: number): Vec3 {
  return vec(t, [
    [0, [0.2, 1.05, 0.6]],
    [0.4, [0.36, 1.32, 0.46]],
    [0.75, [-0.16, 1.3, 0.5]],
    [1.3, [-0.1, 1.08, 0.6]],
    [2.4, [0.12, 1.05, 0.62]],
    [HOLO.find, [0.2, 1.05, 0.6]],
  ]);
}

export function faceAngle(t: number): number {
  const step = (Math.PI * 2) / HOLO.faces;
  const total = HOLO.findTurns * Math.PI * 2 + 2 * step;
  const k = Math.min(1, Math.max(0, (t - 0.55) / 1.65));
  return total * (1 - Math.pow(1 - k, 3));
}

const findPeople = tool({
  id: "find_people",
  item: "hologram",
  loop: HOLO.find,
  pose(_ctx, s, f, t) {
    const h = findHand(t);
    f.hands.R = reach(m(s, h[0], h[1], h[2]), "R", { elbow: [-1, -0.7, -0.3], wrist: [0, 0, 0.3 * bump(t, 0.3, 0.9)] });
    f.look = { p: m(s, 0, HOLO.facesY, HOLO.facesR), w: 1 };
    return f;
  },
});

function arcAngle(t: number): number {
  return HOLO.arc * Math.sin((t / HOLO.read) * Math.PI * 2);
}

const readPerson = tool({
  id: "read_person",
  item: "hologram",
  loop: HOLO.read,
  facing: "item",
  pose(_ctx, s, _f, t) {
    const a = arcAngle(t);
    const p = m(s, Math.sin(a) * HOLO.stand, 0, Math.cos(a) * HOLO.stand);
    const c = m(s, 0, 0, 0);
    const w = standing(p[0], p[2], headingOf(c[0] - p[0], c[2] - p[2]), t);
    const speed = Math.abs(Math.cos((t / HOLO.read) * Math.PI * 2));
    const ph = Math.sin((t / HOLO.read) * Math.PI * 2 * HOLO.arcSteps);
    for (const side of ["L", "R"] as const) {
      const foot = w.feet[side];
      if (foot) foot.p = [foot.p[0], ANKLE + HOLO.stepLift * Math.max(0, side === "L" ? ph : -ph) * speed, foot.p[2]];
    }
    const gaze = frameAt(t * 0.6 + 0.4, 1);
    w.look = { p: m(s, gaze.x * 0.6, 1.35, gaze.z * 0.6 + 0.2), w: 0.9 };
    return w;
  },
});

const speakerSet = tool({
  id: "speaker_set",
  item: "hologram",
  loop: HOLO.speaker,
  offset: { right: 0.06, forward: 0.24 },
  approach: { lift: 0.2, back: 0.12, split: 0.55, only: "R" },
  allow: [{ body: /^hand\.R$/, part: /^(holo\.pad|holo\.pedestal|glow\.palm|glow\.finger)$/ }],
  pose(_ctx, s, f, t) {
    f.body = leanBody(f.body, 1.15);
    crouch(f, 0.09);
    const press = 0.008 * Math.sin((t / HOLO.speaker) * Math.PI * 2);
    const pz = HOLO.palm.z + 0.035;
    f.hands.R = reach(m(s, 0.0, HOLO.palm.y + 0.065 + press, pz), "R", { elbow: [-0.6, -0.6, -0.4], twist: 0.2, wrist: [0.9, 0, 0.1] });
    f.hands.L = reach(body(f, [0.14, 0.76, 0.2]), "L", { elbow: [0.8, -0.4, -0.6], wrist: [0.5, 0, -0.3] });
    f.look = { p: m(s, 0, num(t, [[0, 1.0], [0.6, 1.0], [2.2, 1.45], [HOLO.speaker, 1.0]]), 0.05), w: 1 };
    return f;
  },
});

function chipPath(t: number): { p: Vec3; inHand: boolean; sink: number } {
  const p = vec(t, [
    [0, [0.12, 1.02, 0.56]],
    [0.45, [0.14, 1.12, 0.5]],
    [1.25, [0.02, HOLO.chest.y, HOLO.chest.z + 0.05]],
    [1.5, [0.02, HOLO.chest.y, HOLO.chest.z + 0.05]],
    [2.2, [0.16, 1.02, 0.52]],
    [HOLO.update, [0.12, 1.02, 0.56]],
  ]);
  return { p, inHand: t < 1.4, sink: ramp(t, 1.4, 2.2) };
}

const personUpdate = tool({
  id: "person_update",
  item: "hologram",
  loop: HOLO.update,
  offset: { right: 0, forward: 0.26 },
  pose(_ctx, s, f, t) {
    f.body = leanBody(f.body, 0.25);
    const c = chipPath(t);
    f.hands.R = reach(m(s, c.p[0], c.p[1], c.p[2]), "R", { elbow: [-1, -0.8, -0.2], twist: -0.6, wrist: [0.3, 0, 0] });
    f.look = { p: m(s, 0, HOLO.chest.y + 0.05, HOLO.chest.z), w: 1 };
    return f;
  },
});

function frameAt(t: number, i: number): { x: number; z: number; a: number } {
  const a = t * 0.9 + (i / HOLO.frames) * Math.PI * 2;
  return { x: Math.sin(a) * HOLO.frameR, z: Math.cos(a) * HOLO.frameR, a };
}

function holoMat(color: string, glow: number, opacity: number): THREE.MeshStandardMaterial {
  const m2 = fxMat(color, glow, opacity);
  m2.side = THREE.DoubleSide;
  m2.depthWrite = false;
  return m2;
}

function person(): THREE.Group {
  const g = new THREE.Group();
  g.name = "fx.person";
  const mat = holoMat("#59d6e8", 1.4, 0.4);
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.rotation.z = rz;
    o.name = "fx.person.part";
    g.add(o);
  };
  add(new THREE.SphereGeometry(0.075, 18, 12), 0, 0.92);
  add(new THREE.CylinderGeometry(0.1, 0.085, 0.3, 16), 0, 0.68);
  add(new THREE.CylinderGeometry(0.085, 0.07, 0.16, 16), 0, 0.46);
  for (const sx of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.03, 0.3, 4, 10), sx * 0.14, 0.62, 0, sx * 0.12);
    add(new THREE.CapsuleGeometry(0.038, 0.36, 4, 10), sx * 0.05, 0.2);
  }
  return g;
}

function hologramFx(live: Live) {
  const faces = live.part("fx.faces");
  const small = ["fx.torso", "fx.shoulders", "fx.neck", "fx.head"].map((n) => live.part(n)).filter((o): o is THREE.Object3D => !!o);
  const highlight = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.15), holoMat("#ffd45c", 2.2, 0.55));
  highlight.name = "fx.face.pick";
  live.overlay.add(highlight);
  const full = person();
  live.overlay.add(full);
  const frames = Array.from({ length: HOLO.frames }, (_, i) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.15), holoMat(HOLO.frameColors[i % HOLO.frameColors.length], 1.2, 0.55));
    o.name = "fx.memory";
    live.overlay.add(o);
    return o;
  });
  const fill = small.map((o) => {
    const c = (o as THREE.Mesh).clone();
    c.material = holoMat(HOLO.fillColor, 1.8, 0.85);
    c.name = "fx.fill";
    c.scale.multiplyScalar(1.04);
    live.overlay.add(c);
    return c;
  });
  const line = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.006, 8, 32), fxMat(HOLO.fillColor, 2.6));
  line.rotation.x = Math.PI / 2;
  line.name = "fx.fill.line";
  live.overlay.add(line);
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.065, 0.014), fxMat(HOLO.chipColor, 2.8));
  chip.name = "fx.chip";
  live.overlay.add(chip);
  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.03, 0.045, 28), holoMat(HOLO.chipColor, 2.2, 0.8));
  ripple.name = "fx.ripple";
  live.overlay.add(ripple);
  const step = (Math.PI * 2) / HOLO.faces;
  return (st: FxState) => {
    highlight.visible = full.visible = line.visible = chip.visible = ripple.visible = false;
    for (const f of frames) f.visible = false;
    for (const f of fill) f.visible = false;
    for (const o of small) o.visible = true;
    const idle = st.time * HOLO.idleSpin;
    if (faces) faces.rotation.y = idle;
    const on = effect(st);
    if (!st.move || st.phase === "idle") return;
    const t = st.phase === "loop" ? st.t : 0;
    if (st.move === "find_people" && faces) {
      const snap = Math.round(idle / step) * step;
      if (st.phase === "enter") faces.rotation.y = idle + (snap - idle) * ramp(st.k, 0, 1);
      else if (st.phase === "loop") faces.rotation.y = snap + faceAngle(t);
      else faces.rotation.y = snap + faceAngle(HOLO.find) + ((idle - snap) % step) * ramp(st.k, 0, 1);
      const pick = st.phase === "loop" ? bump(t, 2.0, HOLO.find, 0.6) : 0;
      if (pick > 0) {
        highlight.visible = true;
        highlight.position.set(0, HOLO.facesY, HOLO.facesR + 0.012);
        highlight.scale.setScalar(1 + 0.15 * pick);
        fade(highlight, pick);
      }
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
      frames.forEach((o, i) => {
        const p = frameAt(st.time, i);
        o.visible = true;
        o.position.set(p.x, HOLO.frameY + 0.12 * Math.sin(st.time * 1.3 + i), p.z);
        o.rotation.y = p.a;
        fade(o, on * 0.95);
      });
      return;
    }
    if (st.move === "speaker_set") {
      const level = st.phase === "loop" ? ramp(t, 0.6, 2.2) : 0;
      const gone = st.phase === "loop" ? 1 - ramp(t, 2.6, HOLO.speaker) : 0;
      const y = HOLO.fill.from + (HOLO.fill.to - HOLO.fill.from) * level;
      fill.forEach((o, i) => {
        const src = small[i];
        o.position.copy(src.position);
        o.rotation.copy(src.rotation);
        o.visible = true;
        const mat = o.material as THREE.MeshStandardMaterial;
        mat.color.set(HOLO.fillColor);
        mat.emissive.set(HOLO.fillColor);
        fade(o, ramp(y, src.position.y - 0.12, src.position.y + 0.05) * gone * on);
      });
      line.visible = level > 0 && level < 1;
      line.position.set(0, y, 0);
      fade(line, on * bump(level, 0, 1, 0.8));
      return;
    }
    if (st.move === "person_update") {
      const c = chipPath(t);
      const palm = palmLocal(live.place, st, "R");
      if (st.phase === "loop" && palm) {
        chip.visible = true;
        if (c.inHand) chip.position.copy(palm).add(new THREE.Vector3(0, 0.04, 0));
        else chip.position.set(0.02, HOLO.chest.y, HOLO.chest.z + 0.05 - 0.12 * c.sink);
        chip.rotation.set(0, 0, 0.2);
        fade(chip, ramp(t, 0, 0.35) * (1 - c.sink));
        const absorb = bump(c.sink, 0.05, 1, 0.2);
        fill.forEach((o, i) => {
          const src = small[i];
          o.position.copy(src.position);
          o.rotation.copy(src.rotation);
          o.visible = absorb > 0.01;
          const mat = o.material as THREE.MeshStandardMaterial;
          mat.color.set(HOLO.chipColor);
          mat.emissive.set(HOLO.chipColor);
          fade(o, absorb * 0.9 * on);
        });
        ripple.visible = c.sink > 0 && c.sink < 1;
        ripple.position.set(0.02, HOLO.chest.y, HOLO.chest.z + 0.02);
        ripple.scale.setScalar(1 + 3 * c.sink);
        fade(ripple, bump(c.sink, 0, 1));
      }
    }
  };
}

export const HOLOGRAM_KIT: Kit = { kind: "hologram", moves: [findPeople, readPerson, speakerSet, personUpdate], fx: hologramFx };

