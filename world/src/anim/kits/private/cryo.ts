import * as THREE from "three";
import { CRYO_PLATFORM, CRYO_R } from "../../../items/private/bedroom";
import { blend, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { spotOf } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase } from "../types";
import { clamp01, near, pt, reachTo, seg, smooth, stand, step } from "./util";

export const CRYO = {
  floor: CRYO_PLATFORM + 0.1,
  edge: 0.72,
  inner: 0.08,
  ramp: [0.06, 0.38] as [number, number],
  inEnter: 4.4,
  inLoop: 4.0,
  inExit: 3.0,
  outEnter: 2.8,
  outLoop: 3.4,
  outExit: 2.2,
  inMarks: [0, 0.12, 0.3, 0.55, 0.7, 0.82, 1],
  exitMarks: [0, 0.3, 0.62, 1],
  outEnterMarks: [0, 0.1, 0.18, 1],
  outLoopMarks: [0, 1.4, 2.2, 3.4],
  outExitMarks: [0, 0.62, 1],
  cutMarks: [0, 0.25, 1],
  fog: 0.36,
  frost: 0.24,
  glow: 1.5,
  backThin: 0.22,
  ice: "#5aa9ff",
};

function cryoGeo(ctx: Ctx) {
  const s = spotOf(ctx);
  const out = s.poseLook;
  const edge = pt(s.pose.x + Math.sin(out) * CRYO.edge, s.pose.y + Math.cos(out) * CRYO.edge);
  const inner = pt(s.pose.x + Math.sin(out) * CRYO.inner, s.pose.y + Math.cos(out) * CRYO.inner);
  return { s, edge, inner, out, inward: out + Math.PI };
}

function climbStep(a: Frame, b: Frame, k: number, up: boolean): Frame {
  const f = step(a, b, k);
  const [r0, r1] = CRYO.ramp;
  const q = up ? smooth((k - r0) / (r1 - r0)) : 1 - smooth((k - (1 - r1)) / (r1 - r0));
  f.rootY = CRYO.floor * q;
  return f;
}

function frozen(g: ReturnType<typeof cryoGeo>, t: number, k = 1): Frame {
  const f = stand(g.inner, g.out, t, CRYO.floor);
  const y = CRYO.floor;
  const crossL = near(f, 0.13, 0.16, y + 1.22);
  const crossR = near(f, -0.13, 0.17, y + 1.18);
  const sideL = near(f, -0.2, 0.06, y + 0.9);
  const sideR = near(f, 0.2, 0.06, y + 0.9);
  const q = smooth(clamp01(k));
  reachTo(f, "L", [sideL[0] + (crossL[0] - sideL[0]) * q, sideL[1] + (crossL[1] - sideL[1]) * q, sideL[2] + (crossL[2] - sideL[2]) * q], 1, { elbow: [1, -1, -0.1] });
  reachTo(f, "R", [sideR[0] + (crossR[0] - sideR[0]) * q, sideR[1] + (crossR[1] - sideR[1]) * q, sideR[2] + (crossR[2] - sideR[2]) * q], 1, { elbow: [-1, -1, -0.1] });
  nudge(f.body, "head", 0.14 * q);
  nudge(f.body, "neck", 0.06 * q);
  return f;
}

function stretching(g: ReturnType<typeof cryoGeo>, t: number, k: number): Frame {
  const f = stand(g.inner, g.out, t, CRYO.floor);
  const up = Math.sin(Math.PI * clamp01(k));
  const y = CRYO.floor;
  reachTo(f, "L", near(f, -0.1 + 0.07 * up, 0.17 + 0.3 * up, y + 0.95 + 0.4 * up), 1, { elbow: [0.5, -1, -0.2 + 0.2 * up] });
  reachTo(f, "R", near(f, 0.1 - 0.07 * up, 0.17 + 0.3 * up, y + 0.95 + 0.4 * up), 1, { elbow: [-0.5, -1, -0.2 + 0.2 * up] });
  nudge(f.body, "spine", -0.06 * up);
  nudge(f.body, "chest", -0.06 * up);
  nudge(f.body, "head", -0.16 * up);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + 0.02 * up, f.body.hips[2]];
  return f;
}

function cryoInFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = cryoGeo(ctx);
  if (phase === "loop") return frozen(g, 0);
  const rest = stand(g.s.stand, g.s.look, t);
  const edgeIn = stand(g.edge, g.inward, t);
  const center = stand(g.inner, g.inward, t, CRYO.floor);
  const turned = stand(g.inner, g.out, t, CRYO.floor);
  const edgeOut = stand(g.edge, g.out, t);
  if (phase === "enter") {
    const q = seg(t / CRYO.inEnter, CRYO.inMarks);
    if (q.i === 0) return step(rest, edgeIn, q.k);
    if (q.i === 1) return edgeIn;
    if (q.i === 2) return climbStep(edgeIn, center, q.k, true);
    if (q.i === 3) return step(center, turned, q.k);
    if (q.i === 4) return turned;
    return blend(turned, frozen(g, 0), smooth(q.k));
  }
  if (info.cut) {
    const st = info.stopped;
    const facingIn = st && st.phase === "enter" && st.t / CRYO.inEnter < CRYO.inMarks[3] + 0.5 * (CRYO.inMarks[4] - CRYO.inMarks[3]);
    const q = seg(t / CRYO.inExit, CRYO.cutMarks);
    if (facingIn) {
      const back = stand(g.edge, g.inward, t);
      const from = info.from ?? center;
      if ((from.rootY ?? 0) < 0.01) return blend(from, back, smooth(t / CRYO.inExit));
      return climbStep(from, back, t / CRYO.inExit, false);
    }
    if (q.i === 0) return blend(info.from ?? frozen(g, 0), stretching(g, t, 0), smooth(q.k));
    return climbStep(stretching(g, t, 0), edgeOut, q.k, false);
  }
  const q = seg(t / CRYO.inExit, CRYO.exitMarks);
  if (q.i === 0) return blend(info.from ?? frozen(g, 0), stretching(g, t, 0), smooth(q.k));
  if (q.i === 1) return stretching(g, t, q.k);
  if (q.i === 2) return climbStep(stretching(g, t, 0), edgeOut, q.k, false);
  return step(edgeOut, rest, q.k);
}

function cryoOutFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = cryoGeo(ctx);
  const rest = stand(g.s.stand, g.s.look, t);
  const edgeOut = stand(g.edge, g.out, t);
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
    if (q.i === 0) {
      const f = stand(g.s.stand, g.s.look, t);
      f.opacity = 1 - smooth(q.k);
      return f;
    }
    if (q.i === 1) {
      const f = frozen(g, 0);
      f.opacity = smooth(q.k);
      return f;
    }
    return blend(frozen(g, 0), stretching(g, t, 0), smooth((q.k - 0.4) / 0.6));
  }
  const ready = stretching(g, t, 0);
  const q = seg(t / CRYO.outExit, info.cut ? [0, 0.3, 1] : CRYO.outExitMarks);
  if (q.i === 0) return info.cut ? blend(info.from ?? ready, ready, smooth(q.k)) : climbStep(blend(info.from ?? ready, ready, smooth(Math.min(1, q.k * 3))), edgeOut, q.k, false);
  if (info.cut) return climbStep(ready, edgeOut, q.k, false);
  return step(edgeOut, rest, q.k);
}

export function cryoState(st: FxState): { open: number; fog: number; glow: number } {
  const none = { open: 0, fog: 0, glow: 0 };
  if (st.phase === "idle") return none;
  if (st.move === "cryo_in") {
    if (st.phase === "loop") return { open: 0, fog: 1, glow: 1 };
    if (st.phase === "enter") {
      const k = st.t / CRYO.inEnter;
      const m = CRYO.inMarks;
      const open = smooth((k - 0.04) / (m[1] - 0.04)) * (1 - smooth((k - m[4]) / (m[5] - m[4])));
      const fog = smooth((k - m[5]) / (1 - m[5]));
      return { open, fog, glow: fog };
    }
    const k = st.t / CRYO.inExit;
    if (st.cut) return { open: smooth(k / 0.25), fog: 1 - smooth(k / 0.4), glow: 1 - smooth(k / 0.3) };
    const m = CRYO.exitMarks;
    return { open: smooth(k / 0.25) * (1 - smooth((k - m[3] + 0.08) / 0.08)), fog: 1 - smooth(k / 0.35), glow: 1 - smooth(k / 0.25) };
  }
  if (st.move === "cryo_out") {
    if (st.phase === "loop") return { open: 1, fog: 0, glow: 0 };
    if (st.phase === "enter") {
      const k = st.t / CRYO.outEnter;
      const m = CRYO.outEnterMarks;
      const wake = (k - m[2]) / (1 - m[2]);
      return { open: smooth(wake / 0.5), fog: 1 - smooth(wake / 0.7), glow: 1 - smooth(wake / 0.4) };
    }
    const k = st.t / CRYO.outExit;
    if (st.cut) return { open: 1 - smooth((k - 0.85) / 0.15), fog: 0, glow: 0 };
    return { open: 1 - smooth((k - CRYO.outExitMarks[1]) / 0.2), fog: 0, glow: 0 };
  }
  return none;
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
  const light = new THREE.Mesh(new THREE.CylinderGeometry(CRYO_R - 0.1, CRYO_R - 0.1, 0.02, 28), new THREE.MeshStandardMaterial({ color: "#4f9dff", emissive: new THREE.Color("#4f9dff"), emissiveIntensity: 0, transparent: true, opacity: 0.6 }));
  light.name = "fx.cryo.light";
  light.position.y = CRYO.floor + 0.012;
  live.overlay.add(light);
  return (st: FxState) => {
    const c = cryoState(st);
    if (door) door.rotation.y = Math.PI * c.open;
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
  };
}

const allow = [
  { body: /.*/, part: /^cryo\.(door|back|band)$/ },
  { body: /^foot\./, part: /^cryo\.(base|platform)$/ },
];

export const CRYO_KITS: Kit[] = [
  {
    kind: "cryo_pod",
    moves: [
      { id: "cryo_in", group: "activity", item: "cryo_pod", held: null, enter: CRYO.inEnter, loop: CRYO.inLoop, exit: CRYO.inExit, facing: "pose", exitBlend: 0.05, allow, frame: cryoInFrame },
      { id: "cryo_out", group: "activity", item: "cryo_pod", held: null, enter: CRYO.outEnter, loop: CRYO.outLoop, exit: CRYO.outExit, facing: "pose", exitBlend: 0.05, allow, frame: cryoOutFrame },
    ],
    fx: cryoFx,
  },
];
