import * as THREE from "three";
import type { Box } from "../house";

export const ISO = new THREE.Vector3(1, 1, 1).normalize();
export const VIEW_HEADING = Math.atan2(ISO.x, ISO.z);
export const SCREEN_RIGHT = new THREE.Vector3(1, 0, -1).normalize();
export const SCREEN_UP = new THREE.Vector3(-1, 2, -1).normalize();
export const FOLLOW_WIDTH = 14;
export const MIN_WIDTH = 2.4;
export const FOLLOW_HEIGHT = 0.8;
export const FOLLOW_EASE = 5;
export const WHEEL_RATE = 0.0016;
export const FIT_PAD = 1.04;
export const WALL_TOP = 3.0;
export const KEY_PAN = 0.12;
export const KEY_ZOOM = 1.25;
export const KEY_FOLLOW = ["f", "F"];
// Far enough back that the whole station (108 m across) stays in front of the near plane wherever the camera looks.
export const CAMERA_DISTANCE = 160;

export type View = { target: THREE.Vector3; width: number };

export function project(p: THREE.Vector3): [number, number] {
  return [p.dot(SCREEN_RIGHT), p.dot(SCREEN_UP)];
}

export function fitBox(box: Box, aspect: number, top = WALL_TOP, pad = FIT_PAD, bottom = 0): View {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const x of [box[0], box[2]])
    for (const z of [box[1], box[3]])
      for (const y of [bottom, top]) {
        const [sx, sy] = project(new THREE.Vector3(x, y, z));
        x0 = Math.min(x0, sx);
        x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy);
        y1 = Math.max(y1, sy);
      }
  const width = Math.max(x1 - x0, (y1 - y0) * aspect) * pad;
  const mid = new THREE.Vector3((box[0] + box[2]) / 2, top / 2, (box[1] + box[3]) / 2);
  const [mx, my] = project(mid);
  const target = mid
    .clone()
    .addScaledVector(SCREEN_RIGHT, (x0 + x1) / 2 - mx)
    .addScaledVector(SCREEN_UP, (y0 + y1) / 2 - my);
  return { target: groundTarget(target, FOLLOW_HEIGHT), width };
}

export function groundTarget(p: THREE.Vector3, height: number): THREE.Vector3 {
  return p.clone().addScaledVector(ISO, (height - p.y) / ISO.y);
}

export function screenToGround(dxWorld: number, dyWorld: number): THREE.Vector3 {
  const o = new THREE.Vector3().addScaledVector(SCREEN_RIGHT, dxWorld).addScaledVector(SCREEN_UP, dyWorld);
  return o.addScaledVector(ISO, -o.y / ISO.y);
}

export function clampWidth(width: number, max: number): number {
  return Math.min(Math.max(width, MIN_WIDTH), max);
}

export function zoomAt(view: View, ndcX: number, ndcY: number, aspect: number, nextWidth: number): View {
  const k = nextWidth / view.width;
  const dx = (ndcX * view.width) / 2;
  const dy = (ndcY * view.width) / aspect / 2;
  return { target: view.target.clone().add(screenToGround(dx * (1 - k), dy * (1 - k))), width: nextWidth };
}

// Zoomed in, the camera follows its target; zoomed out to the zone (house or station) it eases to the zone, then to the whole map.
export function blendToZone(view: View, zone: View, map: View): THREE.Vector3 {
  const near = blendToHouse(view, zone);
  const span = map.width - zone.width;
  const f = span <= 0 ? 0 : Math.min(Math.max((view.width - zone.width) / span, 0), 1);
  return near.lerp(map.target, f * f * (3 - 2 * f));
}

// Past this share of the whole map's width, a view the viewer has panned eases to the map's centre.
export const FREE_EASE_FROM = 0.85;

// Where the camera looks this frame. Following, it eases to the zone (house or station) and then the whole map as it
// zooms out. Once the viewer has taken the camera (drag, keys, wheel), it stays where they put it at every zoom, so any
// part of the station can be brought to the centre; only the last stretch of zoom eases to the map's centre.
export function framedTarget(view: View, follow: boolean, zone: View, map: View): THREE.Vector3 {
  if (follow) return blendToZone(view, zone, map);
  const from = map.width * FREE_EASE_FROM;
  const f = map.width - from <= 0 ? 0 : Math.min(Math.max((view.width - from) / (map.width - from), 0), 1);
  return view.target.clone().lerp(map.target, f * f * (3 - 2 * f));
}

// Keeps a camera target over the box: the floor point it looks at stays inside, whatever height the target sits at.
export function clampTarget(target: THREE.Vector3, box: Box): THREE.Vector3 {
  const floor = groundTarget(target, 0);
  target.x += Math.min(Math.max(floor.x, box[0]), box[2]) - floor.x;
  target.z += Math.min(Math.max(floor.z, box[1]), box[3]) - floor.z;
  return target;
}

export function blendToHouse(view: View, house: View): THREE.Vector3 {
  const span = house.width - FOLLOW_WIDTH;
  const f = span <= 0 ? 1 : Math.min(Math.max((view.width - FOLLOW_WIDTH) / span, 0), 1);
  const s = f * f * (3 - 2 * f);
  return view.target.clone().lerp(house.target, s);
}

const PAN_KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

export type KeyMove = { kind: "pan"; target: THREE.Vector3 } | { kind: "zoom"; width: number } | { kind: "follow" };

export function keyMove(view: View, key: string, aspect: number, max: number): KeyMove | null {
  const pan = PAN_KEYS[key];
  if (pan) {
    const step = view.width * KEY_PAN;
    return { kind: "pan", target: view.target.clone().add(screenToGround(pan[0] * step, (pan[1] * step) / Math.max(aspect, 0.1))) };
  }
  if (key === "+" || key === "=") return { kind: "zoom", width: clampWidth(view.width / KEY_ZOOM, max) };
  if (key === "-" || key === "_" || key === "−") return { kind: "zoom", width: clampWidth(view.width * KEY_ZOOM, max) };
  if (KEY_FOLLOW.includes(key)) return { kind: "follow" };
  return null;
}

export type Controls = {
  view: View;
  follow: boolean;
  dispose(): void;
};

export function attachControls(canvas: HTMLElement, controls: Controls, limits: { max: () => number; aspect: () => number; clamp: (v: THREE.Vector3) => void }, onFollow: () => void): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  let pinchWidth = 0;
  const size = () => ({ w: canvas.clientWidth || window.innerWidth, h: canvas.clientHeight || window.innerHeight });
  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      pinchWidth = controls.view.width;
    }
  };
  const move = (e: PointerEvent) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, next);
    const { w } = size();
    const perPixel = controls.view.width / w;
    if (pointers.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      if (dx === 0 && dy === 0) return;
      controls.follow = false;
      controls.view.target.add(screenToGround(-dx * perPixel, dy * perPixel));
      limits.clamp(controls.view.target);
    } else if (pointers.size === 2 && pinch > 0) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0) controls.view.width = clampWidth((pinchWidth * pinch) / d, limits.max());
    }
  };
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const { w, h } = size();
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / w) * 2 - 1;
    const ndcY = -(((e.clientY - rect.top) / h) * 2 - 1);
    const next = clampWidth(controls.view.width * Math.exp(e.deltaY * WHEEL_RATE), limits.max());
    const zoomed = zoomAt(controls.view, controls.follow ? 0 : ndcX, controls.follow ? 0 : ndcY, limits.aspect(), next);
    controls.view.width = zoomed.width;
    if (!controls.follow) {
      controls.view.target.copy(zoomed.target);
      limits.clamp(controls.view.target);
    }
  };
  const dbl = () => {
    controls.follow = true;
    controls.view.width = FOLLOW_WIDTH;
    onFollow();
  };
  const key = (e: KeyboardEvent) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const move = keyMove(controls.view, e.key, limits.aspect(), limits.max());
    if (!move) return;
    e.preventDefault();
    if (move.kind === "follow") return dbl();
    if (move.kind === "zoom") {
      controls.view.width = move.width;
      return;
    }
    controls.follow = false;
    controls.view.target.copy(move.target);
    limits.clamp(controls.view.target);
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("dblclick", dbl);
  canvas.addEventListener("keydown", key);
  canvas.style.touchAction = "none";
  controls.dispose = () => {
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
    canvas.removeEventListener("wheel", wheel);
    canvas.removeEventListener("dblclick", dbl);
    canvas.removeEventListener("keydown", key);
  };
}
