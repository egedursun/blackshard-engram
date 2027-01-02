// @vitest-environment happy-dom
import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";

import type { Box } from "../src/house";
import { FIRST_PERSON, FirstPerson } from "../src/owner/first-person";
import { SUBSTEP, WHEEL, actionOf, approach, ease, slide, wheelPixels, type Blocker, type Solid } from "../src/owner/motion";
import { house } from "../src/house";
import { SOLIDS, solids } from "../src/owner/solids";
import { MODALS } from "../src/panel/controller";
import { MODAL_SELECTOR } from "../src/owner/motion";

// The first person's controls, driven as the keys drive them: the maths of the move (owner/motion.ts), and the body
// itself (owner/first-person.ts) stepped at several frame rates on the house's real walls and furniture.

const open = (hard: Blocker[] = [], soft: Blocker[] = [], others: { x: number; y: number }[] = []): Solid => ({ hard, soft, inBounds: () => true, others, reach: FIRST_PERSON.reach });
const wall = (box: Box): Blocker => ({ box, r: SOLIDS.wall, kind: "wall" });

const made: FirstPerson[] = [];
afterEach(() => {
  for (const k of ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft"]) window.dispatchEvent(new KeyboardEvent("keyup", { code: k, key: k }));
  for (const f of made.splice(0)) f.dispose();
});

function body(others: { x: number; y: number }[] = []) {
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const steps: { x: number; y: number }[] = [];
  const fp = new FirstPerson({ scene: new THREE.Scene(), canvas, body: "male", reduced: true, send: () => true, others: () => others, step: (x, y) => steps.push({ x, y }) });
  made.push(fp);
  let t = 0;
  return {
    fp,
    canvas,
    steps,
    run(dt: number, seconds: number, each?: () => void) {
      for (let i = 0; i < Math.round(seconds / dt); i++) {
        t += dt;
        fp.update(dt, t, 0);
        each?.();
      }
    },
  };
}

const down = (code: string, extra: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { code, key: code.replace(/^Key/, "").toLowerCase(), cancelable: true, ...extra }));
const up = (code: string, extra: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent("keyup", { code, key: code.replace(/^Key/, "").toLowerCase(), ...extra }));
// The house's long corridor between the bedroom row and the living row: 66 m of clear floor at y 22.9.
const CORRIDOR = { x: 5.6, y: 22.9, yaw: Math.PI / 2 };
const place = (fp: FirstPerson, at = CORRIDOR) => Object.assign(fp, { x: at.x, y: at.y, yaw: at.yaw });

describe("the first person's keys", () => {
  it("reads the keys by their place on the keyboard, so a Turkish F layout walks with the same fingers", () => {
    expect(actionOf({ code: "KeyW", key: "ğ" })).toBe("fwd");
    expect(actionOf({ code: "KeyA", key: "u" })).toBe("left");
    expect(actionOf({ code: "", key: "D" })).toBe("right");
    expect(actionOf({ code: "KeyF", key: "f" })).toBeNull();
    expect(MODAL_SELECTOR).toBe(MODALS);
  });

  it("lets go of every key when the window loses focus, the page hides, a field or dialog takes the focus, or Command is pressed", () => {
    const cases: [string, () => void][] = [
      ["blur", () => window.dispatchEvent(new Event("blur"))],
      ["hidden", () => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
        Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      }],
      ["field", () => {
        const t = document.createElement("textarea");
        document.body.append(t);
        t.focus();
        t.blur();
        t.remove();
      }],
      ["dialog", () => {
        const d = document.createElement("div");
        d.setAttribute("role", "dialog");
        d.dataset.state = "open";
        const b = document.createElement("button");
        d.append(b);
        document.body.append(d);
        b.focus();
        b.blur();
        d.remove();
      }],
      ["command", () => down("MetaLeft", { key: "Meta", metaKey: true })],
      ["pane", () => document.dispatchEvent(new CustomEvent("engram-world:scene-inset", { detail: { right: 400 } }))],
      // Option held: the letter's key-up carries another character, but the same code.
      ["option", () => up("KeyW", { key: "∑", altKey: true })],
    ];
    for (const [name, act] of cases) {
      const b = body();
      place(b.fp);
      down("ShiftLeft", { key: "Shift", shiftKey: true });
      down("KeyW", { shiftKey: true });
      b.run(1 / 60, 0.3);
      expect(b.fp.probe().keys, name).toEqual(["fwd"]);
      act();
      b.run(1 / 60, 0.6);
      expect(b.fp.probe().keys, name).toEqual([]);
      expect(b.fp.probe().speed, name).toBe(0);
      up("ShiftLeft", { key: "Shift" });
      document.dispatchEvent(new CustomEvent("engram-world:scene-inset", { detail: { right: 0 } }));
    }
  });

  it("never walks while typing, and takes a Shift let go unseen from the next key", () => {
    const b = body();
    place(b.fp);
    const t = document.createElement("input");
    document.body.append(t);
    t.focus();
    t.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", key: "w", bubbles: true, cancelable: true }));
    b.run(1 / 60, 0.5);
    expect(b.fp.probe().speed).toBe(0);
    t.remove();
    down("ShiftLeft", { key: "Shift", shiftKey: true });
    down("KeyW", { shiftKey: true });
    expect(b.fp.probe().run).toBe(true);
    down("KeyW", { repeat: true, shiftKey: false });
    expect(b.fp.probe().run).toBe(false);
  });
});

describe("the first person's pace", () => {
  it("eases exactly: the same distance at any frame rate", () => {
    for (const k of [FIRST_PERSON.accel, FIRST_PERSON.stop]) {
      const at = (n: number) => {
        let v = 0;
        let d = 0;
        for (let i = 0; i < n; i++) {
          const s = approach(v, 2, k, 1 / n);
          v = s.v;
          d += s.d;
        }
        return d;
      };
      expect(Math.abs(at(30) - at(120))).toBeLessThan(1e-9);
    }
  });

  it("walks 2.0 and runs 4.6 m/s, diagonals no faster, and covers the same ground at 30, 60 and 120 fps", () => {
    const covered: number[] = [];
    for (const fps of [30, 60, 120]) {
      const b = body();
      place(b.fp);
      const x0 = b.fp.x;
      down("KeyW");
      b.run(1 / fps, 1.5);
      covered.push(b.fp.x - x0);
      expect(b.fp.probe().speed).toBeCloseTo(FIRST_PERSON.walk, 2);
      up("KeyW");
    }
    expect(Math.max(...covered) - Math.min(...covered)).toBeLessThan(0.005);
    // The diagonals in the court (avlu), with more than 2.5 m clear all round.
    for (const [keys, pace] of [[["KeyW", "KeyA"], FIRST_PERSON.walk], [["KeyS", "KeyD"], FIRST_PERSON.walk], [["ShiftLeft", "KeyW"], FIRST_PERSON.run], [["ShiftLeft", "KeyW", "KeyD"], FIRST_PERSON.run]] as const) {
      const b = body();
      const run = keys.includes("ShiftLeft" as never);
      place(b.fp, { x: 10.25 - (run ? 1.2 : 0), y: 34.25 - (run ? 1.6 : 0), yaw: 0 });
      for (const k of keys) down(k, { shiftKey: keys.includes("ShiftLeft" as never), key: k === "ShiftLeft" ? "Shift" : k.slice(3).toLowerCase() });
      b.run(1 / 60, run ? 0.6 : 0.8);
      expect(b.fp.probe().speed, keys.join("+")).toBeCloseTo(pace, run ? 1 : 2);
      for (const k of keys) up(k, { key: k === "ShiftLeft" ? "Shift" : k.slice(3).toLowerCase() });
    }
  });

  it("stops short once the keys are let go, and a long frame moves it no further than a tenth of a second", () => {
    const b = body();
    place(b.fp);
    down("ShiftLeft", { key: "Shift", shiftKey: true });
    down("KeyW", { shiftKey: true });
    b.run(1 / 60, 1);
    up("KeyW");
    up("ShiftLeft", { key: "Shift" });
    const x = b.fp.x;
    b.run(1 / 60, 1);
    expect(b.fp.x - x).toBeLessThan(0.4);
    expect(b.fp.probe().speed).toBe(0);
    down("KeyW");
    b.run(1 / 60, 1);
    const x1 = b.fp.x;
    b.run(2, 2);
    expect(b.fp.x - x1).toBeLessThanOrEqual(FIRST_PERSON.walk * FIRST_PERSON.maxDt + 1e-6);
  });

  it("looks with the wheel the same with a mouse in pixels or lines, and eases back to level", () => {
    expect(wheelPixels({ deltaY: 3, deltaMode: 1 })).toBeCloseTo(wheelPixels({ deltaY: 100, deltaMode: 0 }), 6);
    expect(wheelPixels({ deltaY: 5000, deltaMode: 0 })).toBe(WHEEL.max);
    const b = body();
    b.canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, deltaMode: 0, cancelable: true, bubbles: true }));
    b.run(1 / 60, 0.4);
    expect(b.fp.pitch).toBeCloseTo(0.22, 2);
    b.run(1 / 60, 2.5);
    expect(Math.abs(b.fp.pitch)).toBeLessThan(0.01);
  });
});

describe("the first person's collisions", () => {
  it("slides along a wall at its radius without sticking, and turns into a doorway it meets off centre", () => {
    const w = wall([-10, 1, 10, 1.16]);
    let p = { x: 0, y: 0.5 };
    const ys: number[] = [];
    for (let i = 0; i < 60; i++) {
      p = slide(p, 0.03, 0.02, open([w]));
      ys.push(p.y);
    }
    expect(p.x).toBeCloseTo(1.8, 6);
    expect(Math.max(...ys.slice(20))).toBeCloseTo(1 - SOLIDS.wall, 6);
    expect(Math.min(...ys.slice(20))).toBeCloseTo(1 - SOLIDS.wall, 6);
    // A doorway 1.1 m wide between two wall ends; the body comes at it 0.35 m off its centre and walks straight on.
    const jambs = [wall([-5, 1, -0.55, 1.16]), wall([0.55, 1, 5, 1.16])];
    let q = { x: 0.5, y: 0 };
    for (let i = 0; i < 80; i++) q = slide(q, 0, 0.03, open(jambs));
    expect(q.y).toBeGreaterThan(1.5);
  });

  it("stops at walls and big furniture, is only nudged by small decor and walks over mats", () => {
    const { hard, soft } = solids();
    const kindOf = (b: readonly number[]) => {
      const cx = (b[0] + b[2]) / 2;
      const cy = (b[1] + b[3]) / 2;
      const inBox = (h: Blocker) => cx >= h.box[0] - 1e-9 && cx <= h.box[2] + 1e-9 && cy >= h.box[1] - 1e-9 && cy <= h.box[3] + 1e-9;
      return hard.find(inBox)?.kind ?? (soft.find(inBox) ? "decor" : "none");
    };
    const item = (kind: string) => house.items.find((i) => i.item === kind)!.box;
    const obstacle = (name: string) => house.obstacles.find((o) => o.name === name)!.box;
    expect(kindOf(house.walls[0].box)).toBe("wall");
    expect(kindOf(item("glass_wall"))).toBe("wall");
    expect(kindOf(obstacle("cam bolme"))).toBe("wall");
    for (const k of ["sofa", "bed", "dining_table", "wardrobe", "bar_counter"]) expect(kindOf(item(k)), k).toBe("item");
    for (const n of ["saksi", "lamba", "tabure", "yan sehpa"]) expect(kindOf(obstacle(n)), n).toBe("decor");
    expect(kindOf(item("yoga_mat"))).toBe("none");
    expect(SOLIDS.item).toBeLessThan(SOLIDS.wall);
  });

  it("rounds a furniture corner no faster than it walks", () => {
    const sofa: Blocker = { box: [0.1, 1.1, 2.9, 1.9], r: SOLIDS.item + 0.1, kind: "item" };
    for (const x0 of [2.6, 2.9, 3.1]) {
      let p = { x: x0, y: 0.4 };
      let fastest = 0;
      for (let i = 0; i < 120; i++) {
        const q = slide(p, 0.02, 0.03, open([sofa]));
        fastest = Math.max(fastest, Math.hypot(q.x - p.x, q.y - p.y));
        p = q;
      }
      expect(fastest, String(x0)).toBeLessThanOrEqual(Math.hypot(0.02, 0.03) * 1.05 + 1e-9);
      expect(p.y, String(x0)).toBeGreaterThan(2.5);
    }
  });

  it("never steps through a thin wall, however long the step", () => {
    const glass = wall([-5, 1, 5, 1.02]);
    for (const step of [0.05, 0.5, 3]) {
      const p = slide({ x: 0, y: 0 }, 0, step * 4, open([glass]));
      expect(p.y, String(step)).toBeLessThanOrEqual(1 - SOLIDS.wall + 1e-9);
    }
    expect(SUBSTEP).toBeLessThan(Math.min(SOLIDS.item, SOLIDS.wall));
  });

  it("passes a gap between two pieces of furniture as wide as the body's furniture radius allows", () => {
    const gap = 2 * SOLIDS.item + 0.02;
    const a: Blocker = { box: [-3, 1, -gap / 2, 2], r: SOLIDS.item, kind: "item" };
    const b: Blocker = { box: [gap / 2, 1, 3, 2], r: SOLIDS.item, kind: "item" };
    let p = { x: 0.05, y: 0 };
    for (let i = 0; i < 120; i++) p = slide(p, 0, 0.03, open([a, b]));
    expect(p.y).toBeGreaterThan(2.5);
  });

  it("walks past small decor, nudged around it, instead of stopping", () => {
    const pot: Blocker = { box: [-0.16, 1, 0.16, 1.32], r: SOLIDS.nudge, kind: "decor" };
    let p = { x: 0, y: 0 };
    for (let i = 0; i < 120; i++) {
      p = slide(p, 0, 2 / 60, open([], [pot]));
      p = ease(p, open([], [pot]), FIRST_PERSON.push, 1 / 60, { x: 0, y: 2 / 60 });
    }
    expect(p.y).toBeGreaterThan(3);
    // Between a wall and a pot the nudge has nowhere to go: it never speeds the walk along the wall.
    const side = wall([-5, 1.4, 5, 1.56]);
    const potAtWall: Blocker = { box: [0.9, 0.9, 1.22, 1.22], r: SOLIDS.nudge, kind: "decor" };
    let q = { x: 0, y: 1.1 };
    let fastest = 0;
    for (let i = 0; i < 90; i++) {
      const s = open([side], [potAtWall]);
      const a = slide(q, 4.6 / 60, 0, s);
      const b = ease(a, s, FIRST_PERSON.push, 1 / 60, { x: 4.6 / 60, y: 0 });
      fastest = Math.max(fastest, Math.hypot(b.x - q.x, b.y - q.y) * 60);
      q = b;
    }
    expect(fastest).toBeLessThan(4.6 * 1.06);
  });

  it("is nudged aside by a body walking into it, never snapped, and never into a wall", () => {
    const other = { x: -2, y: 0 };
    const b = body([other]);
    place(b.fp);
    const o = { x: b.fp.x - 2, y: b.fp.y };
    other.x = o.x;
    other.y = o.y;
    let nearest = Infinity;
    let jump = 0;
    let last = { x: b.fp.x, y: b.fp.y };
    b.run(1 / 60, 2.5, () => {
      other.x += 1.5 / 60;
      nearest = Math.min(nearest, Math.hypot(b.fp.x - other.x, b.fp.y - other.y));
      jump = Math.max(jump, Math.hypot(b.fp.x - last.x, b.fp.y - last.y));
      last = { x: b.fp.x, y: b.fp.y };
    });
    expect(nearest).toBeGreaterThan(FIRST_PERSON.reach - 0.05);
    expect(jump).toBeLessThan((FIRST_PERSON.push + 0.1) / 60);
  });

  it("comes out of the capsule on a free spot, clear of the engram standing there", () => {
    const b = body([{ x: 8.5, y: 30.38 }]);
    expect(Math.hypot(b.fp.x - 8.5, b.fp.y - 30.38)).toBeGreaterThanOrEqual(FIRST_PERSON.reach - 1e-6);
    const { hard } = solids();
    for (const h of hard) {
      const d = Math.hypot(Math.max(h.box[0] - b.fp.x, 0, b.fp.x - h.box[2]), Math.max(h.box[1] - b.fp.y, 0, b.fp.y - h.box[3]));
      expect(d).toBeGreaterThanOrEqual(h.r - 1e-6);
    }
  });

  it("keeps the eyes and the near plane inside the body, so hugging a wall or a sofa never clips it", () => {
    const halfH = FIRST_PERSON.near * Math.tan(((FIRST_PERSON.fov / 2) * Math.PI) / 180);
    // A wide window with the panel open shifts the view up to 30 % of the width to one side.
    const halfW = halfH * (21 / 9) * 1.6;
    // The near plane's farthest corner from the body's centre, across the floor (walls and furniture stand upright).
    const corner = Math.hypot(FIRST_PERSON.ahead + FIRST_PERSON.near, halfW);
    expect(halfH).toBeLessThan(0.05);
    expect(corner).toBeLessThan(Math.min(SOLIDS.item, SOLIDS.wall) - 0.03);
  });
});

describe("the first person's feet", () => {
  it("plants each foot where it lands, in any direction, with a footfall as it lands", () => {
    for (const keys of [["KeyW"], ["KeyS"], ["KeyD"], ["ShiftLeft", "KeyW"]]) {
      const b = body();
      place(b.fp);
      for (const k of keys) down(k, { shiftKey: keys.includes("ShiftLeft"), key: k === "ShiftLeft" ? "Shift" : k.slice(3).toLowerCase() });
      const v = new THREE.Vector3();
      const was: Record<string, THREE.Vector3 | null> = { L: null, R: null };
      let slid = 0;
      b.run(1 / 60, 1);
      const before = b.steps.length;
      b.run(1 / 60, 1, () => {
        b.fp.rig.root.updateMatrixWorld(true);
        const planted = b.fp.probe().planted;
        (["L", "R"] as const).forEach((s, i) => {
          const p = b.fp.rig.joints[`foot.${s}`].getWorldPosition(v.clone());
          if (planted[i] && was[s]) slid = Math.max(slid, Math.hypot(p.x - was[s]!.x, p.z - was[s]!.z));
          was[s] = planted[i] ? p : null;
        });
      });
      expect(slid, keys.join("+")).toBeLessThan(0.004);
      const steps = b.steps.length - before;
      expect(steps, keys.join("+")).toBeGreaterThanOrEqual(2);
      expect(steps, keys.join("+")).toBeLessThanOrEqual(4);
      for (const k of keys) up(k, { key: k === "ShiftLeft" ? "Shift" : k.slice(3).toLowerCase() });
      // Let go: the feet come to rest and stop stepping.
      b.run(1 / 60, 1.2);
      const rest = b.steps.length;
      b.run(1 / 60, 1);
      expect(b.steps.length, keys.join("+")).toBe(rest);
      expect(b.fp.probe().planted).toEqual([true, true]);
    }
  });
});
