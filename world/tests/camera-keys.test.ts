import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { KEY_PAN, KEY_ZOOM, MIN_WIDTH, attachControls, keyMove, project, type Controls } from "../src/scene/camera";

const view = () => ({ target: new THREE.Vector3(4, 0.8, 6), width: 10 });

function screenShift(a: THREE.Vector3, b: THREE.Vector3): [number, number] {
  const [ax, ay] = project(a);
  const [bx, by] = project(b);
  return [bx - ax, by - ay];
}

describe("keyboard camera", () => {
  it("pans one step of the view with the arrows, in the direction of the arrow on screen", () => {
    const v = view();
    const step = v.width * KEY_PAN;
    const right = keyMove(v, "ArrowRight", 1.6, 40);
    const up = keyMove(v, "ArrowUp", 1.6, 40);
    const left = keyMove(v, "ArrowLeft", 1.6, 40);
    const down = keyMove(v, "ArrowDown", 1.6, 40);
    if (right?.kind !== "pan" || up?.kind !== "pan" || left?.kind !== "pan" || down?.kind !== "pan") throw new Error("not a pan");
    const [rx, ry] = screenShift(v.target, right.target);
    expect(rx).toBeCloseTo(step, 5);
    expect(ry).toBeCloseTo(0, 5);
    const [ux, uy] = screenShift(v.target, up.target);
    expect(ux).toBeCloseTo(0, 5);
    expect(uy).toBeCloseTo(step / 1.6, 5);
    expect(screenShift(v.target, left.target)[0]).toBeCloseTo(-step, 5);
    expect(screenShift(v.target, down.target)[1]).toBeCloseTo(-step / 1.6, 5);
    expect(right.target.y).toBeCloseTo(v.target.y, 5);
  });

  it("zooms with + and − inside the limits and follows the agent with F", () => {
    expect(keyMove(view(), "+", 1.6, 40)).toEqual({ kind: "zoom", width: 10 / KEY_ZOOM });
    expect(keyMove(view(), "=", 1.6, 40)).toEqual({ kind: "zoom", width: 10 / KEY_ZOOM });
    expect(keyMove(view(), "-", 1.6, 40)).toEqual({ kind: "zoom", width: 10 * KEY_ZOOM });
    expect(keyMove(view(), "−", 1.6, 40)).toEqual({ kind: "zoom", width: 10 * KEY_ZOOM });
    expect(keyMove({ ...view(), width: MIN_WIDTH }, "+", 1.6, 40)).toEqual({ kind: "zoom", width: MIN_WIDTH });
    expect(keyMove({ ...view(), width: 39 }, "-", 1.6, 40)).toEqual({ kind: "zoom", width: 40 });
    expect(keyMove(view(), "f", 1.6, 40)).toEqual({ kind: "follow" });
    expect(keyMove(view(), "F", 1.6, 40)).toEqual({ kind: "follow" });
    expect(keyMove(view(), "a", 1.6, 40)).toBeNull();
    expect(keyMove(view(), "Enter", 1.6, 40)).toBeNull();
  });

  it("drives the controls from the canvas: a pan stops following and is clamped, F follows again, modifier keys are left alone", () => {
    const listeners = new Map<string, (e: unknown) => void>();
    const canvas = { clientWidth: 800, clientHeight: 500, style: {}, addEventListener: (t: string, f: (e: unknown) => void) => listeners.set(t, f), removeEventListener: (t: string) => listeners.delete(t), getBoundingClientRect: () => ({ left: 0, top: 0 }) } as unknown as HTMLElement;
    const controls: Controls = { view: view(), follow: true, dispose: () => {} };
    let followed = 0;
    attachControls(canvas, controls, { max: () => 40, aspect: () => 1.6, clamp: (v) => (v.x = Math.min(v.x, 4.5)) }, () => followed++);
    const press = (key: string, extra: Record<string, boolean> = {}) => {
      let prevented = false;
      listeners.get("keydown")!({ key, altKey: false, metaKey: false, ctrlKey: false, ...extra, preventDefault: () => (prevented = true) });
      return prevented;
    };
    expect(press("ArrowRight")).toBe(true);
    expect(controls.follow).toBe(false);
    expect(controls.view.target.x).toBeLessThanOrEqual(4.5);
    expect(press("+")).toBe(true);
    expect(controls.view.width).toBeCloseTo(10 / KEY_ZOOM, 5);
    expect(press("+", { ctrlKey: true })).toBe(false);
    expect(press("q")).toBe(false);
    expect(press("f")).toBe(true);
    expect(controls.follow).toBe(true);
    expect(followed).toBe(1);
    controls.dispose();
    expect(listeners.has("keydown")).toBe(false);
  });
});
