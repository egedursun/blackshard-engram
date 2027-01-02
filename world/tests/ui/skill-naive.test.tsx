import * as THREE from "three";
import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { GamePane, GameView } from "../../src/protocol";
import type { PoolView } from "../../src/protocol/PoolView";
import type { BowlingView } from "../../src/protocol/BowlingView";
import { named, rig, settle, snapshot } from "./rig";
import { keyDraw, powerOf } from "../../src/panel/games/pool/stroke";
import { THROW } from "../../src/panel/games/bowling/rules";

const seen = vi.hoisted(() => ({ camera: null as unknown }));

vi.mock("../../src/panel/games/skill3d/host", async (load) => {
  const real = (await load()) as typeof import("../../src/panel/games/skill3d/host");
  return {
    ...real,
    createHost: () => {
      const camera = new THREE.PerspectiveCamera(45, 466 / 420, 0.02, 60);
      seen.camera = camera;
      return {
        scene: new THREE.Scene(),
        camera,
        tokens: { mine: "#22d3ee", theirs: "#f472b6", backdrop: "#101019", text: "#fff", muted: "#999", warning: "#fbbf24" },
        reduced: false,
        stats: { calls: 0, triangles: 0, frames: 0, budget: 48 },
        request() {},
        animate(step: (dt: number, now: number) => boolean) {
          step(1 / 60, 0);
          return () => {};
        },
        resize() {},
        track: <T,>(r: T) => r,
        onReduced: () => () => {},
        dispose() {},
      };
    },
  };
});

const W = 466;
const H = 420;

function base(over: Partial<GameView>): GameView {
  return { game_id: 7, kind: "pool", status: "playing", owner_color: "white", started_by: "owner", turn: "owner", thinking: false, stalled: false, draw: null, declined: null, can_offer_draw: false, level: null, level_from: null, pause: null, outcome: null, score: { owner: 0, engram: 0, draws: 0 }, chess: null, dama: null, tavla: null, go: null, darts: null, archery: null, bowling: null, pool: null, never: null, pong: null, options: {}, created_at: 1, ...over };
}

function breakRack(): PoolView {
  const balls = [{ id: 0, x: 0.45, y: 0.56 }];
  for (let i = 1; i <= 15; i++) balls.push({ id: i, x: 1.68 + (i % 5) * 0.05, y: 0.46 + Math.floor(i / 5) * 0.06 });
  return { shots: 0, balls, groups: [null, null], hand: "kitchen", call: false, last: null, log: [], width: 2.24, height: 1.12, ball: 0.028575, head_x: 0.56, guide: 0.55 };
}

function freshLane(): BowlingView {
  const card = { frames: [], running: [], total: 0, splits: [] };
  return { owner: card, engram: card, standing: Array(10).fill(true), pins: [], last: null, frame: 1, ball: 1, lane: 18.288, width: 1.0541, arrows: 4.57, oil: 12.19 };
}

async function open(pane: GamePane) {
  localStorage.clear();
  const games = { pane: vi.fn(async () => pane), start: vi.fn(async () => pane), move: vi.fn(async () => pane), act: vi.fn(async () => pane), answer: vi.fn(async () => pane) };
  const r = await rig({ deps: { games: games as unknown as GameApi, lang: "tr" } });
  r.push(snapshot(named("Deniz")));
  await settle();
  await vi.waitFor(() => expect(document.querySelector("[data-skill] canvas")).not.toBeNull(), { timeout: 10_000 });
  await settle(4);
  const pad = document.querySelector<HTMLElement>('[data-skill] [role="application"]')!;
  pad.getBoundingClientRect = () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return { r, games, pad };
}

function hit(pad: HTMLElement): HTMLElement {
  const covers = [...pad.querySelectorAll<HTMLElement>("div")].filter((d) => /\binset-0\b/.test(d.className) && !/pointer-events-none/.test(d.className));
  return covers.at(-1) ?? pad;
}

const px = (x: number, y: number) => ({ clientX: x * W, clientY: y * H, pointerId: 1, pointerType: "mouse", button: 0 });

function aimOf(): number {
  const cam = seen.camera as THREE.PerspectiveCamera;
  const d = new THREE.Vector3();
  cam.getWorldDirection(d);
  return Math.atan2(d.z, d.x);
}

afterEach(() => vi.restoreAllMocks());

describe("a first-time pool player who just starts dragging", () => {
  it("turns the cue at once wherever the drag starts, fires only from a pull on the cue, lets go when the button is lost and strikes when the pull ends past the edge", async () => {
    const { games, pad } = await open({ game: base({ pool: breakRack() }), offer: null });
    const tries: [number, number, [number, number][]][] = [
      [0.3, 0.3, [[0.5, 0.3]]],
      [0.5, 0.35, [[0.51, 0.45], [0.72, 0.46]]],
      [0.5, 0.97, [[0.7, 0.97]]],
    ];
    for (const [x0, y0, path] of tries) {
      const before = aimOf();
      const target = hit(pad);
      fireEvent.pointerDown(target, { ...px(x0, y0), buttons: 1 });
      for (const [x, y] of path) for (let i = 1; i <= 6; i++) fireEvent.pointerMove(pad, { ...px(x0 + ((x - x0) * i) / 6, y0 + ((y - y0) * i) / 6), buttons: 1 });
      fireEvent.pointerUp(pad, px(path.at(-1)![0], path.at(-1)![1]));
      await settle(1);
      expect(Math.abs(aimOf() - before), `drag from ${x0},${y0}`).toBeGreaterThan(0.05);
    }
    fireEvent.pointerDown(hit(pad), { ...px(0.5, 0.35), buttons: 1 });
    for (let i = 1; i <= 8; i++) fireEvent.pointerMove(pad, { ...px(0.5, 0.35 + i * 0.08), buttons: 1 });
    fireEvent.pointerUp(pad, px(0.5, 1.0));
    await settle(2);
    expect(games.move).not.toHaveBeenCalled();
    fireEvent.pointerDown(hit(pad), { ...px(0.5, 0.97), buttons: 1 });
    for (let i = 1; i <= 4; i++) fireEvent.pointerMove(pad, { ...px(0.5, 0.97 + i * 0.01), buttons: 1 });
    for (let i = 4; i >= 0; i--) fireEvent.pointerMove(pad, { ...px(0.5, 0.97 + i * 0.01), buttons: 1 });
    fireEvent.pointerUp(pad, px(0.5, 0.97));
    await settle(2);
    expect(games.move).not.toHaveBeenCalled();
    fireEvent.pointerDown(hit(pad), { ...px(0.3, 0.3), buttons: 1 });
    fireEvent.pointerMove(pad, { ...px(0.4, 0.3), buttons: 1 });
    const held = aimOf();
    fireEvent.pointerMove(pad, { ...px(0.6, 0.3), buttons: 0 });
    fireEvent.pointerMove(pad, { ...px(0.8, 0.3), buttons: 0 });
    expect(aimOf()).toBeCloseTo(held, 5);
    expect(games.move).not.toHaveBeenCalled();
    fireEvent.pointerDown(hit(pad), { ...px(0.5, 0.97), buttons: 1 });
    for (let i = 1; i <= 8; i++) fireEvent.pointerMove(pad, { ...px(0.5, 0.97 + i * 0.06), buttons: 1 });
    fireEvent.pointerUp(pad, px(0.5, 1.45));
    await settle(2);
    const sent = (games.move.mock.calls as unknown as [{ aim: { power: number } }][])[0]?.[0].aim;
    expect(sent?.power).toBeGreaterThan(0.9);
  });
});

describe("a first-time bowler who holds Roll longer for a faster ball", () => {
  it("rolls on the first press, sends more power for a longer hold and shows the power while holding", async () => {
    const { games, pad } = await open({ game: base({ kind: "bowling", status: "playing", bowling: freshLane() }), offer: null });
    const roll = () => {
      const cover = hit(pad);
      return cover === pad ? pad.querySelector<HTMLElement>('[data-action="roll"]')! : cover;
    };
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    fireEvent.pointerDown(roll(), { ...px(0.9, 0.95), buttons: 1 });
    clock.mockReturnValue(1500);
    await act(async () => await new Promise((r) => setTimeout(r, 40)));
    expect(pad.querySelector("[data-readout]")?.textContent ?? "").toMatch(/%/);
    clock.mockReturnValue(3000);
    fireEvent.pointerUp(roll(), px(0.9, 0.95));
    await settle(2);
    const calls = games.move.mock.calls as unknown as [{ aim: { power: number } }][];
    expect(calls.length).toBe(1);
    expect(calls[0][0].aim.power).toBeGreaterThanOrEqual(0.9);
  });
});

describe("hold and release, the same gesture in every skill game", () => {
  it("strikes in pool when the left button is held still on the table and released, with the power of the hold", async () => {
    const { games, pad } = await open({ game: base({ pool: breakRack() }), offer: null });
    const clock = vi.spyOn(performance, "now").mockReturnValue(500);
    fireEvent.pointerDown(hit(pad), { ...px(0.3, 0.3), buttons: 1 });
    clock.mockReturnValue(600);
    fireEvent.pointerUp(pad, px(0.3, 0.3));
    await settle(1);
    expect(games.move, "a quick click never strikes").not.toHaveBeenCalled();
    clock.mockReturnValue(1000);
    fireEvent.pointerDown(hit(pad), { ...px(0.3, 0.3), buttons: 1 });
    clock.mockReturnValue(1600);
    fireEvent.pointerUp(pad, px(0.3, 0.3));
    clock.mockRestore();
    await settle(2);
    const sent = (games.move.mock.calls as unknown as [{ aim: { power: number } }][])[0]?.[0].aim;
    expect(sent?.power).toBeCloseTo(powerOf(keyDraw(0.6)), 5);
  });

  it("rolls in bowling on a held left button on the lane, and a drag on the lane aims instead", async () => {
    const { games, pad } = await open({ game: base({ kind: "bowling", status: "playing", bowling: freshLane() }), offer: null });
    fireEvent.pointerDown(hit(pad), { ...px(0.5, 0.35), buttons: 1 });
    for (let i = 1; i <= 6; i++) fireEvent.pointerMove(pad, { ...px(0.5 + i * 0.03, 0.35), buttons: 1 });
    fireEvent.pointerUp(pad, px(0.68, 0.35));
    await settle(2);
    expect(games.move).not.toHaveBeenCalled();
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    fireEvent.pointerDown(hit(pad), { ...px(0.5, 0.35), buttons: 1 });
    clock.mockReturnValue(1000 + THROW.fill * 0.8 * 1000);
    fireEvent.pointerUp(pad, px(0.5, 0.35));
    clock.mockRestore();
    await settle(2);
    const sent = (games.move.mock.calls as unknown as [{ aim: { power: number } }][])[0]?.[0].aim;
    expect(sent?.power).toBeCloseTo(0.8, 2);
  });
});
