import * as THREE from "three";
import { CRYO_PLATFORM, CRYO_R } from "../../../items/private/bedroom";
import { toWorld as placeWorld } from "../../../items/place";
import type { Placement } from "../../../items/spec";
import { ISO } from "../../../scene/camera";
import { blend, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { CAMERA_HEADING, spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../types";
import { clamp01, near, pt, reachTo, seg, smooth, stand, step } from "./util";

export const CRYO = {
  floor: CRYO_PLATFORM + 0.065,
  dip: 0,
  climbTo: 0.14,
  reach: 2.5,
  arms: 0.3,
  edge: 0.8,
  inner: 0.1,
  turn: -0.18,
  ramp: [0.1, 0.6] as [number, number],
  inEnter: 4.4,
  inLoop: 4.0,
  inExit: 3.0,
  outEnter: 2.8,
  outLoop: 3.4,
  outExit: 2.2,
  inMarks: [0, 0.16, 0.28, 0.46, 0.6, 0.76, 1],
  exitMarks: [0, 0.2, 0.32, 0.66, 1],
  cutMarks: [0, 0.02, 0.03, 0.55, 1],
  outEnterMarks: [0, 0.14, 0.55, 1],
  outLoopMarks: [0, 1.4, 2.2, 3.4],
  outExitMarks: [0, 0.12, 0.26, 0.64, 1],
  outCutMarks: [0, 0.02, 0.03, 0.55, 1],
  fog: 0.36,
  frost: 0.24,
  glow: 1.5,
  backThin: 0.22,
  ice: "#5aa9ff",
  steam: 10,
};

type Geo = { s: Spot; edge: { x: number; y: number }; inner: { x: number; y: number }; out: number; inward: number; face: number };

export function doorTurn(place: Pick<Placement, "x" | "z" | "yaw">): number {
  const [ax, az] = placeWorld(place, 0, 0);
  const [bx, bz] = placeWorld(place, 1, 0);
  return (bx - ax) + (bz - az) > 0 ? -1 : 1;
}

function cryoGeo(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const d = doorTurn(s.place);
  const [cx, cz] = placeWorld(s.place, 0, 0);
  const [ox, oz] = placeWorld(s.place, -d, 1);
  const out = Math.atan2(ox - cx, oz - cz);
  const edge = pt(s.pose.x + Math.sin(out) * CRYO.edge, s.pose.y + Math.cos(out) * CRYO.edge);
  const inner = pt(s.pose.x + Math.sin(s.poseLook) * CRYO.inner, s.pose.y + Math.cos(s.poseLook) * CRYO.inner);
  return { s, edge, inner, out, inward: out + Math.PI, face: CAMERA_HEADING + CRYO.turn };
}

function climbStep(a: Frame, b: Frame, k: number, up: boolean): Frame {
  const f = step(a, { ...b, rootY: a.rootY }, k);
  const [r0, r1] = CRYO.ramp;
  const q = up ? smooth((k - r0) / (r1 - r0)) : 1 - smooth((k - (1 - r1)) / (r1 - r0));
  f.rootY = CRYO.floor * q;
  f.planted = true;
  return f;
}

function relaxed(g: Geo, t: number, heading = g.face): Frame {
  const f = stand(g.inner, heading, t, CRYO.floor);
  return f;
}

function frozen(g: Geo, t: number, k = 1): Frame {
  const f = relaxed(g, t);
  const q = smooth(clamp01(k));
  const y = CRYO.floor - CRYO.dip;
  reachTo(f, "L", near(f, -0.2 - 0.02 * q, 0.05 + 0.02 * q, y + 0.92), 1, { elbow: [1, -1, -0.2] });
  reachTo(f, "R", near(f, 0.2 + 0.02 * q, 0.05 + 0.02 * q, y + 0.92), 1, { elbow: [-1, -1, -0.2] });
  nudge(f.body, "neck", 0.04 * q);
  nudge(f.body, "head", 0.03 * q);
  f.lids = q;
  return f;
}

function stretching(g: Geo, t: number, k: number): Frame {
  const f = relaxed(g, t);
  const up = Math.sin(Math.PI * clamp01(k));
  const y = CRYO.floor - CRYO.dip;
  const a = up * CRYO.reach;
  const side = (s: number) => near(f, s * (0.2 - 0.06 * (1 - Math.cos(a))), 0.05 + 0.28 * Math.sin(a), y + 1.42 - 0.5 * Math.cos(a));
  reachTo(f, "L", side(-1), 1, { elbow: [0.4, -1 + up, -0.2 + 0.6 * up] });
  reachTo(f, "R", side(1), 1, { elbow: [-0.4, -1 + up, -0.2 + 0.6 * up] });
  nudge(f.body, "spine", -0.03 * up);
  nudge(f.body, "chest", -0.04 * up);
  return f;
}

function walkIn(g: Geo, t: number, k: number, seconds: number): Frame {
  void seconds;
  return step(stand(g.s.stand, g.s.look, t), stand(g.edge, g.inward, t), k);
}

function walkOut(g: Geo, t: number, k: number, seconds: number): Frame {
  void seconds;
  return step(stand(g.edge, g.out, t), stand(g.s.stand, g.s.look, t), k);
}

function turnIn(g: Geo, t: number, k: number, from: number, to: number): Frame {
  return step(relaxed(g, t, from), relaxed(g, t, to), k);
}

function leave(g: Geo, t: number, k: number, marks: number[], seconds: number, from: Frame): Frame {
  const q = seg(k, marks);
  const quick = marks[2] - marks[1] < 0.05;
  const inside = stand(g.inner, quick ? g.face : g.out, t, CRYO.floor);
  const base = q.i === 0 || (q.i === 1 && quick) ? relaxed(g, t) : q.i === 1 ? turnIn(g, t, q.k, g.face, g.out) : q.i === 2 ? climbStep(inside, stand(g.edge, g.out, t), q.k, false) : walkOut(g, t, q.k, seconds * (marks[4] - marks[3]));
  const w = Math.max(marks[2], CRYO.arms);
  return k < w ? blend(from, base, smooth(k / w)) : base;
}

function cryoInFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = cryoGeo(ctx);
  if (phase === "loop") return frozen(g, 0);
  const edgeIn = stand(g.edge, g.inward, t);
  const center = stand(pt(g.inner.x + Math.sin(g.out) * CRYO.climbTo, g.inner.y + Math.cos(g.out) * CRYO.climbTo), g.inward, t, CRYO.floor);
  if (phase === "enter") {
    const m = CRYO.inMarks;
    const q = seg(t / CRYO.inEnter, m);
    if (q.i === 0) return walkIn(g, t, q.k, CRYO.inEnter * (m[1] - m[0]));
    if (q.i === 1) return edgeIn;
    if (q.i === 2) return climbStep(edgeIn, center, q.k, true);
    if (q.i === 3) return step(center, relaxed(g, t), q.k);
    if (q.i === 4) return relaxed(g, t);
    return frozen(g, t, q.k);
  }
  const from = info.from ?? frozen(g, 0);
  if (info.cut) {
    const st = info.stopped;
    const k = t / CRYO.inExit;
    const m = CRYO.inMarks;
    const sk = st && st.phase === "enter" ? st.t / CRYO.inEnter : 1;
    if (sk < m[2]) return walkOut(g, t, k, CRYO.inExit);
    if (sk < m[3]) {
      const q = seg(k, [0, 0.45, 1]);
      if (q.i === 0) return climbStep(blend(from, center, smooth(q.k)), edgeIn, q.k, false);
      return walkOut(g, t, q.k, CRYO.inExit * 0.55);
    }
    return leave(g, t, k, CRYO.cutMarks, CRYO.inExit, from);
  }
  return leave(g, t, t / CRYO.inExit, CRYO.exitMarks, CRYO.inExit, from);
}

function cryoOutFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = cryoGeo(ctx);
  if (phase === "loop") {
    const q = seg(t, CRYO.outLoopMarks);
    if (q.i === 0) return stretching(g, t, q.k);
    if (q.i === 1) {
      const f = stretching(g, t, 0);
      nudge(f.body, "chest", 0, 0.25 * Math.sin(Math.PI * q.k), 0);
      nudge(f.body, "head", 0, -0.3 * Math.sin(Math.PI * q.k), 0);
      return f;
    }
    return stretching(g, t, q.k);
  }
  if (phase === "enter") {
    const q = seg(t / CRYO.outEnter, CRYO.outEnterMarks);
    if (q.i === 0) return frozen(g, 0);
    if (q.i === 1) return frozen(g, t, 1 - 0.25 * smooth(q.k));
    return blend(frozen(g, t, 0.75), stretching(g, t, 0), smooth(q.k));
  }
  const from = info.from ?? stretching(g, t, 0);
  const k = t / CRYO.outExit;
  return leave(g, t, k, info.cut ? CRYO.outCutMarks : CRYO.outExitMarks, CRYO.outExit, from);
}

function leaveDoor(k: number, marks: number[]): number {
  return smooth(k / Math.max(0.05, marks[1])) * (1 - smooth((k - (marks[3] + 0.06)) / 0.14));
}

export function cryoState(st: FxState): { open: number; fog: number; glow: number; steam: number } {
  const none = { open: 0, fog: 0, glow: 0, steam: 0 };
  if (st.phase === "idle") return none;
  if (st.move === "cryo_in") {
    if (st.phase === "loop") return { open: 0, fog: 1, glow: 1, steam: 0 };
    const m = CRYO.inMarks;
    if (st.phase === "enter") {
      const k = st.t / CRYO.inEnter;
      const open = smooth((k - (m[1] - 0.06)) / 0.1) * (1 - smooth((k - m[4]) / (m[5] - m[4])));
      const fog = smooth((k - m[5]) / (1 - m[5]));
      return { open, fog, glow: smooth((k - m[5] - 0.06) / (1 - m[5] - 0.06)), steam: 0 };
    }
    const k = st.t / CRYO.inExit;
    const sk = st.stopped && st.stopped.phase === "enter" ? st.stopped.t / CRYO.inEnter : 1;
    if (st.cut && sk < m[5]) {
      const was = cryoState({ ...st, phase: "enter", t: st.stopped!.t, cut: false }).open;
      const inside = sk >= m[2];
      return { open: inside ? Math.max(was, smooth(k / 0.15)) * (1 - smooth((k - 0.5) / 0.2)) : was * (1 - smooth(k / 0.4)), fog: 0, glow: 0, steam: 0 };
    }
    const marks = st.cut ? CRYO.cutMarks : CRYO.exitMarks;
    const was = st.stopped && st.stopped.phase === "enter" ? cryoState({ ...st, phase: "enter", t: st.stopped.t, cut: false }) : { fog: 1, glow: 1 };
    return { open: leaveDoor(k, marks), fog: was.fog * (1 - smooth(k / marks[1])), glow: was.glow * (1 - smooth(k / (marks[1] * 0.8))), steam: was.fog * Math.sin(Math.PI * clamp01(k / (marks[2] + 0.1))) };
  }
  if (st.move === "cryo_out") {
    if (st.phase === "loop") return { open: 1, fog: 0, glow: 0, steam: 0 };
    if (st.phase === "enter") {
      const k = st.t / CRYO.outEnter;
      const m = CRYO.outEnterMarks;
      const wake = (k - m[1]) / (m[2] - m[1]);
      return { open: smooth(wake), fog: 1 - smooth(wake / 0.8), glow: 1 - smooth(wake / 0.5), steam: Math.sin(Math.PI * clamp01((k - m[1]) / (1 - m[1]))) };
    }
    const k = st.t / CRYO.outExit;
    const marks = st.cut ? CRYO.outCutMarks : CRYO.outExitMarks;
    return { open: 1 - smooth((k - (marks[3] + 0.06)) / 0.14), fog: 0, glow: 0, steam: 0 };
  }
  return none;
}

function steamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color("#ffffff") }, uEdge: { value: new THREE.Color("#cfe6ff") }, uStrength: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 uColor; uniform vec3 uEdge; uniform float uStrength; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.35, d); gl_FragColor = vec4(mix(uEdge, uColor, smoothstep(1.0, 0.05, d)), a * uStrength); }",
  });
}

function cryoFx(live: Live) {
  const door = live.part("cryo.door") as THREE.Mesh | null;
  const frost = live.part("fx.cryo.frost") as THREE.Mesh | null;
  const back = live.part("cryo.back") as THREE.Mesh | null;
  const backMat = back ? (back.material as THREE.MeshStandardMaterial) : null;
  const backBase = backMat ? backMat.opacity : 0;
  const doorMat = door ? (door.material as THREE.MeshStandardMaterial) : null;
  const frostMat = frost ? (frost.material as THREE.MeshStandardMaterial) : null;
  const doorBase = doorMat ? { opacity: doorMat.opacity, color: doorMat.color.clone() } : null;
  const frostBase = frostMat ? { opacity: frostMat.opacity, glow: frostMat.emissiveIntensity, color: frostMat.color.clone(), emissive: frostMat.emissive.clone() } : null;
  const ice = new THREE.Color(CRYO.ice);
  const fogColor = new THREE.Color("#cfe6ff");
  const turn = doorTurn(live.place);
  const light = new THREE.Mesh(new THREE.CylinderGeometry(CRYO_R - 0.1, CRYO_R - 0.1, 0.02, 28), new THREE.MeshStandardMaterial({ color: "#4f9dff", emissive: new THREE.Color("#4f9dff"), emissiveIntensity: 0, transparent: true, opacity: 0.6 }));
  light.name = "fx.cryo.light";
  light.position.y = CRYO.floor + 0.012;
  live.overlay.add(light);
  const yaw = live.place.yaw;
  const face = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw).multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(ISO, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))));
  const puff = new THREE.PlaneGeometry(0.42, 0.42);
  const steam: THREE.Mesh[] = [];
  for (let i = 0; i < CRYO.steam; i++) {
    const m = new THREE.Mesh(puff, steamMaterial());
    m.name = "fx.cryo.steam";
    m.renderOrder = 7;
    m.quaternion.copy(face);
    m.visible = false;
    live.overlay.add(m);
    steam.push(m);
  }
  return (st: FxState) => {
    const c = cryoState(st);
    if (door) door.rotation.y = turn * (Math.PI / 2) * c.open;
    if (doorMat && doorBase) {
      doorMat.opacity = doorBase.opacity + (CRYO.fog - doorBase.opacity) * c.fog;
      doorMat.color.copy(doorBase.color).lerp(fogColor, c.fog);
      doorMat.depthWrite = false;
    }
    if (frostMat && frostBase) {
      frostMat.opacity = frostBase.opacity + (CRYO.frost - frostBase.opacity) * c.fog;
      frostMat.emissiveIntensity = frostBase.glow + CRYO.glow * c.glow * (0.85 + 0.15 * Math.sin(st.time * 2));
      frostMat.color.copy(frostBase.color).lerp(ice, c.glow);
      frostMat.emissive.copy(frostBase.emissive).lerp(ice, c.glow);
    }
    (light.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4 * c.glow;
    if (backMat) {
      const busy = (st.move === "cryo_in" || st.move === "cryo_out") && st.phase !== "idle";
      backMat.opacity = busy ? CRYO.backThin + (backBase - CRYO.backThin) * c.fog : backBase;
      backMat.depthWrite = false;
    }
    light.visible = c.glow > 0.02;
    steam.forEach((m, i) => {
      const u = (((st.time * 0.35 + i / steam.length) % 1) + 1) % 1;
      const a = i * 2.39;
      const r = 0.1 + 0.25 * u;
      m.position.set(Math.cos(a) * r - turn * 0.25 * u, CRYO.floor + 0.6 + u * 1.5, Math.sin(a) * r + 0.35 * u);
      m.scale.setScalar(0.5 + u * 1.3);
      m.visible = c.steam > 0.01;
      (m.material as THREE.ShaderMaterial).uniforms.uStrength.value = c.steam * 0.8 * Math.sin(Math.PI * u);
    });
  };
}

const allow = [
  { body: /.*/, part: /^cryo\.(door|back|band)$/ },
  { body: /^(foot|shin)\./, part: /^cryo\.(base|platform)$/ },
];

function inside(s: Spot) {
  return { x: s.pose.x + Math.sin(s.poseLook) * CRYO.inner, y: s.pose.y + Math.cos(s.poseLook) * CRYO.inner, heading: CAMERA_HEADING + CRYO.turn };
}

export const CRYO_KITS: Kit[] = [
  {
    kind: "cryo_pod",
    moves: [
      { id: "cryo_in", group: "activity", item: "cryo_pod", held: null, enter: CRYO.inEnter, loop: CRYO.inLoop, exit: CRYO.inExit, facing: "camera", exitBlend: 0.05, allow, frame: cryoInFrame },
      { id: "cryo_out", group: "activity", item: "cryo_pod", held: null, enter: CRYO.outEnter, loop: CRYO.outLoop, exit: CRYO.outExit, facing: "camera", exitBlend: 0.05, allow, startAt: inside, frame: cryoOutFrame },
    ],
    fx: cryoFx,
  },
];
