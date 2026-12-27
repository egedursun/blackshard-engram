import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { lookFor } from "../../src/character/outfit";
import { createArcheryScene, type BowFrame, type Flight } from "../../src/panel/games/aim/archery-scene";
import { airOf, flightIn, headingAt, lowCm, makePlan, pointAt, predict, pushCm, speedOf, type Plan } from "../../src/panel/games/aim/flight";
import { paneArrowLength } from "../../src/panel/games/aim/props/arrow";
import { bowRoutine, hashOf } from "../../src/panel/games/aim/routine";
import { AIM_BUDGET, BOW_PHYSICS, BOW_SCENE, PANE_ARROW } from "../../src/panel/games/aim/rules";
import { arrowLength as gaugeArrow, pushWords, strength, towardDeg, towardWord } from "../../src/panel/games/aim/wind-gauge";
import { AIM_WORDS } from "../../src/panel/games/aim/words";
import { createCharge } from "../../src/panel/games/skill3d/charge";
import type { SkillHost } from "../../src/panel/games/skill3d/host";

const PANE = { w: 467, h: 361 };

function fakeHost(): SkillHost {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, PANE.w / PANE.h, 0.02, 60);
  return {
    scene,
    camera,
    tokens: { mine: "#22d3ee", theirs: "#f472b6", backdrop: "#101019", text: "#fff", muted: "#aaa", warning: "#fb0" },
    reduced: false,
    stats: { calls: 0, triangles: 0, frames: 0, budget: 60 },
    request() {},
    animate() {
      return () => {};
    },
    resize() {},
    track: <T,>(r: T) => r,
    onReduced: () => () => {},
    dispose() {},
  };
}

function rules(): Record<string, number> {
  const text = readFileSync(join(__dirname, "../../server/src/rules/archery.rs"), "utf8");
  const out: Record<string, number> = {};
  for (const m of text.matchAll(/pub const (\w+): f64 = ([\d.]+);/g)) out[m[1]] = Number(m[2]);
  return out;
}

function frame(over: Partial<BowFrame>): BowFrame {
  return { view: "chase", draw: 0, aim: [0, 0], nocked: false, loose: -1, stuck: [], flying: null, archer: null, wind: { speed: 4, from: 70 }, time: 2, still: false, ...over };
}

function screen(camera: THREE.PerspectiveCamera, p: THREE.Vector3): { x: number; y: number; front: boolean } {
  camera.updateMatrixWorld();
  const v = p.clone().project(camera);
  return { x: ((v.x + 1) / 2) * PANE.w, y: ((1 - v.y) / 2) * PANE.h, front: v.z < 1 && v.z > -1 };
}

function inside(s: { x: number; y: number; front: boolean }): boolean {
  return s.front && s.x >= 0 && s.x <= PANE.w && s.y >= 0 && s.y <= PANE.h;
}

function shownWidth(camera: THREE.PerspectiveCamera, at: THREE.Vector3, size: number): number {
  const d = at.distanceTo(camera.position);
  return (size / (2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))) * PANE.h;
}

function shot(s: ReturnType<typeof createArcheryScene>, who: "owner" | "engram", aim: [number, number], wind: [number, number]): Plan {
  const g = predict(aim, 1, airOf(wind[0], wind[1]));
  const p = makePlan();
  s.launch(who, p.from);
  s.faceInto(p.still, ...g.still);
  s.faceInto(p.to, ...g.to);
  p.time = g.time;
  p.speed = g.speed;
  p.head = g.head;
  return p;
}

describe("archery pane: the arrow and its flight read at the pane's size", () => {
  const look = lookFor("male");
  const tones = { mine: "#22d3ee", theirs: "#f472b6" };

  it("builds a blocky readable arrow: thick shaft, faceted head, big tinted vanes and a nock, no part over eight facets", () => {
    expect(paneArrowLength()).toBeGreaterThan(0.7);
    expect(paneArrowLength()).toBeLessThan(0.78);
    expect(PANE_ARROW.shaft.r * 2).toBeGreaterThanOrEqual(0.014);
    expect(PANE_ARROW.vane.high).toBeGreaterThanOrEqual(0.025);
    expect(PANE_ARROW.shaft.sides).toBeLessThanOrEqual(8);
    expect(PANE_ARROW.head.sides).toBeLessThanOrEqual(8);
    const host = fakeHost();
    createArcheryScene(host, look, tones, "summer");
    const parts = host.scene.children.filter((c) => c.name.startsWith("arrow.")).map((c) => c.name);
    expect(parts).toContain("arrow.tone");
    host.scene.traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.CylinderGeometry | undefined;
      if (g?.type === "CylinderGeometry") expect(g.parameters.radialSegments).toBeLessThanOrEqual(8);
    });
  });

  it("follows every flight with the camera: from the end of the release to the face, the arrow stays on screen and big enough to read", () => {
    for (const who of ["owner", "engram"] as const)
      for (const wind of [[0.5, 0], [4, 70], [7, 290], [6, 180]] as [number, number][]) {
        const host = fakeHost();
        const s = createArcheryScene(host, look, tones, "summer");
        const plan = shot(s, who, [20, -15], wind);
        const fl: Flight = { plan, alt: null, mix: 1, t: 0, tone: who === "owner" ? "mine" : "theirs", from: who };
        const start = BOW_SCENE.loose.hold / plan.time;
        for (let k = 0; k <= 30; k++) {
          const u = start + ((1 - start) * k) / 30;
          fl.t = u * plan.time;
          s.draw(frame({ view: "chase", flying: fl }));
          const pr = s.probe();
          expect(pr.shown).toBe(true);
          const nock = screen(host.camera, pr.nock);
          const tip = screen(host.camera, pr.tip);
          expect(inside(nock) || inside(tip), `${who} ${wind} at ${u.toFixed(2)}`).toBe(true);
          const mid = pr.nock.clone().lerp(pr.tip, 0.15);
          expect(shownWidth(host.camera, mid, pr.vane * 2), `vanes at ${u.toFixed(2)}`).toBeGreaterThan(4);
          expect(host.scene.getObjectByName("fx.trail")!.visible).toBe(true);
        }
      }
  });

  it("shows the release in first person with the trail leaving the bow, then lands on a close view where the arrow is long on screen", () => {
    const host = fakeHost();
    const s = createArcheryScene(host, look, tones, "summer");
    const plan = shot(s, "owner", [0, 0], [3, 90]);
    const fl: Flight = { plan, alt: null, mix: 1, t: 0.15, tone: "mine", from: "owner" };
    s.draw(frame({ view: "aim", loose: 0.15, fov: 11, flying: fl }));
    expect(host.scene.getObjectByName("fx.trail")!.visible).toBe(true);
    const x = -11.5;
    const y = 4;
    s.draw(frame({ view: "close", focus: [x, y], fov: BOW_SCENE.close.zoomFov, orbit: 1, stuck: [{ x, y, tone: "mine" }] }));
    const at = s.faceAt(x, y);
    const nock = at.clone().add(new THREE.Vector3(0.012 * -1, 0.075, 1).normalize().multiplyScalar(PANE_ARROW.length - PANE_ARROW.bury));
    const a = screen(host.camera, at);
    const b = screen(host.camera, nock);
    expect(inside(a)).toBe(true);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(60);
  });

  it("stays inside the draw-call budget in every view", () => {
    const host = fakeHost();
    const s = createArcheryScene(host, look, tones, "summer");
    const plan = shot(s, "engram", [0, 0], [4, 70]);
    const fl: Flight = { plan, alt: null, mix: 1, t: 0.4, tone: "theirs", from: "engram" };
    const count = () => {
      let n = 0;
      host.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        let shown = true;
        for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) shown = false;
        if (m.isMesh && shown) n += Array.isArray(m.material) ? m.material.length : 1;
      });
      return n;
    };
    s.draw(frame({ view: "chase", flying: fl }));
    expect(count()).toBeLessThanOrEqual(AIM_BUDGET.archery);
    s.draw(frame({ view: "engram", archer: { raise: 1, draw: 1, nocked: true } }));
    expect(count()).toBeLessThanOrEqual(AIM_BUDGET.archery);
  });
});

describe("archery wind: the pane flies the server's physics", () => {
  it("mirrors the server's constants", () => {
    const r = rules();
    expect(BOW_PHYSICS.speed).toBe(r.SPEED_MPS);
    expect(BOW_PHYSICS.drag).toBe(r.DRAG_PER_M);
    expect(BOW_PHYSICS.distance).toBe(r.DISTANCE_M);
    expect(BOW_PHYSICS.gravity).toBe(r.GRAVITY);
    expect(BOW_PHYSICS.brace).toBe(r.BRACE);
    expect(BOW_PHYSICS.drawMin).toBe(r.DRAW_MIN);
  });

  it("computes the same reference pushes as the server test", () => {
    const full = speedOf(1);
    const [x, y] = pushCm(full, { cross: 4, head: 3 });
    expect(x).toBeCloseTo(17.07, 1);
    expect(y).toBeCloseTo(-3.98, 1);
    expect(flightIn(full, 3)).toBeCloseTo(0.93554, 3);
    expect(lowCm(speedOf(0.99))).toBeGreaterThan(10);
    expect(pushCm(full, { cross: 1, head: 0 })[0]).toBeGreaterThan(3.5);
    const right = airOf(5, 90);
    expect(right.cross).toBeLessThan(0);
    expect(Math.abs(right.head)).toBeLessThan(1e-9);
    expect(airOf(5, 0).head).toBeCloseTo(5, 9);
  });

  it("flies from the bow to the server's landing, the wind bending the path by exactly the stored push", () => {
    const p = makePlan();
    p.from.set(0, 1.49, 0.05);
    p.still.set(0.1, 1.2, -50);
    p.to.set(0.271, 1.16, -50);
    p.speed = 56;
    p.head = 3;
    p.time = flightIn(56, 3);
    const out = new THREE.Vector3();
    expect(pointAt(out, p, 0).distanceTo(p.from)).toBeLessThan(1e-9);
    expect(pointAt(out, p, p.time).distanceTo(p.to)).toBeLessThan(1e-9);
    let last = -Infinity;
    let apex = 0;
    for (let k = 1; k <= 40; k++) {
      pointAt(out, p, (p.time * k) / 40);
      expect(-out.z).toBeGreaterThan(last);
      last = -out.z;
      apex = Math.max(apex, out.y - p.from.y);
    }
    expect(apex).toBeGreaterThan(0.6);
    expect(apex).toBeLessThan(1.3);
    const half = pointAt(new THREE.Vector3(), p, p.time / 2);
    const straight = p.from.x + (p.still.x - p.from.x) * 0.5;
    expect(half.x - straight).toBeGreaterThan(0);
    expect(half.x - straight).toBeLessThan(p.to.x - p.still.x);
    expect(headingAt(new THREE.Vector3(), p, p.time).z).toBeLessThan(0);
  });
});

describe("archery wind gauge and controls", () => {
  it("points where the wind blows, sizes by strength and words the last push", () => {
    expect(towardDeg(90)).toBe(270);
    expect(towardDeg(0)).toBe(180);
    expect(strength(0)).toBe(0);
    expect(strength(7)).toBe(5);
    expect(strength(3)).toBe(3);
    expect(gaugeArrow(6)).toBeGreaterThan(gaugeArrow(2));
    const en = AIM_WORDS.en;
    expect(towardWord(en, 90)).toBe("left");
    expect(towardWord(en, 270)).toBe("right");
    expect(towardWord(en, 180)).toBe("downrange");
    expect(pushWords(en, { x: -12.4, y: -3.2 })).toBe("12 cm left · 3 cm low");
    expect(pushWords(AIM_WORDS.tr, { x: 8, y: 0.2 })).toBe("8 cm sağa");
  });

  it("keeps the unified hold-to-draw controls and the routine the house range follows", () => {
    const log: string[] = [];
    const c = createCharge(() => ({ canStart: () => true, onStart: () => log.push("start"), onRelease: (_n, held) => log.push(`release ${held.toFixed(1)}`), onCancel: () => log.push("cancel") }));
    const key = (k: string) => ({ key: k, repeat: false, preventDefault() {} });
    c.keyDown(key(" "));
    c.release(performance.now() + 900);
    expect(log[0]).toBe("start");
    expect(log[1]).toMatch(/^release 0\.9/);
    expect(c.pointerDown({ button: 0 })).toBe(true);
    c.keyDown(key("Escape"));
    expect(log[3]).toBe("cancel");
    const r = bowRoutine(hashOf(3, 1), 0.93);
    expect(r.steps.map((s) => s.name)).toEqual(["nock", "raise", "draw", "hold", "loose", "flight", "beat"]);
  });
});
