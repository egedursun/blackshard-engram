import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { COUNTER_H } from "../../../items/salon";
import type { Held } from "../../frame";
import type { FxState, Live, Spot } from "../types";
import type { Root } from "../bar/common";
import { clamp01, smooth } from "../private/util";
import { show } from "./common";

export const SYNTH_BAY = {
  sill: 0.085,
  inset: 0.02,
  front: 0.05,
  side: 0.05,
  divider: 0.315,
  ringAhead: 0.1,
  coaster: { fromRight: 0.16, fromFront: 0.06, top: 0.088 },
  tap: 1.475,
  form: 0.3,
  pulse: 2.4,
};

export type SynthStation = { home: Root; turn: Root; ring: Vec3; coaster: Vec3; tap: Vec3; floor: number };

export function synthStation(s: Spot): SynthStation {
  const B = SYNTH_BAY;
  const w = s.place.w - B.inset;
  const back = -s.place.d / 2 + B.inset;
  const front = s.place.d / 2 - B.front;
  const zc = (front + back) / 2;
  const nx = (-w / 2 + B.side + (w / 2 - B.divider)) / 2;
  const gx = w / 2 - B.coaster.fromRight;
  const gz = front - B.coaster.fromFront;
  const floor = COUNTER_H + B.sill;
  return {
    home: { p: s.stand, heading: s.look },
    turn: { p: s.stand, heading: s.poseLook },
    ring: s.model(nx, floor, zc + B.ringAhead),
    coaster: s.model(gx, COUNTER_H + B.coaster.top, gz),
    tap: s.model(gx, B.tap, gz),
    floor,
  };
}

export function dispensed(kind: string, at: Vec3, heading: number, k: number): Held {
  const q = smooth(clamp01(k));
  return { kind, hand: null, opacity: q, at, rot: [0, -heading, 0], scale: SYNTH_BAY.form + (1 - SYNTH_BAY.form) * q };
}

export type SynthUser = { owns(move: string): boolean; pulse(st: FxState): number };

export const SYNTH_MOVES: SynthUser[] = [];

export function synthUser(st: Pick<FxState, "move" | "phase">): SynthUser | null {
  if (!st.move || st.phase === "idle") return null;
  return SYNTH_MOVES.find((u) => u.owns(st.move!)) ?? null;
}

export function synthDispenseFx(live: Live) {
  const plate = [...live.parts("synth.plate"), ...live.parts("synth.food")];
  const glass = [...live.parts("synth.glass"), ...live.parts("synth.water")];
  const ring = live.parts("glow.ring").map((o) => o as THREE.Mesh);
  const mats = ring.map((m) => {
    m.material = (m.material as THREE.Material).clone();
    return m.material as THREE.MeshStandardMaterial;
  });
  const base = mats.map((m) => m.emissiveIntensity ?? 1);
  return (st: FxState) => {
    const u = synthUser(st);
    if (!u) {
      mats.forEach((m, i) => (m.emissiveIntensity = base[i]));
      return;
    }
    for (const o of plate) show(o, false);
    for (const o of glass) show(o, false);
    const p = u.pulse(st);
    mats.forEach((m, i) => (m.emissiveIntensity = base[i] * (1 + SYNTH_BAY.pulse * p)));
  };
}
