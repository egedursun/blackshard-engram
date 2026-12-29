import * as THREE from "three";
import { describe, expect, it } from "vitest";
import animations from "../../assets/animations.json";
import { Actor } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { KITS } from "../../src/anim/kits/gameroom";
import { CHESS } from "../../src/anim/kits/corridor/chess";
import { GO_MOVES, bowlAt, goGame, goGesture, goPointAt, goTimes } from "../../src/anim/kits/gameroom/go";
import { GO_ENTER, GO_GAME_ENTER, GO_GAME_LOOP, GO_LOOP, GO_PLAY, goSequence, paceOf, placing, sizeOf, stonesAt } from "../../src/anim/kits/gameroom/go-plan";
import { copiesOf, spot } from "../../src/anim/spots";
import { palmWorld } from "../../src/fx/held";
import { buildLive } from "../../src/fx/live";
import { GO_TABLE, goPoint, hoshiOf } from "../../src/items/go";
import { house } from "../../src/house";
import type { BoardView } from "../../src/protocol/BoardView";

const TABLE = copiesOf("go_table")[0].id;

function goView(size: number, stones: [number, "b" | "w"][], moved: number | null): BoardView {
  const cells = Array<string>(size * size).fill("");
  for (const [p, c] of stones) cells[p] = c;
  return { game: "go", color: "black", cells, mine: [], theirs: [], moved: moved === null ? null : { at: 0, from: moved, to: moved }, ply: stones.length };
}

function shown(live: ReturnType<typeof buildLive>): THREE.InstancedMesh[] {
  const root = live.root.children.find((c) => c.name === "go.fx")!;
  return root.children.filter((c): c is THREE.InstancedMesh => c.name === "go.fx.stone" && c.visible);
}

function count(live: ReturnType<typeof buildLive>): number {
  return shown(live).reduce((a, m) => a + m.count, 0);
}

describe("the Go table in the game room", () => {
  it("stands in the game room, not the salon, with the engram's seat on the camera side and the robot's opposite", () => {
    const item = house.items.find((i) => i.id === TABLE)!;
    expect(item.room).toBe("oyun");
    expect(house.items.filter((i) => i.item === "go_table").length).toBe(1);
    const s = spot(TABLE);
    expect(s.alt).not.toBeNull();
    expect(s.stand.y).toBeLessThan(s.alt!.stand.y);
    expect(Math.hypot(s.stand.x - s.alt!.stand.x, s.stand.y - s.alt!.stand.y)).toBeGreaterThan(1.2);
  });

  it("keeps every move's timing in assets/animations.json", () => {
    const kit = KITS.find((k) => k.kind === "go_table")!;
    expect(kit.moves.map((m) => m.id)).toEqual([GO_MOVES.solo, GO_MOVES.duel, GO_MOVES.robot, GO_MOVES.game]);
    for (const m of kit.moves) {
      const a = animations.animations.find((x) => x.id === m.id)!;
      [a.enter, a.loop, a.exit].forEach((v, i) => expect(v, m.id).toBeCloseTo([m.enter, m.loop, m.exit][i], 6));
      expect(a.item).toBe("go_table");
    }
    expect(move(GO_MOVES.robot).group).toBe("robot");
    expect(goGame.enter).toBe(GO_GAME_ENTER);
    expect(GO_LOOP).toBeCloseTo(8.8, 6);
  });

  it("lays points, hoshi and stones on the board's grid for every size, row one on the owner's side", () => {
    for (const size of GO_TABLE.sizes) {
      const corner = goPoint(0, size);
      const far = goPoint(size * size - 1, size);
      expect(Math.abs(corner[0])).toBeCloseTo(GO_TABLE.grid.w / 2, 6);
      expect(Math.abs(corner[1])).toBeCloseTo(GO_TABLE.grid.d / 2, 6);
      expect(far[0]).toBeCloseTo(-corner[0], 6);
      expect(corner[1]).toBeLessThan(0);
      expect(hoshiOf(size).length).toBe(size === 19 ? 9 : 5);
      for (const p of hoshiOf(size)) expect(p).toBeLessThan(size * size);
      expect(sizeOf(size * size)).toBe(size);
    }
    expect(hoshiOf(19)).toContain(3 * 19 + 3);
    expect(hoshiOf(9)).toContain(2 * 9 + 2);
    expect(sizeOf(10)).toBe(19);
  });

  it("plays a deterministic game for the pastime: distinct points, opening on the corner stars, paced by the board size", () => {
    for (const size of GO_TABLE.sizes) {
      const seq = goSequence(size, 7);
      expect(new Set(seq).size).toBe(seq.length);
      expect(seq.length).toBe(Math.floor(size * size * GO_PLAY.fill));
      expect(seq.every((p) => p >= 0 && p < size * size)).toBe(true);
      expect(hoshiOf(size)).toEqual(expect.arrayContaining(seq.slice(0, 4)));
      expect(goSequence(size, 7)).toBe(seq);
      expect(goSequence(size, 8)).not.toEqual(seq);
    }
    expect([paceOf(9), paceOf(13), paceOf(19)]).toEqual([3, 2, 1]);
    expect(placing(9, 3) && !placing(9, 4)).toBe(true);
    expect(stonesAt(19, 0, 0, 0)).toBe(0);
    expect(stonesAt(19, 0, 2, 0)).toBe(1);
    expect(stonesAt(19, 0, 7.9, 0)).toBe(2);
    expect(stonesAt(19, 5, 0, 0)).toBe(10);
    expect(stonesAt(9, 5, 0, 0)).toBe(4);
  });

  it("places each stone from its own bowl with the right hand, and the table shows it once it is dropped", () => {
    const s = spot(TABLE);
    const live = buildLive(s.place);
    const engram = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
    const board = { view: goView(19, [], null), at: null };
    engram.push({ type: "animation_start", start: 0, animation: GO_MOVES.duel, item: TABLE, board });
    const cycle = 4;
    const w = GO_PLAY.windows[0];
    const at = (k: number) => GO_ENTER + cycle * GO_LOOP + w + k * GO_PLAY.move;
    const seq = goSequence(19, 0);
    const n = stonesAt(19, cycle, w, 1);
    const grab = engram.at(at(CHESS.grab[0] + 0.02));
    const bowl = bowlAt(s, "engram", 0.032);
    expect(palmWorld(grab, "R").distanceTo(new THREE.Vector3(...bowl))).toBeLessThan(0.14);
    const drop = engram.at(at(CHESS.drop[0] - 0.02));
    const to = goPointAt(s, seq[n], 19, 0.032);
    expect(palmWorld(drop, "R").distanceTo(new THREE.Vector3(...to))).toBeLessThan(0.14);
    expect(drop.frame.held?.some((h) => h.kind === "go_black" && h.hand === "R")).toBe(true);
    live.update(drop.items.find((x) => x.id === live.id)!);
    expect(count(live)).toBe(n);
    expect(live.parts("go.stone").every((p) => !p.visible)).toBe(true);
    live.update(engram.at(at(CHESS.drop[0] + 0.05)).items.find((x) => x.id === live.id)!);
    expect(count(live)).toBe(n + 1);
    const robot = new Actor({ start: { x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }, robot: true });
    robot.push({ type: "animation_start", start: 0, animation: GO_MOVES.robot, item: TABLE, board });
    const r = GO_PLAY.windows[1];
    const theirs = robot.at(GO_ENTER + cycle * GO_LOOP + r + (CHESS.drop[0] - 0.02) * GO_PLAY.move);
    const target = goPointAt(s, seq[n + 1], 19, 0.032);
    expect(palmWorld(theirs, "R").distanceTo(new THREE.Vector3(...target))).toBeLessThan(0.14);
    expect(theirs.frame.held?.some((h) => h.kind === "go_white")).toBe(true);
    const idleHand = engram.at(GO_ENTER + cycle * GO_LOOP + r + 0.8);
    expect(idleHand.frame.held ?? []).toEqual([]);
  });

  it("sounds a stone click exactly when a stone lands, and none from the robot's seat so the table never clicks twice", () => {
    const board = { view: goView(9, [], null), at: null };
    for (let cycle = 0; cycle < 6; cycle++) {
      const hits = goTimes(GO_MOVES.duel, cycle, board, 0);
      expect(hits.length, `${cycle}`).toBe(placing(9, cycle) ? 2 : 0);
      for (const t of hits) expect(stonesAt(9, cycle, t + 1e-6, CHESS.drop[0])).toBeGreaterThan(stonesAt(9, cycle, t - 1e-6, CHESS.drop[0]));
    }
    expect(goTimes(GO_MOVES.robot, 0, board, 0)).toEqual([]);
    const at = GO_GAME_ENTER + GO_GAME_LOOP * 3 + 1;
    const game = { view: goView(13, [[84, "b"]], 84), at };
    const once = goTimes(GO_MOVES.game, 3, game, 0);
    expect(once.length).toBe(1);
    expect(once[0]).toBeCloseTo(1 + CHESS.drop[0] * GO_PLAY.move, 9);
    expect(goTimes(GO_MOVES.game, 2, game, 0)).toEqual([]);
  });

  it("shows the owner's game as it stands: the board's size, the last stone hidden until the engram's hand lays it", () => {
    const s = spot(TABLE);
    const live = buildLive(s.place);
    const at = GO_GAME_ENTER + GO_GAME_LOOP * 2 + 0.5;
    const before = goView(13, [[84, "w"], [42, "b"]], null);
    const after = goView(13, [[84, "w"], [42, "b"], [60, "b"]], 60);
    const actor = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
    actor.push({ type: "animation_start", start: 0, animation: GO_MOVES.game, item: TABLE, board: { view: before, at: null } });
    actor.push({ type: "animation_start", start: at - 0.2, animation: GO_MOVES.game, item: TABLE, board: { view: after, at } });
    const fxAt = (t: number) => live.update(actor.at(t).items.find((x) => x.id === live.id)!);
    fxAt(GO_GAME_ENTER + 1);
    expect(count(live)).toBe(2);
    expect(live.parts("go.grid").every((g) => !g.visible)).toBe(true);
    fxAt(at + GO_PLAY.move * 0.3);
    expect(count(live)).toBe(2);
    expect(goGesture({ view: after, at }, 0, "loop", 0.5 + GO_PLAY.move * 0.3, 2)?.to).toBe(60);
    fxAt(at + GO_PLAY.move + 0.1);
    expect(count(live)).toBe(3);
    const grid = live.root.children.find((c) => c.name === "go.fx")!.children.find((c) => c.name === "go.fx.grid" && c.visible);
    expect(grid).toBeDefined();
  });

  it("brings both stools in for a duel and leaves the robot's aside when the engram plays alone", () => {
    const s = spot(TABLE);
    const live = buildLive(s.place);
    expect(live.extras.length).toBe(2);
    const rest = live.extras.map((h) => h.position.clone());
    const solo = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
    solo.push({ type: "animation_start", start: 0, animation: GO_MOVES.solo, item: TABLE });
    live.update(solo.at(GO_ENTER + 3).items.find((x) => x.id === live.id)!);
    const [mine, theirs] = live.extras.map((h) => h.position.clone());
    expect(mine.distanceTo(rest[0])).toBeGreaterThan(0.2);
    expect(theirs.distanceTo(rest[1])).toBeLessThan(1e-6);
    const duel = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
    duel.push({ type: "animation_start", start: 0, animation: GO_MOVES.duel, item: TABLE });
    live.update(duel.at(GO_ENTER + 3).items.find((x) => x.id === live.id)!);
    expect(live.extras[1].position.distanceTo(rest[1])).toBeGreaterThan(0.2);
  });
});
