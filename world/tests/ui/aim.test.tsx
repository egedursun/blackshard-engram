import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { lookFor } from "../../src/character/outfit";
import { createArcheryScene, type BowFrame } from "../../src/panel/games/aim/archery-scene";
import { cardOf, drawAt, shotsOf } from "../../src/panel/games/aim/archery-pane";
import { checkout } from "../../src/panel/games/aim/checkout";
import { createDartsScene, type DartsFrame } from "../../src/panel/games/aim/darts-scene";
import { flightOf, historyOf, meterAt, shownState } from "../../src/panel/games/aim/darts-pane";
import { dartLength } from "../../src/panel/games/aim/props/dart";
import { arrowLength } from "../../src/panel/games/aim/props/arrow";
import { bowRoutine, dartsRoutine, hashOf } from "../../src/panel/games/aim/routine";
import { AIM_BUDGET, BOW_INPUT, BOW_SWAY, DART_INPUT, DART_SWAY, ROUTINE } from "../../src/panel/games/aim/rules";
import { amplitude, makeSway, tremorAt } from "../../src/panel/games/aim/sway";
import { windAt } from "../../src/panel/games/aim/wind";
import type { ArcheryView, ArrowView, DartView, DartsView, GameView, WindView } from "../../src/protocol";
import type { SkillHost } from "../../src/panel/games/skill3d/host";

const BLOB = /^(sph|hemi|ico|cap):/;
const ROUND_PARTS = /(^|\.)(ball|fx|glow)(\.|$)/;

function fakeHost(): SkillHost {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1.4, 0.02, 60);
  return {
    scene,
    camera,
    tokens: { mine: "#22d3ee", theirs: "#f472b6", backdrop: "#101019", text: "#fff", muted: "#aaa", warning: "#fb0" },
    reduced: false,
    stats: { calls: 0, triangles: 0, frames: 0, budget: 45 },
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

function visibleDraws(scene: THREE.Scene, camera: THREE.Camera): number {
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let draws = 0;
  let shadows = 0;
  const seen = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!(m.isMesh || (o as THREE.Points).isPoints) || !seen(o)) return;
    const mats = Array.isArray(m.material) ? m.material.length : 1;
    if (m.castShadow) shadows += mats;
    if (m.frustumCulled && m.geometry && !frustum.intersectsObject(m)) return;
    draws += mats;
  });
  void camera;
  return draws + shadows;
}

function styleProblems(root: THREE.Object3D): string[] {
  const out: string[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name.startsWith("character.")) return;
    const g = m.geometry;
    if ((BLOB.test(g.name) || g.type === "SphereGeometry" || g.type === "CapsuleGeometry" || g.type === "IcosahedronGeometry") && !ROUND_PARTS.test(m.name)) out.push(`blob ${m.name}`);
    if (g.type === "CylinderGeometry" && (g as THREE.CylinderGeometry).parameters.radialSegments > 8) out.push(`round ${m.name}`);
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mt of mats) if (!(mt as THREE.ShaderMaterial).isShaderMaterial && !mt.name.startsWith("[") && !(o as THREE.SkinnedMesh).isSkinnedMesh) out.push(`material ${m.name}:${mt.name}`);
  });
  return out;
}

function dart(over: Partial<DartView>): DartView {
  return { x: 0, y: 0, points: 0, ring: "single", number: 0, at: 0, aim_x: 0, aim_y: 0, speed: 6, pitch: 0.36, yaw: 0, flight: 0.34, ...over };
}

describe("darts and archery: routines, rules and the score sheets", () => {
  it("plays the engram's pre-shot routine briskly, within the routine bounds, varied and repeatable", () => {
    const darts = Array.from({ length: 40 }, (_, i) => dartsRoutine(hashOf(7, i), 0.34));
    const bows = Array.from({ length: 40 }, (_, i) => bowRoutine(hashOf(7, i), 0.93));
    for (const r of [...darts, ...bows]) {
      expect(r.release).toBeGreaterThanOrEqual(ROUTINE.min);
      expect(r.release).toBeLessThanOrEqual(ROUTINE.max);
      expect(r.total).toBeGreaterThan(r.release);
    }
    expect(new Set(darts.map((r) => r.release.toFixed(2))).size).toBeGreaterThan(20);
    expect(dartsRoutine(hashOf(7, 3), 0.34)).toEqual(darts[3]);
    expect(darts[0].steps.map((s) => s.name)).toEqual(["settle", "aim", "pause", "draw", "push", "flight", "beat"]);
    expect(bows[0].steps.map((s) => s.name)).toEqual(["nock", "raise", "draw", "hold", "loose", "flight", "beat"]);
  });

  it("names standard checkouts as a UI fact and knows the bogey numbers", () => {
    expect(checkout(170, 3)).toEqual(["T20", "T20", "Bull"]);
    expect(checkout(100, 3)).toEqual(["T20", "D20"]);
    expect(checkout(49, 2)).toEqual(["S9", "D20"]);
    expect(checkout(32, 1)).toEqual(["D16"]);
    for (const bogey of [169, 168, 166, 165, 163, 162, 159]) expect(checkout(bogey, 3)).toBeNull();
    expect(checkout(101, 1)).toBeNull();
  });

  it("runs the darts power meter up and down without ever firing on its own, and draws the bow to full in under a second", () => {
    expect(meterAt(0)).toBe(0);
    expect(meterAt(DART_INPUT.cycle / 2)).toBeCloseTo(0.5, 5);
    expect(meterAt(DART_INPUT.cycle)).toBeCloseTo(1, 5);
    expect(meterAt(DART_INPUT.cycle * 1.5)).toBeCloseTo(0.5, 5);
    expect(meterAt(DART_INPUT.cycle * 2)).toBeCloseTo(0, 5);
    for (let t = 0; t < 10; t += 0.07) expect(meterAt(t)).toBeGreaterThanOrEqual(0);
    const green = Array.from({ length: 1100 }, (_, i) => meterAt(i / 1000)).filter((v) => v >= DART_INPUT.sweet[0] && v <= DART_INPUT.sweet[1]).length;
    expect(green).toBeGreaterThan(100);
    expect(green).toBeLessThan(130);
    expect(flightOf(0.5)).toBeCloseTo(DART_INPUT.flight, 5);
    expect(flightOf(1)).toBeLessThan(flightOf(0));
    expect(drawAt(0)).toBe(0);
    expect(drawAt(BOW_INPUT.drawTime)).toBeGreaterThanOrEqual(BOW_INPUT.full);
    expect(BOW_INPUT.drawTime).toBeLessThan(1);
    expect(drawAt(BOW_INPUT.drawTime / 4)).toBeLessThan(BOW_INPUT.letDown);
  });

  it("sways like a hand: a slow drift, steady for a moment, then a growing drift and tremor the longer you hold", () => {
    expect(amplitude(0.85, DART_SWAY)).toBe(1);
    expect(amplitude(0, DART_SWAY)).toBeGreaterThan(1.3);
    expect(amplitude(2.5, DART_SWAY)).toBeGreaterThan(4);
    expect(tremorAt(0.5, DART_SWAY)).toBeLessThan(0.05);
    expect(tremorAt(2.5, DART_SWAY)).toBeGreaterThan(tremorAt(0.85, DART_SWAY) * 10);
    const sway = makeSway(3, DART_SWAY.mm, DART_SWAY.cap, DART_SWAY);
    const spread = (hold: number) => Math.max(...Array.from({ length: 300 }, (_, i) => Math.hypot(...sway(i / 60, hold))));
    expect(spread(2.5)).toBeGreaterThan(spread(0.85) * 2);
    const step = (hold: number) => Math.max(...Array.from({ length: 300 }, (_, i) => Math.hypot(sway((i + 1) / 60, hold)[0] - sway(i / 60, hold)[0], sway((i + 1) / 60, hold)[1] - sway(i / 60, hold)[1])));
    expect(step(0.85)).toBeLessThan(3.5);
    expect(step(2.5)).toBeGreaterThan(step(0.85) * 3);
  });

  it("matches the server's owner model: the sway at a natural release has the spread the darts calibration assumes", () => {
    const rules = readFileSync(join(__dirname, "../../server/src/rules/darts.rs"), "utf8");
    const m = rules.match(/OWNER_SWAY_MM: \(f64, f64\) = \(([\d.]+), ([\d.]+)\)/);
    expect(m).not.toBeNull();
    const [sx, sy] = [Number(m![1]), Number(m![2])];
    const hold = DART_INPUT.cycle * ((DART_INPUT.sweet[0] + DART_INPUT.sweet[1]) / 2);
    let x2 = 0;
    let y2 = 0;
    let n = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const sway = makeSway(seed * 7919, DART_SWAY.mm, DART_SWAY.cap, DART_SWAY);
      for (let k = 0; k < 40; k++) {
        const [x, y] = sway(seed * 3.7 + k * 1.37, hold);
        x2 += x * x;
        y2 += y * y;
        n++;
      }
    }
    expect(Math.sqrt(x2 / n) / sx).toBeGreaterThan(0.9);
    expect(Math.sqrt(x2 / n) / sx).toBeLessThan(1.1);
    expect(Math.sqrt(y2 / n) / sy).toBeGreaterThan(0.9);
    expect(Math.sqrt(y2 / n) / sy).toBeLessThan(1.1);
  });

  it("matches the server's archery owner model: the sight's sway in the steady window has the spread the calibration assumes", () => {
    const rules = readFileSync(join(__dirname, "../../server/src/rules/archery.rs"), "utf8");
    const m = rules.match(/OWNER_SWAY_CM: \(f64, f64\) = \(([\d.]+), ([\d.]+)\)/);
    expect(m).not.toBeNull();
    const [sx, sy] = [Number(m![1]), Number(m![2])];
    const hold = (BOW_SWAY.settle[1] + BOW_SWAY.steady) / 2;
    let x2 = 0;
    let y2 = 0;
    let n = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const sway = makeSway(seed * 104729, BOW_SWAY.cm, BOW_SWAY.cap, BOW_SWAY);
      for (let k = 0; k < 40; k++) {
        const [x, y] = sway(seed * 3.1 + k * 1.37, hold);
        x2 += x * x;
        y2 += y * y;
        n++;
      }
    }
    expect(Math.sqrt(x2 / n) / sx).toBeGreaterThan(0.9);
    expect(Math.sqrt(x2 / n) / sx).toBeLessThan(1.1);
    expect(Math.sqrt(y2 / n) / sy).toBeGreaterThan(0.9);
    expect(Math.sqrt(y2 / n) / sy).toBeLessThan(1.1);
  });

  it("reveals darts one at a time: points left lag until each dart lands, and a bust restores the visit", () => {
    const game = { turn: "engram" } as GameView;
    const view: DartsView = {
      start: 301,
      left: [241, 301],
      darts: [3, 2],
      averages: [60, 0],
      visit: [dart({ points: 20, ring: "single", number: 20 }), dart({ points: 1, number: 1 })],
      visits: [{ by: "owner", hits: [dart({ points: 60, ring: "triple", number: 20 }), dart({}), dart({})], bust: false, scored: 60, left: 241 }],
      last: null,
      release: [],
    };
    const { visits, darts } = historyOf(game, view);
    expect(darts.map((d) => d.by)).toEqual(["owner", "owner", "owner", "engram", "engram"]);
    expect(shownState(view, visits, 3).left).toEqual({ owner: 241, engram: 301 });
    expect(shownState(view, visits, 4).left).toEqual({ owner: 241, engram: 281 });
    expect(shownState(view, visits, 2).left.owner).toBe(241);
    const bust: DartsView = { ...view, visit: [], visits: [{ ...view.visits[0], bust: true, scored: 0, left: 301 }] };
    const b = historyOf({ turn: "engram" } as GameView, bust);
    expect(shownState(bust, b.visits, 3).left.owner).toBe(301);
  });

  it("keeps the set score sheet from the arrows shown so far: totals, +2/+1 set points and the shoot-off", () => {
    const wind: WindView = { speed: 3, from: 90, gust: 0.25, phases: [0, 1, 2], periods: [3.1, 5.3, 8.7], weights: [0.5, 0.3, 0.2], wobble: 8, elapsed: 0 };
    let at = 0;
    const a = (points: number): ArrowView => ({ x: 0, y: 0, points, inner: points === 10, at: ++at, aim_x: 0, aim_y: 0, draw: 1, speed: 56, wind: 0, flight: 0.93, head: 0, push_x: 0, push_y: 0 });
    const view: ArcheryView = {
      sets: [
        { first: "owner", owner: [a(10), a(9), a(9)], engram: [a(8), a(8), a(9)], totals: [28, 25], points: [2, 0], wind },
        { first: "engram", owner: [a(7)], engram: [], totals: [7, 0], points: null, wind },
      ],
      points: [2, 0],
      totals: [35, 25],
      shoot_off: null,
      wind,
      last: null,
      arrows: 3,
      to_win: 6,
      distance: 50,
      face: 122,
    };
    const shots = shotsOf(view);
    expect(shots).toHaveLength(7);
    const early = cardOf(view, shots, 5);
    expect(early.points).toEqual([0, 0]);
    expect(early.sets[0].points).toBeNull();
    const all = cardOf(view, shots, 7);
    expect(all.points).toEqual([2, 0]);
    expect(all.totals).toEqual([35, 25]);
    expect(windAt(wind, 0).cross).toBeLessThan(0);
  });

  it("builds a real-size dart and arrow", () => {
    expect(dartLength()).toBeGreaterThan(0.14);
    expect(dartLength()).toBeLessThan(0.155);
    expect(arrowLength()).toBeGreaterThan(0.72);
    expect(arrowLength()).toBeLessThan(0.75);
  });
});

describe("darts and archery scenes", () => {
  const look = lookFor("male");
  const tones = { mine: "#22d3ee", theirs: "#f472b6" };

  it("draws the oche, the board, the hand and the engram within the darts budget and the blocky style", () => {
    const host = fakeHost();
    const s = createDartsScene(host, look, tones);
    const owner: DartsFrame = { view: "owner", hand: { from: "aim", to: "cocked", k: 0.5 }, holding: true, reticle: { x: 0, y: 103, tone: "mine" }, stuck: [{ x: 0, y: 103, tone: "mine" }], flying: null, thrower: null };
    s.draw(owner);
    expect(visibleDraws(host.scene, host.camera)).toBeLessThanOrEqual(AIM_BUDGET.darts);
    const engram: DartsFrame = { view: "engram", hand: null, holding: false, reticle: { x: 0, y: 103, tone: "theirs" }, stuck: [], flying: null, thrower: { back: 0.6, forward: 0, holding: true } };
    s.draw(engram);
    expect(visibleDraws(host.scene, host.camera)).toBeLessThanOrEqual(AIM_BUDGET.darts);
    expect(host.scene.children.some((c) => c.name.startsWith("character") && c.visible)).toBe(true);
    expect(styleProblems(host.scene)).toEqual([]);
  });

  it("draws the range, the bow and the engram archer within the archery budget and the blocky style", () => {
    const host = fakeHost();
    const s = createArcheryScene(host, look, tones, "summer");
    const frame: BowFrame = { view: "aim", draw: 1, aim: [0, 0], nocked: true, stuck: [{ x: 3, y: 4, tone: "mine" }], flying: null, archer: null, wind: { speed: 3, from: 90 }, time: 1, still: false };
    s.draw(frame);
    expect(visibleDraws(host.scene, host.camera)).toBeLessThanOrEqual(AIM_BUDGET.archery);
    s.draw({ ...frame, view: "engram", archer: { raise: 1, draw: 1, nocked: true }, nocked: false });
    expect(visibleDraws(host.scene, host.camera)).toBeLessThanOrEqual(AIM_BUDGET.archery);
    expect(host.scene.children.some((c) => c.name.startsWith("character") && c.visible)).toBe(true);
    expect(styleProblems(host.scene)).toEqual([]);
  });
});
