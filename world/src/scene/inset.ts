import * as THREE from "three";

import { SCENE_INSET_EVENT } from "../ui/scene-inset";
import { FOLLOW_EASE, SCREEN_RIGHT } from "./camera";
const SETTLED_PX = 0.5;

export type Inset = { goal: number; now: number };

export function makeInset(): Inset {
  return { goal: 0, now: 0 };
}

export function stepInset(inset: Inset, dt: number, reduced: boolean): number {
  if (reduced) inset.now = inset.goal;
  else inset.now += (inset.goal - inset.now) * Math.min(1, Math.max(dt, 0) * FOLLOW_EASE);
  if (Math.abs(inset.goal - inset.now) < SETTLED_PX) inset.now = inset.goal;
  return inset.now;
}

export function insetTarget(target: THREE.Vector3, width: number, canvasPx: number, rightPx: number): THREE.Vector3 {
  if (rightPx <= 0 || canvasPx <= 0) return target;
  return target.clone().addScaledVector(SCREEN_RIGHT, (Math.min(rightPx, canvasPx) / 2) * (width / canvasPx));
}

export function listenInset(doc: Document, inset: Inset): () => void {
  const on = (e: Event) => {
    const right = Number((e as CustomEvent<{ right?: number }>).detail?.right ?? 0);
    inset.goal = Number.isFinite(right) && right > 0 ? right : 0;
  };
  doc.addEventListener(SCENE_INSET_EVENT, on);
  return () => doc.removeEventListener(SCENE_INSET_EVENT, on);
}
