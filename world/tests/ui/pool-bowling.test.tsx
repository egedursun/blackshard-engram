import * as THREE from "three";
import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { GamePane, GameView } from "../../src/protocol";
import type { BowlingView } from "../../src/protocol/BowlingView";
import type { PoolView } from "../../src/protocol/PoolView";
import type { SkillHost } from "../../src/panel/games/skill3d/host";
import { PoolScene, routinePlan, routineSeconds, type Replay } from "../../src/panel/games/pool/scene";
import { BowlingScene } from "../../src/panel/games/bowling/scene";
import { CueDrag, drawOfPx, keyDraw, powerOf } from "../../src/panel/games/pool/stroke";
import { kmh, meterAt, throwOf } from "../../src/panel/games/bowling/swing";
import { frameBoxes } from "../../src/panel/games/bowling/Sheet";
import { DRAWS as POOL_DRAWS, POWER } from "../../src/panel/games/pool/rules";
import { BOWL_PACE, DRAWS as BOWL_DRAWS, THROW } from "../../src/panel/games/bowling/rules";
import { named, rig, settle, snapshot } from "./rig";

function base(over: Partial<GameView>): GameView {
  return {
    game_id: 7,
    kind: "pool",
    status: "playing",
    owner_color: "white",
    started_by: "owner",
    turn: "owner",
    thinking: false,
    stalled: false,
    draw: null,
    declined: null,
    can_offer_draw: false,
    level: null,
    level_from: null,
    pause: null,
    outcome: null,
    score: { owner: 0, engram: 0, draws: 0 },
    chess: null,
    dama: null,
    tavla: null,
    go: null,
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
    never: null,
    pong: null,
    options: {},
    created_at: 1,
    ...over,
  };
}

function poolView(over: Partial<PoolView> = {}): PoolView {
  return {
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
    log: [{ by: "engram", first: 9, potted: [], foul: "wrong_ball" }],
    width: 2.24,
    height: 1.12,
    ball: 0.028575,
    head_x: 0.56,
    guide: 0.55,
    ...over,
  };
}

function card(frames: number[][], running: (number | null)[], splits: number[][] = []) {
  return { frames, running, total: running.filter((r) => r !== null).pop() ?? 0, splits };
}

function bowlView(over: Partial<BowlingView> = {}): BowlingView {
  return {
    owner: card([[9, 1], [10]], [20, null], [[0, 0]]),
    engram: card([[10], [7, 3]], [20, null]),
    standing: Array(10).fill(true),
    pins: [],
    last: null,
    frame: 3,
    ball: 1,
    lane: 18.288,
    width: 1.0541,
    arrows: 4.57,
    oil: 12.19,
    ...over,
  };
}

async function open(lang: "tr" | "en", pane: GamePane) {
  localStorage.clear();
  let now = pane;
  const games = { pane: vi.fn(async () => now), start: vi.fn(async () => now), move: vi.fn(async () => now), act: vi.fn(async () => now), answer: vi.fn(async () => now) };
  void now;
  const r = await rig({ deps: { games: games as unknown as GameApi, lang } });
  r.push(snapshot(named("Deniz")));
  await settle();
  await vi.waitFor(() => expect(document.querySelector("[data-game-pane]")).not.toBeNull(), { timeout: 10_000 });
  await vi.waitFor(() => expect(document.querySelector("[data-skill]")).not.toBeNull(), { timeout: 10_000 });
  now = pane;
  return { r, games };
}

function fakeHost(): SkillHost & { steps: ((dt: number, now: number) => boolean)[] } {
  const steps: ((dt: number, now: number) => boolean)[] = [];
  return {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(45, 1.4, 0.02, 60),
    tokens: { mine: "#22d3ee", theirs: "#f472b6", backdrop: "#101019", text: "#fff", muted: "#999", warning: "#fbbf24" },
    reduced: false,
    stats: { calls: 0, triangles: 0, frames: 0, budget: 48 },
    request() {},
    animate(step) {
      steps.push(step);
      return () => {};
    },
    resize() {},
    track: (r) => r,
    onReduced: () => () => {},
    dispose() {},
    steps,
  };
}

describe("the pool pane", () => {
  it("shows the groups, the first-time controls, the spin picker and the power rail, and strikes with the keyboard", async () => {
    const { r, games } = await open("en", { game: base({ pool: poolView() }), offer: null });
    const pane = r.$('[data-skill="pool"]')!;
    expect(pane.textContent).toContain("Solids (1–7)");
    expect(pane.textContent).toContain("Stripes (9–15)");
    expect(r.$("[data-spin]")).not.toBeNull();
    expect(r.$('[data-meter="power"]')!.textContent).toContain("Power");
    expect(r.$('[data-hint-card][data-kind="pool"]')!.textContent).toContain("hold, release to strike");
    expect(pane.textContent).toContain("Power: hold, release to strike");
    expect(document.querySelector('input[type="range"]')).toBeNull();
    const table = r.$('[aria-label^="Pool table"]')!;
    fireEvent.keyDown(table, { key: "w" });
    fireEvent.keyDown(table, { key: "ArrowLeft" });
    await settle(2);
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    fireEvent.keyDown(table, { key: " " });
    clock.mockReturnValue(1500);
    fireEvent.keyUp(table, { key: " " });
    clock.mockRestore();
    await settle();
    const sent = (games.move.mock.calls as unknown as [{ aim: { x: number; power: number; top: number; stroke: { keys: boolean } } }][])[0][0].aim;
    expect(sent.top).toBeCloseTo(0.1);
    expect(sent.x).toBeCloseTo(0.5, 5);
    expect(sent.stroke.keys).toBe(true);
    expect(sent.power).toBeCloseTo(powerOf(keyDraw(0.5)), 5);
    expect(r.$("[data-hint-card]")).toBeNull();
  });

  it("asks for ball in hand and for the called pocket in Turkish", async () => {
    const { r } = await open("tr", { game: base({ pool: poolView({ hand: "anywhere", call: true }) }), offer: null });
    const pane = r.$('[data-skill="pool"]')!;
    expect(pane.textContent).toContain("Elinde top · beyazı sürükle");
    expect(pane.textContent).toContain("Beyazı tutup istediğin yere sürükle");
    expect(r.$("[data-call]")!.textContent).toContain("8'i sokacağın cebe");
  });
});

describe("the bowling pane", () => {
  it("keeps a proper sheet with X, / and a circled split, moves the ball and the aim with the keys and rolls on a held Space", async () => {
    const { r, games } = await open("en", { game: base({ kind: "bowling", bowling: bowlView() }), offer: null });
    const sheet = r.$("[data-scorecard]")!;
    expect(sheet.textContent).toContain("X");
    expect(sheet.textContent).toContain("/");
    expect(sheet.querySelectorAll("[data-split]").length).toBe(1);
    expect(sheet.querySelectorAll("tbody tr")[0].querySelectorAll("[data-frame]").length).toBe(10);
    expect(sheet.querySelectorAll('[data-frame="10"] [data-box]').length).toBe(6);
    expect(document.querySelector('input[type="range"]')).toBeNull();
    expect(r.$('[data-action="roll"]')!.textContent).toContain("Roll");
    expect(r.$('[data-hint-card][data-kind="bowling"]')!.textContent).toContain("hold, release to roll");
    const lane = r.$('[aria-label^="Bowling lane"]')!;
    fireEvent.keyDown(lane, { key: "ArrowLeft" });
    fireEvent.keyDown(lane, { key: "a" });
    fireEvent.keyDown(lane, { key: "h" });
    await settle(2);
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    fireEvent.keyDown(lane, { key: " " });
    clock.mockReturnValue(100 + THROW.fill * 0.55 * 1000);
    fireEvent.keyUp(lane, { key: " " });
    clock.mockRestore();
    await settle();
    const sent = (games.move.mock.calls as unknown as [{ aim: { x: number; y: number; power: number; spin: number; stroke: { timing: number; keys: boolean } } }][])[0][0].aim;
    expect(sent.x).toBe(21 + THROW.offset);
    expect(sent.y).toBe(17);
    expect(sent.spin).toBe(THROW.hooks[2]);
    expect(sent.power).toBeCloseTo(0.55, 2);
    expect(sent.stroke.timing).toBe(0);
    expect(sent.stroke.keys).toBe(false);
  });

  it("marks the tenth frame with three boxes", () => {
    const tenth = (f: number[]) => frameBoxes([...Array(9).fill([0, 0]), f], [])[9].map((b) => b.mark);
    expect(tenth([10, 7, 3])).toEqual(["X", "7", "/"]);
    expect(tenth([9, 1, 10])).toEqual(["9", "/", "X"]);
    expect(tenth([10, 10, 10])).toEqual(["X", "X", "X"]);
    expect(frameBoxes([[0, 0]], [[0, 0]])[0].map((b) => b.mark)).toEqual(["–", "–"]);
  });
});

describe("the cue and throw controls", () => {
  it("aims with a table drag, lets a drag on the cue pick aim or pull by its first motion, and never lets a held key lose power", () => {
    const table = new CueDrag();
    table.start(0, 0, "aim");
    expect(table.move(5, 40)?.mode).toBe("aim");
    expect(table.move(50, 40)?.dx).toBe(50);
    const side = new CueDrag();
    side.start(0, 0, "pick");
    side.move(30, 2);
    expect(side.state?.mode).toBe("aim");
    const pull = new CueDrag();
    pull.start(0, 0, "pick");
    pull.move(1, 12);
    expect(pull.state?.mode).toBe("power");
    expect(pull.move(2, POWER.pxFull / 2)?.draw).toBeCloseTo(POWER.maxDraw / 2, 5);
    expect(pull.move(2, POWER.pxFull * 3)?.draw).toBe(POWER.maxDraw);
    expect(pull.end()?.mode).toBe("power");
    expect(pull.active).toBe(false);
    expect(drawOfPx(-40)).toBe(0);
    expect(keyDraw(POWER.keyFill / 2)).toBeCloseTo(POWER.maxDraw / 2, 5);
    expect(keyDraw(POWER.keyFill)).toBeCloseTo(POWER.maxDraw, 5);
    expect(keyDraw(POWER.keyFill * 3)).toBeCloseTo(POWER.maxDraw, 5);
  });

  it("fills the bowling meter once and holds it full, maps it to the ball's speed and only an over-hard throw costs the line", () => {
    expect(meterAt(THROW.fill / 2)).toBeCloseTo(0.5, 5);
    expect(meterAt(THROW.fill * 3)).toBe(1);
    expect(kmh(0)).toBe(Math.round(THROW.speed[0] * 3.6));
    expect(kmh(1)).toBe(Math.round(THROW.speed[1] * 3.6));
    expect(throwOf(0.5)).toEqual({ power: 0.5, timing: 0, clean: true });
    expect(throwOf(0.1)).toEqual({ power: 0.1, timing: 0, clean: true });
    const hard = throwOf(1);
    expect(hard.clean).toBe(false);
    expect(hard.timing).toBeGreaterThan(THROW.window);
  });
});

describe("the engram's turn", () => {
  it("lines up briskly but keeps the engram and its cue in view before the strike", () => {
    for (const seed of [1, 7, 99, 1234]) for (const ms of [900, 1200, 1600]) {
      const t = routineSeconds(routinePlan(seed, ms));
      expect(t).toBeGreaterThanOrEqual(0.8);
      expect(t).toBeLessThanOrEqual(2.4);
    }
    const host = fakeHost();
    const scene = new PoolScene(host, "#22d3ee", "#f472b6");
    scene.setBalls(poolView().balls);
    const replay: Replay = { frames: [[0, 0.6, 0.56, 3, 1.2, 0.56], [0, 0.9, 0.56, 3, 1.4, 0.56]], fps: 30, events: [], angle: 0, by: "engram" };
    let rolled = false;
    scene.startRoutine(replay, 1200, 5, () => (rolled = true));
    let t = 0;
    let seenCue = 0;
    while (scene.phase.kind === "routine" && t < 10) {
      scene.step(1 / 30);
      t += 1 / 30;
      const rig = scene.root.getObjectByName("engram.rig");
      const cue = scene.root.children.find((c) => c.name === "pool.cue" && c.visible);
      if (cue && rig?.visible) seenCue += 1 / 30;
    }
    expect(t).toBeGreaterThanOrEqual(0.8);
    expect(seenCue).toBeGreaterThanOrEqual(0.8);
    expect(scene.phase.kind).toBe("roll");
    while (scene.phase.kind === "roll" && t < 20) {
      scene.step(1 / 30);
      t += 1 / 30;
    }
    expect(rolled).toBe(true);
  });

  it("skips the routine straight to the roll and fast-forwards the roll", () => {
    const host = fakeHost();
    const scene = new PoolScene(host, "#22d3ee", "#f472b6");
    scene.setBalls(poolView().balls);
    const frames = Array.from({ length: 150 }, (_, i) => [0, 0.6 + i * 0.004, 0.56, 3, 1.2, 0.56]);
    let rolled = false;
    scene.startRoutine({ frames, fps: 30, events: [], angle: 0, by: "engram" }, 1600, 3, () => (rolled = true));
    scene.step(1 / 30);
    scene.skip();
    scene.step(1 / 30);
    expect(scene.phase.kind).toBe("roll");
    scene.skip();
    let t = 0;
    while (!rolled && t < 3) {
      scene.step(1 / 30);
      t += 1 / 30;
    }
    expect(rolled).toBe(true);
    expect(t).toBeLessThan(1.5);
  });

  it("walks the bowler through a brisk approach before the ball leaves the hand", () => {
    const host = fakeHost();
    const scene = new BowlingScene(host, "#22d3ee", "#f472b6");
    scene.beginApproach(BOWL_PACE.approach);
    let t = 0;
    while (scene.phase.kind === "approach" && t < 3) {
      scene.step(1 / 30);
      t += 1 / 30;
      if (t > BOWL_PACE.approach + 0.2) break;
    }
    expect(t).toBeGreaterThanOrEqual(BOWL_PACE.approach - 0.05);
    expect(scene.root.getObjectByName("engram.rig")?.visible).toBe(true);
  });
});

describe("aiming costs nothing but a moved cue", () => {
  it("builds no geometry or material and keeps a single animation step while the aim and the pull change", () => {
    const host = fakeHost();
    const scene = new PoolScene(host, "#22d3ee", "#f472b6");
    scene.setBalls(poolView().balls);
    const owned = () => {
      const g = new Set<string>();
      const m = new Set<string>();
      host.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) g.add(mesh.geometry.uuid);
        for (const mat of [mesh.material].flat()) if (mat) m.add((mat as THREE.Material).uuid);
      });
      return { g: [...g].sort().join(), m: [...m].sort().join() };
    };
    scene.step(1 / 60);
    const before = owned();
    for (let i = 0; i < 200; i++) {
      scene.aim = i * 0.7;
      scene.draw = (i % 30) / 100;
      scene.refresh();
      scene.step(1 / 60);
    }
    expect(owned()).toEqual(before);
    expect(new Set(host.steps).size).toBe(1);
  });
});

function census(root: THREE.Object3D): { draws: number; casters: number } {
  let draws = 0;
  let casters = 0;
  let lights = 0;
  root.traverse((o) => {
    if ((o as THREE.Light).isLight && o.castShadow) lights++;
  });
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh && !(o as THREE.Line).isLine && !(o as THREE.Points).isPoints) return;
    const n = Array.isArray(m.material) ? Math.max(1, m.geometry.groups.length) : 1;
    draws += n;
    if (m.castShadow) casters += n;
  });
  return { draws, casters: casters * lights };
}

describe("what the scenes cost to draw", () => {
  it("keeps the pool table, the engram and its cue inside the pool draw budget", () => {
    const host = fakeHost();
    const scene = new PoolScene(host, "#22d3ee", "#f472b6");
    scene.setBalls(poolView().balls);
    scene.setEngram(true);
    const c = census(host.scene);
    expect(c.draws).toBeGreaterThan(5);
    expect(c.draws + c.casters).toBeLessThanOrEqual(POOL_DRAWS);
  });

  it("keeps three lanes, the pins, both balls and the bowler inside the bowling draw budget", () => {
    const host = fakeHost();
    const scene = new BowlingScene(host, "#22d3ee", "#f472b6");
    scene.beginApproach(BOWL_PACE.approach);
    scene.step(1 / 30);
    const c = census(host.scene);
    expect(c.draws).toBeGreaterThan(5);
    expect(c.draws + c.casters).toBeLessThanOrEqual(BOWL_DRAWS);
  });
});

describe("pool and bowling inside the game pane", () => {
  it("keep the pane's pause and resign while playing, its result card with New game and Rematch when the game ends, then the last-game card", async () => {
    const live = base({ kind: "bowling", bowling: bowlView() });
    const { r } = await open("en", { game: live, offer: null });
    expect(r.$('[data-skill="bowling"]')).not.toBeNull();
    expect(r.$('[data-action="pause"]')).not.toBeNull();
    expect(r.$('[data-action="resign"]')).not.toBeNull();
    const over = base({ kind: "bowling", status: "over", turn: null, outcome: { winner: "owner", end: "frames", points: 1 }, bowling: bowlView() });
    act(() => r.push({ type: "game", game: over, offer: null }));
    await settle(2);
    expect(r.$('[data-skill="bowling"]')).not.toBeNull();
    expect(r.$("[data-result]")).not.toBeNull();
    expect(r.$('[data-action="rematch"]')).not.toBeNull();
    fireEvent.click(r.$('[data-action="new-game"]')!);
    await settle(2);
    expect(r.$("[data-last-game]")?.textContent).toContain("Bowling");
  });
});
