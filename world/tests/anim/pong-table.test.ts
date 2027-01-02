import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { house, type Box } from "../../src/house";
import { move } from "../../src/anim/kits";
import { spot } from "../../src/anim/spots";
import { PONG, rackLocal, releaseLocal } from "../../src/items/pong/dims";
import { pathOf, ballAt } from "../../src/items/pong/path";
import { rackMarkCorners } from "../../src/items/pong/models";
import { CUP_NAMES, PONG_MOVE, geoOf, pongHits, reactionsOf } from "../../src/anim/kits/terrace/pong";
import { Actor } from "../../src/anim/actor";
import { heldLayer } from "../../src/fx/held";
import { PONG_PLAY, cachedScript, cupsAt, planOf, solveShot } from "../../src/anim/kits/terrace/pong-plan";
import type { Staged } from "../../src/anim/kits/types";
import type { PongShotStage } from "../../src/protocol/PongShotStage";
import { hitsFor, timedFor } from "../../src/sfx/games";
import { runFor } from "./harness";
import { FADE } from "../../src/anim/kits/private/util";

const TABLE = house.items.find((i) => i.id === "beer_pong_table_1")!;
const T = PONG.table;

const dist = (p: [number, number], b: Box) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[2]), Math.max(b[1] - p[1], 0, p[1] - b[3]));
const overlap = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

// The throw space at each end: 0.9 m deep, a body's width either side of the table's middle.
const ZONE = { deep: 0.9, half: 0.45 };
const zones = (): Box[] => {
  const [x0, y0, x1, y1] = TABLE.box;
  const cy = (y0 + y1) / 2;
  return [
    [x0 - ZONE.deep, cy - ZONE.half, x0, cy + ZONE.half],
    [x1, cy - ZONE.half, x1 + ZONE.deep, cy + ZONE.half],
  ];
};

function shot(p: Partial<PongShotStage> & { engram: boolean; index: number; at: number; cup: Cup3 | null; landing: string; left: Cup3[] }, aim: [number, number]): PongShotStage {
  const s = solveShot(aim[0], aim[1]);
  return {
    pitch_mrad: Math.round(s.pitch * 1000),
    yaw_mrad: Math.round(s.yaw * 1000),
    speed_mms: Math.round(s.speed * 1000),
    flight_ms: Math.round(s.flight * 1000),
    x_mm: Math.round(aim[0]),
    y_mm: Math.round(aim[1]),
    rim: null,
    hop: null,
    rerack: false,
    then: "next",
    ...p,
  };
}

type Cup3 = [number, number, number];
const full: Cup3[] = PONG.rack.map((c): Cup3 => [c[0], Math.round(c[1]), Math.round(c[2])]);
const without = (n: number[]) => full.filter((c) => !n.includes(c[0]));

// A stage as the server sends it: the owner sinks cup 5 (the engram drinks it), the engram sinks the owner's cup 2 (taken
// off), the owner misses on the table.
function staged(): Staged {
  const c5 = full.find((c) => c[0] === 5)!;
  const c2 = full.find((c) => c[0] === 2)!;
  const throws = [
    shot({ engram: false, index: 0, at: 10_000, cup: c5, landing: "cup", left: without([5]) }, [c5[1], c5[2]]),
    shot({ engram: true, index: 1, at: 13_000, cup: c2, landing: "cup", left: without([2]) }, [c2[1], c2[2]]),
    shot({ engram: false, index: 2, at: 24_000, cup: null, landing: "table", left: without([5]) }, [0, 700]),
  ];
  return {
    view: {
      game: "beer_pong",
      color: "black",
      cells: [],
      mine: [],
      theirs: [],
      moved: null,
      ply: 3,
      skill: { visits: [], pool: null, pong: { game: 4, from: 0, over: false, next_engram: true, first: 0, drunk_before: 0, owner_before: full, engram_before: full, owner: without([2]), engram: without([5]), throws } },
    } as Staged["view"],
    at: null,
    shift: 0,
  };
}

describe("beer pong's table on the terrace", () => {
  it("stands clear of every terrace activity, its stands and poses, the door and the walkways, with a throw space at each end", () => {
    const room = house.rooms.teras;
    const inRoom = (b: Box) => b[0] >= room.x - 0.5 && b[2] <= room.x + room.w + 0.5 && b[1] >= room.y - 0.5 && b[3] <= room.y + room.h + 0.5;
    const others = [...house.items.filter((i) => i.room === "teras" && i.id !== TABLE.id).map((i) => ({ id: i.id, box: i.box })), ...house.obstacles.filter((o) => inRoom(o.box)).map((o) => ({ id: o.name, box: o.box }))];
    const [x0, y0, x1, y1] = TABLE.box;
    expect([x1 - x0, y1 - y0].map((v) => +v.toFixed(3))).toEqual([T.length, T.width]);
    for (const b of [TABLE.box, ...zones()]) {
      expect(b[0] >= room.x && b[2] <= room.x + room.w && b[1] >= room.y && b[3] <= room.y + room.h, `${b} in the terrace`).toBe(true);
      for (const o of others) expect(overlap(b, o.box), `${o.id} in the table's space`).toBe(false);
    }
    // Every other terrace activity keeps its stands and poses (and their alternates) at least 0.9 m from the table and
    // its throw spaces, so no one playing stands where someone else works, sits or walks up.
    for (const i of house.items.filter((x) => x.room === "teras" && x.id !== TABLE.id)) {
      const pts: [number, number][] = [i.stand, i.pose, ...(i.alt ? [i.alt.stand, i.alt.pose] : [])];
      for (const p of pts) for (const b of [TABLE.box, ...zones()]) expect(dist(p, b), `${i.id} ${p}`).toBeGreaterThanOrEqual(0.9);
    }
    // The door stays clear by a walkway's width, and a walkway of at least 0.6 m runs along both long sides.
    const door = house.doors.find((d) => d.room === "teras")!;
    const doorBox: Box = [door.a, room.y - 0.1, door.b, room.y + 0.9];
    for (const b of [TABLE.box, ...zones()]) expect(overlap(b, doorBox)).toBe(false);
    const lane = (ya: number, yb: number): Box => [x0 - ZONE.deep, ya, x1 + ZONE.deep, yb];
    for (const l of [lane(y0 - 0.6, y0), lane(y1, y1 + 0.6)]) for (const o of others) expect(overlap(l, o.box), `${o.id} in the walkway`).toBe(false);
  });

  it("puts the engram's stance on the layout's stand and its release where the engine throws from, and every cup, the rinse cups and the painted triangle on the top", () => {
    const s = spot(TABLE.id);
    const g = geoOf(s);
    expect(Math.hypot(g.root.x - s.pose.x, g.root.y - s.pose.y)).toBeLessThan(0.01);
    expect(Math.hypot(g.root.x - s.stand.x, g.root.y - s.stand.y)).toBeLessThan(0.01);
    const rel = releaseLocal("engram");
    expect(g.release).toEqual(s.model(rel[0], rel[1], rel[2]));
    for (const side of ["owner", "engram"] as const)
      for (const [, x, y] of PONG.rack) {
        const [lx, lz] = rackLocal(side, x, y);
        expect(Math.abs(lx) + PONG.cup.rim).toBeLessThan(T.width / 2);
        expect(Math.abs(lz) + PONG.cup.rim).toBeLessThan(T.length / 2);
        const [rx, rz] = side === "engram" ? [PONG.rinse.x, T.length / 2 - PONG.rinse.z] : [-PONG.rinse.x, -T.length / 2 + PONG.rinse.z];
        expect(Math.hypot(rx - lx, rz - lz), "the rinse cup clear of the rack").toBeGreaterThan(PONG.cup.rim + PONG.rinse.rim + 0.01);
      }
    for (const side of ["owner", "engram"] as const)
      for (const [x, z] of rackMarkCorners(side)) expect(Math.abs(x) < T.width / 2 && Math.abs(z) < T.length / 2).toBe(true);
  });

  it("takes the ball from the hand at the engine's release point, with no jump, and lands it where the engine scored it", () => {
    const m = move(PONG_MOVE.id);
    const run = runFor(m, TABLE.id, { body: "male" });
    const s = spot(TABLE.id);
    const g = geoOf(s);
    // The demo's first engram throw (the cycle's engram shot).
    const ls = PONG_PLAY.enter;
    const t0 = ls + PONG_PLAY.demo.engram;
    const release = t0 + PONG_PLAY.pick + PONG_PLAY.shot[3];
    const before = run.actor.at(release - 0.004).frame.held.find((h) => h.kind === "pong.ball");
    expect(before, "the ball is in the hand just before the release").toBeDefined();
    const at = new THREE.Vector3(...before!.at!);
    expect(at.distanceTo(new THREE.Vector3(...g.release))).toBeLessThan(0.03);
    // It goes on along the engine's flight, from the same point, with no hand-over.
    const after = run.actor.at(release + 0.05).frame.held.find((h) => h.kind === "pong.ball")!;
    const moved = new THREE.Vector3(...after.at!).distanceTo(at);
    expect(moved).toBeGreaterThan(0.15);
    expect(moved).toBeLessThan(PONG.speed.max * 0.05 + 0.03);
  });

  it("plays the server's throws on its clock: the engram drinks the cup the owner sank and the owner's sunk cup is taken away", () => {
    const board = staged();
    const plan = planOf(board)!;
    const sc = cachedScript(plan, 0);
    const drink = sc.segs.find((x) => x.kind === "drink")!;
    expect(drink.cup[0]).toBe(5);
    const splash = plan.shots[0].at + PONG_PLAY.lead + PONG_PLAY.rise + pathOf(plan.shots[0], plan.before.engram).splash!;
    expect(drink.t0).toBeCloseTo(splash + PONG_PLAY.react, 5);
    expect(cupsAt(plan, sc, "engram", splash - 0.01).some((c) => c.n === 5)).toBe(true);
    expect(cupsAt(plan, sc, "engram", drink.t0 + PONG_PLAY.drink[2] + PONG_PLAY.handover + 0.01).some((c) => c.n === 5), "in the engram's hand").toBe(false);
    expect(PONG_PLAY.handover).toBe(FADE.span);
    const thrown = sc.segs.find((x) => x.kind === "throw")!;
    expect(thrown.t0, "its own throw waits for its drink").toBeGreaterThanOrEqual(drink.t1 - 1e-9);
    const away = sc.fates.find((f) => f.side === "owner")!;
    expect(cupsAt(plan, sc, "owner", away.away + PONG_PLAY.away + 0.01).some((c) => c.n === 2)).toBe(false);
    // Long after, both racks are the server's.
    const later = 1e4;
    expect(cupsAt(plan, sc, "engram", later).map((c) => c.n).sort((a, b) => a - b)).toEqual(without([5]).map((c) => c[0]));
    expect(cupsAt(plan, sc, "owner", later).map((c) => c.n).sort((a, b) => a - b)).toEqual(without([2]).map((c) => c[0]));
    // The miss comes down on the table, bounces and comes to rest on the table or the floor, never in the air.
    const miss = pathOf(plan.shots[2], plan.before.owner);
    expect(miss.splash).toBeNull();
    expect(miss.hits.some((h) => h.what === "bounce")).toBe(true);
    const rest = ballAt(miss, miss.end + 5)[1];
    expect(Math.min(Math.abs(rest - PONG.ball), Math.abs(rest - PONG.table.height - PONG.ball))).toBeLessThan(0.003);
  });

  it("times its sounds: every bounce and splash, the gulps and the empty set on the stack, an owner's cup lifted away", () => {
    const s = spot(TABLE.id);
    expect(timedFor("beer_pong_table", PONG_MOVE.id)).toBe(true);
    const cues = pongHits(null, 0, 0).map((h) => h.cue);
    expect(cues).toEqual(expect.arrayContaining(["splash", "gulp", "set", "lift", "dip"]));
    expect(hitsFor(s, PONG_MOVE.id, 0, { board: null, started: 0 }).length).toBe(cues.length);
  });

  it("reacts to every ball: a fist pump on its own hit, a wince when the owner sinks its cup, each clear of its throws and drinks", () => {
    // The actor's clock: the script is on it, its loop starting after the enter.
    const sc = cachedScript(planOf(staged())!, PONG_PLAY.enter);
    const r = reactionsOf(sc);
    expect(r.map((x) => x.kind).sort()).toEqual(["cheer", "wince"]);
    for (const x of r) for (const s of sc.segs) expect(x.b <= s.t0 + 1e-9 || x.a >= (s.kind === "throw" ? s.settled : s.t1) - 1e-9, `${x.kind} clear of the ${s.kind}`).toBe(true);
    // The cheer lifts the right hand well above its rest by the hip.
    const m = move(PONG_MOVE.id);
    const a = new Actor({ start: { x: spot(TABLE.id).stand.x, y: spot(TABLE.id).stand.y, heading: spot(TABLE.id).look } });
    a.push({ type: "animation_start", start: 0, animation: m.id, item: TABLE.id, board: staged() });
    const cheer = r.find((x) => x.kind === "cheer")!;
    const hand = (t: number) => new THREE.Vector3().setFromMatrixPosition(a.at(t).skeleton["hand.R"]).y;
    expect(hand((cheer.a + cheer.b) / 2) - hand(cheer.b + 0.2)).toBeGreaterThan(0.2);
  });

  it("sways more the more it has drunk", () => {
    const m = move(PONG_MOVE.id);
    const swayOf = (drunk: number) => {
      const b = staged();
      b.view.skill!.pong!.drunk_before = drunk;
      b.view.skill!.pong!.throws = [];
      const s = spot(TABLE.id);
      const a = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
      a.push({ type: "animation_start", start: 0, animation: m.id, item: TABLE.id, board: b });
      const xs: number[] = [];
      for (let t = 4; t < 12; t += 0.05) {
        const f = a.at(t);
        xs.push(new THREE.Vector3().setFromMatrixPosition(f.skeleton.head).x);
      }
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(swayOf(6)).toBeGreaterThan(swayOf(0) * 1.8);
  });

  it("holds the renderer's geometries flat through a long game: the held cups come back, drink after drink", () => {
    // Ten cups sunk one after another, each drunk; the held layer (fx/held.ts) builds what it draws on first use, so it
    // grows over the first CUP_NAMES drinks and never after.
    const throws: PongShotStage[] = [];
    let left = full;
    full.forEach((c, i) => {
      left = left.filter((x) => x[0] !== c[0]);
      throws.push(shot({ engram: false, index: i, at: 10_000 + i * 9_000, cup: c, landing: "cup", left }, [c[1], c[2]]));
    });
    const b = staged();
    b.view.skill!.pong!.throws = throws;
    const s = spot(TABLE.id);
    const a = new Actor({ start: { x: s.stand.x, y: s.stand.y, heading: s.look } });
    a.push({ type: "animation_start", start: 0, animation: PONG_MOVE.id, item: TABLE.id, board: b });
    const layer = heldLayer();
    const geos = () => {
      const set = new Set<string>();
      layer.group.traverse((o) => {
        const g = (o as THREE.Mesh).geometry;
        if (g) set.add(g.uuid);
      });
      return set.size;
    };
    const counts: number[] = [];
    for (let i = 0; i < throws.length; i++) {
      const t0 = 10 + i * 9;
      for (let t = t0; t < t0 + 9; t += 1 / 30) layer.update(a.at(t));
      counts.push(geos());
    }
    expect(counts.slice(CUP_NAMES).every((n) => n === counts[CUP_NAMES - 1]), counts.join(" ")).toBe(true);
  });
});
