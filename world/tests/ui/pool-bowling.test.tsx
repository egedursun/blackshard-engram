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
import { StrokeMeter, keyStroke } from "../../src/panel/games/pool/stroke";
import { SwingMeter } from "../../src/panel/games/bowling/swing";
import { frameBoxes } from "../../src/panel/games/bowling/Sheet";
import { DRAWS as POOL_DRAWS, STROKE } from "../../src/panel/games/pool/rules";
import { DRAWS as BOWL_DRAWS } from "../../src/panel/games/bowling/rules";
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
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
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
  let now = pane;
  const games = { pane: vi.fn(async () => now), start: vi.fn(async () => now), move: vi.fn(async () => now), act: vi.fn(async () => now), answer: vi.fn(async () => now) };
  void now;
  const r = await rig({ deps: { games: games as unknown as GameApi, lang } });
  r.push(snapshot(named("Deniz")));
  await settle();
  await vi.waitFor(() => expect(document.querySelector("[data-game-pane]")).not.toBeNull());
  await vi.waitFor(() => expect(document.querySelector("[data-skill]")).not.toBeNull());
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
  it("shows the groups, the history with its foul, the spin picker and the stroke help, and strikes with the keyboard", async () => {
    const { r, games } = await open("en", { game: base({ pool: poolView() }), offer: null });
    const pane = r.$('[data-skill="pool"]')!;
    expect(pane.textContent).toContain("Solids (1–7)");
    expect(pane.textContent).toContain("Stripes (9–15)");
    expect(r.$("[data-spin]")).not.toBeNull();
    expect(pane.textContent).toContain("Pull down, then push");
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
    expect(sent.power).toBeGreaterThan(0.4);
  });

  it("asks for ball in hand and for the called pocket in Turkish", async () => {
    const { r } = await open("tr", { game: base({ pool: poolView({ hand: "anywhere", call: true }) }), offer: null });
    const pane = r.$('[data-skill="pool"]')!;
    expect(pane.textContent).toContain("Faul · elinde top");
    expect(pane.textContent).toContain("Beyazı masada boş bir yere sürükle");
    expect(r.$("[data-call]")!.textContent).toContain("8'i sokacağın cebe");
  });
});

describe("the bowling pane", () => {
  it("keeps a proper sheet with X, / and a circled split, sets the stance and target with the keys and bowls with Space", async () => {
    const { r, games } = await open("en", { game: base({ kind: "bowling", bowling: bowlView() }), offer: null });
    const sheet = r.$("[data-scorecard]")!;
    expect(sheet.textContent).toContain("X");
    expect(sheet.textContent).toContain("/");
    expect(sheet.querySelectorAll("[data-split]").length).toBe(1);
    expect(sheet.querySelectorAll("tbody tr")[0].querySelectorAll("[data-frame]").length).toBe(10);
    expect(sheet.querySelectorAll('[data-frame="10"] [data-box]').length).toBe(6);
    expect(document.querySelector('input[type="range"]')).toBeNull();
    const lane = r.$('[aria-label^="Bowling lane"]')!;
    fireEvent.keyDown(lane, { key: "ArrowLeft" });
    fireEvent.keyDown(lane, { key: "ArrowLeft", shiftKey: true });
    await settle(2);
    expect(r.$('[data-chip="stance"]')!.textContent).toContain("Stance board 26");
    const clock = vi.spyOn(performance, "now").mockReturnValue(100);
    fireEvent.keyDown(lane, { key: " " });
    clock.mockReturnValue(100 + 2200 * 0.86);
    fireEvent.keyDown(lane, { key: " " });
    clock.mockRestore();
    await settle();
    const sent = (games.move.mock.calls as unknown as [{ aim: { x: number; y: number; power: number; stroke: { timing: number; keys: boolean } } }][])[0][0].aim;
    expect(sent.x).toBe(26);
    expect(sent.y).toBe(11);
    expect(Math.abs(sent.stroke.timing)).toBeLessThan(1);
    expect(sent.stroke.keys).toBe(true);
  });

  it("marks the tenth frame with three boxes", () => {
    const tenth = (f: number[]) => frameBoxes([...Array(9).fill([0, 0]), f], [])[9].map((b) => b.mark);
    expect(tenth([10, 7, 3])).toEqual(["X", "7", "/"]);
    expect(tenth([9, 1, 10])).toEqual(["9", "/", "X"]);
    expect(tenth([10, 10, 10])).toEqual(["X", "X", "X"]);
    expect(frameBoxes([[0, 0]], [[0, 0]])[0].map((b) => b.mark)).toEqual(["–", "–"]);
  });
});

describe("the stroke and swing controls", () => {
  const drag = (meter: StrokeMeter, pts: [number, number, number][]) => {
    meter.start({ t: pts[0][0], x: pts[0][1], y: pts[0][2] });
    let res = null;
    for (const [t, x, y] of pts.slice(1)) res = meter.move({ t, x, y }) ?? res;
    return res;
  };

  it("reads a smooth straight push as power with little error and a jerky crooked one as error", () => {
    const smooth: [number, number, number][] = [[0, 0, 0]];
    for (let i = 1; i <= 20; i++) smooth.push([i * 16, 0, i * 7]);
    for (let i = 1; i <= 14; i++) smooth.push([320 + i * 10, 0, 140 - i * 10]);
    const a = drag(new StrokeMeter(), smooth)!;
    expect(a).not.toBeNull();
    expect(a.power).toBeGreaterThan(0.3);
    expect(Math.abs(a.steer)).toBeLessThan(0.2);
    expect(a.jerk).toBeLessThan(0.35);
    const rough: [number, number, number][] = [[0, 0, 0]];
    for (let i = 1; i <= 20; i++) rough.push([i * 16, 0, i * 7]);
    const fwd = [40, 60, 30, 20, 10, 6, 4, 2];
    let y = 140;
    let x = 0;
    fwd.forEach((d, i) => {
      y = Math.max(-1, y - d);
      x += 6;
      rough.push([320 + (i + 1) * 12, x, y]);
    });
    rough.push([440, x, -2]);
    const b = drag(new StrokeMeter(), rough)!;
    expect(b).not.toBeNull();
    expect(b.jerk).toBeGreaterThan(a.jerk);
    expect(Math.abs(b.steer)).toBeGreaterThan(Math.abs(a.steer));
    expect(keyStroke(STROKE.maxDraw).power).toBe(1);
  });

  it("turns a sideways drag into aiming, not a stroke", () => {
    const m = new StrokeMeter();
    m.start({ t: 0, x: 0, y: 0 });
    expect(m.move({ t: 20, x: 30, y: 2 })).toBeNull();
    expect(m.active).toBe(false);
  });

  it("times a swing release against the slide and reads the curl as hook", () => {
    const m = new SwingMeter();
    m.begin({ t: 0, x: 0, y: 0 });
    m.move({ t: 600, x: 0, y: 160 });
    m.move({ t: 1500, x: 0, y: 60 });
    m.move({ t: 1800, x: -30, y: 0 });
    const r = m.release({ t: 1892, x: -60, y: -30 })!;
    expect(Math.abs(r.timing)).toBeLessThan(20);
    expect(r.spin).toBeGreaterThan(0);
    expect(r.power).toBeGreaterThan(0);
  });
});

describe("the engram's turn", () => {
  it("lasts the routine and keeps the engram and its cue in view before the strike", () => {
    const plan = routinePlan(42, 2000);
    expect(routineSeconds(plan)).toBeGreaterThanOrEqual(1.5);
    for (const seed of [1, 7, 99, 1234]) for (const ms of [1500, 2600, 4000]) expect(routineSeconds(routinePlan(seed, ms))).toBeGreaterThanOrEqual(1.5);
    const host = fakeHost();
    const scene = new PoolScene(host, "#22d3ee", "#f472b6");
    scene.setBalls(poolView().balls);
    const replay: Replay = { frames: [[0, 0.6, 0.56, 3, 1.2, 0.56], [0, 0.9, 0.56, 3, 1.4, 0.56]], fps: 30, events: [], angle: 0, by: "engram" };
    let rolled = false;
    scene.startRoutine(replay, 2000, 5, () => (rolled = true));
    let t = 0;
    let seenCue = 0;
    while (scene.phase.kind === "routine" && t < 10) {
      scene.step(1 / 30);
      t += 1 / 30;
      const cue = scene.root.getObjectByName("pool.cue");
      const rig = scene.root.getObjectByName("engram.rig");
      if (cue?.visible && rig?.visible) seenCue += 1 / 30;
    }
    expect(t).toBeGreaterThanOrEqual(1.5);
    expect(seenCue).toBeGreaterThanOrEqual(1.5);
    expect(scene.phase.kind).toBe("roll");
    while (scene.phase.kind === "roll" && t < 20) {
      scene.step(1 / 30);
      t += 1 / 30;
    }
    expect(rolled).toBe(true);
  });

  it("walks the bowler through the approach before the ball leaves the hand", () => {
    const host = fakeHost();
    const scene = new BowlingScene(host, "#22d3ee", "#f472b6");
    scene.beginApproach(true, 2.6);
    let t = 0;
    while (scene.phase.kind === "approach" && t < 2.5) {
      scene.step(1 / 30);
      t += 1 / 30;
    }
    expect(t).toBeGreaterThanOrEqual(2.4);
    expect(scene.root.getObjectByName("engram.rig")?.visible).toBe(true);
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
    scene.beginApproach(true, 2.6);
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
