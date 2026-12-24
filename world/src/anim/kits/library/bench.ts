import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fade, fxMat } from "../../../fx/glow";
import { BENCH_HEIGHT } from "../../../items/library";
import type { Frame } from "../../frame";
import { bump, num, ramp, vec } from "../kit";
import type { FxState, Kit, Live, Spot } from "../types";
import { effect, hash, hinge, reach, tool } from "./common";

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
  workY: 1.12,
  workZ: 0.2,
  cup: 0.12,
  motes: 9,
  moteR: 0.012,
  lean: 0.42,
  forgetRight: -0.14,
  tones: ["#22d3ee", "#8b6cff", "#f472b6", "#c4b5fd"],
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

export function saveCenter(t: number): { c: Vec3; gap: number } {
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
    [2.1, padOrbY + 0.13],
    [2.4, BENCH.workY],
    [L, BENCH.workY],
  ]);
  const z = num(t, [
    [0, BENCH.workZ],
    [1.6, BENCH.workZ],
    [2.1, BENCH.padZ + 0.07],
    [2.4, BENCH.workZ],
    [L, BENCH.workZ],
  ]);
  return { c: [BENCH.padX, y, z], gap };
}

function bow(t: number, low: number[], add = 0.18): number {
  return BENCH.lean + add * Math.max(0, ...low.map((k) => bump(t, k - 0.45, k + 0.45, 0.3)));
}

const lifeSave = tool({
  id: "life_save",
  item: "orb_bench",
  loop: BENCH.save,
  offset: { right: BENCH.padX, forward: BENCH.forward },
  pose(_ctx, s, f, t) {
    hinge(f, bow(t, [2.1]));
    const { c, gap } = saveCenter(t);
    cupHands(s, f, c, gap);
    f.look = { p: m(s, c[0], c[1] + 0.02, c[2] + 0.06), w: 1 };
    return f;
  },
});

export function updateOrb(t: number): { c: Vec3; squeeze: number; tone: number } {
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
  return { c, squeeze: knead * Math.sin(((t - 0.95) / 1.45) * Math.PI * 6), tone: ramp(t, 1.0, 2.3) };
}

const lifeUpdate = tool({
  id: "life_update",
  item: "orb_bench",
  allow: [{ body: /^hand\./, part: /^bench\.orb$/ }],
  loop: BENCH.update,
  offset: { right: BENCH.padX, forward: BENCH.forward },
  pose(_ctx, s, f, t) {
    hinge(f, bow(t, [0.5, 2.85]));
    const { c, squeeze } = updateOrb(t);
    const near = num(t, [
      [0, 0.2],
      [0.45, BENCH.orbR + 0.055],
      [2.85, BENCH.orbR + 0.055],
      [BENCH.update, 0.2],
    ]);
    const lift = c[1] < padOrbY + 0.04 ? 0.04 : 0;
    cupHands(s, f, [c[0], c[1] + lift, c[2]], near - 0.012 * squeeze, 0.2 * squeeze);
    f.look = { p: m(s, c[0], c[1] + 0.06, c[2] + 0.06), w: 1 };
    return f;
  },
});

export function forgetOrb(t: number): { c: Vec3; held: number; drop: number; melt: number; fresh: number } {
  const c = vec(t, [
    [0, [BENCH.padX, padOrbY, BENCH.padZ]],
    [0.5, [BENCH.padX, padOrbY, BENCH.padZ]],
    [0.85, [BENCH.padX - 0.1, BENCH.workY, BENCH.workZ]],
    [1.45, [BENCH.basinX + 0.14, BENCH.workY - 0.04, BENCH.basinZ + 0.06]],
    [BENCH.forget, [BENCH.basinX + 0.14, BENCH.workY - 0.04, BENCH.basinZ + 0.06]],
  ]);
  return { c, held: t < 1.5 ? 1 : 0, drop: ramp(t, 1.5, 1.8), melt: ramp(t, 1.75, 2.5), fresh: ramp(t, 2.6, 3.2) };
}

const lifeForget = tool({
  id: "life_forget",
  item: "orb_bench",
  allow: [{ body: /^hand\./, part: /^bench\.orb$/ }],
  loop: BENCH.forget,
  offset: { right: BENCH.forgetRight, forward: BENCH.forward + 0.03 },
  pose(_ctx, s, f, t) {
    const L = BENCH.forget;
    hinge(f, bow(t, [0.5, 1.6], 0.55));
    const gap = num(t, [
      [0, 0.2],
      [0.45, BENCH.orbR + 0.055],
      [1.5, BENCH.orbR + 0.055],
      [1.75, 0.18],
      [2.2, 0.24],
      [L, 0.2],
    ]);
    const home = vec(t, [
      [0, [BENCH.padX - 0.1, BENCH.workY, BENCH.workZ]],
      [0.45, [BENCH.padX, padOrbY + 0.04, BENCH.padZ]],
      [0.55, [BENCH.padX, padOrbY + 0.04, BENCH.padZ]],
      [0.85, [BENCH.padX - 0.1, BENCH.workY, BENCH.workZ]],
      [1.45, [BENCH.basinX + 0.14, BENCH.workY - 0.04, BENCH.basinZ + 0.06]],
      [1.8, [BENCH.basinX + 0.14, BENCH.workY - 0.02, BENCH.basinZ + 0.1]],
      [2.6, [BENCH.forgetRight, BENCH.workY - 0.06, BENCH.workZ + 0.06]],
      [L, [BENCH.padX - 0.1, BENCH.workY, BENCH.workZ]],
    ]);
    cupHands(s, f, home, gap);
    const gaze = vec(t, [
      [0, [BENCH.padX, padOrbY, BENCH.padZ]],
      [0.85, [BENCH.padX - 0.1, BENCH.workY, BENCH.workZ]],
      [1.5, [BENCH.basinX, BENCH.liquidY, BENCH.basinZ]],
      [2.6, [BENCH.basinX, BENCH.liquidY, BENCH.basinZ]],
      [L, [BENCH.padX, padOrbY, BENCH.padZ]],
    ]);
    f.look = { p: m(s, gaze[0], gaze[1] + 0.1, gaze[2] + 0.08), w: 1 };
    return f;
  },
});

function orb(color: string): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.SphereGeometry(BENCH.orbR, 22, 16), fxMat(color, 1.6));
  o.name = "fx.orb";
  o.castShadow = false;
  return o;
}

export function updateTones(start: THREE.Color, cycle: number): { from: THREE.Color; to: THREE.Color } {
  const at = (k: number) => new THREE.Color(BENCH.tones[((k % BENCH.tones.length) + BENCH.tones.length) % BENCH.tones.length]);
  return { from: cycle <= 0 ? start.clone() : at(cycle - 1), to: at(cycle) };
}

function benchFx(live: Live) {
  const padOrb = (live.parts("bench.orb").find((o) => Math.abs(o.position.x - BENCH.padX) < 0.02) ?? null) as THREE.Mesh | null;
  const padMat = padOrb ? (padOrb.material as THREE.MeshStandardMaterial) : null;
  const padBase = padMat ? padMat.color.clone() : new THREE.Color(BENCH.tones[3]);
  const padGlow = padMat ? padMat.emissive.clone() : padBase.clone();
  const padGlowK = padMat ? padGlow.getHSL({ h: 0, s: 0, l: 0 }).l / Math.max(0.01, padBase.getHSL({ h: 0, s: 0, l: 0 }).l) : 1;
  const liquid = live.part("glow.liquid") as THREE.Mesh | null;
  const warm = live.part("glow.warm") as THREE.Mesh | null;
  const liquidMat = liquid ? (liquid.material as THREE.MeshStandardMaterial) : null;
  const warmMat = warm ? (warm.material as THREE.MeshStandardMaterial) : null;
  const liquidBase = liquidMat?.emissiveIntensity ?? 1;
  const warmBase = warmMat?.emissiveIntensity ?? 1;
  const main = orb(BENCH.tones[1]);
  const born = orb(BENCH.tones[0]);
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
  const tint = (o: THREE.Mesh, c: THREE.Color) => {
    const mat = o.material as THREE.MeshStandardMaterial;
    mat.color.copy(c);
    mat.emissive.copy(c);
  };
  const pad = padBase.clone();
  let start = padBase.clone();
  let running = false;
  const setPad = (c: THREE.Color) => {
    pad.copy(c);
    if (!padMat) return;
    padMat.color.copy(c);
    padMat.emissive.copy(c).multiplyScalar(padGlowK);
  };
  return (st: FxState) => {
    main.visible = born.visible = splash.visible = false;
    for (const o of motes) o.visible = false;
    if (padOrb) padOrb.visible = true;
    if (liquidMat) liquidMat.emissiveIntensity = liquidBase;
    if (warmMat) warmMat.emissiveIntensity = warmBase;
    const on = effect(st);
    if (st.move !== "life_update" || st.phase === "idle") running = false;
    if (!st.move || st.phase === "idle") return;
    const t = st.phase === "loop" ? st.t : 0;
    if (st.move === "life_save") {
      const { c } = saveCenter(t);
      const gather = ramp(t, 0.4, 1.5);
      motes.forEach((o, i) => {
        const a = (i / motes.length) * Math.PI * 2 + t * 2.4;
        const r = (0.32 - 0.3 * gather) * (0.8 + 0.4 * hash(i));
        o.position.set(c[0] + Math.cos(a) * r, c[1] + Math.sin(a * 1.3) * r * 0.5, c[2] + Math.sin(a) * r * 0.6);
        fade(o, on * bump(t, 0.2, 1.8, 0.8));
      });
      const grow = ramp(t, 1.1, 1.8);
      const settle = ramp(t, 2.05, 2.5);
      if (st.phase === "loop" && grow > 0) {
        born.visible = true;
        born.position.set(c[0], c[1] - 0.005 - (c[1] - 0.005 - padOrbY) * settle, c[2] + (BENCH.padZ - c[2]) * settle);
        born.scale.setScalar(0.15 + 0.85 * grow);
        tint(born, new THREE.Color("#d8f6ff").lerp(new THREE.Color(BENCH.tones[0]), grow).lerp(pad, settle));
        fade(born, on * (1 - settle));
        if (padOrb) padOrb.visible = true;
      }
      if (warmMat) warmMat.emissiveIntensity = warmBase * (1 + 2 * bump(t, 1.9, 2.6) * on);
      return;
    }
    if (st.move === "life_update") {
      if (!running) start = pad.clone();
      running = true;
      const stopped = st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : null;
      const lt = st.phase === "loop" ? st.t : stopped ?? (st.phase === "exit" ? BENCH.update : 0);
      const { c, squeeze, tone } = updateOrb(lt);
      const { from, to } = updateTones(start, Math.max(0, st.cycle));
      const k = st.phase === "enter" ? 0 : tone;
      const now = from.clone().lerp(to, k);
      const lifted = lt > 0.5 && lt < 2.85 && st.phase !== "enter";
      if (st.phase === "exit" && stopped !== null && lifted) {
        const gone = Math.min(1, st.k / 0.6);
        main.visible = true;
        main.position.set(c[0], c[1], c[2]);
        main.scale.setScalar(1);
        tint(main, now);
        fade(main, 1 - gone);
        setPad(now);
        if (padOrb) padOrb.visible = gone > 0.5;
        born.visible = gone <= 0.5;
        born.position.set(BENCH.padX, padOrbY, BENCH.padZ);
        born.scale.setScalar(1);
        tint(born, now);
        fade(born, gone * 2);
        return;
      }
      if (st.phase === "loop" || (st.phase === "exit" && lifted)) {
        if (padOrb) padOrb.visible = false;
        main.visible = true;
        main.position.set(c[0], c[1], c[2]);
        main.scale.set(1 + 0.12 * squeeze, 1 - 0.14 * squeeze, 1 + 0.12 * squeeze);
        tint(main, now);
        fade(main, 1);
      }
      setPad(st.phase === "enter" ? start : now);
      if (warmMat) warmMat.emissiveIntensity = warmBase * (1 + 2.5 * bump(lt, 0.9, 2.5, 1) * on);
      return;
    }
    if (st.move === "life_forget") {
      const stopped = st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : null;
      const lt = st.phase === "loop" ? st.t : stopped ?? 0;
      const o = forgetOrb(lt);
      const out = st.phase === "exit" && stopped !== null ? Math.min(1, st.k / 0.6) : 0;
      const live2 = st.phase === "loop" || stopped !== null;
      if (live2 && lt >= 0.5 && lt < 2.6) {
        if (padOrb) padOrb.visible = false;
        const c = new THREE.Vector3(o.c[0], o.c[1], o.c[2]);
        main.visible = true;
        const y = c.y + (BENCH.liquidY - c.y) * o.drop;
        main.position.set(c.x, y + BENCH.orbR * (1 - o.melt) * o.drop * 0.2, c.z - 0.06 * o.drop);
        main.scale.set(1 + 1.4 * o.melt, 1 - 0.9 * o.melt, 1 + 1.4 * o.melt);
        tint(main, pad.clone().lerp(new THREE.Color("#d8f6ff"), o.melt));
        fade(main, (1 - ramp(lt, 2.1, 2.55)) * (1 - out));
        splash.visible = true;
        splash.position.set(BENCH.basinX, BENCH.liquidY + 0.008, BENCH.basinZ);
        splash.scale.setScalar(1 + 2.2 * o.melt);
        fade(splash, bump(lt, 1.75, 2.6) * (1 - out));
        if (liquidMat) liquidMat.emissiveIntensity = liquidBase * (1 + 2.6 * bump(lt, 1.7, 2.6, 0.2) * (1 - out));
        if (out > 0) {
          born.visible = true;
          born.position.set(BENCH.padX, padOrbY, BENCH.padZ);
          born.scale.setScalar(1);
          tint(born, pad);
          fade(born, out);
        }
      }
      if (live2 && lt >= 2.6) {
        if (padOrb) padOrb.visible = false;
        born.visible = true;
        born.position.set(BENCH.padX, padOrbY + 0.04 * (1 - o.fresh), BENCH.padZ);
        born.scale.setScalar(0.4 + 0.6 * o.fresh);
        tint(born, pad);
        fade(born, Math.max(out, o.fresh));
        if (o.fresh >= 1 || out >= 1) {
          born.visible = false;
          if (padOrb) padOrb.visible = true;
        }
      }
    }
  };
}

export const BENCH_KIT: Kit = { kind: "orb_bench", face: 1, moves: [lifeSave, lifeUpdate, lifeForget], fx: benchFx };
