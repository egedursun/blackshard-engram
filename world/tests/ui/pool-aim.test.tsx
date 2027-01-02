import * as THREE from "three";
import { fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { GamePane, GameView } from "../../src/protocol";
import type { PoolView } from "../../src/protocol/PoolView";
import { named, rig, settle, snapshot } from "./rig";

const seen = vi.hoisted(() => ({ renders: 0, steps: new Set<unknown>(), frames: 0, camera: null as unknown }));

vi.mock("../../src/panel/hooks", async (load) => {
  const real = (await load()) as typeof import("../../src/panel/hooks");
  return {
    ...real,
    usePanel: <T,>(select: Parameters<typeof real.usePanel<T>>[0]) => {
      seen.renders++;
      return real.usePanel(select);
    },
  };
});

vi.mock("../../src/panel/games/skill3d/host", async (load) => {
  const real = (await load()) as typeof import("../../src/panel/games/skill3d/host");
  return {
    ...real,
    createHost: () => {
      const camera = new THREE.PerspectiveCamera(45, 1.4, 0.02, 60);
      seen.camera = camera;
      return {
        scene: new THREE.Scene(),
        camera,
        tokens: { mine: "#22d3ee", theirs: "#f472b6", backdrop: "#101019", text: "#fff", muted: "#999", warning: "#fbbf24" },
        reduced: false,
        stats: { calls: 0, triangles: 0, frames: 0, budget: 48 },
        request() {},
        animate(step: (dt: number, now: number) => boolean) {
          seen.steps.add(step);
          step(1 / 60, 0);
          seen.frames++;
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

function poolGame(): GameView {
  const pool: PoolView = {
    shots: 4,
    balls: [
      { id: 0, x: 0.6, y: 0.56 },
      { id: 3, x: 1.2, y: 0.56 },
      { id: 11, x: 1.8, y: 0.3 },
    ],
    groups: ["solids", "stripes"],
    hand: null,
    call: false,
    last: null,
    log: [],
    width: 2.24,
    height: 1.12,
    ball: 0.028575,
    head_x: 0.56,
    guide: 0.55,
  };
  return { game_id: 7, kind: "pool", status: "playing", owner_color: "white", started_by: "owner", turn: "owner", thinking: false, stalled: false, draw: null, declined: null, can_offer_draw: false, level: null, level_from: null, pause: null, outcome: null, score: { owner: 0, engram: 0, draws: 0 }, chess: null, dama: null, tavla: null, go: null, darts: null, archery: null, bowling: null, pool, never: null, pong: null, options: {}, created_at: 1 };
}

describe("aiming the pool cue", () => {
  it("turns the cue on every pointer move without a React render or a new animation step", async () => {
    localStorage.setItem("engram-world-hint-pool", "1");
    const pane: GamePane = { game: poolGame(), offer: null };
    const games = { pane: vi.fn(async () => pane), start: vi.fn(async () => pane), move: vi.fn(async () => pane), act: vi.fn(async () => pane), answer: vi.fn(async () => pane) };
    const r = await rig({ deps: { games: games as unknown as GameApi, lang: "en" } });
    r.push(snapshot(named("Deniz")));
    await settle();
    // The pool pane loads lazily (panel/games/skill.tsx); vi.waitFor's default second was too short for the import on
    // World CI's 4-core runner, so the load has ten seconds.
    await vi.waitFor(() => expect(document.querySelector('[data-skill="pool"]')).not.toBeNull(), { timeout: 10_000 });
    await settle(4);
    const table = r.$('[aria-label^="Pool table"]')!;
    const camera = seen.camera as THREE.PerspectiveCamera;
    fireEvent.pointerDown(table, { clientX: 200, clientY: 150, pointerId: 1, pointerType: "mouse", buttons: 1 });
    fireEvent.pointerMove(table, { clientX: 220, clientY: 151, pointerId: 1, pointerType: "mouse", buttons: 1 });
    await settle(2);
    const renders = seen.renders;
    const steps = seen.steps.size;
    const frames = seen.frames;
    const looks: string[] = [];
    for (let i = 0; i < 60; i++) {
      fireEvent.pointerMove(table, { clientX: 222 + i * 3, clientY: 151, pointerId: 1, pointerType: "mouse", buttons: 1 });
      looks.push(camera.position.toArray().map((v) => v.toFixed(4)).join());
    }
    expect(seen.renders - renders).toBe(0);
    expect(seen.steps.size).toBe(steps);
    expect(seen.frames - frames).toBe(60);
    expect(new Set(looks).size).toBeGreaterThan(50);
    fireEvent.pointerUp(table, { clientX: 400, clientY: 151, pointerId: 1, pointerType: "mouse" });
    await settle(2);
    expect(games.move).not.toHaveBeenCalled();
  });
});
