import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { BENCH_HEIGHT } from "../../../items/library";
import type { Frame } from "../../frame";
import { hunch } from "../../stance";
import { ANKLE } from "../../ik";
import { bump, num, ramp, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { ORB_TONES } from "./cabinet";
import { effect, hash, reach, tool } from "./common";

export const BENCH = {
  save: 2.8,
  update: 3.2,
  forget: 3.4,
  forward: 0.22,
  padX: 0.08,
  padZ: 0.03,
  orbR: 0.075,
  basinX: -0.5,
  basinZ: 0.02,
  liquidY: BENCH_HEIGHT + 0.085,
  workY: 1.15,
  workZ: 0.16,
  cup: 0.12,
  motes: 9,
  moteR: 0.012,
  lean: 0.55,
  forgetRight: -0.26,
  stepRate: 1.6,
  stepLift: 0.05,
};

const padOrbY = BENCH_HEIGHT + 0.11;

function m(s: Spot, x: number, y: number, z: number): Vec3 {
  return s.model(x, y, z);
}

function cupHands(s: Spot, f: Frame, c: Vec3, gap: number, squeeze = 0): Frame {
  f.hands.L = reach(m(s, c[0] - gap, c[1], c[2] + 0.02), "L", { twist: 0.9, wrist: [0.2, 0, -0.3 - squeeze] });
  f.hands.R = reach(m(s, c[0] + gap, c[1], c[2] + 0.02), "R", { twist: -0.9, wrist: [0.2, 0, 0.3 + squeeze] });
  return f;
}

function saveCenter(t: number): { c: Vec3; gap: number } {
  const L = BENCH.save;
  const gap = num(t, [
    [0, 0.24],
    [0.5, BENCH.cup],
    [1.5, BENCH.cup - 0.02],
    [1.9, BENCH.cup],
    [2.3, 0.2],
    [L, 0.24],
  ]);
  const y = num(t, [
    [0, BENCH.workY],
    [1.6, BENCH.workY],
    [2.1, padOrbY + 0.07],
    [2.4, BENCH.workY],
    [L, BENCH.workY],
  ]);
  return { c: [BENCH.padX, y, BENCH.workZ - 0.06 * ramp(t, 1.6, 2.1) * (1 - ramp(t, 2.1, 2.5))], gap };
}

const lifeSave = tool({
  id: "life_save",
  item: "orb_bench",
  loop: BENCH.save,
  offset: { right: BENCH.padX, forward: BENCH.forward },
  pose(_ctx, s, f, t) {
    f.body = hunch(f.body, BENCH.lean);
    const { c, gap } = saveCenter(t);
    cupHands(s, f, c, gap);
    f.look = { p: m(s, c[0], c[1] - 0.05, c[2]), w: 1 };
    return f;
  },
});

function updateOrb(t: number): { c: Vec3; squeeze: number } {
  const L = BENCH.update;
  const c = vec(t, [
    [0, [BENCH.padX, padOrbY, BENCH.padZ]],
    [0.5, [BENCH.padX, padOrbY, BENCH.padZ]],
    [0.95, [BENCH.padX, BENCH.workY, BENCH.workZ]],
    [2.4, [BENCH.padX, BENCH.workY, BENCH.workZ]],
    [2.85, [BENCH.padX, padOrbY, BENCH.padZ]],
    [L, [BENCH.padX, padOrbY, BENCH.padZ]],
  ]);
  const knead = bump(t, 0.95, 2.4, 1.2);
  return { c, squeeze: knead * Math.sin(((t - 0.95) / 1.45) * Math.PI * 6) };
}

const lifeUpdate = tool({
  id: "life_update",
  item: "orb_bench",
  allow: [{ body: /^hand\./, part: /^bench\.orb$/ }],
  loop: BENCH.update,
  offset: { right: BENCH.padX, forward: BENCH.forward },
  pose(_ctx, s, f, t) {
    f.body = hunch(f.body, BENCH.lean);
    const { c, squeeze } = updateOrb(t);
    const near = num(t, [
      [0, 0.2],
      [0.45, BENCH.orbR + 0.055],
      [2.85, BENCH.orbR + 0.055],
      [BENCH.update, 0.2],
    ]);
    const lift = c[1] < padOrbY + 0.04 ? 0.04 : 0;
    cupHands(s, f, [c[0], c[1] + lift, c[2]], near - 0.012 * squeeze, 0.2 * squeeze);
    f.look = { p: m(s, c[0], c[1], c[2]), w: 1 };
    return f;
  },
});

function forgetOrb(t: number): { c: Vec3; held: number; drop: number; melt: number; fresh: number } {
  const c = vec(t, [
    [0, [BENCH.padX, padOrbY, BENCH.padZ]],
    [0.5, [BENCH.padX, padOrbY, BENCH.padZ]],
    [0.8, [BENCH.padX, BENCH.workY, BENCH.workZ]],
    [1.4, [BENCH.basinX, BENCH.workY + 0.04, BENCH.basinZ + 0.06]],
    [BENCH.forget, [BENCH.basinX, BENCH.workY + 0.04, BENCH.basinZ + 0.06]],
  ]);
  const drop = ramp(t, 1.5, 1.8);
  const melt = ramp(t, 1.75, 2.5);
  const fresh = ramp(t, 2.6, 3.3);
  return { c, held: t < 1.5 ? 1 : 0, drop, melt, fresh };
}

function forgetRoot(t: number): number {
  return num(((t % BENCH.forget) + BENCH.forget) % BENCH.forget, [
    [0, BENCH.padX],
    [0.75, BENCH.padX],
    [1.35, BENCH.forgetRight],
    [2.5, BENCH.forgetRight],
    [BENCH.forget, BENCH.padX],
  ]);
}

function stepping(f: Frame, t: number, moving: number): Frame {
  const ph = Math.sin(t * Math.PI * 2 * BENCH.stepRate);
  for (const side of ["L", "R"] as const) {
    const foot = f.feet[side];
    if (foot) foot.p = [foot.p[0], ANKLE + BENCH.stepLift * moving * Math.max(0, side === "L" ? ph : -ph), foot.p[2]];
  }
  return f;
}

const lifeForget = tool({
  id: "life_forget",
  item: "orb_bench",
  allow: [{ body: /^hand\./, part: /^bench\.orb$/ }],
  loop: BENCH.forget,
  offset: { right: BENCH.padX, forward: BENCH.forward },
  pose(_ctx, s, f0, t) {
    const right = forgetRoot(t);
    const p = s.front(right, 0, BENCH.forward);
    const f = { ...f0, x: p[0], y: p[2] };
    stepping(f, t, Math.abs(right - forgetRoot(t - 0.05)) > 0.002 ? 1 : 0);
    f.body = hunch(f.body, BENCH.lean);
    const o = forgetOrb(t);
    const L = BENCH.forget;
    const gap = num(t, [
      [0, 0.2],
      [0.45, BENCH.orbR + 0.055],
      [1.5, BENCH.orbR + 0.055],
      [1.75, 0.2],
      [2.2, 0.26],
      [L, 0.2],
    ]);
    const home = vec(t, [
      [0, [BENCH.padX, BENCH.workY, BENCH.workZ]],
      [0.45, [BENCH.padX, padOrbY + 0.04, BENCH.padZ]],
      [0.55, [BENCH.padX, padOrbY + 0.04, BENCH.padZ]],
      [0.8, [BENCH.padX, BENCH.workY, BENCH.workZ]],
      [1.4, [BENCH.basinX, BENCH.workY + 0.04, BENCH.basinZ + 0.06]],
      [1.8, [BENCH.basinX, BENCH.workY + 0.06, BENCH.basinZ + 0.1]],
      [2.6, [BENCH.forgetRight, BENCH.workY - 0.1, BENCH.workZ + 0.16]],
      [L, [BENCH.padX, BENCH.workY, BENCH.workZ]],
    ]);
    cupHands(s, f, home, gap);
    const gaze = vec(t, [
      [0, [BENCH.padX, padOrbY, BENCH.padZ]],
      [0.8, [BENCH.padX, BENCH.workY, BENCH.workZ]],
      [1.5, [BENCH.basinX, BENCH.liquidY, BENCH.basinZ]],
      [2.6, [BENCH.basinX, BENCH.liquidY, BENCH.basinZ]],
      [L, [BENCH.padX, padOrbY, BENCH.padZ]],
    ]);
    f.look = { p: m(s, gaze[0], gaze[1], gaze[2]), w: 1 };
    void o;
    return f;
  },
});

function orb(color: string): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.SphereGeometry(BENCH.orbR, 22, 16), fxMat(color, 1.6));
  o.name = "fx.orb";
  o.castShadow = false;
  return o;
}

function benchFx(live: Live) {
  const padOrb = live.parts("bench.orb").find((o) => Math.abs(o.position.x - BENCH.padX) < 0.02) ?? null;
  const liquid = live.part("glow.liquid") as THREE.Mesh | null;
  const warm = live.part("glow.warm") as THREE.Mesh | null;
  const liquidMat = liquid ? (liquid.material as THREE.MeshStandardMaterial) : null;
  const warmMat = warm ? (warm.material as THREE.MeshStandardMaterial) : null;
  const liquidBase = liquidMat?.emissiveIntensity ?? 1;
  const warmBase = warmMat?.emissiveIntensity ?? 1;
  const main = orb(ORB_TONES[1]);
  const born = orb(ORB_TONES[0]);
  live.overlay.add(main, born);
  const motes = Array.from({ length: BENCH.motes }, () => {
    const o = new THREE.Mesh(new THREE.SphereGeometry(BENCH.moteR, 8, 6), fxMat("#d8f6ff", 2.4));
    o.name = "fx.mote";
    live.overlay.add(o);
    return o;
  });
  const splash = new THREE.Mesh(new THREE.RingGeometry(0.04, 0.06, 32), fxMat("#a8ecf5", 2.4, 0.9));
  splash.rotation.x = -Math.PI / 2;
  splash.name = "fx.splash";
  live.overlay.add(splash);
  const color = new THREE.Color();
  const tint = (o: THREE.Mesh, c: THREE.Color) => {
    const mat = o.material as THREE.MeshStandardMaterial;
    mat.color.copy(c);
    mat.emissive.copy(c);
  };
  return (st: FxState) => {
    main.visible = born.visible = splash.visible = false;
    for (const o of motes) o.visible = false;
    if (padOrb) padOrb.visible = true;
    if (liquidMat) liquidMat.emissiveIntensity = liquidBase;
    if (warmMat) warmMat.emissiveIntensity = warmBase;
    const carry = st.phase === "exit" && st.stopped?.phase === "loop" && (st.move === "life_update" || st.move === "life_forget") ? st.stopped.t : null;
    if (carry !== null && st.move) {
      const lifted = st.move === "life_update" ? carry >= 0.5 && carry < 2.85 : carry >= 0.5 && carry < 1.5;
      if (lifted) {
        const c = st.move === "life_update" ? updateOrb(carry).c : forgetOrb(carry).c;
        const gone = Math.min(1, st.k / 0.6);
        main.visible = true;
        main.position.set(c[0], c[1], c[2]);
        main.scale.setScalar(1);
        tint(main, color.set(ORB_TONES[1]));
        fade(main, 1 - gone);
        if (padOrb) padOrb.visible = false;
        born.visible = true;
        born.position.set(BENCH.padX, padOrbY, BENCH.padZ);
        born.scale.setScalar(1);
        tint(born, color.set(ORB_TONES[1]));
        fade(born, gone);
        return;
      }
    }
    const on = effect(st);
    if (on <= 0 || !st.move) return;
    const t = st.phase === "loop" ? st.t : 0;
    if (st.move === "life_save") {
      const { c, gap } = saveCenter(t);
      const gather = ramp(t, 0.4, 1.5);
      motes.forEach((o, i) => {
        const a = (i / motes.length) * Math.PI * 2 + t * 2.4;
        const r = (0.32 - 0.3 * gather) * (0.8 + 0.4 * hash(i));
        o.position.set(c[0] + Math.cos(a) * r, c[1] + Math.sin(a * 1.3) * r * 0.5, c[2] + Math.sin(a) * r * 0.6);
        fade(o, on * bump(t, 0.2, 1.8, 0.8));
      });
      const grow = ramp(t, 1.1, 1.8);
      const sink = ramp(t, 1.8, 2.2);
      if (grow > 0 && t < 2.3) {
        born.visible = true;
        born.position.set(c[0], c[1] - 0.005, c[2]);
        born.scale.setScalar(0.15 + 0.85 * grow);
        tint(born, color.set("#d8f6ff").lerp(new THREE.Color(ORB_TONES[0]), grow));
        fade(born, on * (1 - sink));
      }
      void gap;
      if (warmMat) warmMat.emissiveIntensity = warmBase * (1 + 2 * bump(t, 1.9, 2.6) * on);
      return;
    }
    if (st.move === "life_update") {
      const { c, squeeze } = updateOrb(t);
      if (padOrb) padOrb.visible = false;
      main.visible = true;
      main.position.set(c[0], c[1], c[2]);
      main.scale.set(1 + 0.12 * squeeze, 1 - 0.14 * squeeze, 1 + 0.12 * squeeze);
      const from = new THREE.Color(ORB_TONES[(st.cycle + 1) % ORB_TONES.length]);
      const to = new THREE.Color(ORB_TONES[(st.cycle + 2) % ORB_TONES.length]);
      const k = st.phase === "loop" ? ramp(t, 1.0, 2.3) : st.phase === "exit" ? 1 : 0;
      tint(main, from.lerp(to, k));
      fade(main, 1);
      if (warmMat) warmMat.emissiveIntensity = warmBase * (1 + 2.5 * bump(t, 0.9, 2.5, 1) * on);
      return;
    }
    if (st.move === "life_forget") {
      const o = forgetOrb(t);
      if (padOrb) padOrb.visible = st.phase !== "loop" || t >= 3.3 || t < 0.5;
      const c = new THREE.Vector3(o.c[0], o.c[1], o.c[2]);
      if (st.phase === "loop" && t >= 0.5 && t < 2.6) {
        main.visible = true;
        const y = c.y + (BENCH.liquidY - c.y) * o.drop;
        main.position.set(c.x, y + BENCH.orbR * (1 - o.melt) * o.drop * 0.2, c.z - 0.06 * o.drop);
        main.scale.set(1 + 1.4 * o.melt, 1 - 0.9 * o.melt, 1 + 1.4 * o.melt);
        tint(main, color.set(ORB_TONES[1]).lerp(new THREE.Color("#d8f6ff"), o.melt));
        fade(main, 1 - ramp(t, 2.1, 2.55));
        splash.visible = true;
        splash.position.set(BENCH.basinX, BENCH.liquidY + 0.008, BENCH.basinZ);
        splash.scale.setScalar(1 + 2.2 * o.melt);
        fade(splash, bump(t, 1.75, 2.6));
        if (liquidMat) liquidMat.emissiveIntensity = liquidBase * (1 + 2.6 * bump(t, 1.7, 2.6, 0.2));
      }
      if (st.phase === "loop" && t >= 2.6) {
        born.visible = true;
        born.position.set(BENCH.padX, padOrbY, BENCH.padZ);
        born.scale.setScalar(1);
        tint(born, color.set(ORB_TONES[1]));
        fade(born, o.fresh);
      }
    }
  };
}

export const BENCH_KIT: Kit = { kind: "orb_bench", moves: [lifeSave, lifeUpdate, lifeForget], fx: benchFx };
