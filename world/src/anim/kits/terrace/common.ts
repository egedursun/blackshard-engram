import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { house } from "../../../house";
import type { Frame, Held } from "../../frame";
import { bodyRot, type Hold } from "../../face";
import { smooth } from "../../sequence";
import type { Live } from "../types";
import { clamp01 } from "../private/util";
import { CAMERA_HEADING, easedSpeed, pathOf, standing, walkAlong } from "../kit";
import type { Point } from "../../../layout";
import { pivot } from "../salon/common";

export function holdAt(kind: string, f: Pick<Frame, "heading">, h: Hold, hand: "L" | "R" | null = "R", opacity = 1): Held {
  return { kind, hand, opacity, at: h.at, rot: bodyRot(h, f.heading) };
}

export function palmOf(f: Frame, side: "L" | "R"): Vec3 {
  const h = f.hands[side]!;
  return [h.p[0], h.p[1] + (f.rootY ?? 0), h.p[2]];
}

export function mix3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

export function hump(k: number, a: number, b: number): number {
  if (k <= a || k >= b) return 0;
  return Math.sin(((k - a) / (b - a)) * Math.PI);
}

export function ventOf(live: Live): THREE.Vector3 {
  const room = live.place.item ? house.rooms[live.place.item.room] : undefined;
  if (!room) return new THREE.Vector3(live.place.x, 3.6, live.place.z);
  return new THREE.Vector3(room.x + room.w / 2, 3.6, room.y + room.h / 2);
}

export function localOf(live: Live, world: Vec3): THREE.Vector3 {
  const holder = live.model.parent!;
  holder.updateMatrixWorld(true);
  return new THREE.Vector3(...world).applyMatrix4(holder.matrixWorld.clone().invert());
}

export const VIEW_TURN = { ahead: 3, toCamera: 0.7, up: 0.45 };

export function toView(f: Pick<Frame, "x" | "y" | "heading">, y: number): Vec3 {
  const gap = Math.atan2(Math.sin(CAMERA_HEADING - f.heading), Math.cos(CAMERA_HEADING - f.heading));
  const h = f.heading + gap * VIEW_TURN.toCamera;
  return [f.x + Math.sin(h) * VIEW_TURN.ahead, y + VIEW_TURN.up, f.y + Math.cos(h) * VIEW_TURN.ahead];
}

export function towardCamera(heading: number, amount: number): number {
  const gap = Math.atan2(Math.sin(CAMERA_HEADING - heading), Math.cos(CAMERA_HEADING - heading));
  return heading + Math.sign(gap) * Math.min(Math.abs(gap), amount);
}

export const STEP_IN = { lift: 0.025 };

export function liftFoot(f: Frame, k: number): Frame {
  if (k <= 0 || k >= 1) return f;
  const foot = f.feet[k < 0.5 ? "L" : "R"];
  if (foot) foot.p = [foot.p[0], foot.p[1] + STEP_IN.lift * Math.sin(k * 2 * Math.PI) ** 2, foot.p[2]];
  return f;
}

export const TURN_FIRST = { seconds: 0.7 };

export function turnThenWalk(pts: Point[], u: number, seconds: number, t: number, from: number, to: number): Frame {
  const first = Math.atan2(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  if (u < TURN_FIRST.seconds) return pivot(standing(pts[0].x, pts[0].y, from, t), from, first, u / TURN_FIRST.seconds);
  const path = pathOf(pts);
  const walk = seconds - TURN_FIRST.seconds;
  const q = Math.min(1, Math.max(0, (u - TURN_FIRST.seconds) / walk));
  return walkAlong(path, path.length * smooth(q), t, to, first, undefined, undefined, easedSpeed(path.length, walk));
}
